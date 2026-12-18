"""Supabase access for the agents (server-side, service_role key).

The service_role key bypasses Row Level Security, so this client can insert
candidates, change place status, and write the agent log. It must only run
server-side (local .env or CI) — never in the browser.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from postgrest.exceptions import APIError
from supabase import Client, create_client

from agents.clients.google_places import GooglePlacesClient

logger = logging.getLogger("celiacmap.agent")

# PostgREST's "table not found" (schema cache) and Postgres's undefined_table.
MISSING_TABLE_CODES = {"PGRST205", "42P01"}

# Header the database trigger places_protect_100 reads: it names the one place whose 100% this request may lower.
LOWER_100_HEADER = "x-celiacmap-lower-100"


def missing_table(error: Exception) -> bool:
    return getattr(error, "code", None) in MISSING_TABLE_CODES

# Approximate bounding box for Uruguay + Argentina at full national extent,
# with margin for cities not yet in config/targets.yaml. Used as a last-resort,
# source-agnostic guard in insert_place_candidate() against a place landing far
# outside the project's geographic scope — e.g. a location-biased Google Text
# Search, or a mis-matched Find Place result, that slipped past to_candidate()
# / resolve_location(). NOT a precise border test: Argentina's shape means a
# rectangle cannot exclude Chile / Paraguay / Brazilian border towns — the
# address-country checks upstream and the Validator handle those.
UY_AR_LAT_MIN = -56.0   # south of Tierra del Fuego
UY_AR_LAT_MAX = -21.0   # north of Jujuy / the Argentina–Bolivia border
UY_AR_LNG_MIN = -74.5   # west of the Andes / the Argentina–Chile border
UY_AR_LNG_MAX = -53.0   # east of Misiones and the Uruguayan Atlantic coast


def coordinates_in_scope(lat: Any, lng: Any) -> bool:
    """True if (lat, lng) falls inside the approximate Uruguay+Argentina box.

    A missing or non-numeric coordinate is treated as out of scope: places.lat
    / places.lng are NOT NULL, so such a candidate could not be inserted anyway.
    """
    if isinstance(lat, bool) or isinstance(lng, bool):
        return False
    if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
        return False
    return (
        UY_AR_LAT_MIN <= lat <= UY_AR_LAT_MAX
        and UY_AR_LNG_MIN <= lng <= UY_AR_LNG_MAX
    )


class SupabaseClient:
    def __init__(self, url: str, service_role_key: str):
        if not url or not service_role_key:
            raise ValueError("SupabaseClient requires a URL and service_role key.")
        self._db: Client = create_client(url, service_role_key)

    # --- health -------------------------------------------------------
    def health_check(self) -> int:
        """Return the total number of rows in places (proves connectivity)."""
        res = self._db.table("places").select("id", count="exact").limit(1).execute()
        return res.count or 0

    # --- places -------------------------------------------------------
    def insert_place_candidate(self, candidate: dict[str, Any]) -> dict | None:
        """Insert a new candidate as status='pending'. Relies on the unique
        (source, external_id) index for dedup; conflicts are ignored.

        Returns ``None`` (nothing written) for a candidate whose coordinates
        fall outside the approximate Uruguay+Argentina bounding box — a
        source-agnostic backstop, see ``coordinates_in_scope``.
        """
        lat, lng = candidate.get("lat"), candidate.get("lng")
        if not coordinates_in_scope(lat, lng):
            logger.warning(
                "rejecting out-of-scope place candidate %r (source=%s): "
                "(%s, %s) is outside the Uruguay/Argentina bounding box",
                candidate.get("name"),
                candidate.get("source"),
                lat,
                lng,
            )
            return None
        # One Google place_id, one row: any source, any status. The unique index is on (source, external_id), so a candidate of
        # another source (Search's 'google_places' against a 'manual' or 'social' row) never conflicted and became a duplicate
        # (24 place_ids had two rows on 2026-09-27). Social / Web / Suggestion look the id up before resolving; this covers the rest.
        external_id = candidate.get("external_id")
        if external_id:
            try:
                if self.place_exists_by_external_id(external_id):
                    logger.info(
                        "skipping place candidate %r (source=%s): a place with external_id %s already exists (any source or status)",
                        candidate.get("name"),
                        candidate.get("source"),
                        external_id,
                    )
                    return None
            except Exception:  # noqa: BLE001 - a failed lookup must not block the insert (same as the other dedup checks)
                logger.exception("dedup check failed for %s", external_id)
        payload = {**candidate, "status": "pending"}
        # The department / province, from the address every discovery agent already passes here
        # (Search, Social, Web, Suggestion, review_queue): one derivation instead of one per agent.
        # A region the caller set is kept; an address that names none leaves the column NULL.
        if not payload.get("region"):
            region = GooglePlacesClient.region_from_address(
                candidate.get("address"), candidate.get("country")
            )
            if region:
                payload["region"] = region
        res = (
            self._db.table("places")
            .upsert(payload, on_conflict="source,external_id", ignore_duplicates=True)
            .execute()
        )
        return res.data[0] if res.data else None

    def place_exists_by_external_id(self, external_id: str) -> bool:
        """True if any place (any source) already has this external_id.

        Lets the Social agent dedup a geocoded lead against a place the Search
        agent already discovered, since they share the Google place_id but use
        different ``source`` values (so the unique constraint alone won't catch it).
        """
        if not external_id:
            return False
        res = (
            self._db.table("places")
            .select("id")
            .eq("external_id", external_id)
            .limit(1)
            .execute()
        )
        return bool(res.data)

    def fetch_places_near(self, lat: float, lng: float, radius_deg: float = 0.003) -> list[dict]:
        """Places of any source and status inside a ± ``radius_deg`` box around a point (dedup without a Google id)."""
        res = (
            self._db.table("places")
            .select("id,name,lat,lng,status")
            .gte("lat", lat - radius_deg)
            .lte("lat", lat + radius_deg)
            .gte("lng", lng - radius_deg)
            .lte("lng", lng + radius_deg)
            .limit(200)
            .execute()
        )
        return res.data or []

    def fetch_places_by_status(self, status: str, limit: int = 100) -> list[dict]:
        res = (
            self._db.table("places")
            .select("*")
            .eq("status", status)
            .limit(limit)
            .execute()
        )
        return res.data or []

    def fetch_places_for_revalidation(
        self, *, max_confidence: float, limit: int = 500
    ) -> list[dict]:
        """Approved places whose stored validation_confidence is below
        max_confidence, worst first.

        The retroactive re-validation target set: places approved under the old
        binary rubric, before the three-tier confidence gates existed. NULL
        confidence is excluded (``< x`` is never true for NULL, and it is a
        separate cohort anyway — seed / pre-column rows).
        """
        res = (
            self._db.table("places")
            .select("*")
            .eq("status", "approved")
            .lt("validation_confidence", max_confidence)
            .not_.is_("validation_confidence", "null")
            .order("validation_confidence")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def fetch_all_rows(
        self, table: str, columns: str, *, eq: dict[str, Any] | None = None, page_size: int = 1000
    ) -> list[dict]:
        """Every row of ``table`` (READ-ONLY), in pages of ``page_size`` ordered by id: PostgREST returns at most 1000
        rows per request. Used by measurement scripts that must see the whole set, not a capped sample."""
        rows: list[dict] = []
        offset = 0
        while True:
            q = self._db.table(table).select(columns)
            for column, value in (eq or {}).items():
                q = q.eq(column, value)
            page = q.order("id").range(offset, offset + page_size - 1).execute().data or []
            rows.extend(page)
            if len(page) < page_size:
                return rows
            offset += page_size

    def record_field_source(
        self,
        place_id: str,
        field_group: str,
        source_type: str,
        *,
        captured_at: str,
        url: str | None = None,
        note: str | None = None,
    ) -> None:
        """Record where a field group of a place comes from (ADR-012, place_field_sources). The newest row of a group wins.

        For the 'ubicacion' group it also sets places.location_source, the copy the publish gate reads. Nothing else of
        the place changes here: the caller writes the values themselves (and never status / safety_level).
        """
        from agents.provenance import validate_field_source

        validate_field_source(field_group, source_type, url, note)
        self._db.table("place_field_sources").insert({
            "place_id": place_id, "field_group": field_group, "source_type": source_type,
            "url": url, "note": note, "captured_at": captured_at,
        }).execute()
        if field_group == "ubicacion":
            self._db.table("places").update({"location_source": source_type}).eq("id", place_id).execute()

    def fetch_place_by_id(self, place_id: str) -> dict | None:
        res = (
            self._db.table("places")
            .select("*")
            .eq("id", place_id)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    def fetch_needs_review_for_outreach(self, limit: int = 100) -> list[dict]:
        """Oldest needs_review places not yet contacted (used by the Outreach agent).

        outreach_opt_out=False is enforced here (primary, cheap) and again in
        OutreachAgent._select_candidates (defense in depth, ADR-003) — a place
        that asked not to be contacted again must never be reselected,
        regardless of outreach_status.
        """
        res = (
            self._db.table("places")
            .select("*")
            .eq("status", "needs_review")
            .eq("outreach_status", "not_sent")
            .eq("outreach_opt_out", False)
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def update_place(self, place_id: str, patch: dict[str, Any], *, lower_100: bool = False) -> None:
        """Apply an arbitrary field patch to a place (used by the Updater).

        The updated_at trigger keeps that column fresh; a no-op patch is skipped.
        ``lower_100`` is the admin's explicit decision to take this place away from gluten_free_100
        (scripts/review_queue.py only): without it the database rejects the change.
        """
        if not patch:
            return
        query = self._db.table("places").update(patch).eq("id", place_id)
        if lower_100:
            query.request.headers[LOWER_100_HEADER] = place_id
        query.execute()

    def update_place_validation(
        self,
        place_id: str,
        *,
        status: str,
        confidence: float | None = None,
        notes: str | None = None,
        verified: bool | None = None,
        category: str | None = None,
        safety_level: str | None = None,
        flags: list[str] | None = None,
        recommendation: str | None = None,
    ) -> None:
        patch: dict[str, Any] = {"status": status}
        if confidence is not None:
            patch["validation_confidence"] = confidence
        if notes is not None:
            patch["validation_notes"] = notes
        if verified is not None:
            patch["verified"] = verified
        if category is not None:
            patch["category"] = category
        if safety_level is not None:
            patch["safety_level"] = safety_level
        if flags is not None:
            patch["flags"] = flags
        if recommendation is not None:
            patch["recommendation"] = recommendation
        self._db.table("places").update(patch).eq("id", place_id).execute()

    # --- reviews ------------------------------------------------------
    def insert_review(
        self,
        place_id: str,
        text: str,
        *,
        rating: int | None = None,
        source: str = "google",
    ) -> dict | None:
        """Insert a review snippet for a place (used by review enrichment)."""
        payload: dict[str, Any] = {
            "place_id": place_id,
            "text": text,
            "rating": rating,
            "source": source,
        }
        res = self._db.table("reviews").insert(payload).execute()
        return res.data[0] if res.data else None

    def fetch_reviews_for_place(self, place_id: str, limit: int = 5) -> list[dict]:
        res = (
            self._db.table("reviews")
            .select("text, rating, source")
            .eq("place_id", place_id)
            .limit(limit)
            .execute()
        )
        return res.data or []

    # owner_celiac is deliberately absent: it is a named third party's health condition and must never
    # reach the Validator (whose free-text output is stored in publicly readable places columns).
    _CLAIM_FACTS = ("kitchen_exclusive", "celiac_prep")

    def fetch_community_claims(self, place_id: str, limit: int = 5) -> list[dict]:
        """Community kitchen declarations about a place (UNVERIFIED evidence).

        Reads the server-only intake tables: the suggestion that was promoted to this
        place and its positive reports (a negative report cannot carry kitchen data).
        Rows with no kitchen datum at all are dropped; newest first, at most ``limit``.
        The caller (Validator) treats these as context to weigh, never as proof.
        """
        columns = "kitchen_exclusive, celiac_prep, created_at"
        rows: list[dict] = []
        suggestions = (
            self._db.table("suggestions")
            .select(columns)
            .eq("promoted_place_id", place_id)
            .execute()
        )
        rows.extend(suggestions.data or [])
        reports = (
            self._db.table("place_reports")
            .select(columns)
            .eq("place_id", place_id)
            .eq("report_type", "positive")
            .execute()
        )
        rows.extend(reports.data or [])
        claims = [r for r in rows if any(r.get(k) is not None for k in self._CLAIM_FACTS)]
        claims.sort(key=lambda r: r.get("created_at") or "", reverse=True)
        return claims[:limit]

    # --- place_evidence (server-only) -------------------------------
    EVIDENCE_TEXT_MAX = 1000
    EVIDENCE_URL_MAX = 500

    def add_place_evidence(
        self, place_id: str, source: str, text: str | None = None, url: str | None = None
    ) -> None:
        """Keep what a discovery agent / person told us about a place (audit plan step 1).

        Clamped to the table's CHECK bounds on the way in; a row with neither text nor URL
        is skipped rather than rejected by the database.
        """
        text = (text or "").strip()[: self.EVIDENCE_TEXT_MAX] or None
        url = (url or "").strip()[: self.EVIDENCE_URL_MAX] or None
        if not text and not url:
            return
        self._db.table("place_evidence").insert(
            {"place_id": place_id, "source": source, "text": text, "url": url}
        ).execute()

    def fetch_place_evidence(self, place_id: str, limit: int = 5) -> list[dict]:
        """Newest-first evidence rows for a place (``source``, ``text``, ``url``)."""
        res = (
            self._db.table("place_evidence")
            .select("source, text, url, created_at")
            .eq("place_id", place_id)
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
        )
        return res.data or []

    def fetch_unpublished_opinions(self, limit: int = 100) -> list[dict]:
        """Positive reports waiting for moderation: not published yet, about a place that is
        currently ``approved``. Oldest first. The full ``description`` is returned on purpose --
        the admin reads everything before publishing."""
        res = (
            self._db.table("place_reports")
            .select("id, description, author_name, reporter_token, created_at, place_id, "
                    "places!inner(name, city, country, status, safety_level)")
            .eq("report_type", "positive")
            .is_("published_at", "null")
            .eq("places.status", "approved")
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def set_opinions_published(self, ids: list[str], published: bool) -> list[dict]:
        """Publish (``published_at = now``) or hide (``null``) positive reports. Returns the rows
        changed. Only positive reports are touched (the table CHECK forbids publishing a negative)."""
        if not ids:
            return []
        stamp = datetime.now(timezone.utc).isoformat() if published else None
        res = (
            self._db.table("place_reports")
            .update({"published_at": stamp})
            .in_("id", ids)
            .eq("report_type", "positive")
            .execute()
        )
        return res.data or []

    def delete_expired_google_reviews(self, cutoff_days: int = 30) -> list[str]:
        """Delete source='google' review snippets older than cutoff_days.

        Google's Places API policy exempts only the place ID from its caching
        restrictions -- reviews must be requested live, not stored indefinitely
        (see CLAUDE.md Decisions Log). source='seed' rows are hand-curated, not
        cached from the API, and are never touched (the filter is hardcoded to
        'google', not "everything").

        Returns the distinct place_id values whose reviews were just deleted, so
        the caller (SearchAgent._refresh_expired_reviews) can re-fetch fresh
        snippets for them.
        """
        cutoff = (
            datetime.now(timezone.utc) - timedelta(days=cutoff_days)
        ).isoformat()
        res = (
            self._db.table("reviews")
            .delete()
            .eq("source", "google")
            .lt("created_at", cutoff)
            .execute()
        )
        return sorted({r["place_id"] for r in (res.data or []) if r.get("place_id")})

    # --- suggestions --------------------------------------------------
    def fetch_new_suggestions(self, limit: int = 50) -> list[dict]:
        """Return public-form suggestions awaiting promotion (status='new')."""
        res = (
            self._db.table("suggestions")
            .select("*")
            .eq("status", "new")
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def update_suggestion_status(
        self,
        suggestion_id: str,
        status: str,
        promoted_place_id: str | None = None,
    ) -> None:
        """Mark a suggestion as promoted / duplicate / rejected by the promoter."""
        patch: dict[str, Any] = {"status": status}
        if promoted_place_id is not None:
            patch["promoted_place_id"] = promoted_place_id
        self._db.table("suggestions").update(patch).eq("id", suggestion_id).execute()

    # --- outreach_messages ---------------------------------------------
    def insert_outreach_message(
        self,
        place_id: str,
        *,
        direction: str,
        channel: str,
        content: str,
    ) -> dict | None:
        """Record one message in the outreach send/reply thread for a place."""
        res = (
            self._db.table("outreach_messages")
            .insert(
                {
                    "place_id": place_id,
                    "direction": direction,
                    "channel": channel,
                    "content": content,
                }
            )
            .execute()
        )
        return res.data[0] if res.data else None

    def fetch_latest_received_message(self, place_id: str) -> dict | None:
        """Most recent business reply on file for a place (Outreach Etapa 2)."""
        res = (
            self._db.table("outreach_messages")
            .select("*")
            .eq("place_id", place_id)
            .eq("direction", "received")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    # --- place_reports --------------------------------------------------
    def fetch_place_report_by_id(self, report_id: str) -> dict | None:
        res = (
            self._db.table("place_reports")
            .select("*")
            .eq("id", report_id)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    def update_place_report_status(self, report_id: str, status: str) -> None:
        self._db.table("place_reports").update({"status": status}).eq("id", report_id).execute()

    def claim_place_report(self, report_id: str) -> bool:
        """Atomic claim (compare-and-swap on status) — the idempotency guard
        shared by the real-time webhook path and the monthly sweep. Returns
        True only if this call transitioned the row from 'new'/'dispatched'
        to 'processing'; False means another call already claimed or
        finished it, and the caller MUST NOT proceed (no LLM call, no writes
        to `places`).
        """
        res = (
            self._db.table("place_reports")
            .update({"status": "processing"})
            .eq("id", report_id)
            .in_("status", ["new", "dispatched"])
            .execute()
        )
        return bool(res.data)

    def fetch_stuck_negative_reports(self, limit: int = 50) -> list[dict]:
        """Negative reports still in 'new'/'dispatched' — candidates for the
        monthly sweep (ReviewHandler.sweep()). Whether the place is still
        'approved' is intentionally NOT filtered here: handle() re-checks it
        via ACTIONABLE_STATUSES, so filtering twice would just duplicate
        logic without changing the outcome.
        """
        res = (
            self._db.table("place_reports")
            .select("id, place_id")
            .eq("report_type", "negative")
            .in_("status", ["new", "dispatched"])
            .not_.is_("place_id", "null")
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def fetch_recent_negative_report_count(
        self, place_id: str, days: int = 30, reasons: tuple | None = None
    ) -> int:
        """Distinct negative reports about a place in the last ``days`` (audit plan step 7).

        "Distinct" = by ``reporter_token`` (one per browser or app install); a report without a
        token (the chatbot, older rows) counts on its own. A weak defense — the token lives in
        the browser — backed by the threshold and the admin's review. ``reasons`` keeps only
        reports with one of those reasons (``None`` in it = a report without one, ADR-014).
        """
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        res = (
            self._db.table("place_reports")
            .select("id, reporter_token, reason")
            .eq("place_id", place_id)
            .eq("report_type", "negative")
            .gte("created_at", cutoff)
            .execute()
        )
        rows = [r for r in (res.data or []) if reasons is None or r.get("reason") in reasons]
        return len({r.get("reporter_token") or f"id:{r.get('id')}" for r in rows})

    def set_community_warning(self, place_id: str, at: str | None) -> None:
        """Set (ISO timestamp) or clear (None) the public "reportado por la comunidad" warning."""
        self._db.table("places").update({"community_warning_at": at}).eq("id", place_id).execute()

    # --- admin review queue (scripts/review_queue.py, audit plan step 6) ---------
    ADMIN_PLACE_COLUMNS = (
        "id, name, city, country, address, category, safety_level, status, source, lat, lng, "
        "geocode_method, region, social_url, website, validation_confidence, validation_notes, flags, "
        "recommendation, community_warning_at, created_at, updated_at"
    )

    def fetch_places_for_admin(
        self,
        status: str | None = None,
        *,
        city: str | None = None,
        country: str | None = None,
        flag: str | None = None,
        exclude_flag: str | None = None,
        region: str | None = None,
        warned_since: str | None = None,
        safety_level: str | None = None,
        limit: int = 15,
        offset: int = 0,
    ) -> list[dict]:
        """Places for the admin to review, oldest first. ``flag`` matches a value inside the
        ``flags`` jsonb list and ``exclude_flag`` skips the places that carry one; ``region`` is the exact
        canonical department / province; ``warned_since`` keeps only places with a community warning set
        at or after that ISO timestamp; ``offset`` skips that many rows (paging a long queue)."""
        if exclude_flag and any(ch in exclude_flag for ch in ",()"):
            raise ValueError(f"exclude_flag cannot contain ',', '(' or ')': {exclude_flag!r}")
        q = self._db.table("places").select(self.ADMIN_PLACE_COLUMNS)
        if status:
            q = q.eq("status", status)
        if region:
            q = q.eq("region", region)
        if exclude_flag:
            # A bare `not.cs` also drops the rows whose flags are NULL (measured live 2026-11-05: 292 of 1500), so keep them explicitly.
            q = q.or_(f"flags.is.null,flags.not.cs.{json.dumps([exclude_flag], ensure_ascii=False)}")
        if city:
            q = q.ilike("city", f"%{city}%")
        if country:
            q = q.ilike("country", f"%{country}%")
        if flag:
            # `flags` is jsonb: a str goes through as `cs.["…"]`; a Python list would be sent as the Postgres
            # array literal `cs.{…}`, which a jsonb column rejects (22P02).
            q = q.contains("flags", json.dumps([flag], ensure_ascii=False))
        if warned_since:
            q = q.gte("community_warning_at", warned_since)
        if safety_level:
            q = q.eq("safety_level", safety_level)
        res = q.order("created_at").range(offset, offset + limit - 1).execute()
        return res.data or []

    def fetch_suggestions_by_status(self, status: str, limit: int = 50) -> list[dict]:
        res = (
            self._db.table("suggestions")
            .select("*")
            .eq("status", status)
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def fetch_suggestion_by_id(self, suggestion_id: str) -> dict | None:
        res = self._db.table("suggestions").select("*").eq("id", suggestion_id).limit(1).execute()
        return res.data[0] if res.data else None

    def fetch_suggestion_for_place(self, place_id: str) -> dict | None:
        """The community suggestion that was promoted into this place, if any (admin only:
        it can carry the owner_celiac declaration, which never goes to a public column)."""
        res = (
            self._db.table("suggestions")
            .select("*")
            .eq("promoted_place_id", place_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        return res.data[0] if res.data else None

    def fetch_recent_negative_reports(self, place_id: str, days: int = 30) -> list[dict]:
        """Negative report texts about a place (admin only — never public)."""
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        res = (
            self._db.table("place_reports")
            .select("id, reason, description, reporter_token, created_at")
            .eq("place_id", place_id)
            .eq("report_type", "negative")
            .gte("created_at", cutoff)
            .order("created_at")
            .execute()
        )
        return res.data or []

    # --- admin notifications (audit plan step 9) ------------------------------
    def fetch_agent_log_count(self, action: str, since: str) -> int:
        res = (
            self._db.table("agent_log")
            .select("id", count="exact")
            .eq("action", action)
            .gte("created_at", since)
            .limit(1)
            .execute()
        )
        return int(res.count or 0)

    def fetch_agent_log_since(self, since: str, limit: int = 2000) -> list[dict]:
        """agent_log rows since ``since`` (the digest counts chatbot rows but never prints them)."""
        res = (
            self._db.table("agent_log")
            .select("agent, action, status, result, place_id, created_at")
            .gte("created_at", since)
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def fetch_suggestions_since(self, since: str, limit: int = 200) -> list[dict]:
        res = (
            self._db.table("suggestions")
            .select("*")
            .gte("created_at", since)
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    def fetch_place_reports_since(self, since: str, limit: int = 200) -> list[dict]:
        res = (
            self._db.table("place_reports")
            .select("id, report_type, reason, description, author_name, place_name_text, created_at, "
                    "place_id, places(name, city, country, safety_level)")
            .gte("created_at", since)
            .order("created_at")
            .limit(limit)
            .execute()
        )
        return res.data or []

    # --- agent_log ----------------------------------------------------
    def insert_agent_log(
        self,
        agent: str,
        action: str,
        result: dict | None = None,
        status: str = "success",
        place_id: str | None = None,
    ) -> None:
        self._db.table("agent_log").insert(
            {
                "agent": agent,
                "action": action,
                "result": result,
                "status": status,
                "place_id": place_id,
            }
        ).execute()

    def delete_chatbot_logs(self, cutoff_days: int = 30, dry_run: bool = False) -> int:
        """Delete agent_log rows for agent='chatbot' older than cutoff_days.

        Marked chatbot turns can carry raw user/bot text (ADR-006 decision 10),
        so this is the only mechanism that removes it -- the filter is
        hardcoded to 'chatbot' and must never widen to "everything in
        agent_log", a table shared by every other agent. See
        scripts/purge_chat_logs.py and .github/workflows/chat-log-purge.yml.

        Returns the number of rows deleted (``dry_run``: the number that would be).
        """
        cutoff = (
            datetime.now(timezone.utc) - timedelta(days=cutoff_days)
        ).isoformat()
        if dry_run:
            res = (
                self._db.table("agent_log")
                .select("id", count="exact", head=True)
                .eq("agent", "chatbot")
                .lt("created_at", cutoff)
                .execute()
            )
            return res.count or 0
        res = (
            self._db.table("agent_log")
            .delete()
            .eq("agent", "chatbot")
            .lt("created_at", cutoff)
            .execute()
        )
        return len(res.data or [])

    def delete_old_chat_usage(self, cutoff_days: int = 7, dry_run: bool = False) -> int:
        """Delete chat rate-limit counters (session token / IP hash buckets) older than cutoff_days.

        The counters only matter for the current day; keeping them longer would keep a pseudonymous
        trail of who chatted when. Run weekly by scripts/purge_chat_logs.py.
        """
        cutoff = (datetime.now(timezone.utc) - timedelta(days=cutoff_days)).date().isoformat()
        if dry_run:
            res = self._db.table("chat_usage").select("bucket_key", count="exact", head=True).lt("day", cutoff).execute()
            return res.count or 0
        res = self._db.table("chat_usage").delete().lt("day", cutoff).execute()
        return len(res.data or [])

    # Privacy phase 2 (2026-09-30): the tables purge_rows may touch and the filters it accepts. places,
    # place_votes and reviews are deliberately absent (business data / never purged here / own method).
    _PURGEABLE = {"agent_log", "suggestions", "place_reports", "place_evidence"}
    _PURGE_FILTERS = {"eq", "neq", "is_"}

    def purge_rows(self, table: str, older_than_days: int, filters=(), dry_run: bool = False) -> int:
        """Delete rows of ``table`` whose created_at is older than ``older_than_days``, with extra filters
        given as (method, column, value) -- e.g. ("is_", "published_at", "null"). ``dry_run`` only counts.
        Returns the number of rows deleted (or that would be)."""
        if table not in self._PURGEABLE:
            raise ValueError(f"purge_rows: {table} is not purgeable")
        for method, _column, _value in filters:
            if method not in self._PURGE_FILTERS:
                raise ValueError(f"purge_rows: filter {method} not allowed")
        cutoff = (datetime.now(timezone.utc) - timedelta(days=older_than_days)).isoformat()
        query = (
            self._db.table(table).select("id", count="exact", head=True)
            if dry_run else self._db.table(table).delete()
        ).lt("created_at", cutoff)
        for method, column, value in filters:
            query = getattr(query, method)(column, value)
        res = query.execute()
        return (res.count or 0) if dry_run else len(res.data or [])

    # --- partner program (ADR-011) --------------------------------------------
    # partner_applications exists only in staging until phase 3, and the digest and the purge run against
    # production: there PostgREST answers PGRST205 ("Could not find the table", checked live 2026-10-18).
    # A missing table returns None (skip the partner part); any other error still raises.
    PARTNER_DIGEST_COLUMNS = "ref_code, business_name, publication_status, payment_status, paid_through, created_at"

    def fetch_partner_applications_for_digest(self, limit: int = 500) -> list[dict] | None:
        """The partner requests for the admin digest: codes, names and states only, never the contact columns."""
        try:
            res = (
                self._db.table("partner_applications")
                .select(self.PARTNER_DIGEST_COLUMNS)
                .order("created_at")
                .limit(limit)
                .execute()
            )
        except APIError as error:
            if missing_table(error):
                return None
            raise
        return res.data or []

    def purge_partner_applications(self, requested_before: str, paid_through_before: str,
                                   dry_run: bool = False) -> dict | None:
        """Delete the partner requests past their retention window (privacy v1.2 draft, section 6).

        - never charged (no first payment): created before ``requested_before``;
        - charged and ``ended``: ``paid_through`` before ``paid_through_before`` (the caller derives it from the
          last charge). A partner that is not ended is never purged here, whatever its dates.
        Returns {"unpaid": n, "ended": n}, or None when the table does not exist. ``dry_run`` only counts.
        """
        # Probe with a GET first: a dry run counts with HEAD, whose empty body loses the PGRST205 code (the client
        # then raises a bare 404, seen live against production 2026-10-18).
        try:
            self._db.table("partner_applications").select("id").limit(1).execute()
        except APIError as error:
            if missing_table(error):
                return None
            raise

        def query():
            table = self._db.table("partner_applications")
            return table.select("id", count="exact", head=True) if dry_run else table.delete()

        unpaid = query().is_("mp_first_payment_id", "null").lt("created_at", requested_before).execute()
        ended = (
            query().not_.is_("mp_first_payment_id", "null").eq("publication_status", "ended")
            .lt("paid_through", paid_through_before).execute()
        )
        if dry_run:
            return {"unpaid": unpaid.count or 0, "ended": ended.count or 0}
        return {"unpaid": len(unpaid.data or []), "ended": len(ended.data or [])}

    def expire_outreach_contacts(self, older_than_days: int = 730, dry_run: bool = False) -> dict:
        """Two years after the last contact, forget a business's contact email and its outreach thread.

        The last contact of a place is its newest outreach message; a place never contacted counts from
        the day its email was scraped (contact_email_checked_at). contact_email becomes NULL (the check
        date stays, so the scraper does not collect it again at once) and every message of a thread whose
        newest message is older than the window is deleted. ``dry_run`` only counts.
        """
        cutoff = datetime.now(timezone.utc) - timedelta(days=older_than_days)

        def parse(value):
            return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None

        messages = self._db.table("outreach_messages").select("place_id, created_at").execute().data or []
        last: dict[str, datetime] = {}
        count_by_place: dict[str, int] = {}
        for m in messages:
            at = parse(m.get("created_at"))
            pid = m.get("place_id")
            if not pid or at is None:
                continue
            count_by_place[pid] = count_by_place.get(pid, 0) + 1
            if pid not in last or at > last[pid]:
                last[pid] = at
        stale_threads = sorted(pid for pid, at in last.items() if at < cutoff)

        places = (
            self._db.table("places").select("id, contact_email_checked_at")
            .not_.is_("contact_email", "null").execute().data or []
        )
        stale_emails = []
        for p in places:
            refs = [d for d in (last.get(p["id"]), parse(p.get("contact_email_checked_at"))) if d is not None]
            if refs and max(refs) < cutoff:
                stale_emails.append(p["id"])
        stale_emails.sort()

        out = {"contact_emails": len(stale_emails), "messages": sum(count_by_place[pid] for pid in stale_threads)}
        if dry_run:
            return out
        if stale_emails:
            self._db.table("places").update({"contact_email": None}).in_("id", stale_emails).execute()
        if stale_threads:
            self._db.table("outreach_messages").delete().in_("place_id", stale_threads).execute()
        return out

    def find_expired_google_review_places(self, cutoff_days: int = 30) -> list[str]:
        """Read-only twin of delete_expired_google_reviews for the purge's dry run."""
        cutoff = (datetime.now(timezone.utc) - timedelta(days=cutoff_days)).isoformat()
        res = self._db.table("reviews").select("place_id").eq("source", "google").lt("created_at", cutoff).execute()
        return sorted({r["place_id"] for r in (res.data or []) if r.get("place_id")})

    def fetch_purged_review_place_ids(self) -> list[str]:
        """Places whose Google review snippets the weekly purge deleted since the last Search run.

        scripts/purge_chat_logs.py logs them as agent='search', action='google_reviews_purged';
        SearchAgent re-fetches them in its monthly run, so the purge never stops the refresh.
        """
        last = (
            self._db.table("agent_log")
            .select("created_at")
            .eq("agent", "search")
            .eq("action", "search_run_complete")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        query = (
            self._db.table("agent_log")
            .select("result")
            .eq("agent", "search")
            .eq("action", "google_reviews_purged")
        )
        if last.data:
            query = query.gt("created_at", last.data[0]["created_at"])
        rows = query.execute().data or []
        ids = {pid for r in rows for pid in ((r.get("result") or {}).get("place_ids") or []) if pid}
        return sorted(ids)
