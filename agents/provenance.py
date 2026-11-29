"""Per-field provenance of published place data (ADR-012). Mirrors the CHECKs of db/migrations/2026-11-29-own-data-provenance.sql.

A field group is confirmed together from one own source; no Google value is ever a source. ``tests/test_provenance.py``
keeps these tuples equal to the database CHECKs.
"""

from __future__ import annotations

# name, address, lat, lng, city, country, region | phone | website | opening_hours | social_url
FIELD_GROUPS = ("ubicacion", "telefono", "sitio", "horarios", "redes")
# The business's own site / official account, the community, the admin (direct knowledge, with a note), an official
# registry (e.g. IM Montevideo), a business reply to outreach, OpenStreetMap (incl. the AGESIC cadastre imported in OSM).
SOURCE_TYPES = ("negocio", "comunidad", "admin", "registro_oficial", "outreach", "osm")
URL_MAX = 500
NOTE_MAX = 500


def validate_field_source(field_group: str, source_type: str, url: str | None, note: str | None) -> None:
    """Raise ValueError before the database would: a wrong value must fail loudly, never be stored half-right."""
    if field_group not in FIELD_GROUPS:
        raise ValueError(f"unknown field group {field_group!r}")
    if source_type not in SOURCE_TYPES:
        raise ValueError(f"source type {source_type!r} is not an own source")
    if url is not None and len(url) > URL_MAX:
        raise ValueError(f"url longer than {URL_MAX} characters")
    if note is not None and len(note) > NOTE_MAX:
        raise ValueError(f"note longer than {NOTE_MAX} characters")
