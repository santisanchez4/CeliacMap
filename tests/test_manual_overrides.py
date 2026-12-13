"""What counts as "a human decision on this place" — and what is only a data correction.

A ``CORRECCIÓN MANUAL`` header protects a place (the cap/flag pass skips it, a report cannot overturn its
admin level) UNLESS its text is one of the explicit data-correction phrases (geography, not-a-business,
sample place). Every header is judged on its own: a data header on top of a safety header still protects.
OVERRIDE MANUAL and APROBACIÓN MANUAL always protect, exactly as before.
"""
from __future__ import annotations

import pytest
import json
from pathlib import Path
from uuid import UUID

from agents.manual_overrides import DATA_CORRECTION_PHRASES, manual_override_marker, protected_contact_fields


@pytest.mark.parametrize("notes", [
    "APROBACIÓN MANUAL (2026-10-06, review_queue): espacio 100% sin gluten.",
    "aprobacion manual: confirmada anteriormente.",
    "OVERRIDE MANUAL (2026-09-05): aprobado por el administrador.",
])
def test_a_manual_decision_protects_the_safety_label_but_freezes_no_contact_field(notes):
    assert manual_override_marker(notes) is not None
    assert protected_contact_fields({"id": "not-in-the-registry", "validation_notes": notes}) == frozenset()


def test_contact_fields_are_frozen_only_by_the_registry_with_or_without_an_approval():
    rikuras = "339efc28-af19-4ce4-96ea-a9c1aa5176d4"
    assert protected_contact_fields({"id": rikuras}) == frozenset({"website"})
    assert protected_contact_fields({"id": rikuras, "validation_notes": "APROBACIÓN MANUAL: lo conozco."}) == frozenset({"website"})


def test_the_phone_from_the_rotiseria_official_page_is_frozen():
    assert protected_contact_fields({"id": "95028e87-1725-417d-bd45-4ede4131f182"}) == frozenset({"phone"})


def test_contact_correction_registry_has_valid_fields_and_auditable_sources():
    root = Path(__file__).resolve().parent.parent
    registry = json.loads((root / "config/manual_contact_fields.json").read_text(encoding="utf-8"))
    for place_id, entry in registry.items():
        assert str(UUID(place_id)) == place_id
        assert entry["fields"] and set(entry["fields"]) <= {"website", "phone", "opening_hours"}
        source = (root / entry["source"]).read_text(encoding="utf-8")
        assert place_id in source

# Production notes (2026-09-24), verbatim: the admin's safety-label correction + the override it replaced.
LOS_LENOS = (
    "CORRECCIÓN MANUAL (2026-09-24, Santiago Sánchez): el administrador, con conocimiento personal directo del lugar, "
    "confirma que Los Leños (Montevideo) es un establecimiento 100% sin gluten; se corrige safety_level de "
    "options_available a gluten_free_100. validation_confidence se mantiene sin cambios; verified sigue en false.\n\n"
    "--- Nota anterior: OVERRIDE MANUAL (2026-09-05): Aprobado manualmente por Santiago Sánchez (administrador de la "
    "plataforma) en base a conocimiento personal directo del lugar — lo visitó y confirma que ofrece opciones sin "
    "gluten. El Validator no tiene forma de evaluar contenido de Instagram ni conocimiento personal, solo evidencia "
    "pública textual; por eso lo había dejado en needs_review pese a que el lugar es real y seguro. La "
    "validation_confidence se mantiene sin modificar para reflejar la evidencia pública real, no la certeza personal "
    "del administrador.\n"
    "--- Nota del Validator (needs_review, confidence 0.5): El lugar aparece como resultado de Google Places pero no se "
    "cuenta con evidencia explícita de que ofrezca opciones sin TACC, menciones de certificación o protocolo "
    "anti-contaminación cruzada. El nombre 'Los Leños' sugiere un restaurante de carnes o parrilla, categoría donde "
    "puede haber opciones naturalmente sin gluten, pero sin confirmación directa no es posible validar su seguridad "
    "para celíacos. Se requiere revisión humana para confirmar si el establecimiento ofrece menú sin TACC o cuenta "
    "con protocolo adecuado."
)
DALBERTT = (
    "CORRECCIÓN MANUAL (2026-09-24, Santiago Sánchez): el administrador, con conocimiento personal directo del lugar, "
    "confirma que Dalbertt (Montevideo) es un establecimiento 100% sin gluten; se corrige safety_level de "
    "options_available a gluten_free_100. validation_confidence se mantiene sin cambios; verified sigue en false.\n\n"
    "--- Nota anterior: OVERRIDE MANUAL (2026-09-05): Aprobado manualmente por Santiago Sánchez (administrador de la "
    "plataforma) en base a conocimiento personal directo del lugar — lo visitó y confirma que ofrece opciones sin "
    "gluten. El Validator no tiene forma de evaluar contenido de Instagram ni conocimiento personal, solo evidencia "
    "pública textual; por eso lo había dejado en needs_review pese a que el lugar es real y seguro. La "
    "validation_confidence se mantiene sin modificar para reflejar la evidencia pública real, no la certeza personal "
    "del administrador.\n"
    "--- Nota del Validator (needs_review, confidence 0.5): No se encontró evidencia explícita de opciones sin TACC, "
    "certificación celíaca ni protocolo anti-contaminación cruzada para este establecimiento. La fuente es Google "
    "Places pero no se aportaron reseñas ni descripción del menú que confirmen opciones aptas para celíacos. Se "
    "requiere verificación humana directa antes de recomendar el lugar."
)
SAFETY_HEADER_ONLY = LOS_LENOS.split("\n\n")[0]  # the label correction alone, without the embedded OVERRIDE

VALIDATOR_TEXT = "El nombre sugiere sin gluten, pero no hay evidencia explícita de exclusividad."

# The data-correction headers written on 2026-09-25 (literal), and the Brazil one of 2026-09-01.
DATA_HEADERS = [
    "CORRECCIÓN MANUAL 2026-09-25: país/ciudad corregidos según la dirección.",
    "CORRECCIÓN MANUAL 2026-09-25: ciudad corregida según la dirección.",
    "CORRECCIÓN MANUAL 2026-09-25: lugar de ejemplo del seed, no es un negocio real.",
    "CORRECCIÓN MANUAL 2026-09-25: no es un comercio (es un evento o una organización), no corresponde a este mapa; descartado.",
    "CORRECCIÓN MANUAL 2026-09-25: este lugar está en Chile, fuera del alcance geográfico del proyecto (solo "
    "Uruguay/Argentina). Se mantiene en needs_review por exclusión editorial, no por la calidad del negocio.",
    "CORRECCIÓN MANUAL: este lugar está en Brasil, fuera del alcance geográfico del proyecto (solo Uruguay/Argentina). "
    "Movido a needs_review para exclusión editorial, no por problema de calidad del negocio en sí.",
    # 2026-09-27: an address fixed from the business's own Instagram (Delirio Sin Gluten). It says where the place is, not how safe it is.
    'CORRECCIÓN MANUAL 2026-09-27: dirección corregida a "Luis Franzini 970" según el Instagram del local (antes "Luis Franzini", sin número).',
    # 2026-09-27: the same Google place twice; the row that is discarded says which one stays. It says nothing about how safe the place is.
    # 2026-12-08 (literal, Ramona Carrasco): the name taken from the business's own linktree. It says what the place is called,
    # not how safe it is.
    "CORRECCIÓN MANUAL (2026-12-08, Santiago): nombre corregido: de «Panadería Ramona Gluten Free» a «Ramona Carrasco», como la "
    "llama el linktree oficial de @ramona_uruguay (linktr.ee/ramona_uruguay, leído el 2026-12-08).",
    "CORRECCIÓN MANUAL: duplicado de 6797f10b-dbe4-4c67-a5d2-1b8f0e3a7c11",
    # 2026-10-13 (literal, Géant Fresh Market): a map scope decision. It says what kind of business it is, not how safe it is.
    "CORRECCIÓN MANUAL 2026-10-13: no aplica al mapa: cadena de supermercados, comercio general; descartado por decisión del admin.",
    # 2026-11-05 (literal format): social_url set to the account the admin confirmed as the business's own. It says which
    # account is the business's, not how safe the place is.
    "CORRECCIÓN MANUAL (2026-11-05): cuenta oficial confirmada por el administrador: https://www.instagram.com/celiacos33. "
    "social_url anterior: vacío.",
    # 2026-11-06 (literal format): the 100% label lowered to options because there is no explicit evidence for it. It says the
    # label had no support, not that the admin judged the place; the place must stay open to evidence and community reports.
    "CORRECCIÓN MANUAL (2026-11-06): la etiqueta baja de «Espacio 100% sin gluten» a «Tiene opciones sin TACC»: sin evidencia "
    "explícita de 100% sin gluten, no por evidencia en contra; conserva el flag de 100% pendiente y sube de a uno cuando aparezca evidencia.",
]


def test_the_data_correction_phrases_are_an_explicit_reviewed_list():
    assert DATA_CORRECTION_PHRASES == (
        "país/ciudad corregidos",
        "ciudad corregida",
        "lugar de ejemplo del seed",
        "no es un comercio",
        "fuera del alcance geográfico",
        "dirección corregida",
        "nombre corregido",
        "duplicado de",
        "no aplica al mapa",
        "cuenta oficial confirmada",
        "sin evidencia explícita de 100",
    )


@pytest.mark.parametrize("header", DATA_HEADERS)
def test_a_row_with_only_a_data_correction_header_is_not_protected(header):
    assert manual_override_marker(f"{header}\n\n{VALIDATOR_TEXT}") is None
    assert manual_override_marker(header) is None


def test_data_headers_are_matched_without_regard_to_case_or_accents():
    assert manual_override_marker("correccion manual 2026-09-25: PAIS/CIUDAD CORREGIDOS segun la direccion.") is None


def test_several_data_headers_on_one_row_still_protect_nothing():
    notes = "\n\n".join([DATA_HEADERS[3], DATA_HEADERS[0], VALIDATOR_TEXT])  # discarded + country fixed (Celi events)
    assert manual_override_marker(notes) is None


def test_a_data_header_on_top_of_a_safety_header_still_protects():
    notes = f"{DATA_HEADERS[0]}\n\n{SAFETY_HEADER_ONLY}\n\n{VALIDATOR_TEXT}"
    assert manual_override_marker(notes) == "correccion manual"


@pytest.mark.parametrize("underneath", [
    "APROBACIÓN MANUAL (2026-09-05, review_queue): conozco el local. El Validator había dejado: needs_review @ 0.52.",
    "OVERRIDE MANUAL (2026-09-05): aprobado por el administrador.",
])
def test_a_data_header_on_top_of_an_approval_or_override_still_protects(underneath):
    assert manual_override_marker(f"{DATA_HEADERS[0]}\n\n{underneath}") is not None


@pytest.mark.parametrize("notes", [LOS_LENOS, DALBERTT])
def test_the_real_label_corrections_of_los_lenos_and_dalbertt_stay_protected(notes):
    assert manual_override_marker(notes) is not None
    # ... also with a data header prepended (the fix of 2026-09-25 could have touched them)
    assert manual_override_marker(f"{DATA_HEADERS[0]}\n\n{notes}") is not None


@pytest.mark.parametrize("notes", [LOS_LENOS, DALBERTT])
def test_the_label_correction_header_protects_on_its_own_without_the_embedded_override(notes):
    header = notes.split("\n\n")[0]
    assert "OVERRIDE" not in header.upper()
    assert manual_override_marker(header) == "correccion manual"


@pytest.mark.parametrize("notes, expected", [
    ("OVERRIDE MANUAL (2026-09-05): aprobado por Santiago ...", "override"),
    ("APROBACIÓN MANUAL (override del Validator): conocimiento directo", "override"),
    ("APROBACIÓN MANUAL (2026-09-05, review_queue): lo conozco.", "aprobacion manual"),
    # a data phrase next to one of these two never releases the row: only CORRECCIÓN MANUAL headers are releasable
    ("OVERRIDE MANUAL: no es un comercio, pero el dueño confirma opciones.", "override"),
    ("APROBACIÓN MANUAL: ciudad corregida y además lo conozco.", "aprobacion manual"),
])
def test_override_and_approval_markers_protect_exactly_as_before(notes, expected):
    assert manual_override_marker(notes) == expected


@pytest.mark.parametrize("notes", [
    "CORRECCIÓN MANUAL 2026-09-02: city mislabelled (Paraná -> Santa Fe).",
    "CORRECCIÓN MANUAL 2026-09-07: falso positivo, es un centro educativo y no un negocio de comida.",
    "CORRECCIÓN MANUAL 2026-09-24: cocina exclusivamente sin gluten (admin).",
    "CORRECCIÓN MANUAL: cualquier otro texto sigue protegiendo.",
])
def test_any_other_manual_correction_keeps_protecting(notes):
    assert manual_override_marker(notes) == "correccion manual"


def test_a_place_without_notes_or_markers_is_not_protected():
    assert manual_override_marker(None) is None
    assert manual_override_marker("") is None
    assert manual_override_marker(VALIDATOR_TEXT) is None


def test_an_address_correction_is_a_data_correction_written_with_or_without_accents_and_in_any_case():
    assert manual_override_marker("correccion manual 2026-09-27: DIRECCION CORREGIDA a Luis Franzini 970.") is None
    assert manual_override_marker("CORRECCIÓN MANUAL 2026-09-27: Dirección Corregida (antes sin número).") is None


def test_an_address_correction_header_on_top_of_an_approval_still_protects_the_place():
    approval = "APROBACIÓN MANUAL (2026-09-27, review_queue): Revisado por el admin. El Validator había dejado: approved @ 0.95."
    assert manual_override_marker(f"{DATA_HEADERS[-1]}\n\n{approval}") == "aprobacion manual"


def test_the_address_phrase_alone_without_the_correction_header_protects_nothing_and_a_look_alike_header_does():
    assert manual_override_marker("Nota: dirección corregida en el mapa.") is None  # not a CORRECCIÓN MANUAL header at all
    assert manual_override_marker("CORRECCIÓN MANUAL 2026-09-27: dirección arreglada a Luis Franzini 970.") == "correccion manual"


def test_a_duplicate_header_is_a_data_correction_whatever_the_case_or_accents():
    assert manual_override_marker("correccion manual: DUPLICADO DE 6797f10b-dbe4-4c67-a5d2-1b8f0e3a7c11") is None
    assert manual_override_marker("CORRECCIÓN MANUAL 2026-09-27: Duplicado de 6797f10b-dbe4-4c67-a5d2-1b8f0e3a7c11.") is None


def test_the_kept_row_keeps_its_own_decisions_and_a_duplicate_header_on_top_of_an_approval_still_protects():
    approval = "APROBACIÓN MANUAL (2026-09-27, review_queue): conozco el local. El Validator había dejado: approved @ 0.9."
    assert manual_override_marker(f"{DATA_HEADERS[-1]}\n\n{approval}") == "aprobacion manual"
    assert manual_override_marker(f"{approval}\n\n{DATA_HEADERS[-1]}") == "aprobacion manual"


def test_a_look_alike_of_the_duplicate_header_still_protects():
    assert manual_override_marker("CORRECCIÓN MANUAL: repetido de 6797f10b-dbe4-4c67-a5d2-1b8f0e3a7c11") == "correccion manual"


def test_a_confirmed_official_account_on_top_of_a_manual_approval_still_protects():
    notes = (
        "CORRECCIÓN MANUAL (2026-11-05): cuenta oficial confirmada por el administrador: https://www.instagram.com/celiacos33. "
        "social_url anterior: vacío.\n\nAPROBACIÓN MANUAL (2026-11-05, review_queue): el administrador revisó su cuenta oficial."
    )
    assert manual_override_marker(notes) == "aprobacion manual"


def test_a_label_lowered_for_lack_of_evidence_on_top_of_a_manual_approval_still_protects():
    notes = (
        "CORRECCIÓN MANUAL (2026-11-06): la etiqueta baja a «Tiene opciones sin TACC»: sin evidencia explícita de 100% sin gluten.\n\n"
        "APROBACIÓN MANUAL (2026-09-24): el administrador conoce el local."
    )
    assert manual_override_marker(notes) == "aprobacion manual"


def test_a_label_correction_without_the_lack_of_evidence_phrase_still_protects():
    assert manual_override_marker("CORRECCIÓN MANUAL (2026-11-06): la etiqueta baja a opciones; el local cocina con gluten.") == "correccion manual"
    assert manual_override_marker("CORRECCIÓN MANUAL (2026-11-06): con evidencia explícita de 100 en contra.") == "correccion manual"
