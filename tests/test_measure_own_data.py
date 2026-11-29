"""Phase 1 measurement of ADR-012: read-only, capped, no network in --dry-run, both variants counted apart."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from agents.clients.geocoder import CallBudgetExhausted, NominatimUnavailable, OsmMatch
from scripts.measure_own_data import build_parser, classify_variant, load_places, run

ROOT = Path(__file__).resolve().parent.parent
POINT = (-34.9000, -56.1900)
NOTE = "APROBACIÓN MANUAL: coordenadas del catastro AGESIC. Texto privado que no debe salir."
EVIDENCE_TEXT = "Capa Locales_Gluten_Free de la IM: texto de evidencia que no debe salir."


def m(lat_offset_m=0.0, level="poi", osm_id=1, name="Ramona"):
    # ~111 m per 0.001° of latitude
    return OsmMatch(lat=POINT[0] - lat_offset_m / 111_195, lng=POINT[1], osm_type="node", osm_id=osm_id, name=name,
                    level=level, canonical_address="Calle 1, Montevideo, Montevideo, Uruguay")


def place(pid, **kw):
    base = {"id": pid, "name": f"Lugar {pid}", "address": "Calle 1, Montevideo, Uruguay", "city": "Montevideo",
            "region": "Montevideo", "country": "Uruguay", "lat": POINT[0], "lng": POINT[1], "source": "google_places",
            "external_id": f"g-{pid}", "geocode_method": None, "validation_notes": None, "status": "approved"}
    return {**base, **kw}


class FakeDB:
    def __init__(self, places, suggestions=(), evidence=()):
        self.tables = {"places": list(places), "suggestions": list(suggestions), "place_evidence": list(evidence)}
        self.reads = []

    def fetch_all_rows(self, table, columns, *, eq=None, page_size=1000):
        self.reads.append((table, columns, eq))
        rows = [dict(r) for r in self.tables[table]]
        return [r for r in rows if all(r.get(k) == v for k, v in (eq or {}).items())]


class FakeClient:
    """Answers per place name: {name: (poi_free, poi_near, address)}."""

    def __init__(self, answers, *, fail_after=None, unavailable_after=None):
        self.answers = answers
        self.calls = 0
        self.fail_after = fail_after
        self.unavailable_after = unavailable_after
        self.saved = False
        self.lookups = []

    def _tick(self):
        if self.fail_after is not None and self.calls >= self.fail_after:
            raise CallBudgetExhausted("cap")
        if self.unavailable_after is not None and self.calls >= self.unavailable_after:
            raise NominatimUnavailable("Nominatim answered 429")
        self.calls += 1

    def find_osm_place(self, name, city, region, country, *, near=None, radius_deg=0.01):
        self._tick()
        self.lookups.append(("poi", name, near))
        free, near_match, _ = self.answers.get(name, (None, None, None))
        return near_match if near is not None else free

    def geocode_address(self, address, city, country):
        self._tick()
        self.lookups.append(("address", address, None))
        return self.answers.get(self._name_for(address), (None, None, None))[2]

    def _name_for(self, address):
        return self.current

    def save_cache(self):
        self.saved = True


class NameAwareClient(FakeClient):
    def find_osm_place(self, name, *a, **kw):
        self.current = name
        return super().find_osm_place(name, *a, **kw)


def args_for(tmp_path, *extra):
    return build_parser().parse_args(["--out-dir", str(tmp_path), "--label", "t", *extra])


def never(*a, **kw):
    raise AssertionError("must not be called")


# --- dry run --------------------------------------------------------------------------------------------------------------

def test_dry_run_opens_neither_the_database_nor_nominatim(tmp_path):
    lines = []
    code = run(args_for(tmp_path, "--dry-run", "--places", "417"), db_factory=never, client_factory=never, out=lines.append)
    text = "\n".join(lines)
    assert code == 0
    assert "hasta 1251" in text
    assert "~23 min (1376 s)" in text
    assert "--max-calls 1300" in text
    assert "0 USD" in text
    assert not list(tmp_path.iterdir())


def test_dry_run_needs_the_number_of_places(tmp_path):
    lines = []
    assert run(args_for(tmp_path, "--dry-run"), db_factory=never, client_factory=never, out=lines.append) == 2


def test_a_real_run_needs_a_cap(tmp_path):
    lines = []
    assert run(args_for(tmp_path), db_factory=never, client_factory=never, out=lines.append) == 2
    assert "--max-calls" in lines[0]


def test_an_interval_below_one_second_is_refused(tmp_path):
    lines = []
    code = run(args_for(tmp_path, "--dry-run", "--places", "1", "--interval", "0.5"),
               db_factory=never, client_factory=never, out=lines.append)
    assert code == 2


# --- classification -----------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("poi, address, expected", [
    (m(0), None, ("A", "poi")),
    (m(50), None, ("A", "poi")),
    (m(51), None, ("M", "distancia_50_200")),
    (None, m(10, level="puerta"), ("A", "direccion")),
    (None, m(10, level="calle"), ("M", "nivel_calle")),
    (None, m(10, level="zona"), ("M", "nivel_zona")),
    (m(200), None, ("M", "distancia_50_200")),
    (m(201), None, ("M", "distancia_mayor_200")),
    (None, None, ("M", "sin_match")),
    (m(300), m(20, level="puerta"), ("A", "direccion")),
])
def test_classify_variant_edges(poi, address, expected):
    assert classify_variant(poi, address, POINT, 50, 200) == expected


def test_own_address_signals_and_no_private_text_reach_the_report(tmp_path):
    db = FakeDB(
        [place("a", validation_notes=NOTE), place("b"), place("c"), place("d", status="discarded")],
        suggestions=[{"id": "s1", "promoted_place_id": "b", "address": "Calle 2"}],
        evidence=[{"id": "e1", "place_id": "c", "url": None, "text": EVIDENCE_TEXT}],
    )
    rows = load_places(db)
    signals = {r["id"]: r["own_address_signals"] for r in rows}
    assert signals == {"a": ["catastro"], "b": ["comunidad"], "c": ["registro_oficial"]}
    assert all("validation_notes" not in r for r in rows)

    client = NameAwareClient({})
    lines = []
    code = run(args_for(tmp_path, "--max-calls", "100"), db_factory=lambda: db,
               client_factory=lambda **kw: client, out=lines.append)
    assert code == 0
    written = "".join(p.read_text(encoding="utf-8") for p in tmp_path.iterdir())
    assert "Texto privado" not in written and "texto de evidencia" not in written
    data = json.loads((tmp_path / "own-data-t.json").read_text(encoding="utf-8"))
    assert {r["id"]: r["bucket_sin_punto"] for r in data} == {"a": "P", "b": "P", "c": "P"}
    assert ("places", db.reads[0][1], {"status": "approved"}) == db.reads[0]  # only approved places are read


def test_both_variants_are_counted_apart_and_a_different_poi_is_detected(tmp_path):
    db = FakeDB([place("x", name="Uno"), place("y", name="Dos"), place("z", name="Tres")])
    client = NameAwareClient({
        "Uno": (m(10, osm_id=1), m(10, osm_id=1), None),         # same POI in both
        "Dos": (None, m(20, osm_id=2), None),                     # only with Google's point
        "Tres": (m(900, osm_id=3), m(15, osm_id=4), None),        # different POI: far without the point, near with it
    })
    lines = []
    run(args_for(tmp_path, "--max-calls", "100"), db_factory=lambda: db, client_factory=lambda **kw: client,
        out=lines.append)
    data = {r["id"]: r for r in json.loads((tmp_path / "own-data-t.json").read_text(encoding="utf-8"))}
    assert [data[k]["bucket_sin_punto"] for k in "xyz"] == ["A", "M", "M"]
    assert [data[k]["bucket_con_punto"] for k in "xyz"] == ["A", "A", "A"]
    assert data["z"]["motivo_sin_punto"] == "distancia_mayor_200"
    assert [data[k]["poi_difiere"] for k in "xyz"] == [False, False, True]
    summary = (tmp_path / "own-data-t.md").read_text(encoding="utf-8")
    assert "- Sin punto: 2 de 3" in summary and "- Con punto: 3 de 3" in summary
    assert "POI distinto entre variantes (los dos encontrados): 1." in summary
    assert "| A | 1 | 3 |" in summary
    assert client.saved


def test_the_cap_stops_the_run_and_marks_the_rest_unmeasured(tmp_path):
    db = FakeDB([place(str(i), name=f"N{i}") for i in range(4)])
    client = NameAwareClient({}, fail_after=6)  # two places of three lookups each
    lines = []
    code = run(args_for(tmp_path, "--max-calls", "6"), db_factory=lambda: db, client_factory=lambda **kw: client,
               out=lines.append)
    assert code == 0
    data = json.loads((tmp_path / "own-data-t.json").read_text(encoding="utf-8"))
    assert [r["bucket_sin_punto"] for r in data] == ["M", "M", "no_medido", "no_medido"]
    assert "Corrida detenida" in (tmp_path / "own-data-t.md").read_text(encoding="utf-8")


def test_a_429_stops_the_run_with_an_error_code(tmp_path):
    db = FakeDB([place("1", name="N1"), place("2", name="N2")])
    client = NameAwareClient({}, unavailable_after=3)
    lines = []
    code = run(args_for(tmp_path, "--max-calls", "100"), db_factory=lambda: db, client_factory=lambda **kw: client,
               out=lines.append)
    assert code == 1
    data = json.loads((tmp_path / "own-data-t.json").read_text(encoding="utf-8"))
    assert [r["bucket_sin_punto"] for r in data] == ["M", "no_medido"]
    assert client.calls == 3


def test_the_client_gets_the_cap_and_the_interval(tmp_path):
    seen = {}

    def factory(**kw):
        seen.update(kw)
        return NameAwareClient({})

    run(args_for(tmp_path, "--max-calls", "42", "--interval", "1.5"), db_factory=lambda: FakeDB([]),
        client_factory=factory, out=lambda s: None)
    assert seen["max_calls"] == 42 and seen["min_interval"] == 1.5
    assert str(seen["cache_path"]).endswith("nominatim-cache.json")


# --- read-only SQL ------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("path", [
    "db/checks/2026-11-own-data-phase1.sql",
    "db/checks/2026-11-own-data-phase1-not-approved.sql",
])
def test_the_phase1_sql_is_select_only(path):
    sql = (ROOT / path).read_text(encoding="utf-8")
    code = "\n".join(line.split("--", 1)[0] for line in sql.splitlines()).lower()
    assert re.search(r"\bselect\b", code)
    for word in ("insert", "update", "delete", "alter", "drop", "truncate", "grant", "revoke", "create", "copy"):
        assert not re.search(rf"\b{word}\b", code), f"{path} contains {word}"


def test_the_local_reports_are_git_ignored():
    assert "db/checks/own-data/" in (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
