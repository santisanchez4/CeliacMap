"""Puts the published "Espacio 100% sin gluten" places without stored backing in the admin's queue.

For each approved ``gluten_free_100`` place WITHOUT a manual-override marker, if neither its reviews nor its
``place_evidence`` contain an explicit exclusivity phrase, it adds the ``100% pendiente de confirmación del
administrador`` flag (no duplicates, existing flags kept), so the admin can decide it with
``scripts/review_queue.py --pending-100``. "No stored evidence" is not proof of "no backing": Google review snippets
are deleted after 30 days. Level, status, confidence, ``verified`` and ``validation_notes`` are never touched, so the
map does not change. One ``agent_log`` row per applied run.

Until 2026-12-12 it could also lower the level. That is gone: only a person takes a 100% away.

    python -m scripts.cap_unsupported_100            # dry run: what would be flagged
    python -m scripts.cap_unsupported_100 --apply
"""
from __future__ import annotations

import argparse
import sys

from agents.manual_overrides import manual_override_marker
from agents.validator_agent import PENDING_ADMIN_FLAG, ValidatorAgent


def run(db, apply: bool, limit: int = 2000, out=print) -> int:
    places = db.fetch_places_for_admin("approved", safety_level="gluten_free_100", limit=limit)
    keep_manual = keep_signal = 0
    to_cap = []
    for p in places:
        if manual_override_marker(p.get("validation_notes")):
            keep_manual += 1
            continue
        texts = [r.get("text") for r in (db.fetch_reviews_for_place(p["id"]) or [])]
        texts += [e.get("text") for e in (db.fetch_place_evidence(p["id"]) or [])]
        if ValidatorAgent.has_exclusive_signal(texts):
            keep_signal += 1
            continue
        to_cap.append(p)

    already = [p for p in to_cap if PENDING_ADMIN_FLAG in (p.get("flags") or [])]
    to_flag = [p for p in to_cap if PENDING_ADMIN_FLAG not in (p.get("flags") or [])]
    out(f"{len(places)} lugares 100% aprobados: {keep_manual} con decisión manual (no se tocan), "
        f"{keep_signal} con evidencia explícita (se quedan), {len(to_cap)} sin evidencia explícita guardada: "
        f"{len(to_flag)} se marcarían como '100% pendiente de confirmación' y {len(already)} ya estaban marcados "
        f"(el nivel no cambia):")
    for p in to_flag:
        out(f"  {p['id']}  {p.get('name')} — {p.get('city')}, {p.get('country')} (fuente {p.get('source')})")
    if not apply:
        out("DRY RUN — revisá la lista y agregá --apply para escribir (solo se agrega la marca; el nivel no cambia).")
        return 0

    for p in to_flag:
        db.update_place(p["id"], {"flags": [*(p.get("flags") or []), PENDING_ADMIN_FLAG]})
    db.insert_agent_log(
        "validator",
        "flag_unsupported_100",
        {
            "approved_100": len(places),
            "manual": keep_manual,
            "explicit_evidence": keep_signal,
            "candidates": len(to_cap),
            "flagged": len(to_flag),
            "already_flagged": len(already),
        },
        status="success",
    )
    out(f"Listo: {len(to_flag)} lugares marcados ({len(already)} ya lo estaban). Revisalos con "
        f"python -m scripts.review_queue --pending-100")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write to the database (default: dry run)")
    parser.add_argument(
        "--flag-only",
        action="store_true",
        help="kept so the old command still works: adding the flag is now the only thing this script does",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="backslashreplace")
        except (AttributeError, ValueError):
            pass

    from agents.clients.supabase_client import SupabaseClient
    from config.settings import get_settings

    settings = get_settings()
    settings.require("supabase_url", "supabase_service_role_key")
    return run(
        SupabaseClient(settings.supabase_url, settings.supabase_service_role_key),
        args.apply,
    )


if __name__ == "__main__":
    raise SystemExit(main())
