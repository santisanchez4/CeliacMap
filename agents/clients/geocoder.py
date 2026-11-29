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
    return OsmMatch(
        lat=lat,
        lng=lng,
        osm_type=result.get("osm_type"),
        osm_id=int(osm_id) if isinstance(osm_id, (int, str)) and str(osm_id).isdigit() else None,
        name=(result.get("name") or "").strip() or None,
        level=match_level(result),
        canonical_address=canonical_address(result),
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
