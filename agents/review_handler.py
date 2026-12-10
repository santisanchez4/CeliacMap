"""Community reports — automatic re-evaluation trigger (ADR-004).

Triggered by a GitHub repository_dispatch event fired from the Supabase
Edge Function (supabase/functions/place-report-created/) when a negative
community report lands on an already-approved place — never by the
monthly cron, and never for 'positive' reports (see ADR-004). Also driven
directly by .sweep(), the monthly pipeline stage that re-drives anything
the real-time webhook path left stuck (Supabase Database Webhooks do not
auto-retry on a non-2xx response or a timeout).

Re-evaluates a single approved place after a negative report arrives,
combining the original evidence with the report through the *same*
Validator rubric (RUBRIC, ValidatorAgent._normalize) — zero duplicated
rubric/gate logic, same reuse pattern as outreach_reply_handler.py.
What the report DOES to the map (owner decision 2026-09-24, audit plan step 7)
no longer follows the model's verdict directly — one anonymous report could hide
any place:

- 1 or 2 distinct negative reports in 30 days: the place stays on the map with a
  public warning (``places.community_warning_at``, "reportado por la comunidad").
- 3 distinct reports in 30 days (``REPORTS_TO_HIDE``), or ONE report the model judges
  a credible contamination / symptoms report: ``status='needs_review'`` (off the map)
  until the admin reviews it.

A report never changes the safety level (ADR-014, owner decision 2026-12-09): taking a place
off the map sends it to the admin, who decides the level. It never erases or overturns an
admin's manual decision either (audit plan step 3).

A report sent from a place's card carries a reason (ADR-014) and never goes to the model:
- «No es 100%» (not_100): public warning + admin; never takes the place off the map.
- «Ya no tiene opciones» (no_gf_options) / «Cerró o se mudó» (closed_moved): public warning +
  admin; the third distinct one in 30 days takes the place off the map.
- «Dirección, horario o teléfono incorrecto» (wrong_info) / «Otro» (other): only the admin.
A report without a reason (the «Contanos» form, the chat) follows the flow above.
"""

from __future__ import annotations

import argparse
import logging
from datetime import date, datetime, timezone

from agents.base import BaseAgent
from agents.clients.llm import LLMClient
from agents.clients.supabase_client import SupabaseClient
from agents.manual_overrides import manual_override_marker
from agents.validator_agent import RUBRIC, ValidatorAgent

logger = logging.getLogger("celiacmap.agent")

# Only an approved place can be automatically re-evaluated by a report
# (ADR-004 point 2). A place already moved by an earlier report in the
# same batch (needs_review/discarded) is left alone — no re-triggering.
ACTIONABLE_STATUSES = ("approved",)

# Owner decision 2026-09-24: the third distinct negative report in 30 days hides a place.
REPORTS_TO_HIDE = 3
REPORT_WINDOW_DAYS = 30
# ADR-014: what each reason of a card report does. An unknown reason only reaches the admin.
WARNING_REASONS = ("not_100", "no_gf_options", "closed_moved")
HIDING_REASONS = ("no_gf_options", "closed_moved")
# The reports that count towards taking a place off the map: those two reasons and the reports
# without a reason (the form and the chat), never «No es 100%», a wrong phone or «Otro».
COUNTED_FOR_HIDING = HIDING_REASONS + (None,)
REASON_TEXT = {
    "not_100": "No es 100% sin gluten (también usan gluten)",
    "no_gf_options": "Ya no tiene opciones sin gluten",
    "closed_moved": "Cerró o se mudó",
    "wrong_info": "Dirección, horario o teléfono incorrecto",
    "other": "Otro",
}


def report_line(report: dict) -> str:
    """One report for the admin (email digest, review queue): its reason, if any, and its note."""
    note = (report.get("description") or "").strip()
    reason = report.get("reason")
    if not reason:
        return note or "(sin nota)"
    return f"{REASON_TEXT.get(reason, reason)}: {note or '(sin nota)'}"


def _build_report_prompt(
    place: dict,
    reviews: list[dict],
    report_description: str,
    claims: list[dict] | None = None,
    evidence: list[dict] | None = None,
) -> str:
    base = ValidatorAgent._build_user_prompt(place, reviews, claims, evidence)
    return (
        f"{base}\n\n"
        "Reporte directo de la comunidad (no verificado; puede ser un caso "
        "aislado, un error, o mal intencionado — pesar con la misma cautela "
        "que cualquier fuente sin verificar, nunca como confirmación "
        "automática):\n"
        f"{report_description}\n\n"
        "Además de los campos pedidos, agregá al JSON el campo "
        '"reporte_contaminacion_creible": true si el reporte describe contaminación '
        "con gluten o síntomas después de comer en el lugar Y te resulta creíble "
        "(concreto, coherente con el resto de la evidencia); en cualquier otro caso, false."
    )


class ReviewHandler(BaseAgent):
    name = "review_handler"

    def __init__(self, db: SupabaseClient, llm: LLMClient, model: str | None = None, notifier=None):
        super().__init__(db)
        self.llm = llm
        self.model = model
        self.validator = ValidatorAgent(db, llm)  # reused only for ._normalize()
        self.notifier = notifier  # AdminNotifier or None (audit plan step 9)

    def _alert_admin(self, place: dict, description: str, v: dict, hide: bool,
                     contamination: bool, distinct_reports: int) -> None:
        if not self.notifier:
            return
        name = place.get("name") or place.get("id")
        where = ", ".join(x for x in (place.get("city"), place.get("country")) if x)
        if hide:
            subject = f"URGENTE: retirado del mapa por reportes — {name}"
            outcome = ("Salió del mapa (needs_review): "
                       + ("reporte creíble de contaminación o síntomas." if contamination
                          else f"{distinct_reports} reportes distintos en {REPORT_WINDOW_DAYS} días."))
        else:
            subject = f"Reporte negativo — {name} (aviso en el mapa)"
            outcome = (f"Sigue en el mapa con el aviso 'Reportado por la comunidad' "
                       f"({distinct_reports} de {REPORTS_TO_HIDE} reportes para sacarlo).")
        text = "\n".join([
            f"Lugar: {name} — {where}",
            f"Nivel: {place.get('safety_level')} · id {place.get('id')}",
            "",
            outcome,
            "",
            "Reporte (no verificado, no se publica):",
            description,
            "",
            f"Re-evaluación del Validator: {v.get('verdict')} @ {v.get('confidence')}",
            v.get("reason") or "",
            f"Flags: {', '.join(v.get('flags') or []) or '-'}",
            f"Sugiere: {v.get('recommendation') or '-'}",
            "",
            "Qué podés hacer:",
            "  python -m scripts.review_queue --warnings",
            f"  python -m scripts.review_queue --clear-warning {place.get('id')} --apply   # si el reporte no aplica",
            f"  python -m scripts.review_queue --approve {place.get('id')} --level options --note \"...\" --apply",
        ])
        self.notifier.urgent(subject, text, agent=self.name, place_id=place.get("id"))

    def handle(self, place_id: str, report_id: str) -> dict:
        # Atomic claim (CAS: status new/dispatched -> processing). This is
        # the ONE guard that makes the real-time webhook path and the
        # monthly sweep (see .sweep() below) safe to race against each
        # other: whichever call reaches this UPDATE first wins and
        # proceeds; the other gets False back and exits immediately,
        # never calling the LLM or touching `places`.
        if not self.db.claim_place_report(report_id):
            self.log(
                "review_already_claimed",
                {"place_id": place_id, "report_id": report_id},
                status="success",
                place_id=place_id,
            )
            return {"skipped": "already claimed"}

        place = self.db.fetch_place_by_id(place_id)
        if not place:
            self.log("review_unknown_place", {"place_id": place_id}, status="error")
            return {"skipped": "place not found"}

        if place.get("status") not in ACTIONABLE_STATUSES:
            self.db.update_place_report_status(report_id, "skipped")
            self.log(
                "review_skipped_wrong_status",
                {"place_id": place_id, "report_id": report_id, "status": place.get("status")},
                status="success",
                place_id=place_id,
            )
            return {"skipped": f"status={place.get('status')}"}

        report = self.db.fetch_place_report_by_id(report_id)
        if not report:
            self.db.update_place_report_status(report_id, "error")
            self.log(
                "review_no_report_content",
                {"place_id": place_id, "report_id": report_id},
                status="error",
                place_id=place_id,
            )
            return {"skipped": "no report content"}

        # Defense in depth, mirrors ACTIONABLE_STATUSES above: the Edge
        # Function and the sweep's own SQL filter already restrict dispatch
        # to report_type='negative', but this handler re-checks it too
        # rather than trusting the caller blindly (same precedent as the
        # redundant place.status check just above).
        report_type = report.get("report_type")
        if report_type != "negative":
            self.db.update_place_report_status(report_id, "skipped")
            self.log(
                "review_skipped_wrong_report_type",
                {"place_id": place_id, "report_id": report_id, "report_type": report_type},
                status="success",
                place_id=place_id,
            )
            return {"skipped": f"report_type={report_type}"}

        reason = report.get("reason")
        if reason:
            return self._handle_reason(place, report_id, reason, (report.get("description") or "").strip())

        description = (report.get("description") or "").strip()
        if not description:
            self.db.update_place_report_status(report_id, "error")
            self.log(
                "review_no_report_content",
                {"place_id": place_id, "report_id": report_id},
                status="error",
                place_id=place_id,
            )
            return {"skipped": "no report content"}

        try:
            reviews = self.db.fetch_reviews_for_place(place_id)
        except Exception:  # noqa: BLE001 - review context is best-effort
            logger.exception("fetching review context failed for %s", place_id)
            reviews = []

        try:
            claims = list(self.db.fetch_community_claims(place_id) or [])
        except Exception:  # noqa: BLE001 - claims context is best-effort
            logger.exception("fetching community claims failed for %s", place_id)
            claims = []

        try:
            evidence = list(self.db.fetch_place_evidence(place_id) or [])
        except Exception:  # noqa: BLE001 - evidence context is best-effort
            logger.exception("fetching evidence failed for %s", place_id)
            evidence = []

        prompt = _build_report_prompt(place, reviews, description, claims, evidence)

        try:
            raw_verdict = self.llm.complete_json(RUBRIC, prompt, model=self.model)
            v = self.validator._normalize(
                raw_verdict, place, claims, reviews=reviews, evidence=evidence
            )
        except Exception as exc:  # noqa: BLE001
            self.db.update_place_report_status(report_id, "error")
            logger.exception("report re-evaluation failed for %s", place_id)
            self.log(
                "review_evaluate_failed",
                {"place_id": place_id, "report_id": report_id, "error": str(exc)},
                status="error",
                place_id=place_id,
            )
            return {"skipped": "evaluation failed"}

        contamination = raw_verdict.get("reporte_contaminacion_creible") is True
        try:
            distinct_reports = int(
                self.db.fetch_recent_negative_report_count(
                    place_id, days=REPORT_WINDOW_DAYS, reasons=COUNTED_FOR_HIDING
                )
            )
        except Exception:  # noqa: BLE001 - count once, conservatively, if the read fails
            logger.exception("counting recent reports failed for %s", place_id)
            distinct_reports = 1
        hide = contamination or distinct_reports >= REPORTS_TO_HIDE
        manual = manual_override_marker(place.get("validation_notes"))

        try:
            if hide:
                reason = (
                    "reporte creíble de contaminación o síntomas"
                    if contamination
                    else f"{distinct_reports} reportes negativos distintos en {REPORT_WINDOW_DAYS} días"
                )
                header = (
                    f"RETIRADO DEL MAPA POR REPORTES ({date.today().isoformat()}): {reason}. "
                    f"Re-evaluación del Validator: {v['reason'] or 'sin detalle'}"
                )
                old_notes = (place.get("validation_notes") or "").strip()
                self.db.update_place_validation(
                    place_id,
                    status="needs_review",
                    # An admin's number stays the admin's (never deflated to match the report).
                    confidence=None if manual else v["confidence"],
                    # The previous notes (and any manual-override record) are kept below.
                    notes=f"{header}\n\n{old_notes}" if old_notes else header,
                    category=None if manual else v["category"],
                    # A report never changes the label (ADR-014): the admin decides it on review.
                    safety_level=None,
                    flags=v["flags"],
                    recommendation=v["recommendation"],
                )
                db_status = "needs_review"
            else:
                # Stays on the map, with the public warning. The model's assessment is kept
                # in agent_log for the admin; the place's validation columns are untouched.
                self.db.set_community_warning(place_id, datetime.now(timezone.utc).isoformat())
                db_status = place.get("status") or "approved"
            self.db.update_place_report_status(report_id, "processed")
        except Exception as exc:  # noqa: BLE001
            logger.exception("persisting report verdict failed for %s", place_id)
            self.log(
                "review_persist_failed",
                {"place_id": place_id, "report_id": report_id, "error": str(exc)},
                status="error",
                place_id=place_id,
            )
            return {"skipped": "persist failed"}

        self.log(
            "review_evaluated",
            {
                "place_id": place_id,
                "report_id": report_id,
                "verdict": v["verdict"],
                "status": db_status,
                "outcome": "hidden" if hide else "warning",
                "contamination_credible": contamination,
                "distinct_reports_30d": distinct_reports,
                "manual_override": bool(manual),
                "reasoning": v["reason"],
                "flags": v["flags"],
                "recommendation": v["recommendation"],
            },
            status="success",
            place_id=place_id,
        )
        self._alert_admin(place, description, v, hide, contamination, distinct_reports)
        return {"place_id": place_id, "status": db_status, "outcome": "hidden" if hide else "warning"}

    def _hide(self, place: dict, why: str) -> None:
        """Off the map (needs_review) until the admin reviews it. Only the status and a header on
        top of the notes change: the level, confidence and category stay as they are."""
        header = f"RETIRADO DEL MAPA POR REPORTES ({date.today().isoformat()}): {why}."
        old_notes = (place.get("validation_notes") or "").strip()
        self.db.update_place_validation(
            place["id"],
            status="needs_review",
            notes=f"{header}\n\n{old_notes}" if old_notes else header,
        )

    def _handle_reason(self, place: dict, report_id: str, reason: str, note: str) -> dict:
        """A report from a place's card (ADR-014): routed by its reason, never sent to the model."""
        place_id = place["id"]
        known = reason in REASON_TEXT
        warns = reason in WARNING_REASONS
        distinct_reports = 0
        if reason in HIDING_REASONS:
            try:
                distinct_reports = int(
                    self.db.fetch_recent_negative_report_count(
                        place_id, days=REPORT_WINDOW_DAYS, reasons=COUNTED_FOR_HIDING
                    )
                )
            except Exception:  # noqa: BLE001 - count once, conservatively, if the read fails
                logger.exception("counting recent reports failed for %s", place_id)
                distinct_reports = 1
        hide = distinct_reports >= REPORTS_TO_HIDE
        outcome = "hidden" if hide else ("warning" if warns else "admin")

        try:
            if hide:
                self._hide(place, f"{distinct_reports} reportes distintos en {REPORT_WINDOW_DAYS} días "
                                  f"(último motivo: {REASON_TEXT[reason]})")
            elif warns:
                self.db.set_community_warning(place_id, datetime.now(timezone.utc).isoformat())
            self.db.update_place_report_status(report_id, "processed")
        except Exception as exc:  # noqa: BLE001
            logger.exception("persisting a reason report failed for %s", place_id)
            self.log(
                "review_persist_failed",
                {"place_id": place_id, "report_id": report_id, "error": str(exc)},
                status="error",
                place_id=place_id,
            )
            return {"skipped": "persist failed"}

        db_status = "needs_review" if hide else (place.get("status") or "approved")
        # The note may hold anything a person typed: it goes to the admin's email, never to agent_log.
        self.log(
            "review_reason_routed",
            {
                "place_id": place_id,
                "report_id": report_id,
                "reason": reason if known else "unknown",
                "outcome": outcome,
                "status": db_status,
                "distinct_reports_30d": distinct_reports,
            },
            status="success",
            place_id=place_id,
        )
        self._alert_admin_reason(place, reason, note, outcome, distinct_reports)
        return {"place_id": place_id, "status": db_status, "outcome": outcome, "reason": reason}

    def _alert_admin_reason(self, place: dict, reason: str, note: str, outcome: str,
                            distinct_reports: int) -> None:
        if not self.notifier:
            return
        name = place.get("name") or place.get("id")
        where = ", ".join(x for x in (place.get("city"), place.get("country")) if x)
        label = REASON_TEXT.get(reason, f"motivo desconocido ({reason})")
        if outcome == "hidden":
            subject = f"URGENTE: retirado del mapa por reportes — {name}"
            result = (f"Salió del mapa (needs_review): {distinct_reports} reportes distintos en "
                      f"{REPORT_WINDOW_DAYS} días. La etiqueta no cambió.")
        elif outcome == "warning":
            subject = f"Reporte: {label} — {name} (aviso en el mapa)"
            result = "Sigue en el mapa con el aviso 'Reportado por la comunidad'. La etiqueta no cambió."
            if reason in HIDING_REASONS:
                result += f" ({distinct_reports} de {REPORTS_TO_HIDE} reportes para sacarlo del mapa.)"
            else:
                result += " Este motivo nunca lo saca del mapa. El 100% lo decidís vos."
        else:
            subject = f"Reporte para revisar: {label} — {name}"
            result = "Sin aviso público y sin cambios en el lugar: solo para tu revisión."
        text = "\n".join([
            f"Lugar: {name} — {where}",
            f"Nivel: {place.get('safety_level')} · id {place.get('id')}",
            "",
            f"Motivo: {label}",
            result,
            "",
            "Nota (no verificada, no se publica):",
            note or "(sin nota)",
            "",
            "Qué podés hacer:",
            "  python -m scripts.review_queue --warnings",
            f"  python -m scripts.review_queue --clear-warning {place.get('id')} --apply   # si el reporte no aplica",
        ])
        self.notifier.urgent(subject, text, agent=self.name, place_id=place.get("id"))

    def sweep(self, limit: int = 50) -> dict:
        """Monthly safety net (8th pipeline stage): re-drive any negative
        report left stuck in 'new' or 'dispatched' because the real-time
        webhook path (Edge Function -> repository_dispatch -> this same
        handle()) never reached 'processed' — Supabase Database Webhooks
        do not auto-retry on a non-2xx response or a timeout, unlike the
        Resend webhook Etapa 2 of outreach relies on.

        Safe to call unconditionally on every monthly run, including when
        nothing is stuck (the common case): calling handle() on a report
        the real-time path already finished is a no-op, because
        claim_place_report() only succeeds from 'new'/'dispatched' — a
        'processed'/'skipped'/'error' report can't be re-claimed. Whether
        the associated place is still 'approved' is re-checked inside
        handle() itself (ACTIONABLE_STATUSES), so this sweep does not
        need its own place-status filter.
        """
        stuck = self.db.fetch_stuck_negative_reports(limit)
        processed = skipped = errors = already_claimed = 0
        for r in stuck:
            result = self.handle(r["place_id"], r["id"])
            if result.get("skipped") == "already claimed":
                # The real-time path won the race in between the sweep's
                # fetch and this call — not a sweep outcome, just a sign
                # the real-time path is working.
                already_claimed += 1
            elif "status" in result:
                processed += 1
            elif "skipped" in result:
                skipped += 1
            else:
                errors += 1

        summary = {
            "stuck_seen": len(stuck),
            "processed": processed,
            "skipped": skipped,
            "already_claimed": already_claimed,
            "errors": errors,
        }
        self.log("review_sweep_complete", summary, status="success")
        return summary


def main() -> int:
    """Run the review handler for one place (invoked by the GitHub Actions
    workflow triggered from the Supabase Edge Function)."""
    from config.settings import get_settings

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser()
    parser.add_argument("--place-id", required=True)
    parser.add_argument("--report-id", required=True)
    args = parser.parse_args()

    settings = get_settings()
    settings.require("supabase_url", "supabase_service_role_key", "anthropic_api_key")
    db = SupabaseClient(settings.supabase_url, settings.supabase_service_role_key)
    llm = LLMClient(settings.anthropic_api_key, settings.validator_model)

    from agents.admin_notify import build_notifier

    result = ReviewHandler(db, llm, notifier=build_notifier(settings, db)).handle(
        args.place_id, args.report_id
    )
    print("Review handled:", result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
