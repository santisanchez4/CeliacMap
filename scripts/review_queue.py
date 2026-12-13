"""The admin's review queue: everything that waits for a human decision, and the commands to decide.

Audit plan step 6 (docs/plans/PLAN-auditoria-2026-09-24.md). Lists are read-only; every write is a
dry run unless ``--apply`` is given. Same shape as ``scripts/moderate_opinions.py``.

    python -m scripts.review_queue                          # summary of every queue
    python -m scripts.review_queue --pending-100            # places the Validator left "100% pendiente"
    python -m scripts.review_queue --needs-review --city "Fray Bentos" --limit 15
    python -m scripts.review_queue --pending-100 --country Uruguay   # one country (also --needs-review, --warnings)
    python -m scripts.review_queue --pending-100 --limit 20 --offset 20   # second page of 20 (places lists only)
    python -m scripts.review_queue --suggestions            # suggestions whose address could not be placed
    python -m scripts.review_queue --warnings               # places with a recent community report

    python -m scripts.review_queue --approve ID --level 100 --note "conozco el local" --apply
    python -m scripts.review_queue --approve ID --level options --note "..." --apply
    python -m scripts.review_queue --discard ID --reason cerrado --note "su Facebook anunció el cierre" --apply
    python -m scripts.review_queue --discard ID --reason duplicado --duplicate-of OTHER_ID --note "misma ficha" --apply
    python -m scripts.review_queue --approve ID --level 100 --note "..." --evidence "cita literal" --evidence-url URL --apply
    python -m scripts.review_queue --approve ID --level 100 --note "..." --evidence-from REPORT.json --apply
    python -m scripts.review_queue --needs-review --region Montevideo        # skips "revisado sin evidencia" (--include-reviewed)
    python -m scripts.review_queue --mark-reviewed ID1 ID2 --note "sin evidencia pública" --apply
    python -m scripts.review_queue --clear-warning ID --apply
    python -m scripts.review_queue --locate SUGGESTION_ID --lat -33.12 --lng -58.30 --apply

    python -m scripts.review_queue --proposals REPORT.json [--only 100|options|insuficiente]   # read a scripts/find_evidence report
    python -m scripts.review_queue --accept-proposals ID1 ID2 --report REPORT.json [--apply]

``--accept-proposals`` confirms the report's proposals in bulk: it saves the cited quotes as ``place_evidence`` (source ``web``),
one ``admin`` row with the note and the literal quotes (the manual-review rule), and
applies the same APROBACIÓN MANUAL as ``--approve``, with an automatic note that cites the source and no health data (the note is public).
The note quotes (at most 160 characters) only a quote verified on its page; otherwise it says "evidencia en redes del local (URL)" or
"evidencia en la web (URL)" without the snippet. It refuses a place that changed since the report, is no longer in the queue or approved,
already carries a manual decision, or whose proposal is ``insuficiente``. A "100 · verificar en la fuente" (no quote verified on its
page) is refused in bulk: open the link and accept it alone with ``--verified-source``. Accepting "options" lowers the public label.

A report of the needs_review queue (``find_evidence --status needs_review``) is accepted only as "options": a 100 goes alone, with
``--approve ID --level 100 --evidence-from REPORT``. ``--evidence`` / ``--evidence-from`` write the ``admin`` row in ``place_evidence``
(the literal quotes) before the decision; if it cannot be saved, nothing changes. ``--discard`` needs a concrete ``--reason``
(cerrado, no_es_comercio, evidencia_contraria, duplicado + ``--duplicate-of``). ``--mark-reviewed`` leaves a needs_review place where it
is, with the flag "revisado sin evidencia" and a dated ``REVISIÓN SIN EVIDENCIA`` line; the needs_review lists and find_evidence skip it.

Rules it applies (CLAUDE.md "Manual Validator overrides — allowed, but never silent"): an approval
prepends an ``APROBACIÓN MANUAL`` header to ``validation_notes`` (the Validator's text is kept below),
never changes ``validation_confidence`` and never sets ``verified``. The note you pass goes to a public
column: do not write anyone's health data in it (e.g. that the owner is celiac).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone

from agents.evidence_finder import (
    PROPOSALS,
    build_acceptance_note,
    needs_source_check,
    proposal_label,
    summarize,
    verification_label,
)
from agents.manual_overrides import manual_override_marker
from agents.review_handler import report_line
from agents.validator_agent import _OWNER_HEALTH_RE, PENDING_ADMIN_FLAG, REVIEWED_NO_EVIDENCE_FLAG

_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)
WARNING_DAYS = 30
LEVEL_LABELS = {
    "gluten_free_100": "Espacio 100% sin gluten",
    "celiac_friendly": "Tiene opciones sin gluten",
    "options_available": "Tiene opciones sin gluten",
}
_TRI = {True: "sí", False: "no", None: "sin dato"}
QUEUE_FLAGS = (PENDING_ADMIN_FLAG, REVIEWED_NO_EVIDENCE_FLAG)  # a decision takes the place out of both queues
DISCARD_REASONS = {
    "cerrado": "Cerrado",
    "no_es_comercio": "No es un comercio",
    "evidencia_contraria": "Evidencia contraria",
    "duplicado": "Duplicado de {other}",
}
ADMIN_EVIDENCE_MAX = 1000
DEFAULT_REVIEWED_NOTE = "sin evidencia pública suficiente para decidir"


def _warned_since() -> str:
    return (datetime.now(timezone.utc) - timedelta(days=WARNING_DAYS)).isoformat()


def _maps_link(p: dict) -> str:
    if p.get("lat") is None or p.get("lng") is None:
        return "(sin coordenadas)"
    return f"https://www.google.com/maps?q={p['lat']},{p['lng']}"


def _print_place(db, p: dict, out, *, reports: bool = False) -> None:
    out("")
    out(f"  id:        {p.get('id')}")
    out(f"  lugar:     {p.get('name')} — {p.get('address') or '(sin dirección)'} · {p.get('city')}, {p.get('country')}")
    out(f"  estado:    {p.get('status')} · nivel: {LEVEL_LABELS.get(p.get('safety_level'), p.get('safety_level'))}"
        f" · fuente: {p.get('source')} · ubicación: {p.get('geocode_method') or 'Google Places'}")
    out(f"  mapa:      {_maps_link(p)}")
    if p.get("social_url") or p.get("website"):
        out(f"  links:     {' · '.join(x for x in (p.get('social_url'), p.get('website')) if x)}")
    conf = p.get("validation_confidence")
    out(f"  validator: {conf if conf is not None else '-'} · flags: {', '.join(p.get('flags') or []) or '-'}")
    if p.get("validation_notes"):
        out(f"  notas:     {p['validation_notes']}")
    if p.get("recommendation"):
        out(f"  sugiere:   {p['recommendation']}")
    for e in _safe(lambda: db.fetch_place_evidence(p["id"])):
        out(f"  evidencia: [{e.get('source')}] {e.get('text') or ''} {e.get('url') or ''}".rstrip())
    suggestion = _safe(lambda: db.fetch_suggestion_for_place(p["id"]), default=None)
    if suggestion:
        out(f"  sugerido:  {suggestion.get('created_at')} · nota: {suggestion.get('notes') or '-'}")
        out(f"  cocina:    exclusiva {_TRI.get(suggestion.get('kitchen_exclusive'), 'sin dato')}"
            f" · preparación {suggestion.get('celiac_prep') or 'sin dato'}")
    if reports:
        for r in _safe(lambda: db.fetch_recent_negative_reports(p["id"], days=WARNING_DAYS)):
            out(f"  reporte:   {r.get('created_at')} · {report_line(r)}")


def _safe(fn, default=()):
    try:
        return fn() or default
    except Exception:  # noqa: BLE001 - one missing context must not hide the rest of the queue
        return default


def _print_suggestions(rows: list[dict], out) -> None:
    for s in rows:
        out("")
        out(f"  id:        {s.get('id')}")
        out(f"  lugar:     {s.get('name')} — {s.get('address')} · {s.get('city')}, {s.get('country')}")
        out(f"  enviado:   {s.get('created_at')} · categoría {s.get('category') or '-'} · link {s.get('evidence_url') or '-'}")
        out(f"  nota:      {s.get('notes') or '-'}")
        out(f"  cocina:    exclusiva {_TRI.get(s.get('kitchen_exclusive'), 'sin dato')}"
            f" · preparación {s.get('celiac_prep') or 'sin dato'}")
        out("  → corregí la ubicación con: --locate ID --lat <lat> --lng <lng> [--address '...'] --apply")


def list_queues(db, args, out) -> int:
    only = [k for k in ("pending_100", "needs_review", "suggestions", "warnings") if getattr(args, k)]
    show_all = not only
    if show_all or args.pending_100:
        rows = db.fetch_places_for_admin(
            None, flag=PENDING_ADMIN_FLAG, region=args.region, city=args.city, country=args.country,
            limit=args.limit, offset=args.offset,
        )
        out(f"== 100% pendientes de tu confirmación: {len(rows)} ==")
        for p in rows:
            _print_place(db, p, out)
    if show_all or args.needs_review:
        rows = db.fetch_places_for_admin(
            "needs_review", exclude_flag=None if args.include_reviewed else REVIEWED_NO_EVIDENCE_FLAG,
            region=args.region, city=args.city, country=args.country, limit=args.limit, offset=args.offset,
        )
        skipped = "" if args.include_reviewed else f" (sin los «{REVIEWED_NO_EVIDENCE_FLAG}»: --include-reviewed los muestra)"
        out(f"== En revisión humana (needs_review), los {len(rows)} más viejos{skipped} ==")
        for p in rows:
            _print_place(db, p, out)
    if show_all or args.suggestions:
        rows = db.fetch_suggestions_by_status("needs_location", limit=args.limit)
        out(f"== Sugerencias sin ubicar: {len(rows)} ==")
        _print_suggestions(rows, out)
    if show_all or args.warnings:
        rows = db.fetch_places_for_admin(
            None, warned_since=_warned_since(), region=args.region, city=args.city, country=args.country,
            limit=args.limit, offset=args.offset,
        )
        out(f"== Lugares reportados por la comunidad (últimos {WARNING_DAYS} días): {len(rows)} ==")
        for p in rows:
            _print_place(db, p, out, reports=True)
    return 0


def _header(kind: str, note: str, place: dict) -> str:
    conf = place.get("validation_confidence")
    return (
        f"{kind} ({date.today().isoformat()}, review_queue): {note.strip()}. "
        f"El Validator había dejado: {place.get('status')}"
        f"{f' @ {conf}' if conf is not None else ''}."
    )


def admin_evidence_text(note: str, quote: str | None = None, citations=()) -> str:
    """The text of the ``admin`` row a manual review leaves in ``place_evidence``: the decision and the literal quotes."""
    text = f"Revisión manual ({date.today().isoformat()}, review_queue): {note.strip()}."
    if quote:
        text = text[:-1] + f". Cita: «{quote.strip()}»"
    cited = [c for c in citations if c.get("text") and not _OWNER_HEALTH_RE.search(c["text"])]
    if cited:
        text += " Citas del reporte: " + "; ".join(f"«{c['text']}» ({c.get('url')})" for c in cited)
    return text[:ADMIN_EVIDENCE_MAX]


def _save_evidence(db, place_id: str, rows: list[dict], out) -> bool:
    try:
        for row in rows:
            db.add_place_evidence(place_id, row["source"], row["text"], row.get("url"))
    except Exception:  # noqa: BLE001 - a manual decision without its evidence is not made
        out("No se pudo guardar la evidencia; el lugar no se cambió.")
        return False
    return True


def map_change(before: str | None, after: str) -> str:
    """What a status change does to the public map: only ``approved`` places are shown."""
    if before != "approved" and after == "approved":
        return " (entra al mapa)"
    if before == "approved" and after != "approved":
        return " (sale del mapa)"
    return ""


def _without_queue_flags(place: dict) -> list:
    return [f for f in (place.get("flags") or []) if f not in QUEUE_FLAGS]


def _print_evidence(rows, out) -> None:
    for row in rows or []:
        out(f"  evidencia [{row['source']}]: {row['text']} {row.get('url') or ''}".rstrip())


def approve(db, place_id: str, level: str, note: str, apply: bool, out, evidence: list[dict] | None = None) -> int:
    """APROBACIÓN MANUAL. ``evidence`` (place_evidence rows) is saved first; if it fails the place is not touched."""
    place = db.fetch_place_by_id(place_id)
    if not place:
        out(f"No existe el lugar {place_id}.")
        return 1
    current = place.get("safety_level")
    if level == "100":
        safety = "gluten_free_100"
    else:  # "options": keep the finer internal level when it already is one of the two option levels
        safety = current if current in ("celiac_friendly", "options_available") else "options_available"
    old_notes = (place.get("validation_notes") or "").strip()
    header = _header("APROBACIÓN MANUAL", note, place)
    patch = {
        "status": "approved",
        "safety_level": safety,
        "flags": _without_queue_flags(place),
        "validation_notes": f"{header}\n\n{old_notes}" if old_notes else header,
    }
    lowers_100 = current == "gluten_free_100" and safety != current
    out(f"{place.get('name')}: {place.get('status')} → approved{map_change(place.get('status'), 'approved')} · {LEVEL_LABELS.get(safety)}"
        f"{' (BAJA de 100%)' if lowers_100 else ''}")
    out(f"  nota: {header}")
    _print_evidence(evidence, out)
    if not apply:
        out("DRY RUN — agregá --apply para escribir.")
        return 0
    if evidence and not _save_evidence(db, place_id, evidence, out):
        return 1
    db.update_place(place_id, patch, **({"lower_100": True} if lowers_100 else {}))
    out("Listo.")
    return 0


def discard(db, place_id: str, note: str, apply: bool, out, reason: str | None = None, other: str | None = None,
            evidence: list[dict] | None = None) -> int:
    place = db.fetch_place_by_id(place_id)
    if not place:
        out(f"No existe el lugar {place_id}.")
        return 1
    old_notes = (place.get("validation_notes") or "").strip()
    why = f"{DISCARD_REASONS[reason].format(other=other)}: {note.strip()}" if reason else note
    header = _header("DESCARTE MANUAL", why, place)
    # --pending-100 has no status filter, so a discarded place would stay in that queue for good.
    out(f"{place.get('name')}: {place.get('status')} → discarded{map_change(place.get('status'), 'discarded')}")
    out(f"  nota: {header}")
    _print_evidence(evidence, out)
    if not apply:
        out("DRY RUN — agregá --apply para escribir.")
        return 0
    if evidence and not _save_evidence(db, place_id, evidence, out):
        return 1
    db.update_place(
        place_id,
        {
            "status": "discarded",
            "flags": _without_queue_flags(place),
            "validation_notes": f"{header}\n\n{old_notes}" if old_notes else header,
        },
    )
    out("Listo.")
    return 0


def mark_reviewed(db, ids: list[str], note: str | None, apply: bool, out) -> int:
    """«Revisado sin evidencia»: the place stays in needs_review, off the map, with a fixed flag and a dated line in its notes, so
    the next batches skip it. It is not a decision on its level and protects nothing (it is not a manual-override header)."""
    line = f"REVISIÓN SIN EVIDENCIA ({date.today().isoformat()}, review_queue): {(note or DEFAULT_REVIEWED_NOTE).strip()}."
    marked = refused = 0
    for pid in ids:
        place = db.fetch_place_by_id(pid)
        if not place:
            out(f"  RECHAZADO {pid}: no existe el lugar")
        elif place.get("status") != "needs_review":
            out(f"  RECHAZADO {pid} ({place.get('name')}): no está en needs_review ({place.get('status')})")
        elif REVIEWED_NO_EVIDENCE_FLAG in (place.get("flags") or []):
            out(f"  RECHAZADO {pid} ({place.get('name')}): ya está marcado «{REVIEWED_NO_EVIDENCE_FLAG}»")
        else:
            old_notes = (place.get("validation_notes") or "").strip()
            out(f"  {place.get('name')}: queda en needs_review con «{REVIEWED_NO_EVIDENCE_FLAG}»")
            if apply:
                db.update_place(pid, {
                    "flags": [*(place.get("flags") or []), REVIEWED_NO_EVIDENCE_FLAG],
                    "validation_notes": f"{line}\n\n{old_notes}" if old_notes else line,
                })
            marked += 1
            continue
        refused += 1
    out(f"  nota: {line}")
    if not apply:
        out(f"DRY RUN — {marked} se marcarían, {refused} rechazados. Agregá --apply para escribir.")
    else:
        out(f"Listo: {marked} marcados, {refused} rechazados.")
    return 1 if refused else 0


def _load_report(path: str):
    """(report, None) or (None, why not). A report is what scripts/find_evidence writes."""
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError) as exc:
        return None, f"No se pudo leer el reporte {path}: {exc}"
    rows = data.get("places") if isinstance(data, dict) else None
    if not isinstance(rows, list) or not all(isinstance(r, dict) and r.get("place_id") and r.get("proposal") in PROPOSALS for r in rows):
        return None, f"El reporte {path} no tiene el formato de scripts/find_evidence (places con place_id y proposal)."
    return data, None


def _print_proposal(r: dict, out) -> None:
    out("")
    out(f"  id:        {r['place_id']}")
    out(f"  lugar:     {r.get('name')} · {r.get('city')}, {r.get('country')} · {r.get('category')} · links: {r.get('link_kind')}")
    out(f"  propuesta: {proposal_label(r)}")
    out(f"  motivo:    {'; '.join(r.get('reasons') or []) or '-'}")
    for c in r.get("citations") or []:
        out(f"  cita:      «{c.get('text')}»")
        out(f"             {c.get('url')} · {c.get('source_kind')} · {verification_label(c)} · señal de exclusividad: "
            f"{'sí' if c.get('has_signal') else 'no'} · alcance: {c.get('alcance')}")
        if c.get("terminos"):
            out(f"             dice: {c['terminos']} · fecha de la fuente: {c.get('fecha_fuente') or 'sin fecha'}")
    for v in r.get("vetoes") or []:
        out(f"  veto del modelo: cita {v.get('cita')} ({v.get('tipo')}) — {v.get('motivo_modelo') or 'sin motivo'}")
    if r.get("possible_100"):
        q = r.get("possible_100_quote") or {}
        out(f"  posible 100: «{q.get('text')}» {q.get('url')} (frase que has_exclusive_signal no reconoce; no es una propuesta de 100)")


def list_proposals(path: str, only: str | None, out) -> int:
    data, err = _load_report(path)
    if err:
        out(err)
        return 2
    rows = data["places"]
    s = summarize(rows)
    out(f"== Propuestas de evidencia ({(data.get('meta') or {}).get('created_at', 'sin fecha')}) — nada de esto está en el mapa ==")
    out("  " + " · ".join(f"{k}: {s['por_propuesta'][k]}" for k in PROPOSALS)
        + f" · 100 · verificar en la fuente: {s['cien_verificar_en_la_fuente']} · posible 100: {s['posible_100']}")
    out("  insuficientes por lo que tiene el lugar: " + " · ".join(f"{k} {v}" for k, v in s["insuficientes_por_link"].items()))
    for proposal in ([only] if only else PROPOSALS):
        group = [r for r in rows if r["proposal"] == proposal]
        out(f"== {proposal}: {len(group)} ==")
        for r in group:
            _print_proposal(r, out)
        if not group or proposal == "insuficiente":
            continue
        block = [r for r in group if not needs_source_check(r)]
        single = [r for r in group if needs_source_check(r)]
        out("")
        if block:
            out(f"IDs {proposal}: " + " ".join(r["place_id"] for r in block))
        if single:
            out(f"IDs {proposal} · verificar en la fuente (de a uno, con --verified-source): " + " ".join(r["place_id"] for r in single))
    return 0


def accept_proposals(db, ids: list[str], path: str, apply: bool, out, verified_source: bool = False) -> int:
    """Confirm evidence proposals: the cited quotes become place_evidence (source 'web') and the place gets the same
    APROBACIÓN MANUAL as --approve. Only this admin command writes; a place that changed, was decided or has nothing to cite is refused.

    A "100 · verificar en la fuente" (no quote verified on its page) is never accepted in bulk: only alone, with --verified-source."""
    data, err = _load_report(path)
    if err:
        out(err)
        return 2
    by_id = {r["place_id"]: r for r in data["places"]}
    from_needs_review = (data.get("meta") or {}).get("queue") == "needs_review"
    accepted: list[str] = []
    refused: list[str] = []
    published: list[str] = []  # accepted places that were off the map (needs_review): accepting them publishes them

    def refuse(pid: str, name, why: str) -> None:
        refused.append(pid)
        out(f"  RECHAZADO {pid} ({name or '?'}): {why}")

    for pid in ids:
        entry = by_id.get(pid)
        if entry is None:
            refuse(pid, None, "no está en el reporte")
            continue
        name = entry.get("name")
        if entry["proposal"] == "insuficiente":
            refuse(pid, name, "propuesta insuficiente: no hay evidencia que aceptar (decidilo a mano con --approve o --discard)")
            continue
        if from_needs_review and entry["proposal"] == "100":
            refuse(pid, name, "un 100 de la cola needs_review nunca se acepta en bloque: revisá la fuente y aprobalo solo, con "
                              f"--approve {pid} --level 100 --note ... --evidence-from {path}")
            continue
        source_check = needs_source_check(entry)
        if source_check and not verified_source:
            refuse(pid, name, "100 · verificar en la fuente: ninguna cita está verificada en la página; abrí el link y aceptalo "
                              "solo, con --verified-source")
            continue
        place = db.fetch_place_by_id(pid)
        if not place:
            refuse(pid, name, "No existe el lugar")
        elif from_needs_review and place.get("status") != "needs_review":
            refuse(pid, name, f"ya no está en needs_review ({place.get('status')})")
        elif not from_needs_review and place.get("status") != "approved":
            refuse(pid, name, f"ya no está aprobado ({place.get('status')})")
        elif not from_needs_review and PENDING_ADMIN_FLAG not in (place.get("flags") or []):
            refuse(pid, name, "ya no está en la cola de 100% pendientes")
        elif manual_override_marker(place.get("validation_notes")):
            refuse(pid, name, "ya tiene una decisión manual: no la pisa una propuesta automática")
        elif place.get("updated_at") != entry.get("updated_at"):
            refuse(pid, name, "cambió después del reporte: volvé a buscar la evidencia")
        else:
            built = build_acceptance_note(entry)
            if built is None:
                health = any(_OWNER_HEALTH_RE.search(c.get("text") or "") for c in entry.get("citations") or [])
                refuse(pid, name, "la nota llevaría datos de salud de una persona" if health else "no tiene una cita utilizable")
                continue
            note, store = built
            cited = [c for c in entry.get("citations") or [] if isinstance(c, dict) and c.get("text") and c.get("url")]
            store = [*store, {"source": "admin", "url": store[0]["url"] if store else None,
                              "text": admin_evidence_text(f"aceptada desde el reporte de evidencia ({path}): {note}", citations=cited)}]
            level = "100" if entry["proposal"] == "100" else "options"
            current = place.get("safety_level")
            after = "gluten_free_100" if level == "100" else (current if current in ("celiac_friendly", "options_available") else "options_available")
            label_from, label_to = LEVEL_LABELS.get(current, current), LEVEL_LABELS.get(after, after)
            status = place.get("status")
            moves = f"{status} → approved{map_change(status, 'approved')} · " if status != "approved" else ""
            out(f"  {name}: {moves}{label_from} → {label_to}{' (sin cambio)' if label_from == label_to else ''}")
            out(f"    nota: {note}")
            if source_check:
                out("    100 · verificar en la fuente: confirmaste que abriste el link (--verified-source); la nota cita solo la URL")
            web_rows = sum(1 for row in store if row["source"] == "web")
            out(f"    evidencia a guardar: {web_rows} fila(s) (source web) y 1 fila admin con las citas")
            if not apply:
                accepted.append(pid)
                if status != "approved":
                    published.append(pid)
                continue
            try:
                for row in store:
                    db.add_place_evidence(pid, row["source"], row["text"], row["url"])
            except Exception:  # noqa: BLE001 - without its evidence a place is not approved
                refuse(pid, name, "no se pudo guardar la evidencia; el lugar no se aprobó")
                continue
            approve(db, pid, level, note, True, out)
            accepted.append(pid)
            if status != "approved":
                published.append(pid)

    if not apply:
        out(f"DRY RUN — {len(accepted)} se aceptarían ({len(published)} se publicarían en el mapa), {len(refused)} rechazados. "
            "Agregá --apply para escribir.")
    else:
        if accepted:
            db.insert_agent_log("validator", "accept_evidence_proposals", {"accepted": accepted, "refused": refused}, status="success")
        out(f"Listo: {len(accepted)} aceptados ({len(published)} publicados en el mapa), {len(refused)} rechazados.")
    return 1 if refused else 0


def clear_warning(db, place_id: str, apply: bool, out) -> int:
    out(f"Se quitaría el aviso 'reportado por la comunidad' de {place_id}.")
    if not apply:
        out("DRY RUN — agregá --apply para escribir.")
        return 0
    db.set_community_warning(place_id, None)
    out("Listo.")
    return 0


def locate(db, suggestion_id: str, lat: float, lng: float, address: str | None, apply: bool, out) -> int:
    """Place a suggestion the promoter could not geocode, with coordinates the admin checked.

    The place goes in as 'pending' (address_only), like any other suggestion: the next Validator
    run judges it, or the admin approves it with --approve.
    """
    s = db.fetch_suggestion_by_id(suggestion_id)
    if not s:
        out(f"No existe la sugerencia {suggestion_id}.")
        return 1
    if s.get("status") != "needs_location":
        out(f"La sugerencia está en '{s.get('status')}', no en 'needs_location'.")
        return 1
    candidate = {
        "name": s["name"],
        "lat": lat,
        "lng": lng,
        "address": address or s.get("address"),
        "city": s["city"],
        "country": s["country"],
        "category": s.get("category") or "restaurant",
        "safety_level": "options_available",
        "source": "user",
        "external_id": None,
        "social_url": s.get("evidence_url"),
        "geocode_method": "address_only",
    }
    out(f"Se cargaría '{s['name']}' en ({lat}, {lng}) como pendiente · {_maps_link(candidate)}")
    if not apply:
        out("DRY RUN — agregá --apply para escribir.")
        return 0
    row = db.insert_place_candidate(candidate)
    if not row:
        out("No se insertó (¿coordenadas fuera de Uruguay/Argentina?).")
        return 1
    db.update_suggestion_status(suggestion_id, "promoted", row.get("id"))
    try:
        db.add_place_evidence(row.get("id"), "user", s.get("notes"), s.get("evidence_url"))
    except Exception:  # noqa: BLE001 - evidence is best-effort
        out("Aviso: no se pudo guardar la nota como evidencia.")
    out(f"Listo: lugar {row.get('id')} (pending). Aprobalo con --approve si lo conocés.")
    return 0


def _admin_evidence(args, place_id: str, out) -> list[dict] | None:
    """The place_evidence rows of a manual decision: the report's citations of that place (source web) and one admin row with the
    note and the literal quotes. [] when none was asked for; None when --evidence-from cannot be used."""
    citations: list[dict] = []
    rows: list[dict] = []
    if args.evidence_from:
        data, err = _load_report(args.evidence_from)
        if err:
            out(err)
            return None
        entry = next((r for r in data["places"] if r["place_id"] == place_id), None)
        if entry is None:
            out(f"El lugar {place_id} no está en el reporte {args.evidence_from}.")
            return None
        citations = [c for c in entry.get("citations") or [] if isinstance(c, dict) and c.get("text") and c.get("url")]
        if not citations:
            out(f"El reporte no tiene citas de {place_id}: usá --evidence con la cita literal.")
            return None
        built = build_acceptance_note({**entry, "proposal": "options"})
        rows = list(built[1]) if built else []
    if not (args.evidence or citations):
        return []
    url = args.evidence_url or (citations[0]["url"] if citations else None)
    rows.append({"source": "admin", "text": admin_evidence_text(args.note or "", args.evidence, citations), "url": url})
    return rows


def run(db, args, out=print) -> int:
    if args.accept_proposals:
        bad = next((i for i in args.accept_proposals if not _UUID.match(i)), None)
        if bad:
            out(f"Id inválido (se espera un uuid): {bad}")
            return 2
        if not args.report:
            out("Falta --report ARCHIVO (el reporte de scripts/find_evidence del que salen las propuestas).")
            return 2
        if args.verified_source and len(args.accept_proposals) != 1:
            out("--verified-source es para un solo lugar: abrí el link de la fuente y aceptalo de a uno.")
            return 2
        return accept_proposals(db, args.accept_proposals, args.report, args.apply, out, verified_source=args.verified_source)
    if args.proposals:
        return list_proposals(args.proposals, args.only, out)
    if args.mark_reviewed:
        bad = next((i for i in args.mark_reviewed if not _UUID.match(i)), None)
        if bad:
            out(f"Id inválido (se espera un uuid): {bad}")
            return 2
        if args.note and _OWNER_HEALTH_RE.search(args.note):
            out("La nota va a una columna pública: no escribas datos de salud de personas (p. ej. que el dueño es celíaco).")
            return 2
        return mark_reviewed(db, args.mark_reviewed, args.note, args.apply, out)
    target = args.approve or args.discard or args.clear_warning
    if target and not _UUID.match(target):
        out(f"Id inválido (se espera un uuid): {target}")
        return 2
    if args.locate and not _UUID.match(args.locate):
        out(f"Id inválido (se espera un uuid): {args.locate}")
        return 2
    if (args.approve or args.discard) and not (args.note or "").strip():
        out("Falta --note: toda decisión manual queda explicada (nunca en silencio).")
        return 2
    if args.note and _OWNER_HEALTH_RE.search(args.note):
        out("La nota va a una columna pública: no escribas datos de salud de personas (p. ej. que el dueño es celíaco).")
        return 2
    if (args.evidence or args.evidence_from or args.evidence_url) and not (args.approve or args.discard):
        out("--evidence / --evidence-url / --evidence-from van con --approve o --discard.")
        return 2
    if args.evidence_url and not args.evidence:
        out("--evidence-url acompaña a --evidence (la cita literal).")
        return 2
    if args.evidence and _OWNER_HEALTH_RE.search(args.evidence):
        out("La cita va a place_evidence: no guardes datos de salud de personas.")
        return 2
    if args.approve or args.discard:
        evidence = _admin_evidence(args, args.approve or args.discard, out)
        if evidence is None:
            return 2
    if args.approve:
        if args.level not in ("100", "options"):
            out("Falta --level 100 u --level options.")
            return 2
        if not evidence:
            out("Aviso: sin --evidence ni --evidence-from no queda la fila admin en place_evidence que pide la regla de revisión "
                "manual (CLAUDE.md).")
        return approve(db, args.approve, args.level, args.note, args.apply, out, evidence=evidence)
    if args.discard:
        if args.duplicate_of and args.reason != "duplicado":
            out("--duplicate-of va solo con --reason duplicado.")
            return 2
        if not args.reason:
            out("Falta --reason (cerrado, no_es_comercio, evidencia_contraria o duplicado): un descarte lleva un motivo concreto.")
            return 2
        if args.reason == "duplicado":
            other = args.duplicate_of or ""
            if not _UUID.match(other) or other.lower() == args.discard.lower():
                out("--reason duplicado necesita --duplicate-of con el id (uuid) de OTRO lugar: el que queda.")
                return 2
            if not db.fetch_place_by_id(other):
                out(f"No existe el lugar {other} (--duplicate-of).")
                return 1
        return discard(db, args.discard, args.note, args.apply, out, reason=args.reason, other=args.duplicate_of,
                       evidence=evidence)
    if args.clear_warning:
        return clear_warning(db, args.clear_warning, args.apply, out)
    if args.locate:
        if args.lat is None or args.lng is None:
            out("Falta --lat y --lng.")
            return 2
        return locate(db, args.locate, args.lat, args.lng, args.address, args.apply, out)
    return list_queues(db, args, out)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pending-100", action="store_true", help="places awaiting your 100%% confirmation")
    parser.add_argument("--needs-review", action="store_true", help="the needs_review queue, oldest first")
    parser.add_argument("--suggestions", action="store_true", help="suggestions whose address could not be placed")
    parser.add_argument("--warnings", action="store_true", help="places with a recent community report")
    parser.add_argument("--region", help="filter the lists by department / province (exact canonical name, e.g. Montevideo)")
    parser.add_argument("--include-reviewed", action="store_true",
                        help="with --needs-review: also the places marked 'revisado sin evidencia'")
    parser.add_argument("--city", help="filter the lists by city")
    parser.add_argument("--country", help="filter the lists by country (Uruguay, Argentina)")
    parser.add_argument("--limit", type=int, default=15)
    parser.add_argument("--offset", type=int, default=0, help="skip this many places (next page of a long list)")
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--approve", metavar="PLACE_ID")
    actions.add_argument("--discard", metavar="PLACE_ID")
    actions.add_argument("--clear-warning", metavar="PLACE_ID")
    actions.add_argument("--locate", metavar="SUGGESTION_ID")
    actions.add_argument("--mark-reviewed", nargs="+", metavar="PLACE_ID",
                         help="needs_review places with no evidence to decide: flag 'revisado sin evidencia' (they stay off the map)")
    actions.add_argument("--accept-proposals", nargs="+", metavar="PLACE_ID",
                         help="confirm evidence proposals from a find_evidence report (needs --report)")
    parser.add_argument("--proposals", metavar="REPORT", help="read a find_evidence report: counts, citations and the ids to accept")
    parser.add_argument("--only", choices=list(PROPOSALS), help="with --proposals: one kind of proposal")
    parser.add_argument("--report", metavar="REPORT", help="the find_evidence report --accept-proposals reads")
    parser.add_argument("--verified-source", action="store_true",
                        help="with --accept-proposals and ONE id: you opened the link of a '100 · verificar en la fuente' and confirm it")
    parser.add_argument("--level", choices=["100", "options"])
    parser.add_argument("--note", help="why (goes to the public validation_notes; no health data)")
    parser.add_argument("--reason", choices=list(DISCARD_REASONS), help="with --discard: why (required)")
    parser.add_argument("--duplicate-of", metavar="PLACE_ID", help="with --reason duplicado: the place that stays")
    parser.add_argument("--evidence", help="with --approve / --discard: the literal quote for the admin row in place_evidence")
    parser.add_argument("--evidence-url", help="with --evidence: where the quote is")
    parser.add_argument("--evidence-from", metavar="REPORT",
                        help="with --approve / --discard: save this place's citations of a find_evidence report as its evidence")
    parser.add_argument("--lat", type=float)
    parser.add_argument("--lng", type=float)
    parser.add_argument("--address")
    parser.add_argument("--apply", action="store_true", help="write to the database (default: dry run)")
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
    db = SupabaseClient(settings.supabase_url, settings.supabase_service_role_key)
    return run(db, args)


if __name__ == "__main__":
    raise SystemExit(main())
