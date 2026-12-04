"""CLAUDE.md is loaded into every Claude Code session, so its size is a budget, not a soft target.

It had grown to ~302,000 characters (the harness limit is 150,000) because every decision, phase report and
verification log was appended to it. Since 2026-09-26 the long-form text lives in docs/DECISIONS.md and CLAUDE.md
keeps only contracts, standing rules and an index. This test is the guard that keeps it that way.

Characters are counted as they are on disk (newline="" keeps any CR), which is what the harness loads. `.gitattributes`
checks CLAUDE.md out with LF everywhere (2026-12-03: with core.autocrlf on Windows the CRs added ~500 characters and the
same file passed on CI but failed locally), so this number is the same on every machine.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_CHARS = 50_000


def test_claude_md_stays_under_the_size_budget():
    with open(ROOT / "CLAUDE.md", encoding="utf-8", newline="") as f:
        size = len(f.read())
    assert size <= MAX_CHARS, (
        f"CLAUDE.md has {size:,} characters, {size - MAX_CHARS:,} over the {MAX_CHARS:,} budget. "
        "Move long-form text to docs/DECISIONS.md and leave a one-line index entry (see Documentation Rules)."
    )


def test_claude_md_is_checked_out_with_lf():
    with open(ROOT / ".gitattributes", encoding="utf-8") as f:
        assert "CLAUDE.md text eol=lf" in f.read().splitlines()
