"""The read-only Nominatim geocoder (ADR-012): usage policy, POI choice, match level, canonical address. No network."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from agents.clients.geocoder import (
    USER_AGENT,
    CallBudgetExhausted,
    NominatimClient,
    NominatimError,
    NominatimUnavailable,
    canonical_address,
    haversine_m,
    match_level,
)
from agents.clients.google_places import GooglePlacesClient

FIXTURES = json.loads((Path(__file__).parent / "fixtures" / "nominatim.json").read_text(encoding="utf-8"))


class FakeResponse:
    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload if payload is not None else []

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload


class FakeFetch:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests = []

    def __call__(self, url, params, headers, timeout):
        self.requests.append({"url": url, "params": params, "headers": headers, "timeout": timeout})
        return self.responses.pop(0) if self.responses else FakeResponse(200, [])


class FakeClock:
    def __init__(self):
        self.now = 100.0
        self.slept = []

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


def make_client(*responses, **kwargs):
    fetch = FakeFetch(*responses)
    clock = FakeClock()
    client = NominatimClient(fetch=fetch, clock=clock.clock, sleep=clock.sleep, **kwargs)
    return client, fetch, clock


def test_request_identifies_the_app_and_stays_in_uruguay_and_argentina():
    client, fetch, _ = make_client(FakeResponse(200, FIXTURES["poi_ramona"]))
    client.find_osm_place("Café Ramona", "Montevideo", "Montevideo", "Uruguay")
    req = fetch.requests[0]
    assert req["headers"]["User-Agent"] == USER_AGENT
    assert "@" not in USER_AGENT
    assert req["params"]["countrycodes"] == "uy,ar"
    assert req["params"]["format"] == "jsonv2"
    assert req["params"]["addressdetails"] == 1
    assert req["params"]["q"] == "Café Ramona, Montevideo, Uruguay"  # region equal to the city is not repeated
    assert "viewbox" not in req["params"] and "bounded" not in req["params"]


def test_the_variant_with_google_point_is_a_bounded_box_around_it():
    client, fetch, _ = make_client(FakeResponse(200, FIXTURES["poi_ramona"]))
    client.find_osm_place("Café Ramona", "Montevideo", None, "Uruguay", near=(-34.9, -56.19), radius_deg=0.01)
    params = fetch.requests[0]["params"]
    assert params["bounded"] == 1
    left, top, right, bottom = (float(x) for x in params["viewbox"].split(","))
    assert left == pytest.approx(-56.20) and right == pytest.approx(-56.18)
    assert top == pytest.approx(-34.89) and bottom == pytest.approx(-34.91)


def test_requests_are_at_least_the_interval_apart():
    client, fetch, clock = make_client(FakeResponse(200, []), FakeResponse(200, []), min_interval=1.1)
    client.geocode_address("18 de Julio 1125", "Fray Bentos", "Uruguay")
    client.geocode_address("18 de Julio 1400", "Fray Bentos", "Uruguay")
    assert client.calls == 2
    assert clock.slept == [pytest.approx(1.1)]


def test_an_interval_below_one_second_is_refused():
    with pytest.raises(ValueError):
        NominatimClient(fetch=FakeFetch(), min_interval=0.5)


def test_a_repeated_query_comes_from_the_cache(tmp_path):
    cache = tmp_path / "cache.json"
    client, fetch, _ = make_client(FakeResponse(200, FIXTURES["house_fray_bentos"]), cache_path=cache)
    first = client.geocode_address("18 de Julio 1125", "Fray Bentos", "Uruguay")
    second = client.geocode_address("18 de Julio 1125", "Fray Bentos", "Uruguay")
    assert first == second and client.calls == 1 and len(fetch.requests) == 1
    client.save_cache()

    again, fetch2, _ = make_client(cache_path=cache)
    assert again.geocode_address("18 de Julio 1125", "Fray Bentos", "Uruguay") == first
    assert again.calls == 0 and fetch2.requests == []


def test_the_hard_cap_stops_before_sending():
    client, fetch, _ = make_client(FakeResponse(200, []), max_calls=1)
    client.geocode_address("18 de Julio 1125", "Fray Bentos", "Uruguay")
    with pytest.raises(CallBudgetExhausted):
        client.geocode_address("18 de Julio 1400", "Fray Bentos", "Uruguay")
    assert len(fetch.requests) == 1


@pytest.mark.parametrize("status", [429, 503])
def test_429_and_503_stop_the_caller(status):
    client, _, _ = make_client(FakeResponse(status))
    with pytest.raises(NominatimUnavailable):
        client.geocode_address("18 de Julio 1125", "Fray Bentos", "Uruguay")


def test_other_failures_are_a_plain_error():
    client, _, _ = make_client(FakeResponse(500), FakeResponse(200, ValueError("bad json")))
    with pytest.raises(NominatimError) as first:
        client.geocode_address("a 1", "Salto", "Uruguay")
    assert not isinstance(first.value, NominatimUnavailable)
    with pytest.raises(NominatimError):
        client.geocode_address("b 2", "Salto", "Uruguay")


def test_a_poi_with_the_same_name_is_chosen():
    client, _, _ = make_client(FakeResponse(200, FIXTURES["poi_ramona"]))
    match = client.find_osm_place("Café Ramona", "Montevideo", None, "Uruguay")
    assert match is not None and match.level == "poi" and match.name == "Ramona"
    assert match.osm_url == "https://www.openstreetmap.org/node/5551"
    assert (match.lat, match.lng) == (-34.9058, -56.1913)


def test_a_poi_of_another_name_or_a_street_is_not_the_business():
    client, _, _ = make_client(FakeResponse(200, FIXTURES["poi_other_name_then_road"]))
    assert client.find_osm_place("Café Ramona", "Montevideo", None, "Uruguay") is None


def test_a_nameless_poi_never_matches():
    client, _, _ = make_client(FakeResponse(200, FIXTURES["poi_nameless"]))
    assert client.find_osm_place("Panadería Sin Gluten", "Montevideo", None, "Uruguay") is None


def test_the_address_lookup_is_structured_on_the_street_segment():
    client, fetch, _ = make_client(FakeResponse(200, FIXTURES["house_fray_bentos"]))
    match = client.geocode_address("18 de Julio 1125, 65000 Fray Bentos, Departamento de Río Negro, Uruguay",
                                   "Fray Bentos", "Uruguay")
    params = fetch.requests[0]["params"]
    assert params["street"] == "18 de Julio 1125" and params["city"] == "Fray Bentos" and params["country"] == "Uruguay"
    assert "q" not in params
    assert match.level == "puerta"
    assert client.geocode_address("", "Fray Bentos", "Uruguay") is None


@pytest.mark.parametrize("fixture, level", [
    ("poi_ramona", "poi"), ("house_fray_bentos", "puerta"), ("road_only", "calle"), ("city_only", "zona"),
])
def test_match_level(fixture, level):
    assert match_level(FIXTURES[fixture][0]) == level


@pytest.mark.parametrize("fixture, country, region", [
    ("poi_ramona", "Uruguay", "Montevideo"),
    ("house_fray_bentos", "Uruguay", "Río Negro"),
    ("house_caba", "Argentina", "Ciudad Autónoma de Buenos Aires"),
    ("house_cordoba", "Argentina", "Córdoba"),
])
def test_the_canonical_address_reads_with_the_only_region_parser(fixture, country, region):
    text = canonical_address(FIXTURES[fixture][0])
    assert GooglePlacesClient.region_from_address(text, country) == region
    assert not any(ch.isdigit() for ch in text.split(",")[-2])  # no postcode where the region line goes


def test_canonical_address_shape():
    assert canonical_address(FIXTURES["house_fray_bentos"][0]) == "18 de Julio 1125, Fray Bentos, Río Negro, Uruguay"


def test_haversine():
    assert haversine_m((-34.9, -56.19), (-34.9, -56.19)) == 0
    # 0.001° of latitude is ~111 m
    assert haversine_m((-34.900, -56.19), (-34.901, -56.19)) == pytest.approx(111.2, abs=0.5)
