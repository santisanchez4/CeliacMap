# Asociación Celíaca Argentina — respuesta a la metodología 2.0.1 (diciembre de 2026)

Respondió Mariana Holgado, de la Asociación Celíaca Argentina ([asociacionceliaca.org.ar](https://asociacionceliaca.org.ar/)),
al envío de la [metodología 2.0.1](../metodologia/metodologia-celiacmap.md) (8 de diciembre de 2026). Este archivo solo
registra la respuesta y lo que queda por analizar: **no se decidió ni se cambió nada** (ningún texto público, etiqueta ni
código).

## Resumen de la respuesta

- **Nombre de la categoría 100%.** Les parece bien que el nombre refleje que es una declaración del local. Proponen
  **«Declara elaborar exclusivamente sin gluten»**.
- **Referencia: ANMAT.** Proponen tomar como referencia la «Guía de Recomendaciones para un Menú Libre de Gluten Seguro»
  de la ANMAT, en especial las modalidades de elaboración.
- **Avena.** Contemplar la normativa de cada país e informar a la persona usuaria cuando un local usa avena.
- **Capacitaciones.** Se puede orientar a los locales hacia las capacitaciones de la Asociación para gastronomía, aclarando
  que participar no implica certificación ni aval de la Asociación.
- **Mención como referencia.** Aprueban el texto que los nombra como organización de referencia para consultas generales
  sobre celiaquía, con la URL https://asociacionceliaca.org.ar/ (la propuesta está en la §14 de la metodología:
  «La Asociación no avala, no certifica ni revisa los lugares publicados en CeliacMap»).
- **Sin vínculo institucional formal, por ahora.** No usar su logo ni presentarlos como aliados o avalistas.

## Para analizar

Tareas pendientes, sin decisión tomada:

- **Renombrar «Espacio 100% sin gluten».** Ver también:
  - si «Tiene opciones sin gluten» necesita un nombre paralelo;
  - la versión en inglés;
  - el largo en la ficha, la leyenda y los pines (web y app);
  - si se usa el mismo nombre en Uruguay y en Argentina.

  El alcance está en el relevamiento de abajo.
- **Avena.** Investigar la normativa de Argentina y de Uruguay con fuentes oficiales. Definir de dónde saldría el dato y
  cómo se avisaría en la ficha. La metodología ya resume la Guía de la ANMAT sobre la avena; esa lectura hay que
  confirmarla con la fuente.
- **Modalidades de elaboración (ANMAT).** Evaluar un dato opcional por lugar después de ADR-012 (datos propios), y buscar
  la referencia equivalente en Uruguay.
- **La Asociación como referencia, y sus capacitaciones.**
  - Usar el texto aprobado, sin logo y sin presentarla como aliada ni avalista.
  - Mencionar sus capacitaciones en el outreach a locales, con el aviso de que no son certificación ni aval.
  - Hoy la nombran el chatbot (`supabase/functions/chat/prompts.ts`, ACA y ACELA para Argentina) y la §14 de la
    metodología. Un cambio en el prompt del chat pasa por la batería y el registro (ver CLAUDE.md).

## Relevamiento: dónde aparece hoy la etiqueta

Lectura del repositorio del 2026-12-11 (`git grep`), buscando «Espacio 100% sin gluten» y su versión en inglés. El
nombre real en inglés es **«100% gluten-free venue»**; «100% gluten-free space» no aparece como etiqueta, solo en la
frase `kitchen.intro`.

Fuera del cambio: lo que es historia (registros de pruebas, scripts de corrección que ya se aplicaron, decisiones y
planes cerrados). Se lista solo para que se vea el alcance.

### Lo que ve el público (web y app)

| Archivo | Qué es |
|---|---|
| `js/map-core.js` | **Fuente única** de la etiqueta en ES/EN (`LABELS.safety.gluten_free_100`). De acá la toman la ficha, la lista, la leyenda de la app (`js/app-sheet.js`), el texto de «Compartir» (`js/place-actions.js`) y los pines (`js/app-pins.js`, que solo usan el grupo y el «100»). |
| `index.html` | Chip del filtro, leyenda del mapa, aviso de alcance («según lo que declara el propio local»), badge del popup y la frase `kitchen.intro` del formulario Sugerir. |
| `app.html` | La frase `kitchen.intro` del formulario Sugerir de la app. |
| `js/main.js` | Textos en EN: `map.legend1`, `map.disclaimer`, `kitchen.intro`, y los badges cortos `hero.badge` / `map.popupBadge` («100% gluten-free»). |
| `js/map.js` | Traducción de la leyenda de la web. |
| `js/ranking.js` | Etiquetas del ranking en ES/EN, duplicadas de las de `map-core.js`. |
| `js/chat.js` | Guía del mapa en EN («100% gluten-free venues»). No va en la app. |
| `js/place-actions.js` | Motivo de reporte «No es 100% sin gluten» / «It isn't 100% gluten-free». No es la etiqueta, pero se revisa junto con ella. |

### Textos legales y externos

| Archivo | Qué es |
|---|---|
| `terminos.html` y `docs/legal/terminos-de-uso.md` | Términos vigentes 1.2.2: «Cada lugar muestra una de dos etiquetas». Cambiar el nombre es una versión nueva de los términos. |
| `docs/legal/terminos-de-uso-v1.3-borrador.md` | Borrador v1.3, con la misma frase. |
| `docs/legal/condiciones-aliados.md` | Condiciones de aliados. Todavía dice «Tiene opciones sin TACC», un nombre viejo. |
| `docs/legal/ficha-google-play.md` | Descripción larga de Play: viñeta de las dos etiquetas. También las capturas de la ficha, que son imágenes y muestran la etiqueta. |
| `docs/metodologia/metodologia-celiacmap.md` (+ `.pdf`) | El título de la categoría ya dice «(nombre en revisión)» (línea 57), y vuelve a aparecer en la §6 (línea 130). El PDF hay que regenerarlo. |
| `docs/legal/fuentes-instagram-facebook.md` | Lo menciona en un análisis. |
| `README.md` | Dos menciones en la descripción del proyecto. |

### Chatbot (health gate)

| Archivo | Qué es |
|---|---|
| `supabase/functions/chat/prompts.ts` | Router y redactor: el nombre en ES y EN, la regla «NUNCA digas… "Espacio 100% sin gluten"», la definición y los ejemplos. Cambiarlo es un cambio de prompt: batería de jailbreak, medición contra el modelo real, `prompts.md` y ADR-006 resincronizados (`scripts/sync_chat_prompts.py`), y recomienza el conteo del soft-launch. |
| `prompts.md` y `docs/architecture/ADR-006-chatbot-rag.md` | Copias de esos prompts, que guarda `test_chat_prompts_sync.py`. |
| `supabase/functions/chat/index.test.ts`, `kitchen.test.ts` | Tests del chat. |
| `db/checks/chat_kitchen_live.py`, `db/checks/chat_prompt_ab.py` | Chequeos en vivo, que buscan el texto de la etiqueta. |

### Agentes, admin y emails

| Archivo | Qué es |
|---|---|
| `scripts/review_queue.py` | Nombre de la etiqueta en la salida del admin (`gluten_free_100`). |
| `agents/evidence_finder.py`, `scripts/cap_unsupported_100.py` | Docstrings, internos. |
| `agents/validator_agent.py` (y su copia en `README.md` / CLAUDE.md) | El `RUBRIC` dice «un espacio 100% sin gluten» en minúscula, como descripción y no como etiqueta. **Es un health gate y no tiene por qué cambiar con el nombre público**; si se tocara, va con A/B contra el modelo real. |
| Emails al admin (`agents/review_handler.py`, `agents/admin_notify.py`) | No usan el nombre de la etiqueta; el email de reporte dice el motivo «No es 100% sin gluten». |
| `validation_notes` en la base | Las notas manuales viejas dicen «espacio 100% sin gluten». Son historia y no se reescriben. Los tests `test_manual_overrides.py` y `test_updater_agent.py` usan esa frase como dato. |

### Tests que fijan el texto público

`tests/frontend_app_sheet.test.js`, `frontend_explorer.test.js`, `frontend_nearby.test.js`,
`frontend_place_actions.test.js`, `frontend_play_listing.test.js`, `test_review_queue_proposals.py`,
`test_chat_prompt_ab_detector.py`.

### Historia (no se cambia)

`docs/DECISIONS.md`, ADR-007/013/014, `docs/plans/*`, `docs/superpowers/*`, `docs/runbooks/evidence-finder.md`,
`db/checks/*` (registros de corridas), `db/fixes/*` (SQL ya aplicado). CLAUDE.md nombra las dos etiquetas en sus reglas
(«Two public safety labels only»): esa regla se actualiza si cambia el nombre.
