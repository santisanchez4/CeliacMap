"""No automatic process lowers a gluten_free_100 (2026-12-12). Two layers: the Validator keeps the level of a row that is
already 100% (and never publishes one by itself), and a database trigger rejects the change unless the write names the place."""
from __future__ import annotations

import json
import re
from pathlib import Path

import httpx
import pytest
from postgrest import SyncPostgrestClient

from agents.clients.supabase_client import LOWER_100_HEADER, SupabaseClient
from agents.validator_agent import PENDING_ADMIN_FLAG, ValidatorAgent

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = (ROOT / "db" / "schema.sql").read_text(encoding="utf-8")
MIGRATION = (ROOT / "db" / "migrations" / "2026-12-12-protect-admin-100.sql").read_text(encoding="utf-8")
REVERT = (ROOT / "db" / "migrations" / "2026-12-12-protect-admin-100-revert.sql").read_text(encoding="utf-8")
PID = "609898e0-2bc3-417f-9faf-b06a45a07894"
SHARED_KITCHEN = {"kitchen_exclusive": False, "celiac_prep": "separate_area"}


def normalize(level="options_available", verdict="approved", confidence=0.9, claims=None, **place):
    raw = {"verdict": verdict, "confidence_score": confidence, "safety_level": level}
    return ValidatorAgent(None, None)._normalize(raw, {"safety_level": "gluten_free_100", **place}, claims)


# --- the Validator -----------------------------------------------------------------------------------


@pytest.mark.parametrize("level", ["options_available", "celiac_friendly", "gluten_free_100", "invented"])
@pytest.mark.parametrize("notes", [None, "APROBACIÓN MANUAL (2026-12-12, admin): 100%"])
def test_a_row_at_100_keeps_its_level_with_or_without_a_manual_note(level, notes):
    out = normalize(level, status="approved", validation_notes=notes)
    assert out["safety_level"] == "gluten_free_100"
    assert out["status"] == "approved"


@pytest.mark.parametrize("extra", [{"source": "user"}, {"claims": [SHARED_KITCHEN]}])
def test_the_kitchen_caps_do_not_lower_a_100_either(extra):
    assert normalize(status="approved", **extra)["safety_level"] == "gluten_free_100"


@pytest.mark.parametrize("status", ["pending", "needs_review", "discarded", None])
def test_the_validator_never_publishes_a_100_by_itself(status):
    out = normalize(status=status)
    assert out["status"] == "needs_review"
    assert PENDING_ADMIN_FLAG in out["flags"]


def test_a_rejected_row_at_100_still_leaves_the_map():
    out = normalize(verdict="rejected", confidence=0.2, status="pending")
    assert out["status"] == "discarded" and out["safety_level"] == "gluten_free_100"


def test_a_100_proposed_by_the_model_is_still_capped():
    out = normalize("gluten_free_100", safety_level="options_available", status="pending")
    assert out["safety_level"] == "celiac_friendly" and out["status"] == "approved"


# --- the write client --------------------------------------------------------------------------------


def client_and_requests():
    sent = []

    def answer(request):
        sent.append(request)
        return httpx.Response(200, json=[])

    db = SupabaseClient.__new__(SupabaseClient)
    db._db = SyncPostgrestClient("https://x.test", http_client=httpx.Client(
        base_url="https://x.test", transport=httpx.MockTransport(answer)))
    return db, sent


def test_only_an_explicit_lowering_names_the_place_and_only_in_that_request():
    db, sent = client_and_requests()
    db.update_place(PID, {"safety_level": "options_available"}, lower_100=True)
    db.update_place(PID, {"safety_level": "options_available"})
    db.update_place_validation(PID, status="approved", safety_level="options_available")
    assert [r.headers.get(LOWER_100_HEADER) for r in sent] == [PID, None, None]
    assert json.loads(sent[0].content) == {"safety_level": "options_available"}


def test_only_the_admin_tool_asks_for_the_lowering():
    users = {p.relative_to(ROOT).as_posix() for d in ("agents", "scripts", "mcp_server") for p in (ROOT / d).rglob("*.py")
             if re.search(r"lower_100\s*=|\"lower_100\"", p.read_text(encoding="utf-8"))}
    assert users == {"scripts/review_queue.py"}


# --- the trigger ------------------------------------------------------------------------------------


def flat(text: str) -> str:
    return " ".join(" ".join(line.split("--", 1)[0] for line in text.splitlines()).split())


def test_the_schema_block_is_the_migration():
    block = re.search(r"-- PROTECT-ADMIN-100-BEGIN(.*?)-- PROTECT-ADMIN-100-END", SCHEMA, re.S)
    assert block, "db/schema.sql needs the PROTECT-ADMIN-100 block"
    assert flat(MIGRATION) == f"begin; {flat(block.group(1))} commit;"


def test_the_trigger_reads_the_header_the_client_sends():
    assert f"->> '{LOWER_100_HEADER}'" in flat(MIGRATION)


def test_the_revert_drops_the_trigger_then_its_function():
    assert flat(REVERT) == ("begin; drop trigger if exists places_protect_100 on public.places; "
                            "drop function if exists public.protect_gluten_free_100(); commit;")
