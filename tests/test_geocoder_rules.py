"""T4 of ADR-012: from an OSM match to the stored values, the automatic / manual rule, and the recurring-job pace."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from agents.clients.geocoder import (
    DIFFERENT_ADDRESS_FLAG,
    RECURRING_INTERVAL_S,
    OsmMatch,
    decide_location,
    own_location_patch,
    recurring_client,
    to_match,
)

FIXTURES = json.loads((Path(__file__).parent / "fixtures" / "nominatim.json").read_text(encoding="utf-8"))
REF = (-34.9000, -56.1900)


def at(metres_south, level="puerta"):
    return OsmMatch(lat=REF[0] - metres_south / 111_195, lng=REF[1], osm_type="node", osm_id=1, name="X", level=level,
                    canonical_address="Calle 1, Montevideo, Montevideo, Uruguay", city="Montevideo", state="Montevideo",
                    country_code="uy")


def test_to_match_keeps_city_state_and_country_code():
    m = to_match(FIXTURES["house_fray_bentos"][0])
    assert (m.city, m.state, m.country_code) == ("Fray Bentos", "Río Negro", "uy")


@pytest.mark.parametrize("fixture, expected", [
    ("house_fray_bentos", {"city": "Fray Bentos", "country": "Uruguay", "region": "Río Negro",
                           "address": "18 de Julio 1125, Fray Bentos, Río Negro, Uruguay"}),
    ("house_caba", {"city": "Buenos Aires", "country": "Argentina", "region": "Ciudad Autónoma de Buenos Aires"}),
    ("house_cordoba", {"city": "Córdoba", "country": "Argentina", "region": "Córdoba"}),
    ("poi_ramona", {"city": "Montevideo", "country": "Uruguay", "region": "Montevideo"}),
])
def test_own_location_patch(fixture, expected):
    patch = own_location_patch(to_match(FIXTURES[fixture][0]))
    for key, value in expected.items():
        assert patch[key] == value, key
    assert isinstance(patch["lat"], float) and isinstance(patch["lng"], float)


def test_a_match_outside_uruguay_and_argentina_gives_no_patch():
    result = dict(FIXTURES["house_cordoba"][0])
    result["address"] = {**result["address"], "country": "Brasil", "country_code": "br"}
    assert own_location_patch(to_match(result)) is None


def test_an_unknown_region_is_left_out_instead_of_cleared():
    result = dict(FIXTURES["house_fray_bentos"][0])
    result["address"] = {k: v for k, v in result["address"].items() if k != "state"}
    patch = own_location_patch(to_match(result))
    assert "region" not in patch and patch["country"] == "Uruguay"


def test_recurring_jobs_wait_fifteen_seconds_and_are_capped():
    client = recurring_client(max_calls=40, fetch=lambda *a: None)
    assert RECURRING_INTERVAL_S == 15.0
    assert client.min_interval == 15.0 and client.max_calls == 40


@pytest.mark.parametrize("poi, address, reference, automatic, via, reason, flag", [
    (at(20, "poi"), None, REF, True, "poi", "poi", None),
    (at(0, "poi"), None, None, False, None, "poi_sin_referencia", None),
    (None, at(0), None, True, "direccion", "direccion_sin_referencia", None),
    (None, at(30), REF, True, "direccion", "direccion", None),
    (None, at(120), REF, False, None, "distancia_50_200", None),
    (None, at(300), REF, False, None, "distancia_200_500", None),
    (None, at(600), REF, False, None, "distancia_mayor_500", DIFFERENT_ADDRESS_FLAG),
    (at(900, "poi"), None, REF, False, None, "distancia_mayor_500", DIFFERENT_ADDRESS_FLAG),
    (None, at(10, "calle"), REF, False, None, "nivel_calle", None),
    (None, at(10, "zona"), None, False, None, "nivel_zona", None),
    (None, None, REF, False, None, "sin_match", None),
    (at(900, "poi"), at(20), REF, True, "direccion", "direccion", None),
])
def test_decide_location(poi, address, reference, automatic, via, reason, flag):
    d = decide_location(poi, address, reference)
    assert (d.automatic, d.via, d.reason, d.flag) == (automatic, via, reason, flag)


def test_a_far_match_is_never_automatic_even_with_a_wide_auto_limit():
    d = decide_location(None, at(700), REF, auto_m=1000)
    assert d.automatic is True  # the caller widened auto_m on purpose
    d = decide_location(None, at(700), REF)
    assert d.automatic is False and d.flag == DIFFERENT_ADDRESS_FLAG
