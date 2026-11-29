"""Provenance constants mirror the database CHECKs; record_field_source validates and sets location_source only for 'ubicacion'."""
from __future__ import annotations

import re
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from agents.clients.supabase_client import SupabaseClient
from agents.provenance import FIELD_GROUPS, SOURCE_TYPES, validate_field_source

ROOT = Path(__file__).resolve().parent.parent
MIGRATION = (ROOT / "db" / "migrations" / "2026-11-29-own-data-provenance.sql").read_text(encoding="utf-8")


def check_values(column: str) -> set[str]:
    m = re.search(rf"{column}\s+in\s*\(([^)]*)\)", MIGRATION)
    return set(re.findall(r"'([a-z_]+)'", m.group(1)))


def test_constants_match_the_migration():
    assert set(FIELD_GROUPS) == check_values("field_group")
    assert set(SOURCE_TYPES) == check_values("source_type") == check_values("location_source")


@pytest.mark.parametrize("args", [
    ("rating", "admin", None, None),
    ("ubicacion", "google", None, None),
    ("ubicacion", "osm", "https://x/" + "a" * 500, None),
    ("ubicacion", "osm", None, "n" * 501),
])
def test_invalid_sources_fail_loudly(args):
    with pytest.raises(ValueError):
        validate_field_source(*args)


def client():
    c = SupabaseClient.__new__(SupabaseClient)
    c._db = MagicMock()
    return c


def test_location_source_is_set_with_the_ubicacion_row():
    c = client()
    c.record_field_source("p1", "ubicacion", "osm", captured_at="2026-11-29T00:00:00Z",
                          url="https://www.openstreetmap.org/node/1")
    tables = [call.args[0] for call in c._db.table.call_args_list]
    assert tables == ["place_field_sources", "places"]
    inserted = c._db.table.return_value.insert.call_args.args[0]
    assert inserted == {"place_id": "p1", "field_group": "ubicacion", "source_type": "osm",
                        "url": "https://www.openstreetmap.org/node/1", "note": None,
                        "captured_at": "2026-11-29T00:00:00Z"}
    c._db.table.return_value.update.assert_called_once_with({"location_source": "osm"})


def test_other_groups_do_not_touch_places():
    c = client()
    c.record_field_source("p1", "telefono", "negocio", captured_at="2026-11-29T00:00:00Z")
    assert [call.args[0] for call in c._db.table.call_args_list] == ["place_field_sources"]


def test_a_rejected_source_writes_nothing():
    c = client()
    with pytest.raises(ValueError):
        c.record_field_source("p1", "ubicacion", "google", captured_at="2026-11-29T00:00:00Z")
    c._db.table.assert_not_called()
