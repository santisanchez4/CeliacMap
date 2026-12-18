"""Unit tests for the Suggestion promoter (offline, all external calls mocked)."""

from __future__ import annotations

from unittest.mock import MagicMock

from agents.clients.google_places import ResolvedLocation
from agents.suggestion_agent import (
    DEFAULT_CATEGORY,
    DEFAULT_SAFETY_LEVEL,
    SuggestionAgent,
    promote_suggestion,
)


def make_match(
    place_id="ext-1",
    name="Cafe X",
    lat=-34.9,
    lng=-56.2,
    city="Montevideo",
    country="Uruguay",
    formatted_address="Av. Siempre Viva 123",
    geocode_method="find_place",
):
    """A ResolvedLocation as GooglePlacesClient.resolve_location would return."""
    return ResolvedLocation(
        place_id=place_id,
        lat=lat,
        lng=lng,
        formatted_address=formatted_address,
        name=name,
        city=city,
        country=country,
        geocode_method=geocode_method,
        business_status="OPERATIONAL" if geocode_method == "find_place" else None,
    )


def make_db(exists=False, inserted_id="row-1"):
    db = MagicMock()
    db.place_exists_by_external_id.return_value = exists
    db.insert_place_candidate.return_value = (
        {"id": inserted_id} if inserted_id else None
    )
    return db


_DEFAULT = object()


def make_places(match=_DEFAULT):
    places = MagicMock()
    places.resolve_location.return_value = make_match() if match is _DEFAULT else match
    return places


# --- promote_suggestion ---------------------------------------------------


def test_promote_inserts_user_candidate():
    db, places = make_db(), make_places()
    result = promote_suggestion(
        db, places,
        name="Cafe X", city="Montevideo", country="Uruguay",
        evidence_url="https://instagram.com/cafex", notes="menú sin TACC",
    )
    assert result["outcome"] == "promoted"
    assert result["place_id"] == "row-1"
    assert result["external_id"] == "ext-1"

    candidate = db.insert_place_candidate.call_args.args[0]
    assert candidate["source"] == "user"
    assert candidate["external_id"] == "ext-1"
    assert candidate["lat"] == -34.9 and candidate["lng"] == -56.2
    assert candidate["safety_level"] == DEFAULT_SAFETY_LEVEL
    assert candidate["social_url"] == "https://instagram.com/cafex"
    # The note + link go to the server-only place_evidence the Validator reads, never to the
    # publicly readable validation_notes.
    assert "validation_notes" not in candidate
    db.add_place_evidence.assert_called_once_with("row-1", "user", "menú sin TACC", "https://instagram.com/cafex")
    assert candidate["geocode_method"] == "find_place"


def test_promote_passes_lead_fields_to_resolve_location():
    # resolve_location owns the query construction (tested in
    # tests/test_google_places.py); the promoter just threads the lead through.
    db, places = make_db(), make_places()
    promote_suggestion(
        db, places,
        name="Cafe X", address="Av. 18 de Julio 1234", city="Montevideo",
        country="Uruguay",
    )
    args = places.resolve_location.call_args.args
    assert args == ("Cafe X", "Av. 18 de Julio 1234", "Montevideo", "Uruguay")


def test_promote_geocodes_without_address_when_absent():
    # The MCP suggest_place tool may call without an address.
    db, places = make_db(), make_places()
    promote_suggestion(db, places, name="Cafe X", city="Montevideo", country="Uruguay")
    assert places.resolve_location.call_args.args == ("Cafe X", None, "Montevideo", "Uruguay")


def test_promote_address_only_sets_marker():
    """The 'Bienestar Gluten Free' case: Find Place misses, the address
    geocodes — the candidate is promoted with geocode_method='address_only'."""
    db = make_db()
    places = make_places(
        make_match(place_id="addr-1", name=None, geocode_method="address_only")
    )
    result = promote_suggestion(
        db, places,
        name="Bienestar Gluten Free", address="Rivera 1967",
        city="Fray Bentos", country="Uruguay",
    )
    assert result["outcome"] == "promoted"
    candidate = db.insert_place_candidate.call_args.args[0]
    assert candidate["geocode_method"] == "address_only"
    assert candidate["external_id"] == "addr-1"
    assert candidate["name"] == "Bienestar Gluten Free"  # geocode has no name


def test_promote_still_unresolved_when_address_fails_too():
    db, places = make_db(), make_places(match=None)
    result = promote_suggestion(
        db, places,
        name="Ghost", address="Calle Falsa 123", city="Nowhere", country="Uruguay",
    )
    assert result["outcome"] == "unresolved"
    db.insert_place_candidate.assert_not_called()


def test_promote_defaults_missing_or_bad_category():
    db, places = make_db(), make_places()
    promote_suggestion(db, places, name="X", city="C", country="Uruguay")
    assert db.insert_place_candidate.call_args.args[0]["category"] == DEFAULT_CATEGORY

    db2 = make_db()
    promote_suggestion(db2, make_places(), name="X", city="C",
                       country="Uruguay", category="bar")
    assert db2.insert_place_candidate.call_args.args[0]["category"] == DEFAULT_CATEGORY


def test_promote_keeps_valid_category():
    db, places = make_db(), make_places()
    promote_suggestion(db, places, name="X", city="C",
                       country="Uruguay", category="cafe")
    assert db.insert_place_candidate.call_args.args[0]["category"] == "cafe"


def test_promote_unresolved_when_no_place_id():
    db, places = make_db(), make_places(match=None)
    result = promote_suggestion(db, places, name="Ghost", city="C", country="Uruguay")
    assert result["outcome"] == "unresolved"
    db.insert_place_candidate.assert_not_called()


def test_promote_duplicate_when_external_id_exists():
    db, places = make_db(exists=True), make_places()
    result = promote_suggestion(db, places, name="X", city="C", country="Uruguay")
    assert result["outcome"] == "duplicate"
    assert result["external_id"] == "ext-1"
    db.insert_place_candidate.assert_not_called()


def test_promote_insert_failed_when_no_row_returned():
    db, places = make_db(inserted_id=None), make_places()
    result = promote_suggestion(db, places, name="X", city="C", country="Uruguay")
    assert result["outcome"] == "insert_failed"


# --- SuggestionAgent.run --------------------------------------------------


def make_suggestion(sid="s-1", name="Cafe X", address="Av. 18 de Julio 1234",
                    city="Montevideo", country="Uruguay",
                    category=None, evidence_url=None, notes=None):
    return {
        "id": sid, "name": name, "address": address, "city": city,
        "country": country, "category": category,
        "evidence_url": evidence_url, "notes": notes,
    }


def test_run_promotes_and_marks_suggestion():
    db, places = make_db(), make_places()
    db.fetch_new_suggestions.return_value = [make_suggestion()]

    summary = SuggestionAgent(db, places, max_per_run=10).run()

    # The stored address is threaded into resolve_location.
    assert places.resolve_location.call_args.args[1] == "Av. 18 de Julio 1234"
    assert summary["seen"] == 1
    assert summary["promoted"] == 1
    assert summary["geocodes"] == 1
    db.update_suggestion_status.assert_called_once_with("s-1", "promoted", "row-1")


def test_run_marks_duplicate():
    db, places = make_db(exists=True), make_places()
    db.fetch_new_suggestions.return_value = [make_suggestion()]

    summary = SuggestionAgent(db, places, max_per_run=10).run()

    assert summary["duplicate"] == 1
    db.update_suggestion_status.assert_called_once_with("s-1", "duplicate")
    db.insert_place_candidate.assert_not_called()


def test_run_sends_an_unplaceable_suggestion_to_the_admin_not_to_rejected():
    """Audit plan step 8: "JC 23" (Pastas Lo de Flor) could not be geocoded and used to be
    rejected silently; now it waits for the admin to fix the address."""
    db, places = make_db(), make_places(match=None)
    db.fetch_new_suggestions.return_value = [make_suggestion()]

    summary = SuggestionAgent(db, places, max_per_run=10).run()

    assert summary["needs_location"] == 1
    assert "rejected" not in summary
    db.update_suggestion_status.assert_called_once_with("s-1", "needs_location")


def test_run_counts_geocode_error_and_leaves_suggestion():
    db, places = make_db(), make_places()
    places.resolve_location.side_effect = RuntimeError("places down")
    db.fetch_new_suggestions.return_value = [make_suggestion()]

    summary = SuggestionAgent(db, places, max_per_run=10).run()

    assert summary["errors"] == 1
    assert summary["promoted"] == 0
    # A failed promotion must not flip the suggestion's status (it retries next run).
    db.update_suggestion_status.assert_not_called()


def test_run_zero_cap_does_nothing():
    db, places = make_db(), make_places()
    summary = SuggestionAgent(db, places, max_per_run=0).run()
    assert summary == {"seen": 0, "promoted": 0, "duplicate": 0,
                       "needs_location": 0, "skipped": 0, "geocodes": 0, "errors": 0}
    db.fetch_new_suggestions.assert_not_called()


# --- own location, without Google (while config/google_pause.py is on) -------------------------------------------------

import pytest

from agents.clients.geocoder import CallBudgetExhausted, NominatimUnavailable, OsmMatch
from agents.suggestion_agent import promote_suggestion_own_location


def osm_match(level="puerta", lat=-33.1325, lng=-58.2956, country_code="uy", osm_id=123):
    return OsmMatch(
        lat=lat, lng=lng, osm_type="node", osm_id=osm_id, name=None, level=level,
        canonical_address="Rivera 1967, Fray Bentos, Río Negro, Uruguay",
        city="Fray Bentos", state="Río Negro", country_code=country_code,
    )


def own_db(nearby=(), inserted_id="row-9"):
    db = MagicMock()
    db.fetch_places_near.return_value = list(nearby)
    db.insert_place_candidate.return_value = {"id": inserted_id} if inserted_id else None
    return db


def geocoder_returning(match):
    geocoder = MagicMock()
    geocoder.geocode_address.return_value = match
    return geocoder


def promote_own(db, geocoder, **kw):
    fields = dict(name="Bienestar Gluten Free", address="Rivera 1967", city="Fray Bentos", country="Uruguay",
                  category="shop", evidence_url="https://example.org/bienestar", notes="todo sin gluten")
    fields.update(kw)
    return promote_suggestion_own_location(db, geocoder, **fields)


def test_own_location_promotes_a_house_number_match_with_osm_provenance():
    db, geocoder = own_db(), geocoder_returning(osm_match())
    result = promote_own(db, geocoder)
    assert result["outcome"] == "promoted" and result["place_id"] == "row-9" and result["external_id"] is None
    assert geocoder.geocode_address.call_args.args == ("Rivera 1967", "Fray Bentos", "Uruguay")

    candidate = db.insert_place_candidate.call_args.args[0]
    assert candidate["name"] == "Bienestar Gluten Free"  # the person's name, never OSM's
    assert candidate["external_id"] is None
    assert candidate["source"] == "user"
    assert candidate["geocode_method"] == "address_only"  # no Google listing: the Validator weighs it as weaker
    assert (candidate["lat"], candidate["lng"]) == (-33.1325, -58.2956)
    assert candidate["address"] == "Rivera 1967, Fray Bentos, Río Negro, Uruguay"
    assert (candidate["city"], candidate["country"], candidate["region"]) == ("Fray Bentos", "Uruguay", "Río Negro")
    assert candidate["safety_level"] == DEFAULT_SAFETY_LEVEL and candidate["category"] == "shop"
    assert "validation_notes" not in candidate

    args, kwargs = db.record_field_source.call_args
    assert args == ("row-9", "ubicacion", "osm")
    assert kwargs["url"] == "https://www.openstreetmap.org/node/123"
    db.add_place_evidence.assert_called_once_with("row-9", "user", "todo sin gluten", "https://example.org/bienestar")


@pytest.mark.parametrize("match", [osm_match(level="calle"), osm_match(level="zona"), None])
def test_own_location_leaves_anything_less_than_a_house_number_for_the_admin(match):
    db = own_db()
    result = promote_own(db, geocoder_returning(match))
    assert result["outcome"] == "unresolved"
    db.insert_place_candidate.assert_not_called()


def test_own_location_never_inserts_outside_uruguay_or_argentina():
    db = own_db()
    result = promote_own(db, geocoder_returning(osm_match(country_code="br")))
    assert result["outcome"] == "unresolved" and result["reason"] == "fuera_de_uy_ar"
    db.insert_place_candidate.assert_not_called()


def test_own_location_dedups_by_name_and_distance_against_any_row():
    near_same = {"id": "old-1", "name": "Bienestar Gluten Free", "lat": -33.1330, "lng": -58.2956, "status": "discarded"}
    db = own_db(nearby=[near_same])
    result = promote_own(db, geocoder_returning(osm_match()))
    assert result["outcome"] == "duplicate" and result["duplicate_of"] == "old-1"
    db.insert_place_candidate.assert_not_called()


@pytest.mark.parametrize("row", [
    {"id": "x", "name": "Panadería La Espiga", "lat": -33.1326, "lng": -58.2956},  # next door, another business
    {"id": "y", "name": "Bienestar Gluten Free", "lat": -33.1360, "lng": -58.2956},  # same name, ~390 m away
])
def test_own_location_is_not_fooled_by_a_neighbour_or_a_far_homonym(row):
    db = own_db(nearby=[row])
    assert promote_own(db, geocoder_returning(osm_match()))["outcome"] == "promoted"


def test_own_location_keeps_the_place_when_the_provenance_row_fails():
    db = own_db()
    db.record_field_source.side_effect = RuntimeError("boom")
    assert promote_own(db, geocoder_returning(osm_match()))["outcome"] == "promoted"
    db.add_place_evidence.assert_called_once()


def test_agent_needs_exactly_one_way_to_place_suggestions():
    with pytest.raises(ValueError):
        SuggestionAgent(MagicMock())
    with pytest.raises(ValueError):
        SuggestionAgent(MagicMock(), MagicMock(), geocoder=MagicMock())


def suggestion_rows(n):
    return [{"id": f"s{i}", "name": f"Lugar {i}", "address": "Rivera 1967", "city": "Fray Bentos", "country": "Uruguay"}
            for i in range(n)]


def test_agent_with_geocoder_marks_promoted_and_needs_location():
    db = own_db()
    db.fetch_new_suggestions.return_value = suggestion_rows(2)
    geocoder = MagicMock()
    geocoder.geocode_address.side_effect = [osm_match(), osm_match(level="calle")]
    summary = SuggestionAgent(db, geocoder=geocoder, max_per_run=5).run()
    assert summary["promoted"] == 1 and summary["needs_location"] == 1 and summary["errors"] == 0
    statuses = [c.args[1] for c in db.update_suggestion_status.call_args_list]
    assert statuses == ["promoted", "needs_location"]


@pytest.mark.parametrize("exc, errors", [(NominatimUnavailable("429"), 1), (CallBudgetExhausted("cap"), 0)])
def test_agent_stops_when_nominatim_says_stop_and_leaves_the_rest_new(exc, errors):
    db = own_db()
    db.fetch_new_suggestions.return_value = suggestion_rows(3)
    geocoder = MagicMock()
    geocoder.geocode_address.side_effect = [osm_match(), exc, osm_match()]
    summary = SuggestionAgent(db, geocoder=geocoder, max_per_run=5).run()
    assert geocoder.geocode_address.call_count == 2
    assert summary["seen"] == 1 and summary["promoted"] == 1 and summary["errors"] == errors
    assert [c.args[0] for c in db.update_suggestion_status.call_args_list] == ["s0"]
