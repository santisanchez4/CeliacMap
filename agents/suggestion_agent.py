"""Suggestion promoter — turns public "Suggest a Place" form submissions into
real, mappable `places` candidates.

The public form (anon key) can only write RAW user input into the `suggestions`
table — it has no coordinates, and `places.lat/lng` are NOT NULL while geocoding
needs the secret Google key (which must never reach the browser). This agent runs
inside the daily pipeline, reads each new suggestion, and promotes it exactly like
the MCP ``suggest_place`` tool does:

1. Resolve the lead via ``GooglePlacesClient.resolve_location`` — Find Place on
   ``name + address + city``, falling back to the Geocoding API on the street
   address alone (``geocode_method='address_only'``) for a real GF business that
   only exists on Instagram/Facebook. Leads that resolve to neither a Google
   business nor a real UY/AR address are marked ``rejected`` (still a strong
   natural spam filter: junk with no real address never reaches the map).
2. Dedup against any existing place sharing that ``place_id`` (a place suggested by
   a user that the Search/Social/Web agents already found) → ``duplicate``.
3. Otherwise insert a ``places`` candidate (``source='user'``, ``status='pending'``)
   for the Validator to judge, and mark the suggestion ``promoted`` with the new
   place id.

The geocode→dedup→insert core lives in :func:`promote_suggestion`, shared verbatim
with ``mcp_server/server.py::suggest_place`` so the on-demand MCP tool and the daily
batch never diverge (the same pattern the MCP ``validate_place`` tool uses to reuse
the canonical Validator ``RUBRIC``).

While Google is paused (``config/google_pause.py``) the promoter places each suggestion
without Google: :func:`promote_suggestion_own_location` geocodes the street address the
person wrote with Nominatim / OpenStreetMap (one request, 15 s apart, hard cap), takes it
only at house-number level, dedups by name + distance and records the location's
provenance (``osm``). Anything less precise waits for the admin as ``needs_location``.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Optional

from agents.base import BaseAgent
from agents.clients.geocoder import (
    CallBudgetExhausted,
    NominatimClient,
    NominatimUnavailable,
    decide_location,
    haversine_m,
    own_location_patch,
    recurring_client,
)
from agents.clients.google_places import GooglePlacesClient, names_match
from agents.clients.supabase_client import SupabaseClient

logger = logging.getLogger("celiacmap.agent")

ALLOWED_CATEGORIES = {"restaurant", "cafe", "shop"}
# Provisional defaults; the Validator assigns the real category / safety level.
DEFAULT_CATEGORY = "restaurant"
DEFAULT_SAFETY_LEVEL = "options_available"  # conservative floor when evidence is thin
# Dedup without a Google id: an existing place (any source, any status) whose name matches and lies this close.
DUPLICATE_RADIUS_M = 150.0


def promote_suggestion(
    db: SupabaseClient,
    places: GooglePlacesClient,
    *,
    name: str,
    city: str,
    country: str,
    address: Optional[str] = None,
    category: Optional[str] = None,
    evidence_url: Optional[str] = None,
    notes: Optional[str] = None,
) -> dict[str, Any]:
    """Geocode a suggested lead and promote it into ``places`` as a pending candidate.

    Delegates resolution to ``GooglePlacesClient.resolve_location`` (Find Place on
    ``name + address + city``, then a Geocoding-API address-only fallback). The
    street address is the strongest signal, so a suggestion without one often
    cannot be placed on the map; ``address`` is optional only so the MCP
    ``suggest_place`` tool can call this without one.

    Shared by the MCP ``suggest_place`` tool (on-demand) and :class:`SuggestionAgent`
    (daily batch). Makes at most one Find Place call plus, if it misses, one
    Geocoding call.

    Returns a result dict::

        {"outcome": "promoted" | "duplicate" | "unresolved" | "insert_failed",
         "place_id": <uuid|None>, "external_id": <google place_id|None>, "name": name}
    """
    resolved = places.resolve_location(name, address, city, country)
    if resolved is None:
        return {"outcome": "unresolved", "place_id": None, "external_id": None, "name": name}

    external_id = resolved.place_id
    if db.place_exists_by_external_id(external_id):
        return {
            "outcome": "duplicate",
            "place_id": None,
            "external_id": external_id,
            "name": name,
        }

    candidate = {
        "name": resolved.name or name,
        "lat": resolved.lat,
        "lng": resolved.lng,
        "address": resolved.formatted_address or address,
        "external_id": external_id,
        "source": "user",
        "country": resolved.country or country,
        "city": resolved.city or city,
        "category": category if category in ALLOWED_CATEGORIES else DEFAULT_CATEGORY,
        "safety_level": DEFAULT_SAFETY_LEVEL,
        # Keep the user's reference URL apart from validation_notes (which the
        # Validator overwrites with its rationale), like the Social/Web agents.
        "social_url": evidence_url,
        # 'find_place' (matched a real Google business) or 'address_only' (only
        # the street address geocoded — the Validator treats it as weaker).
        "geocode_method": resolved.geocode_method,
    }

    inserted = db.insert_place_candidate(candidate)
    if inserted:
        # What the person wrote (+ their link) goes to the server-only place_evidence the
        # Validator reads — not to validation_notes, which the Validator overwrites and
        # places exposes publicly (a note can name a third party's health condition).
        try:
            db.add_place_evidence(inserted.get("id"), "user", notes, evidence_url)
        except Exception:  # noqa: BLE001 - evidence is best-effort
            logger.exception("storing suggestion evidence failed for %s", inserted.get("id"))
        return {
            "outcome": "promoted",
            "place_id": inserted.get("id"),
            "external_id": external_id,
            "name": name,
        }
    return {
        "outcome": "insert_failed",
        "place_id": None,
        "external_id": external_id,
        "name": name,
    }


def find_nearby_duplicate(db: SupabaseClient, name: str, lat: float, lng: float) -> dict | None:
    """An existing place (any source, any status) with a matching name within ``DUPLICATE_RADIUS_M``, or None."""
    for row in db.fetch_places_near(lat, lng):
        try:
            distance = haversine_m((lat, lng), (float(row["lat"]), float(row["lng"])))
        except (KeyError, TypeError, ValueError):
            continue
        if distance <= DUPLICATE_RADIUS_M and row.get("name") and names_match(name, row["name"]):
            return row
    return None


def promote_suggestion_own_location(
    db: SupabaseClient,
    geocoder: NominatimClient,
    *,
    name: str,
    city: str,
    country: str,
    address: Optional[str] = None,
    category: Optional[str] = None,
    evidence_url: Optional[str] = None,
    notes: Optional[str] = None,
    now: Optional[datetime] = None,
) -> dict[str, Any]:
    """Place a suggestion with the street address the person wrote, geocoded on OpenStreetMap, without Google.

    One Nominatim request (structured street + city + country). The result is taken only at house-number level
    (``decide_location`` with no reference point); a street, an area or no result leaves the suggestion for the admin.
    The name stays the person's; the address, point, city, country and region come from the OSM result's own address.
    There is no Google listing behind the candidate, so it goes to the Validator as ``address_only`` (the RUBRIC's
    ``ubicacion_geocode`` caution applies unchanged).

    Returns ``{"outcome": "promoted" | "duplicate" | "unresolved" | "insert_failed", "place_id", "external_id": None,
    "name", "reason"}``. Nominatim errors propagate: the caller decides whether to stop the run.
    """
    base = {"place_id": None, "external_id": None, "name": name}
    match = geocoder.geocode_address(address, city, country)
    decision = decide_location(None, match, None)
    if not decision.automatic or decision.match is None:
        return {**base, "outcome": "unresolved", "reason": decision.reason}
    patch = own_location_patch(decision.match)
    if patch is None:
        return {**base, "outcome": "unresolved", "reason": "fuera_de_uy_ar"}

    duplicate = find_nearby_duplicate(db, name, patch["lat"], patch["lng"])
    if duplicate:
        return {**base, "outcome": "duplicate", "reason": "nombre_y_distancia", "duplicate_of": duplicate.get("id")}

    candidate = {
        **patch,
        "name": name,
        "external_id": None,
        "source": "user",
        "category": category if category in ALLOWED_CATEGORIES else DEFAULT_CATEGORY,
        "safety_level": DEFAULT_SAFETY_LEVEL,
        "social_url": evidence_url,
        "geocode_method": "address_only",
    }
    inserted = db.insert_place_candidate(candidate)
    if not inserted:
        return {**base, "outcome": "insert_failed", "reason": "sin_fila"}

    place_id = inserted.get("id")
    captured_at = (now or datetime.now(timezone.utc)).isoformat()
    try:
        db.record_field_source(
            place_id, "ubicacion", "osm", captured_at=captured_at, url=decision.match.osm_url,
            note="Dirección de la sugerencia geocodificada en OpenStreetMap (Nominatim, nivel puerta).",
        )
    except Exception:  # noqa: BLE001 - the place exists; a missing provenance row only leaves location_source NULL
        logger.exception("recording the location source failed for %s", place_id)
    try:
        db.add_place_evidence(place_id, "user", notes, evidence_url)
    except Exception:  # noqa: BLE001 - evidence is best-effort
        logger.exception("storing suggestion evidence failed for %s", place_id)
    return {**base, "outcome": "promoted", "place_id": place_id, "reason": decision.reason}


class SuggestionAgent(BaseAgent):
    name = "suggestion"

    def __init__(
        self,
        db: SupabaseClient,
        places: GooglePlacesClient | None = None,
        max_per_run: int = 50,
        *,
        geocoder: NominatimClient | None = None,
    ):
        super().__init__(db)
        if (places is None) == (geocoder is None):
            raise ValueError("SuggestionAgent needs exactly one of places (Google) or geocoder (own location)")
        self.places = places
        self.geocoder = geocoder
        self.max_per_run = max_per_run

    def _promote(self, s: dict) -> dict[str, Any]:
        fields = dict(
            name=s["name"],
            city=s["city"],
            country=s["country"],
            address=s.get("address"),
            category=s.get("category"),
            evidence_url=s.get("evidence_url"),
            notes=s.get("notes"),
        )
        if self.geocoder is not None:
            return promote_suggestion_own_location(self.db, self.geocoder, **fields)
        return promote_suggestion(self.db, self.places, **fields)

    def run(self) -> dict:
        if self.max_per_run <= 0:
            return {"seen": 0, "promoted": 0, "duplicate": 0, "needs_location": 0,
                    "skipped": 0, "geocodes": 0, "errors": 0}

        suggestions = self.db.fetch_new_suggestions(limit=self.max_per_run)

        seen = promoted = duplicate = needs_location = skipped = geocodes = errors = 0

        for s in suggestions:
            seen += 1
            try:
                result = self._promote(s)
            except (NominatimUnavailable, CallBudgetExhausted) as exc:
                # Nominatim asked us to stop, or the run's cap is spent: the rest stay 'new' for the next run.
                seen -= 1
                self.log(
                    "suggestion_geocoder_stopped",
                    {"id": s.get("id"), "error": str(exc)},
                    status="error" if isinstance(exc, NominatimUnavailable) else "success",
                )
                if isinstance(exc, NominatimUnavailable):
                    errors += 1
                break
            except Exception as exc:  # noqa: BLE001 - one bad lead must not abort the run
                errors += 1
                logger.exception("promote failed for suggestion %s", s.get("id"))
                self.log(
                    "suggestion_promote_failed",
                    {"id": s.get("id"), "name": s.get("name"), "error": str(exc)},
                    status="error",
                )
                continue

            geocodes += 1  # promote_suggestion made at least one geocoding call
            outcome = result["outcome"]

            if outcome == "promoted":
                promoted += 1
                self.db.update_suggestion_status(s["id"], "promoted", result["place_id"])
                self.log(
                    "suggestion_promoted",
                    {"name": result["name"], "place_id": result["place_id"]},
                    status="success",
                    place_id=result["place_id"],
                )
            elif outcome == "duplicate":
                duplicate += 1
                self.db.update_suggestion_status(s["id"], "duplicate")
                self.log(
                    "suggestion_duplicate",
                    {"name": result["name"], "external_id": result["external_id"],
                     "duplicate_of": result.get("duplicate_of")},
                    status="success",
                )
            elif outcome == "unresolved":
                # Neither Find Place nor the street address could be placed ("JC 23"). Not a
                # rejection: a person who knows the place wrote it, so it waits for the admin to
                # fix the address or set the coordinates (scripts/review_queue.py, plan step 8).
                needs_location += 1
                self.db.update_suggestion_status(s["id"], "needs_location")
                self.log(
                    "suggestion_needs_location",
                    {"id": s.get("id"), "name": result["name"], "address": s.get("address"),
                     "reason": result.get("reason")},
                    status="success",
                )
            else:  # insert_failed — the upsert returned no row (an ignored
                # (source, external_id) conflict, or a dry-run no-op). Not a hard
                # error: leave the suggestion 'new' so a real transient failure
                # retries next run, and a dry-run stays clean.
                skipped += 1
                self.log(
                    "suggestion_insert_skipped",
                    {"name": result["name"], "external_id": result["external_id"]},
                    status="success",
                )

        summary = {
            "seen": seen,
            "promoted": promoted,
            "duplicate": duplicate,
            "needs_location": needs_location,
            "skipped": skipped,
            "geocodes": geocodes,
            "errors": errors,
        }
        self.log(
            "suggestion_run_complete",
            summary,
            status="error" if errors else "success",
        )
        return summary


def main() -> int:
    """Run the Suggestion promoter standalone (manual pipeline validation)."""
    from config.google_pause import GOOGLE_PAUSE_REASON, GOOGLE_PAUSED
    from config.settings import get_settings

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    settings = get_settings()
    if GOOGLE_PAUSED:
        # Google Find Place is paused (config/google_pause.py): place each suggestion on OpenStreetMap instead, one
        # Nominatim request per suggestion at the recurring-job pace (15 s) with a hard cap. No Google client is built.
        print("Google paused:", GOOGLE_PAUSE_REASON, "- suggestions are placed with OpenStreetMap")
        settings.require("supabase_url", "supabase_service_role_key")
        db = SupabaseClient(settings.supabase_url, settings.supabase_service_role_key)
        geocoder = recurring_client(max_calls=max(0, settings.max_suggestions_per_run))
        agent = SuggestionAgent(db, max_per_run=settings.max_suggestions_per_run, geocoder=geocoder)
    else:
        settings.require(
            "supabase_url",
            "supabase_service_role_key",
            "google_maps_api_key",
        )
        db = SupabaseClient(settings.supabase_url, settings.supabase_service_role_key)
        places = GooglePlacesClient(settings.google_maps_api_key)
        agent = SuggestionAgent(
            db, places, max_per_run=settings.max_suggestions_per_run
        )

    summary = agent.run()
    print("Suggestion run complete:", summary)
    return 1 if summary["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
