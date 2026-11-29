"""ADR-012 provenance schema (T3): server-only tables, no Google source type, migration = schema, guarded revert."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = (ROOT / "db" / "schema.sql").read_text(encoding="utf-8")
MIGRATION = (ROOT / "db" / "migrations" / "2026-11-29-own-data-provenance.sql").read_text(encoding="utf-8")
REVERT = (ROOT / "db" / "migrations" / "2026-11-29-own-data-provenance-revert.sql").read_text(encoding="utf-8")
CHECKS = (ROOT / "db" / "checks" / "2026-11-29-own-data-provenance-checks.sql").read_text(encoding="utf-8")
REHEARSAL = (ROOT / "db" / "checks" / "2026-11-29-own-data-provenance-rehearsal.sql").read_text(encoding="utf-8")

SOURCE_TYPES = {"negocio", "comunidad", "admin", "registro_oficial", "outreach", "osm"}
FIELD_GROUPS = {"ubicacion", "telefono", "sitio", "horarios", "redes"}
NEW_TABLES = ("place_field_sources", "discovery_leads")


def flat(text: str) -> str:
    return " ".join(line.split("--", 1)[0] for line in text.splitlines()).split()


def migration_body() -> str:
    return MIGRATION[MIGRATION.index("begin;\n") + len("begin;\n"): MIGRATION.index("commit;\n")]


def schema_block() -> str:
    block = re.search(r"-- OWN-DATA-PROVENANCE-BEGIN(.*?)-- OWN-DATA-PROVENANCE-END", SCHEMA, re.S)
    assert block, "db/schema.sql needs the OWN-DATA-PROVENANCE block"
    return block.group(1)


def check_values(text: str, column: str) -> set[str]:
    m = re.search(rf"{column}\s+in\s*\(([^)]*)\)", text)
    assert m, column
    return set(re.findall(r"'([a-z_]+)'", m.group(1)))


def test_schema_block_is_the_migration_minus_the_grants():
    body = migration_body()
    tables_part = body[: body.index("-- Server-only: RLS on")]
    assert flat(tables_part) == flat(schema_block())


def test_source_types_and_groups_never_include_google_or_rating():
    for text in (MIGRATION, schema_block()):
        assert check_values(text, "source_type") == SOURCE_TYPES
        assert check_values(text, "field_group") == FIELD_GROUPS
        assert check_values(text, "location_source") == SOURCE_TYPES
    assert "google" not in SOURCE_TYPES and "rating" not in FIELD_GROUPS


def test_new_tables_are_server_only():
    one_line = " ".join(SCHEMA.split())
    mig = " ".join(MIGRATION.split())
    for table in NEW_TABLES:
        for text in (one_line, mig):
            assert f"revoke all on public.{table} from anon, authenticated" in text, table
            assert f"alter table public.{table} enable row level security" in text, table
        assert not re.search(rf"grant [a-z ,]+ on public\.{table}\b", one_line), table
        assert not re.search(rf"create policy[^;]*on public\.{table}\b", one_line), table


def test_location_source_is_not_publicly_granted():
    block = re.search(r"-- PLACES-PUBLIC-COLUMNS-BEGIN(.*?)-- PLACES-PUBLIC-COLUMNS-END", SCHEMA, re.S).group(1)
    grant = re.search(r"grant select\s*\((.*?)\)\s*on public\.places", block, re.S).group(1)
    assert "location_source" not in {c.strip() for c in grant.split(",")}


def test_leads_hold_no_google_content_columns():
    create = re.search(r"create table if not exists public\.discovery_leads \((.*?)\n\);", MIGRATION, re.S).group(1)
    columns = set(re.findall(r"^  ([a-z_]+)\s+(?:uuid|text|int|timestamptz)\b", create, re.M))
    assert columns == {
        "id", "external_id", "found_by", "query", "target_city", "target_country", "own_name", "own_address",
        "own_source_url", "status", "place_id", "attempts", "last_checked_at", "created_at",
    }
    for google_field in ("name", "address", "lat", "lng", "phone", "website", "rating", "opening_hours"):
        assert google_field not in columns


def test_rehearsal_is_the_migration_plus_the_checks_and_never_commits():
    assert migration_body() in REHEARSAL
    assert CHECKS in REHEARSAL
    statements = [line.strip() for line in REHEARSAL.splitlines() if line.strip() and not line.strip().startswith("--")]
    assert statements[0] == "begin;" and statements[-1] == "rollback;"
    assert not re.search(r"^\s*commit\s*;", REHEARSAL, re.M | re.I)
    assert "raise exception 'OWN-DATA PASSED" in CHECKS and "raise exception 'OWN-DATA FAILED" in CHECKS


def test_revert_refuses_while_there_is_provenance():
    for guard in ("place_field_sources has rows", "discovery_leads has rows", "places.location_source has values"):
        assert f"OWN-DATA REVERT REFUSED: {guard}" in REVERT
    assert REVERT.index("REVERT REFUSED") < REVERT.index("drop table")
