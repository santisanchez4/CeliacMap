# ADR-004: Reportes comunitarios como evidencia, no acción directa

**Estado:** Aceptado

## Contexto
El formulario de "Recomendar o reportar" permite que personas celíacas
recomienden lugares ya publicados en el mapa (experiencia positiva) o
reporten una mala experiencia en un lugar ya aprobado (experiencia
negativa). A diferencia del formulario de sugerencia de lugares nuevos
(que alimenta el pipeline de descubrimiento vía la tabla `suggestions`),
esto introduce una fuente de evidencia distinta sobre lugares que **ya
pasaron** por el Validator y están publicados — con el riesgo de que un
reporte mal intencionado, un error de tipeo, o una experiencia puntual y
no representativa degrade o eleve la confianza de un lugar sin el mismo
nivel de escrutinio que se aplicó originalmente.

## Decisión
Los reportes comunitarios (`place_reports`) nunca modifican directamente
el estado de un lugar. Se tratan como evidencia nueva que se reinyecta al
mismo flujo de decisión del Validator (rubric de tres niveles, ADR-001),
replicando el patrón ya usado en outreach (ADR-002):

1. **Registro en tabla intake** — cada reporte queda en `place_reports`
   (`report_type`: positive/negative, `place_id` o `place_name_text`,
   `status: new`), nunca escribe directo sobre `places`.
2. **Disparo de re-evaluación, no de acción** — un reporte `negative`
   sobre un lugar ya `approved` dispara automáticamente una
   re-evaluación vía el mismo rubric del Validator (`RUBRIC` y
   `_normalize` reusados sin duplicación, igual que
   `outreach_reply_handler.py`), no un downgrade automático. El Validator
   puede confirmar el estado actual, bajarlo a `needs_review`, o
   descartarlo — igual que decidiría ante cualquier otra evidencia nueva.
3. **Reportes `positive` no disparan automatismo** — quedan como
   evidencia acumulada visible para revisión manual y como señal
   cualitativa, pero no reevalúan por sí solos un lugar ya aprobado (un
   solo elogio no debe "reforzar" artificialmente la confianza sin
   nueva evidencia objetiva).
4. **Lugares sin match** (`place_id` nulo, solo `place_name_text`) no
   disparan nada automático — quedan en `new` para que un humano los
   vincule, o se deriven al flujo de sugerencia de lugar nuevo si
   corresponde.
5. **Sin límite de reportes por lugar todavía** — a diferencia de
   outreach (que tiene `OUTREACH_MONTHLY_LIMIT`), no se define un techo
   de volumen en esta primera versión, dado que el volumen esperado es
   bajo comparado con el pipeline de outreach.

## Verificación

Verificado end-to-end **en producción, con datos reales** (no en staging)
el 18 de agosto de 2026, ~21:49–21:58 UTC:

- Lugar de prueba: **Cucina Paradiso Senza Glutine**
  (`a52410f9-4069-4da1-ba35-1fdaa6fade80`), `approved`,
  `validation_confidence=0.95`, elegido por no pertenecer al seed manual
  curado (bajo perfil, sin actividad real de usuarios) y por partir de
  confianza alta, de forma que cualquier cambio de estado fuera
  claramente atribuible al reporte de prueba.
- Se envió un reporte `negative` real desde el Formulario B en
  `celiacmap.org` (21:49:37 UTC, INSERT en `place_reports`). El Database
  Webhook disparó la Edge Function `place-report-created`, que a su vez
  disparó un `repository_dispatch` a GitHub Actions — confirmado con
  `gh run list` (run de `place-report-review.yml`, `completed` /
  `success`, 21:49:41 UTC).
- `review_handler.py` reevaluó el lugar con el mismo `RUBRIC` del
  Validator: **`validation_confidence` 0.95 → 0.52**, **`status`
  `approved` → `needs_review`**, con 5 flags de alerta y una
  recomendación de verificación in situ — exactamente el comportamiento
  "evidencia, no acción directa" que describe esta decisión (ni
  auto-confirmación, ni auto-descarte). Confirmado también en
  `agent_log` (`agent='review_handler'`, `action='review_evaluated'`,
  `status='success'`).
- Al ser una prueba deliberada y no un reporte real de un usuario, la
  fila fue revertida a su estado original inmediatamente después
  (`status`, `validation_confidence`, `safety_level`, `validation_notes`
  restaurados desde la entrada de `agent_log` de su aprobación original
  del 04/06/2026; `flags`/`recommendation` restaurados a `null`, su valor
  antes del test). El registro de `agent_log` y el `place_reports` de la
  prueba se dejaron intactos como evidencia de esta verificación.

## Consecuencias

**Positivas:**
- Los lugares ya publicados dejan de ser "estáticos" tras la aprobación
  — pueden degradarse si la realidad cambia (ej. un lugar deja de tener
  protocolo sin TACC real), sin que Santiago tenga que revisarlo
  manualmente cada vez.
- Mantiene el mismo principio de todo el proyecto: ninguna fuente
  externa (comercio, comunidad) tiene autoridad para aprobar o rechazar
  directamente — solo el rubric del Validator decide.
- Reusa código y criterio ya probado (`ValidatorAgent._normalize`),
  evitando una segunda implementación paralela de lógica de decisión.

**Negativas / trade-offs aceptados:**
- Un solo reporte negativo mal intencionado o erróneo puede disparar una
  re-evaluación innecesaria — mitigado porque el Validator, no el
  reporte, decide el resultado final, pero consume presupuesto de API
  igual.
- Reportes `positive` no generan ningún efecto automático — pueden
  sentirse "ignorados" por quien los envía, al no haber feedback visible
  inmediato.
- Sin techo de volumen definido, un pico de reportes contra un mismo
  lugar podría generar múltiples re-evaluaciones redundantes en poco
  tiempo — riesgo a monitorear una vez en producción, no bloqueante para
  esta versión.
- El autocomplete de lugares consulta la tabla `places` directamente
  desde el cliente — expone nombres/ciudades ya públicos en el mapa, sin
  dato sensible, pero es una superficie nueva de consulta directa a la
  base.

## Enmienda 2026-09-24 — aviso en el mapa y salida por umbral

Decisión del dueño (plan `docs/plans/PLAN-auditoria-2026-09-24.md`, pasos 3 y 7). Con la
versión original, un solo reporte negativo anónimo podía sacar un lugar del mapa (la prueba en vivo
del 2026-08-18 pasó de 0,95 a `needs_review`), así que cualquiera podía ocultar a un competidor.

- **1 o 2 reportes negativos distintos en 30 días:** el lugar sigue publicado con un aviso público
  (`places.community_warning_at`: pin rojo con "!" y "Reportado por la comunidad — consultá en el
  lugar antes de ir"). El texto del reporte nunca se publica.
- **3 reportes distintos en 30 días, o 1 reporte que la re-evaluación marca como contaminación o
  síntomas creíbles (`reporte_contaminacion_creible: true`):** pasa a `needs_review` y sale del mapa
  hasta que el admin lo revise.
- "Distintos" se cuenta por `place_reports.reporter_token` (un id anónimo por navegador). Es una
  defensa débil que complementan el umbral y la revisión del admin.
- La re-evaluación nunca sube el `safety_level`, y en un lugar con override manual conserva el nivel,
  la confianza, la categoría y la nota del admin.

El principio de este ADR no cambia: el reporte es evidencia, y el que decide sacar un lugar sigue
siendo el umbral o el Validator, nunca el texto del reporte por sí solo.

## Enmienda 2026-12-10: motivos desde la ficha y la etiqueta nunca cambia sola

Decisión del responsable del 2026-12-09 ([ADR-014](ADR-014-compartir-reportar-recomendar.md)). Un reporte enviado desde la
ficha de un lugar trae un motivo (`place_reports.reason`) y **nunca pasa por el modelo**:

| Motivo | Aviso público | Salida del mapa | Admin |
|---|---|---|---|
| No es 100% sin gluten (`not_100`) | Sí | **Nunca**: sigue teniendo opciones | Sí: el 100% lo decide solo el admin |
| Ya no tiene opciones sin gluten (`no_gf_options`) | Sí | Con 3 reportes distintos en 30 días | Sí |
| Cerró o se mudó (`closed_moved`) | Sí | Con 3 reportes distintos en 30 días | Sí |
| Dirección, horario o teléfono incorrecto (`wrong_info`) | No | Nunca | Sí, solo para su revisión |
| Otro (`other`) | No | Nunca | Sí, solo para su revisión |

- **Para el umbral de 3** cuentan esos dos motivos y los reportes sin motivo (el formulario «Contanos» y el chat). Nunca
  cuentan «No es 100%», un dato incorrecto ni «Otro».
- **Los reportes sin motivo siguen como en la enmienda anterior:** re-evaluación, aviso, umbral y contaminación
  creíble.
- **La re-evaluación ya no baja `safety_level`.** Cambia lo de la enmienda anterior: «nunca sube el `safety_level`» pasa
  a ser «nunca lo cambia». Cuando un lugar sale del mapa, solo cambian `status` y el encabezado de la nota. El admin
  decide la etiqueta al revisarlo.
- **La nota de un reporte llega al admin por email** y aparece en el resumen diario y en `review_queue`. Nunca se
  publica y nunca va a `agent_log`.
