"""Read-only geocoder over Nominatim / OpenStreetMap (ADR-012: own data, Google only as a lead).

OSM data is ODbL and, in Uruguay, includes the AGESIC cadastre's address points (``ref:AGESIC``): a location taken from here
can be stored and shown on any map with the OSM attribution, unlike a Google coordinate. This module only READS: it never
writes to the database. Phase 1 (``scripts/measure_own_data.py``) uses it to measure; later tasks of
``docs/plans/PLAN-datos-propios.md`` build on it.

Nominatim's public usage policy (https://operations.osmfoundation.org/policies/nominatim/): at most one request per second,
a single thread, an identifying User-Agent, results cached and no repeated identical queries. ``NominatimClient`` enforces
all of that and also carries a hard cap on requests (``max_calls``). A 429 / 503 stops the caller instead of retrying.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from agents.clients.google_places import names_match

SEARCH_URL = "https://nominatim.openstreetmap.org/search"
# Generic on purpose: it identifies the application, never a person (no email, no name).
USER_AGENT = "CeliacMap-geocoder/1.0 (+https://celiacmap.org)"
MIN_INTERVAL_S = 1.1  # the policy's ceiling is 1 request/s; a margin keeps us under it
# Scripts that run at regular intervals (the monthly pipeline) are limited to 4 requests per minute by the same policy
# (docs/legal/licencias-geocodificacion.md §2).
RECURRING_INTERVAL_S = 15.0
TIMEOUT_S = 20
COUNTRY_CODES = "uy,ar"

# OSM categories that name a business (a POI), as opposed to an address, a street or an area.
POI_CATEGORIES = {"amenity", "shop", "craft", "tourism", "leisure", "office"}
STREET_TYPES = {"road", "highway", "street"}
CITY_KEYS = ("city", "town", "village", "municipality", "hamlet", "suburb")


class NominatimError(RuntimeError):
    """A request failed (network, unexpected status, bad JSON). The caller may go on with the next place."""


class NominatimUnavailable(NominatimError):
    """429 / 503: the service asks us to stop. The caller must stop, never retry in a loop."""


class CallBudgetExhausted(RuntimeError):
    """The hard cap (``max_calls``) was reached: no further request is sent."""


@dataclass(frozen=True)
class OsmMatch:
    lat: float
    lng: float
    osm_type: str | None
    osm_id: int | None
    name: str | None
    level: str  # "poi" | "puerta" | "calle" | "zona"
    canonical_address: str | None
    city: str | None = None
    state: str | None = None
    country_code: str | None = None

    @property
    def key(self) -> str:
        return f"{self.osm_type}/{self.osm_id}"

    @property
    def osm_url(self) -> str | None:
        if not self.osm_type or self.osm_id is None:
            return None
        return f"https://www.openstreetmap.org/{self.osm_type}/{self.osm_id}"


def haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Straight-line distance in metres between two (lat, lng) points."""
    lat1, lng1 = map(math.radians, a)
    lat2, lng2 = map(math.radians, b)
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def match_level(result: dict[str, Any]) -> str:
    """How precise a Nominatim result is: a business, a house number, a street or only an area."""
    if result.get("category") in POI_CATEGORIES:
        return "poi"
    address = result.get("address") or {}
    if address.get("house_number"):
        return "puerta"
    if result.get("category") == "highway" or result.get("addresstype") in STREET_TYPES:
        return "calle"
    return "zona"


def canonical_address(result: dict[str, Any]) -> str | None:
    """«Calle N, Ciudad, Departamento / Provincia, País» from the result's own components.

    The shape Google's formatted_address has, so ``GooglePlacesClient.region_from_address`` stays the only region parser
    (CLAUDE.md, «places.region comes from the address»). No postcode: it would sit where the parser expects the region.
    """
    address = result.get("address") or {}
    road = address.get("road") or address.get("pedestrian") or address.get("footway")
    street = " ".join(part for part in (road, address.get("house_number")) if part) or None
    city = next((address[k] for k in CITY_KEYS if address.get(k)), None)
    parts = [street, city, address.get("state"), address.get("country")]
    return ", ".join(p for p in parts if p) or None


def to_match(result: dict[str, Any]) -> OsmMatch | None:
    try:
        lat, lng = float(result["lat"]), float(result["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    osm_id = result.get("osm_id")
    address = result.get("address") or {}
    return OsmMatch(
        lat=lat,
        lng=lng,
        osm_type=result.get("osm_type"),
        osm_id=int(osm_id) if isinstance(osm_id, (int, str)) and str(osm_id).isdigit() else None,
        name=(result.get("name") or "").strip() or None,
        level=match_level(result),
        canonical_address=canonical_address(result),
        city=next((address[k] for k in CITY_KEYS if address.get(k)), None),
        state=address.get("state"),
        country_code=(address.get("country_code") or "").lower() or None,
    )


def _default_fetch(url: str, params: dict, headers: dict, timeout: float):
    import requests

    return requests.get(url, params=params, headers=headers, timeout=timeout)


class NominatimClient:
    """Rate-limited, cached, capped reader of Nominatim's /search endpoint.

    ``fetch(url, params, headers, timeout)`` returns an object with ``status_code`` and ``json()`` (``requests.get`` by
    default); tests pass a fake. ``calls`` counts the requests actually sent; a cached query costs none.
    """

    def __init__(
        self,
        *,
        fetch: Callable[..., Any] | None = None,
        clock: Callable[[], float] | None = None,
        sleep: Callable[[float], None] | None = None,
        min_interval: float = MIN_INTERVAL_S,
        max_calls: int | None = None,
        cache_path: str | Path | None = None,
    ):
        import time

        if min_interval < 1.0:
            raise ValueError("Nominatim's usage policy allows at most one request per second")
        self._fetch = fetch or _default_fetch
        self._clock = clock or time.monotonic
        self._sleep = sleep or time.sleep
        self.min_interval = min_interval
        self.max_calls = max_calls
        self.calls = 0
        self._last: float | None = None
        self._cache_path = Path(cache_path) if cache_path else None
        self._cache: dict[str, list] = {}
        if self._cache_path and self._cache_path.exists():
            self._cache = json.loads(self._cache_path.read_text(encoding="utf-8"))

    def save_cache(self) -> None:
        if self._cache_path:
            self._cache_path.parent.mkdir(parents=True, exist_ok=True)
            self._cache_path.write_text(json.dumps(self._cache, ensure_ascii=False), encoding="utf-8")

    def search(self, params: dict[str, Any]) -> list[dict]:
        full = {
            **params,
            "format": "jsonv2",
            "addressdetails": 1,
            "countrycodes": COUNTRY_CODES,
            "accept-language": "es",
        }
        key = json.dumps(full, sort_keys=True, ensure_ascii=False)
        if key in self._cache:
            return self._cache[key]
        if self.max_calls is not None and self.calls >= self.max_calls:
            raise CallBudgetExhausted(f"max_calls={self.max_calls} reached")

        if self._last is not None:
            wait = self.min_interval - (self._clock() - self._last)
            if wait > 0:
                self._sleep(wait)
        self.calls += 1
        try:
            response = self._fetch(SEARCH_URL, full, {"User-Agent": USER_AGENT}, TIMEOUT_S)
        except Exception as exc:  # noqa: BLE001 - any transport failure is one failed request
            raise NominatimError(f"request failed: {exc}") from exc
        finally:
            self._last = self._clock()

        status = getattr(response, "status_code", None)
        if status in (429, 503):
            raise NominatimUnavailable(f"Nominatim answered {status}: stop and retry another day")
        if status != 200:
            raise NominatimError(f"Nominatim answered {status}")
        try:
            results = response.json()
        except ValueError as exc:
            raise NominatimError("Nominatim answered invalid JSON") from exc
        if not isinstance(results, list):
            raise NominatimError("Nominatim answered an unexpected shape")
        self._cache[key] = results
        return results

    def find_osm_place(
        self,
        name: str,
        city: str | None,
        region: str | None,
        country: str | None,
        *,
        near: tuple[float, float] | None = None,
        radius_deg: float = 0.01,
    ) -> OsmMatch | None:
        """The OSM business (POI) with this name in this city / region, or None.

        Without ``near`` the query uses only our own text (name + city / region). With ``near`` it is bounded to a box of
        ± ``radius_deg`` around that point: the variant that uses Google's coordinate (ADR-012 plan, residual risk).
        A result counts only when it is a POI and its own name passes ``names_match``; a nameless result never does.
        """
        if not (name or "").strip():
            return None
        parts = [name.strip(), city, region if region and region != city else None, country]
        params: dict[str, Any] = {"q": ", ".join(p for p in parts if p), "limit": 5}
        if near is not None:
            lat, lng = near
            params["viewbox"] = f"{lng - radius_deg},{lat + radius_deg},{lng + radius_deg},{lat - radius_deg}"
            params["bounded"] = 1
        for result in self.search(params):
            if result.get("category") not in POI_CATEGORIES:
                continue
            found = (result.get("name") or "").strip()
            if found and names_match(name, found):
                return to_match(result)
        return None

    def geocode_address(self, address: str | None, city: str | None, country: str | None) -> OsmMatch | None:
        """Structured lookup of the street address (its first comma segment) in this city and country."""
        street = (address or "").split(",")[0].strip()
        if not street:
            return None
        params: dict[str, Any] = {"street": street, "limit": 1}
        if city:
            params["city"] = city
        if country:
            params["country"] = country
        results = self.search(params)
        return to_match(results[0]) if results else None


def recurring_client(*, max_calls: int, **kwargs: Any) -> NominatimClient:
    """A client for a job that runs at regular intervals: 15 s between requests and a hard cap (Nominatim policy)."""
    return NominatimClient(min_interval=RECURRING_INTERVAL_S, max_calls=max_calls, **kwargs)


# --- from a match to the values a place stores --------------------------------------------------------------------------

_COUNTRIES = {"uy": "Uruguay", "ar": "Argentina"}
_CABA_STATES = {"ciudad autonoma de buenos aires", "ciudad autónoma de buenos aires"}


def own_location_patch(match: OsmMatch) -> dict[str, Any] | None:
    """The location fields of a place, from one OSM match: lat, lng, address and the city / country / region it names.

    None outside Uruguay / Argentina. The region comes from ``GooglePlacesClient.region_from_address`` over the canonical
    address (the only region parser, CLAUDE.md); a key whose value is unknown is left out, so a patch never clears a
    stored value with None. C.A.B.A. is filed as city «Buenos Aires» (CLAUDE.md).
    """
    from agents.clients.google_places import GooglePlacesClient

    country = _COUNTRIES.get(match.country_code or "")
    if country is None or not match.canonical_address:
        return None
    patch: dict[str, Any] = {"lat": match.lat, "lng": match.lng, "address": match.canonical_address, "country": country}
    city = match.city
    if (match.state or "").strip().lower() in _CABA_STATES:
        city = "Buenos Aires"
    if city:
        patch["city"] = city
    region = GooglePlacesClient.region_from_address(match.canonical_address, country)
    if region:
        patch["region"] = region
    return patch


# --- the automatic / manual rule (decided 2026-11-29, docs/plans/PLAN-datos-propios.md §3.2 and §5) ----------------------

AUTO_M = 50.0
REVIEW_M = 200.0
FAR_M = 500.0
DIFFERENT_ADDRESS_FLAG = "posible dirección distinta"


@dataclass(frozen=True)
class LocationDecision:
    automatic: bool
    via: str | None  # "poi" | "direccion" | None
    reason: str
    flag: str | None  # DIFFERENT_ADDRESS_FLAG when a match lies more than FAR_M away
    match: OsmMatch | None


def decide_location(
    poi: OsmMatch | None,
    address: OsmMatch | None,
    reference: tuple[float, float] | None,
    *,
    auto_m: float = AUTO_M,
    review_m: float = REVIEW_M,
    far_m: float = FAR_M,
) -> LocationDecision:
    """Whether an OSM location can be taken automatically or goes to manual review.

    ``reference`` is the point the match is compared with: the geocoded own-source address when the lead resolver checks a
    POI, or the stored point during the one-off backfill. Rules:
    - a POI is automatic only within ``auto_m`` of the reference; without a reference it is never automatic (a name match
      alone picked far homonyms in phase 1);
    - an address at house-number level is automatic within ``auto_m`` of the reference, or when there is no reference;
    - anything beyond ``far_m`` is manual and carries the «posible dirección distinta» flag, never automatic;
    - street / area level only, or a distance between ``auto_m`` and the far limit, is manual.
    """
    def dist(m: OsmMatch | None) -> float | None:
        return None if m is None or reference is None else haversine_m(reference, (m.lat, m.lng))

    d_poi, d_addr = dist(poi), dist(address)
    far = any(d is not None and d > far_m for d in (d_poi, d_addr))
    flag = DIFFERENT_ADDRESS_FLAG if far else None

    if poi is not None and d_poi is not None and d_poi <= auto_m:
        return LocationDecision(True, "poi", "poi", None, poi)
    if address is not None and address.level in ("puerta", "poi"):
        if reference is None:
            return LocationDecision(True, "direccion", "direccion_sin_referencia", None, address)
        if d_addr is not None and d_addr <= auto_m:
            return LocationDecision(True, "direccion", "direccion", None, address)

    candidates = [(d, m) for d, m in ((d_poi, poi), (d_addr, address)) if m is not None]
    if not candidates:
        return LocationDecision(False, None, "sin_match", None, None)
    known = [(d, m) for d, m in candidates if d is not None]
    distance, best = min(known, key=lambda item: item[0]) if known else (None, candidates[0][1])
    if best.level == "calle":
        reason = "nivel_calle"
    elif best.level == "zona":
        reason = "nivel_zona"
    elif distance is None:
        reason = "poi_sin_referencia"
    elif distance <= review_m:
        reason = f"distancia_{auto_m:g}_{review_m:g}"
    elif distance <= far_m:
        reason = f"distancia_{review_m:g}_{far_m:g}"
    else:
        reason = f"distancia_mayor_{far_m:g}"
    return LocationDecision(False, None, reason, flag, best)
