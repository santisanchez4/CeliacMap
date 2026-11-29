"""Phase 1 of ADR-012: how many approved places can move to an own-source location (docs/plans/PLAN-datos-propios.md §3).

READ-ONLY. It reads the approved places (service key, SELECT only) and asks Nominatim / OpenStreetMap, at most one request
per second, up to three questions per place:

1. the business (an OSM POI) by name + city / region, WITHOUT Google's coordinate;
2. the same search bounded to ±1 km around the stored point, i.e. WITH Google's coordinate (the plan's residual risk:
   measure how much the match rate changes between both);
3. the street address (structured lookup).

Each place gets one bucket per variant:
    P  its address comes from an own source we already hold (community suggestion, IM Montevideo registry, cadastre note);
    A  OSM finds the business, or the address at house-number level, within --auto-m of the stored point;
    M  manual review, with the reason (no match, street / area level only, or too far).

It writes a LOCAL report (JSON, CSV, markdown) under db/checks/own-data/ (git-ignored) and never writes to the database.
No paid call: Nominatim is free; nothing goes to Google, Anthropic or Tavily.

    python -m scripts.measure_own_data --dry-run --places 417     # no network: requests and time it would take
    python -m scripts.measure_own_data --max-calls 1300           # the real run (needs the admin's «dale»)
    python -m scripts.measure_own_data --limit 10 --max-calls 30  # a small run
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from agents.clients.geocoder import (
    CallBudgetExhausted,
    NominatimError,
    NominatimUnavailable,
    OsmMatch,
    haversine_m,
)

DEFAULT_OUT_DIR = "db/checks/own-data"
CALLS_PER_PLACE = 3
PLACE_COLUMNS = "id, name, address, city, region, country, lat, lng, source, external_id, geocode_method, validation_notes"
HISTOGRAM_EDGES = (10, 25, 50, 100, 200, 500)
REGISTRY_URL_MARK = "montevideo.gub.uy"
REGISTRY_TEXT_MARK = "Locales_Gluten_Free"
CADASTRE_MARKS = ("agesic", "catastro")
VARIANTS = ("sin_punto", "con_punto")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true", help="no network at all: print the requests and time a run would take")
    parser.add_argument("--places", type=int, help="with --dry-run: how many approved places to plan for")
    parser.add_argument("--max-calls", type=int, help="hard cap on Nominatim requests (required for a real run)")
    parser.add_argument("--limit", type=int, help="measure only the first N approved places (by id)")
    parser.add_argument("--ids", nargs="+", metavar="PLACE_ID", help="measure only these places")
    parser.add_argument("--auto-m", type=float, default=50.0, help="automatic up to this distance (metres)")
    parser.add_argument("--review-m", type=float, default=200.0, help="above --auto-m and up to this: review list")
    parser.add_argument("--radius-deg", type=float, default=0.01, help="half side of the box around the stored point (~1 km)")
    parser.add_argument("--interval", type=float, default=1.1, help="seconds between requests (never below 1.0)")
    parser.add_argument("--out-dir", default=DEFAULT_OUT_DIR)
    parser.add_argument("--cache", help="JSON cache of Nominatim answers (default: <out-dir>/nominatim-cache.json)")
    parser.add_argument("--label", help="name for the report files (default: the UTC timestamp)")
    return parser


def suggested_cap(places: int) -> int:
    return int(math.ceil(places * CALLS_PER_PLACE / 100.0) * 100)


def dry_run_text(places: int, args) -> str:
    calls = places * CALLS_PER_PLACE
    seconds = calls * args.interval
    return "\n".join([
        "Dry run — sin red: no se abrió la base ni Nominatim.",
        f"Lugares: {places} (pasado con --places; la cifra real sale de db/checks/2026-11-own-data-phase1.sql).",
        f"Pedidos a Nominatim: hasta {calls} ({CALLS_PER_PLACE} por lugar: POI sin punto, POI con punto, dirección).",
        "  Serán menos si hay lugares sin dirección o consultas repetidas (caché).",
        f"Intervalo: {args.interval:g} s entre pedidos, un solo hilo -> tiempo estimado: ~{math.ceil(seconds / 60)} min ({round(seconds)} s).",
        f"Umbrales: automático <= {args.auto_m:g} m; revisión {args.auto_m:g}–{args.review_m:g} m; manual > {args.review_m:g} m.",
        "Costo: 0 USD (Nominatim es gratuito; ninguna llamada a Google, Anthropic ni Tavily).",
        f"Corrida real (con «dale»): python -m scripts.measure_own_data --max-calls {suggested_cap(places)}",
    ])


# --- reading ------------------------------------------------------------------------------------------------------------

def load_places(db, *, ids: list[str] | None = None, limit: int | None = None) -> list[dict]:
    """Approved places plus the own-address signals. validation_notes and evidence texts are read only to compute a
    boolean, and dropped right away: nothing of them reaches the report."""
    places = db.fetch_all_rows("places", PLACE_COLUMNS, eq={"status": "approved"})
    if ids:
        wanted = set(ids)
        places = [p for p in places if p.get("id") in wanted]
    if limit is not None:
        places = places[:limit]

    community = {
        s.get("promoted_place_id")
        for s in db.fetch_all_rows("suggestions", "id, promoted_place_id, address")
        if s.get("promoted_place_id") and (s.get("address") or "").strip()
    }
    registry = {
        e.get("place_id")
        for e in db.fetch_all_rows("place_evidence", "id, place_id, url, text")
        if REGISTRY_URL_MARK in (e.get("url") or "").lower() or REGISTRY_TEXT_MARK in (e.get("text") or "")
    }
    out = []
    for p in places:
        notes = (p.pop("validation_notes", None) or "").lower()
        signals = []
        if p.get("id") in community:
            signals.append("comunidad")
        if p.get("id") in registry:
            signals.append("registro_oficial")
        if any(mark in notes for mark in CADASTRE_MARKS):
            signals.append("catastro")
        out.append({**p, "own_address_signals": signals})
    return out


# --- classification -----------------------------------------------------------------------------------------------------

def _distance(match: OsmMatch | None, point: tuple[float, float] | None) -> float | None:
    if match is None or point is None:
        return None
    return round(haversine_m(point, (match.lat, match.lng)), 1)


def classify_variant(
    poi: OsmMatch | None, address: OsmMatch | None, point: tuple[float, float] | None, auto_m: float, review_m: float
) -> tuple[str, str]:
    """(bucket A or M, reason) for one variant. P is applied on top by the caller."""
    d_poi, d_addr = _distance(poi, point), _distance(address, point)
    if poi is not None and d_poi is not None and d_poi <= auto_m:
        return "A", "poi"
    if address is not None and address.level in ("puerta", "poi") and d_addr is not None and d_addr <= auto_m:
        return "A", "direccion"
    found = [(d, m) for d, m in ((d_poi, poi), (d_addr, address)) if m is not None and d is not None]
    if not found:
        return "M", "sin_match"
    distance, best = min(found, key=lambda item: item[0])
    if best.level == "calle":
        return "M", "nivel_calle"
    if best.level == "zona":
        return "M", "nivel_zona"
    if distance <= review_m:
        return "M", f"distancia_{auto_m:g}_{review_m:g}"
    return "M", f"distancia_mayor_{review_m:g}"


def _point(place: dict) -> tuple[float, float] | None:
    lat, lng = place.get("lat"), place.get("lng")
    if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
        return float(lat), float(lng)
    return None


def measure_place(place: dict, client, args) -> dict:
    """The three lookups for one place (may raise CallBudgetExhausted / NominatimUnavailable)."""
    point = _point(place)
    name, city, region, country = place.get("name"), place.get("city"), place.get("region"), place.get("country")
    poi_free = client.find_osm_place(name, city, region, country)
    poi_near = (
        client.find_osm_place(name, city, region, country, near=point, radius_deg=args.radius_deg) if point else None
    )
    address = client.geocode_address(place.get("address"), city, country)
    row = base_row(place)
    own = bool(place.get("own_address_signals"))
    for variant, poi in (("sin_punto", poi_free), ("con_punto", poi_near)):
        bucket, reason = classify_variant(poi, address, point, args.auto_m, args.review_m)
        row[f"bucket_{variant}"] = "P" if own else bucket
        row[f"motivo_{variant}"] = reason
        row[f"poi_{variant}_m"] = _distance(poi, point)
        row[f"poi_{variant}_osm"] = poi.osm_url if poi else None
    row["direccion_m"] = _distance(address, point)
    row["direccion_nivel"] = address.level if address else None
    row["direccion_osm"] = address.osm_url if address else None
    row["direccion_osm_texto"] = address.canonical_address if address else None
    row["poi_difiere"] = bool(poi_free and poi_near and poi_free.key != poi_near.key)
    return row


def base_row(place: dict) -> dict:
    return {
        "id": place.get("id"),
        "nombre": place.get("name"),
        "source": place.get("source"),
        "country": place.get("country"),
        "region": place.get("region"),
        "city": place.get("city"),
        "external_id": bool(place.get("external_id")),
        "geocode_method": place.get("geocode_method"),
        "senales_direccion_propia": ",".join(place.get("own_address_signals") or []),
    }


def unmeasured_row(place: dict, reason: str) -> dict:
    row = base_row(place)
    for variant in VARIANTS:
        row[f"bucket_{variant}"] = reason
        row[f"motivo_{variant}"] = reason
    return row


# --- report -------------------------------------------------------------------------------------------------------------

def _histogram(values: list[float | None]) -> Counter:
    labels = []
    for value in values:
        if value is None:
            labels.append("sin match")
            continue
        low = 0
        for edge in HISTOGRAM_EDGES:
            if value <= edge:
                labels.append(f"{low}–{edge} m")
                break
            low = edge
        else:
            labels.append(f"> {HISTOGRAM_EDGES[-1]} m")
    return Counter(labels)


def _histogram_order() -> list[str]:
    labels, low = [], 0
    for edge in HISTOGRAM_EDGES:
        labels.append(f"{low}–{edge} m")
        low = edge
    return labels + [f"> {HISTOGRAM_EDGES[-1]} m", "sin match"]


def summarize(rows: list[dict], *, calls: int, args, stopped: str | None) -> str:
    measured = [r for r in rows if r.get("bucket_sin_punto") in ("P", "A", "M")]
    lines = [
        "# Medición de datos propios — Fase 1 (ADR-012)",
        "",
        f"Corrida: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}. Lugares aprobados leídos: {len(rows)}; "
        f"medidos: {len(measured)}. Pedidos a Nominatim: {calls}.",
        f"Umbrales: automático <= {args.auto_m:g} m; revisión hasta {args.review_m:g} m; caja con punto ± {args.radius_deg:g}°.",
    ]
    if stopped:
        lines.append(f"**Corrida detenida:** {stopped}. Los lugares que faltaban figuran como no medidos.")
    lines += ["", "## Buckets por variante", "", "| Bucket | Sin punto de Google | Con punto de Google |", "|---|---:|---:|"]
    by_variant = {v: Counter(r.get(f"bucket_{v}") for r in rows) for v in VARIANTS}
    for bucket in sorted(set(by_variant["sin_punto"]) | set(by_variant["con_punto"]), key=str):
        lines.append(f"| {bucket} | {by_variant['sin_punto'][bucket]} | {by_variant['con_punto'][bucket]} |")

    lines += ["", "## Motivos de revisión manual (M)", "", "| Motivo | Sin punto | Con punto |", "|---|---:|---:|"]
    reasons = {v: Counter(r.get(f"motivo_{v}") for r in measured if r.get(f"bucket_{v}") == "M") for v in VARIANTS}
    for reason in sorted(set(reasons["sin_punto"]) | set(reasons["con_punto"]), key=str):
        lines.append(f"| {reason} | {reasons['sin_punto'][reason]} | {reasons['con_punto'][reason]} |")

    free = sum(1 for r in measured if r.get("poi_sin_punto_osm"))
    near = sum(1 for r in measured if r.get("poi_con_punto_osm"))
    both = sum(1 for r in measured if r.get("poi_sin_punto_osm") and r.get("poi_con_punto_osm"))
    differ = sum(1 for r in measured if r.get("poi_difiere"))
    n = len(measured) or 1
    lines += [
        "", "## Match de POI con y sin la coordenada de Google", "",
        f"- Sin punto: {free} de {len(measured)} ({free / n:.0%}).",
        f"- Con punto: {near} de {len(measured)} ({near / n:.0%}).",
        f"- En los dos: {both}; solo sin punto: {free - both}; solo con punto: {near - both}.",
        f"- POI distinto entre variantes (los dos encontrados): {differ}.",
    ]

    lines += ["", "## Distancia al punto guardado", "", "| Distancia | POI sin punto | POI con punto | Dirección |", "|---|---:|---:|---:|"]
    hists = [
        _histogram([r.get("poi_sin_punto_m") for r in measured]),
        _histogram([r.get("poi_con_punto_m") for r in measured]),
        _histogram([r.get("direccion_m") for r in measured]),
    ]
    for label in _histogram_order():
        lines.append(f"| {label} | {hists[0][label]} | {hists[1][label]} | {hists[2][label]} |")

    lines += ["", "## Bucket (sin punto) por país y fuente", "", "| País | Fuente | P | A | M |", "|---|---|---:|---:|---:|"]
    groups: dict[tuple, Counter] = {}
    for r in measured:
        groups.setdefault((r.get("country") or "—", r.get("source") or "—"), Counter())[r.get("bucket_sin_punto")] += 1
    for (country, source), counts in sorted(groups.items()):
        lines.append(f"| {country} | {source} | {counts['P']} | {counts['A']} | {counts['M']} |")
    lines += ["", "Datos de ubicación: © colaboradores de OpenStreetMap (ODbL), vía Nominatim."]
    return "\n".join(lines) + "\n"


def write_outputs(rows: list[dict], summary: str, out_dir: Path, label: str) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    base = out_dir / f"own-data-{label}"
    json_path, csv_path, md_path = base.with_suffix(".json"), base.with_suffix(".csv"), base.with_suffix(".md")
    json_path.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    columns = sorted({k for r in rows for k in r}, key=lambda k: (k != "id", k))
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)
    md_path.write_text(summary, encoding="utf-8")
    return [json_path, csv_path, md_path]


# --- run ----------------------------------------------------------------------------------------------------------------

def run(
    args,
    *,
    db_factory: Callable[[], Any],
    client_factory: Callable[..., Any],
    out: Callable[[str], None] = print,
) -> int:
    if args.interval < 1.0:
        out("--interval no puede ser menor que 1.0 s (política de uso de Nominatim).")
        return 2
    if args.dry_run:
        if not args.places or args.places < 1:
            out("--dry-run necesita --places N (la cantidad de lugares aprobados): no lee la base.")
            return 2
        out(dry_run_text(args.places, args))
        return 0
    if not args.max_calls or args.max_calls < 1:
        out("La corrida real necesita --max-calls N (tope de pedidos a Nominatim). Probá antes con --dry-run.")
        return 2

    out_dir = Path(args.out_dir)
    client = client_factory(
        max_calls=args.max_calls,
        min_interval=args.interval,
        cache_path=args.cache or out_dir / "nominatim-cache.json",
    )
    places = load_places(db_factory(), ids=args.ids, limit=args.limit)
    rows: list[dict] = []
    stopped = None
    for place in places:
        if stopped:
            rows.append(unmeasured_row(place, "no_medido"))
            continue
        try:
            rows.append(measure_place(place, client, args))
        except CallBudgetExhausted:
            stopped = f"se llegó a --max-calls {args.max_calls}"
            rows.append(unmeasured_row(place, "no_medido"))
        except NominatimUnavailable as exc:
            stopped = str(exc)
            rows.append(unmeasured_row(place, "no_medido"))
        except NominatimError:
            rows.append(unmeasured_row(place, "error"))
    client.save_cache()

    summary = summarize(rows, calls=client.calls, args=args, stopped=stopped)
    label = args.label or datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    for path in write_outputs(rows, summary, out_dir, label):
        out(f"escrito: {path}")
    out(summary)
    return 1 if stopped and "max-calls" not in stopped else 0


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
        except (AttributeError, ValueError):
            pass

    def db_factory():
        from agents.clients.supabase_client import SupabaseClient
        from config.settings import get_settings

        settings = get_settings()
        settings.require("supabase_url", "supabase_service_role_key")
        return SupabaseClient(settings.supabase_url, settings.supabase_service_role_key)

    def client_factory(**kwargs):
        from agents.clients.geocoder import NominatimClient

        return NominatimClient(**kwargs)

    return run(args, db_factory=db_factory, client_factory=client_factory)


if __name__ == "__main__":
    sys.exit(main())
