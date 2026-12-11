"""ADR-014: the reason of a report sent from a place's card. Migration = schema, the public INSERT policy accepts a
report with a reason and no note (and nothing else new), and the revert refuses while a row depends on it."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = (ROOT / "db" / "schema.sql").read_text(encoding="utf-8")
MIGRATION = (ROOT / "db" / "migrations" / "2026-12-10-place-reports-reason.sql").read_text(encoding="utf-8")
REVERT = (ROOT / "db" / "migrations" / "2026-12-10-place-reports-reason-revert.sql").read_text(encoding="utf-8")

REASONS = {"not_100", "no_gf_options", "closed_moved", "wrong_info", "other"}
POLICY = '"public can submit place reports"'


def flat(text: str) -> str:
    return " ".join(" ".join(line.split("--", 1)[0] for line in text.splitlines()).split())


def migration_body() -> str:
    return MIGRATION[MIGRATION.index("begin;\n") + len("begin;\n"): MIGRATION.index("commit;\n")]


def schema_block() -> str:
    block = re.search(r"-- PLACE-REPORTS-REASON-BEGIN(.*?)-- PLACE-REPORTS-REASON-END", SCHEMA, re.S)
    assert block, "db/schema.sql needs the PLACE-REPORTS-REASON block"
    return block.group(1)


def policy(text: str) -> str:
    m = re.search(rf"create policy {re.escape(POLICY)}(.*?);", text, re.S)
    assert m, "the public INSERT policy of place_reports"
    return flat(m.group(1))


def test_schema_block_is_the_migration_minus_the_policy():
    body = migration_body()
    assert flat(body[: body.index("drop policy if exists")]) == flat(schema_block())


def test_the_policy_is_the_same_in_the_schema_and_the_migration():
    assert policy(MIGRATION) == policy(SCHEMA)


def test_reason_is_one_of_five_only_on_a_negative_report_about_a_known_place():
    for text in (flat(MIGRATION), flat(schema_block())):
        m = re.search(r"reason in \(([^)]*)\)", text)
        assert m and set(re.findall(r"'([a-z_0-9]+)'", m.group(1))) == REASONS
        assert "reason is null or (report_type = 'negative' and place_id is not null and reason in" in text


def test_a_report_needs_a_note_or_a_reason_and_a_note_keeps_its_length():
    for text in (flat(MIGRATION), flat(schema_block())):
        assert "alter column description drop not null" in text
        assert "check (description is not null or reason is not null)" in text
    p = policy(SCHEMA)
    assert "(description is not null or reason is not null)" in p
    assert "(description is null or char_length(description) between 5 and 2000)" in p
    # The column check of description (5 to 2000) stays: a NULL passes a CHECK, a short note does not.
    assert re.search(r"description\s+text not null\s+check \(char_length\(description\) between 5 and 2000\)", SCHEMA)


def test_the_policy_keeps_every_condition_it_had():
    p = policy(SCHEMA)
    assert p.startswith("on public.place_reports for insert to anon, authenticated with check (")
    for part in ("status = 'new'", "published_at is null", "(place_id is not null or place_name_text is not null)"):
        assert part in p, part


def test_the_migration_opens_nothing_to_read():
    one_line = flat(MIGRATION)
    assert "grant" not in one_line
    assert not re.search(r"for (select|update|delete|all)\b", one_line)


def test_the_revert_refuses_while_a_report_has_a_reason_or_no_note():
    one_line = flat(REVERT)
    assert "raise exception" in one_line
    assert "where reason is not null or description is null" in one_line
    assert "drop column if exists reason" in one_line
    assert "alter column description set not null" in one_line
    assert "and char_length(description) between 5 and 2000" in one_line
