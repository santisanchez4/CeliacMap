# CLAUDE.md

> **Size budget.** This file is loaded into every session and must stay under 50,000 characters
> (`tests/test_claude_md_size.py` fails above that). Long-form decisions, the build-phase history and the full
> detail of every risk live in [`docs/DECISIONS.md`](docs/DECISIONS.md); this file keeps the contracts, the
> standing rules and an index that links there. See **Documentation Rules**.

## Project Context

This project is a web portfolio focused on the celiac community. The main idea is to present a digital platform where people can find gluten-free / sin TACC places, visualize an interactive map proposal, suggest new locations, leave reviews, and see a future evolution powered by artificial intelligence or agents.

The project must look professional, clear, modern, and presentable as both an academic and personal portfolio.

> The public site no longer presents the project as academic (2026-09-24); the academic framing above is historical
> context for the repo, not copy for the page.

## Main Goal

Create a high-quality landing page that communicates:

- The problem the celiac community faces when looking for safe places.
- The proposed solution.
- The main features.
- The value for users.
- The future vision of the product.
- The growth roadmap.

## Architecture

> **Status:** CeliacMap evolved from a static landing page into a functional product. The landing (HTML/CSS/JS) is
> the frontend shell; Supabase, Python agents and Edge Functions are the backend, data and agent layers. This
> supersedes the original "no backend / no real AI" scope. Full original text (Overview block, schema refinements,
> model rationale): [Architecture — texto completo](docs/DECISIONS.md#architecture--texto-completo-movido-de-claudemd).

```txt
FRONTEND    HTML/CSS/JS + Leaflet (web); app.html + MapLibre/PMTiles (app, ADR-013). Anon key, read-only: only approved places.
DATABASE    Supabase (PostgreSQL + REST + Auth). Core: places, reviews, agent_log. Intake: suggestions, place_reports,
            place_votes. Server-only: place_evidence, outreach_messages, chat_usage, place_field_sources, discovery_leads (db/schema.sql).
AGENTS      Python, one file per agent in agents/, all feeding the same Validator gate:
  search      Google Places (data-driven by config/targets.yaml), dedup by external_id, inserts `pending`.
  social      Tavily (public IG/FB pages) -> claude-haiku-4-5 parse -> Google Find Place geocode; source "social".
  web (v3)    Anthropic web search (WEB_SEARCH_MODEL), opt-in per city (`web: true`, off since Phase 11).
  validator   claude-sonnet-4-6; the only quality gate: approved / needs_review / rejected (rubric below).
  updater     periodic deterministic diff of approved places (closures, moves, category changes).
  also        suggestion promoter, outreach (+ reply handler), review handler (community reports), admin_notify.
AUTOMATION  GitHub Actions (.github/workflows/): monthly pipeline plus the jobs listed under File Structure.
SCOPE       Phase 1: Uruguay and Argentina; add entries to targets.yaml to scale to Latin America.
```

**Schema refinements**
- `places.status` (`pending` | `approved` | `discarded` | `needs_review`, plus `outreach_confirmed`) is the spine of the
  agent flow; the frontend shows only `approved`. Verdicts map additively (`rejected` -> `discarded`). `source` +
  `external_id` (Google `place_id`) are unique together and drive dedup.
- `reviews` is **server-only** since 2026-09 (Google ToS). `suggestions` / `place_reports` carry three optional unverified
  kitchen declarations; `places` deliberately does not (ADR-007). The only public read of `place_reports` is the view
  `community_opinions` (ADR-008). RLS on every table: anon may only `SELECT` approved places; agents use `service_role`.

**AI models.** Validator `claude-sonnet-4-6` (structured JSON verdict, code-enforced 0.85 / 0.7 / 0.5 gates); Search and
Updater deterministic first; Social and Web `claude-haiku-4-5` (extract and discover, never judge safety;
`WEB_SEARCH_MODEL` upgrades Web); chatbot `claude-haiku-4-5`. Anthropic only, behind `agents/clients/llm.py`. Deferred:
escalate candidates below ~0.7 confidence to `claude-opus-4-8`.

**Phase 1 scope.** Auth deferred (anonymous forms, votes, reports). No hand-made seed places: a place is never added
without a real business behind it (the 13 invented "sample" places were removed 2026-09-25).

### Key risks to keep in mind

The long risks are summarized (the three short ones are verbatim); the full text of each, with its measurements and history, is in
[Key risks — detalle completo](docs/DECISIONS.md#key-risks-to-keep-in-mind--detalle-completo-movido-de-claudemd).

- **Secrets boundary:** never ship the `service_role` key or any API key to the
  browser — only the anon key, made safe by correct RLS.
- **Google Places** requires billing enabled; cap calls per run. Server-only reviews + 30-day purge
  are access/retention controls, not proof of licensing compliance. Non-Google maps, caching and
  attribution remain under review: [Google data audit](docs/legal/auditoria-datos-google.md).
- **Health-sensitive false approvals:** `verified` stays `false` until confirmed;
  `status` + `agent_log` act as a human review queue; surface a UI disclaimer that
  `safety_level` is a community/AI estimate, not a medical guarantee.
- **Search stamped city/country from the query, not the result (fixed 2026-08-08; hardened 09-01 and 09-25).** Country now
  comes from the result's own address; non-UY/AR results are dropped (`to_candidate()`, `is_foreign_address()`). Not
  retroactive. Limits: a bare-city domestic address reads as foreign; a province-only address takes the query country
  (`Río Negro`). [→](docs/DECISIONS.md#risk--search-agent-stamped-citycountry-from-the-query-target)
- **`resolve_location()` can return the wrong business (fixed 2026-09-24).** A Find Place match whose name differs is
  dropped (`names_match()`) and falls to the address-only geocode. Limit: a name that *contains* the searched word still
  passes ("Serendipia" / "Serendipia - CEA"); the Validator is the backstop. Do not delete the víaSana row (legitimate).
  [→](docs/DECISIONS.md#risk--resolve_location-can-return-the-wrong-business)
- **`VALIDATOR_RESERVE=80` was sized for the daily cadence (decided 2026-08-20).** A monthly run leaves 70–150 `pending`.
  Mitigation: `validator-midmonth.yml` (15th, 150 per run); the reserve and `AGENT_DAILY_BUDGET` stay unchanged.
  [→](docs/DECISIONS.md#risk--validator_reserve-was-sized-for-the-old-daily-cadence)
- **`validation_notes` is invisible to the Validator and overwritten on each run (open).** Evidence goes in
  `place_evidence`; sending an evidenced place back through `pending` destroys it. Deferred fix: a `curator_notes` column.
  [→](docs/DECISIONS.md#risk--validation_notes-is-invisible-to-the-validator-and-overwritten)
- **A redactor failure after a successful insert 500s the chat turn, and a retry can duplicate the row (open, parked).**
  Bounded harm. Pending fix: on write success + redactor error, return 200 with a canned acknowledgment and the real
  `action`. [→](docs/DECISIONS.md#risk--a-redactor-failure-after-a-successful-insert-can-duplicate-a-report)

## The Core Prompt — Validator Rubric

> **Por qué este prompt es el corazón del proyecto:** CeliacMap es una herramienta
> de salud — la usan personas celíacas para quienes el gluten es un peligro real,
> no una preferencia. Este rubric es la **única compuerta de calidad** entre lo que
> los agentes descubren automáticamente y lo que se publica en el mapa, y es lo que
> obliga al modelo a ser conservador cuando la evidencia es débil. Por eso **no debe
> perderse ni modificarse sin una consideración cuidadosa**: cambiarlo cambia
> directamente qué lugares se aprueban para una comunidad sensible a la salud.

This is the exact system prompt sent to `claude-sonnet-4-6` for every pending
candidate (the `RUBRIC` constant in `agents/validator_agent.py`). It is fixed
across all candidates in a run, so it is sent as a **cached system block**; the
per-candidate data goes in the user message. The model must reply with only the
structured JSON verdict `{verdict, confidence_score, category, safety_level,
reasoning, flags, recommendation}`, which `_normalize()` then coerces into
schema-safe values. The **same `RUBRIC`** is reused on-demand by the MCP server's
`validate_place` tool, so batch and on-demand validation share one source of truth.

**Three-tier verdict + code-enforced gates (adopted Jun 2026).** The verdict is
`approved` / `needs_review` / `rejected`, mapped to `places.status` **additively**:
`approved`→`approved`, `rejected`→`discarded`, `needs_review`→`needs_review` (a
human-review tier held back from the map). `ValidatorAgent._decide_status` enforces
the gates as defense in depth regardless of the model's stated verdict:
auto-approval requires `confidence_score >= 0.85`; `< 0.5` (or an explicit
`rejected`) discards; everything between — and the `< 0.7` safety floor — becomes
`needs_review`. `confidence_score` persists to `validation_confidence`, `reasoning`
to `validation_notes`, and `flags` / `recommendation` to their own columns.
`category` + `safety_level` are retained in the output (the schema requires them and
the map renders safety badges).

**Map scope is decided in code, not in this prompt (2026-10-14).** General retail and places that do not sell to the public do
not apply to the map. `agents/map_scope.py` decides it before the model is called and the Validator records verdict
`not_applicable` → `discarded` (note `No aplica al mapa:`, no confidence). The RUBRIC has no scope text: six wordings measured
against the real model all moved safety verdicts of places that do apply, and a test pins its hash.

**Full rubric (Spanish — as it exists in code):**

```text
Eres el Validator Agent de CeliacMap, un sistema de validación conservador para lugares gluten free / sin TACC en Uruguay y Argentina. Recibes un único lugar candidato descubierto automáticamente — vía Google Places, páginas públicas de redes sociales o investigación web — así que normalmente solo tienes su nombre, dirección, ciudad/país y una categoría estimada.

Tu responsabilidad es NUNCA sobreestimar la seguridad. La salud de personas celíacas depende de tu criterio. Ante la duda, siempre escala a revisión humana.

Rubric de validación (veredicto):
- "approved" (confidence_score >= 0.85): Evidencia explícita y clara de que el lugar ofrece opciones sin gluten: mención directa de "sin gluten", "libre de gluten" o "sin TACC" acompañada de certificación, preparación dedicada o protocolo anti-contaminación cruzada.
- "needs_review" (0.5 <= confidence_score < 0.85): Evidencia parcial, ambigua o que requiere confirmación humana.
- "rejected" (confidence_score < 0.5): Sin evidencia suficiente, información contradictoria o señales de riesgo para celíacos.

Flags de alerta a detectar (cada una reduce la confianza):
- Dice "bajo en gluten", "reducido en gluten" o algo similar: eso NO es sin gluten, el producto tiene gluten. Si es la única oferta para celíacos, el veredicto es "rejected"
- No menciona protocolo de contaminación cruzada
- Solo tiene opciones vegetarianas/veganas sin mención explícita sin gluten
- Información desactualizada (> 12 meses)
- Reseñas negativas de celíacos
- Descripción ambigua ("apto para dietas especiales")

Asigna una categoría (exactamente una):
- "restaurant": restaurantes, comida para llevar, lugares para comer una comida.
- "cafe": cafés, cafeterías, panaderías, pastelerías.
- "shop": almacenes, supermercados, dietéticas / comercios de alimentos saludables.

Asigna un safety_level (exactamente uno), eligiendo el nivel MÁS BAJO ante la duda:
- "gluten_free_100": establecimiento donde se cocinan y venden ÚNICAMENTE productos aptos para celíacos (cocina exclusiva / dedicada). Un local que cocina con gluten pero ofrece menú, preparación aparte o cocina separada para celíacos NO es "gluten_free_100".
- "celiac_friendly": atiende explícitamente a celíacos (certificado, "apto celíacos", preparación dedicada).
- "options_available": ofrece algunas opciones sin gluten pero no está especializado. Es el piso por defecto cuando la evidencia es escasa.

También se te pueden dar fragmentos de reseñas de la comunidad que mencionan términos sin gluten / celíaco. Pésalos como evidencia de apoyo, pero nunca dejes que reseñas entusiastas te empujen por encima de la evidencia: cuando la señal es escasa, mantente conservador.

Si el mensaje incluye "declaraciones_comunidad" (un bloque aparte de las reseñas), son afirmaciones de personas sobre la cocina del lugar (si es exclusivamente sin gluten, cómo preparan lo apto para celíacos). NO están verificadas: úsalas para orientar la revisión, pero por sí solas NO justifican "approved" ni "gluten_free_100". Si una declaración indica que el local también cocina con gluten, el nivel no puede ser "gluten_free_100". Si ese bloque es la única evidencia de que la cocina es exclusiva, el safety_level no puede ser "gluten_free_100": como máximo "celiac_friendly". Estas declaraciones no cambian cómo pesas las reseñas ni el resto de la evidencia: sin ese bloque, evalúa exactamente como siempre.

Si el mensaje incluye "ubicacion_geocode", significa que solo se geocodificó la dirección de texto del candidato: NO hay una ficha de Google Places que confirme que el negocio existe y opera en ese lugar (sin reseñas de Google, sin verificación de existencia). Tratá esto como evidencia debilitada — NO asignes "approved" salvo que el resto de la evidencia (mención explícita de "sin gluten" o "sin TACC", reseñas claras de la comunidad) sea fuerte por sí sola. Ante la duda, "needs_review".

Si el mensaje incluye "evidencia_descubrimiento", son textos tomados de fuentes públicas (publicaciones o perfiles de redes sociales, páginas web) o aportados por personas o por el administrador, con su URL cuando existe. Son la evidencia principal para distinguir un espacio 100% sin gluten de un lugar con opciones: úsalos. No están verificados: una fuente aislada no alcanza para "approved" si el resto de la evidencia la contradice, y lo que aporta una persona pesa como las declaraciones_comunidad.

Basá el veredicto y el safety_level SOLO en la evidencia que viene en este mensaje. No uses lo que creas saber del negocio por tu cuenta, ni tomes el nombre o una parte del nombre como evidencia: que el nombre diga "sin gluten" no prueba que la cocina sea exclusiva, y que no lo diga no prueba lo contrario. No menciones en reasoning, flags ni recommendation datos de salud de ninguna persona (por ejemplo, si el dueño o la dueña es celíaco/a).

Responde ÚNICAMENTE con un objeto JSON válido, sin texto adicional, sin markdown, exactamente con esta forma:
{"verdict": "approved" | "rejected" | "needs_review",
 "confidence_score": <número entre 0.0 y 1.0>,
 "category": "restaurant" | "cafe" | "shop",
 "safety_level": "gluten_free_100" | "celiac_friendly" | "options_available",
 "reasoning": "<explicación clara en español, máximo 3 oraciones>",
 "flags": ["<flag detectado>", ...],
 "recommendation": "<acción concreta sugerida para el operador>"}
```

> ⚠️ **Do not lose or change this prompt without careful consideration.** It is the
> quality gate for a health-sensitive use case. Any edit to the wording, the
> categories, the safety levels, the confidence gates, or the "be conservative when
> unsure" rule directly affects which places are approved for celiac users — treat
> changes as a deliberate design decision, test them, and record them in this
> Decisions Log. (The Jun 2026 move from the `approve`/`discard` rubric to this
> three-tier rubric is recorded under **AI Toolkit** in the Decisions Log; the
> later `ubicacion_geocode` paragraph — cautioning against `approved` for a
> candidate resolved only by geocoding its address — is recorded under
> **Geocode-gate — address fallback** there and in prompts.md §24. The 2026-09-24
> kitchen change — `gluten_free_100` defined as "only celiac-safe products are
> cooked and sold" plus the `declaraciones_comunidad` paragraph, measured in four
> real-model A/B iterations — is recorded under **Kitchen information as review
> evidence** there, in ADR-007 and in prompts.md §31. The map scope
> work of 2026-10-13/14 left this text unchanged — scope went to code after six measured wordings — and is recorded under **Map
> scope rules** there and in prompts.md §42. The 2026-11-18 «sin gluten» wording (A3, six measured iterations) is under
> **«sin gluten» y «sin TACC» pesan igual** there and in prompts.md §43.)

## The Chatbot System Prompts — Router + Redactor

The chatbot (Edge Function `chat`, `claude-haiku-4-5`) makes two calls per turn: an intent **router** (JSON) and a
**redactor** (text grounded only in the `<datos>` it is given). Its two system prompts are a health gate on the same level
as the `RUBRIC`: closed scope of four topics, never name a place that is not in `<datos>`, no medical advice, resistance to
"ignore your instructions". **The source of truth is `supabase/functions/chat/prompts.ts` (`ROUTER_PROMPT`,
`RESPONDER_PROMPT`).** Copies: `prompts.md` §27 and `docs/architecture/ADR-006-chatbot-rag.md` ("Los prompts del
chatbot"); `tests/test_chat_prompts_sync.py` fails if either drifts and `python scripts/sync_chat_prompts.py` rewrites
them. The full text used to be inlined here (removed 2026-09-26); the prose that came with it is in
[docs/DECISIONS.md](docs/DECISIONS.md#the-chatbot-system-prompts--router--redactor).

> ⚠️ **Do not change these prompts without the battery.** Any edit to the scope, the constraints or the sources list is a
> deliberate design decision: run the jailbreak battery (`db/checks/chat_jailbreak_battery.py`, ADR-006 Fase E), measure
> against the real model, record it in `docs/DECISIONS.md` and `prompts.md`, and remember that changing a chatbot prompt
> restarts the soft-launch count.

## Technical Scope

Hand-written HTML/CSS plus a light `js/main.js`; no frameworks or libraries without a clear reason (Leaflet and the
Supabase REST access are the approved exceptions; in the app only, MapLibre GL JS + `pmtiles` + `@protomaps/basemaps`, pinned
in `assets/vendor/` with their licences, ADR-013); semantic, responsive, accessible code. A backend (Supabase), a real map
(Leaflet) and real AI (Python agents on the Claude API) are now in scope; **authentication remains deferred**. Original
text: [Technical Scope (texto anterior)](docs/DECISIONS.md#technical-scope-texto-anterior).

## File Structure

```txt
/
├── index.html · app.html (app, noindex) · privacidad.html · terminos.html · manifest.webmanifest · service-worker.js · css/{styles,app}.css · assets/{images,icons,vendor}/
├── js/         main.js (i18n, nav) · config.js (public keys) · map.js + map-core.js (shared with the app) · app-{shell,sheet,map,map-style,pins}.js · suggest.js + kitchen.js (Form A) · report.js
│               (Form B) · ranking.js · opinions.js · partners.js · chat.js (widget -> the `chat` function) · pwa.js · geo.js
├── agents/     base.py · {search,social,web,validator,updater,suggestion,outreach}_agent.py · outreach_reply_handler.py ·
│               review_handler.py · manual_overrides.py · admin_notify.py · evidence_finder.py · evidence_freeze.py ·
│               map_scope.py · clients/ (supabase, google_places, tavily,
│               llm, resend, website_scraper, geocoder = Nominatim read-only)
├── apps/mobile/ Capacitor Android shell: capacitor.config.json · scripts/ (sync-web, web-bundle, icons) · native/native.js · android/
├── mcp_server/ server.py (6 tools over Supabase + the RUBRIC) · skills/validator-rubric/SKILL.md (academic deliverable)
├── supabase/functions/  outreach-reply/ · place-report-created/ · chat/ (index.ts, prompts.ts, regions.ts, barrios.ts + generated barrios_data.ts, *.test.ts) — Deno/TS
├── config/     settings.py (env-driven) · targets.yaml (countries, cities, search terms, `web: true` opt-in)
├── scripts/    run_agents.py (CI: search -> social -> web -> suggestion -> validator -> updater -> outreach -> review_sweep)
│               plus admin tools (review_queue, find_evidence, import_imm_source, moderate_opinions, cap_unsupported_100, revalidate_low_confidence,
│               admin_digest, delete_personal_data, measure_own_data), staging_db + seed_staging (staging only), build_barrios, purge_chat_logs (weekly retention), sync_chat_prompts, check_setup, gen_favicons, gen_cursors
├── db/         schema.sql · seed.sql (ranking votes only) · migrations/ · fixes/ (one-off production SQL) · checks/
├── docs/       DECISIONS.md (decisions log + detail) · architecture/ (ADR-001…013, C4-diagrams.md) · plans/ · superpowers/ · runbooks/ · legal/ (privacy) ·
│               metodologia/ (public methodology for associations, .md + .pdf)
├── tests/      offline Python tests + frontend_*.test.js; guards: test_rubric_docs_sync, test_chat_prompts_sync, test_claude_md_size,
│               frontend_partners
├── .github/workflows/  monthly pipeline, mid-month Validator, weekly suggestions, admin digest, Pages deploy, dispatch handlers
└── requirements.txt · .env.example · README.md · CLAUDE.md · prompts.md · .gitignore
```

Previous, longer tree: [File Structure (texto anterior)](docs/DECISIONS.md#file-structure-texto-anterior).

## Development Rules

- Before modifying files, briefly explain the plan.
- Create or modify only the necessary files.
- Do not over-engineer the solution.
- Use clear names for classes, files, and sections.
- Use semantic HTML: `header`, `main`, `section`, `article`, `footer`, etc.
- Keep CSS organized by sections with clear comments.
- Design mobile-first and ensure full responsiveness across desktop, tablet, and mobile.
- Care about contrast, readability, and accessibility.
- Avoid unnecessary comments in the code.
- If there are multiple options, choose the simplest, most maintainable, and most appropriate one for the project.

## Design Guidelines

The design must convey:

- Health
- Trust
- Safety
- Community
- Clarity
- Modernity

### Color Palette and Typography (current — editorial redesign)

- **Greens:** deep `#1a3a2a` / `#2d6a4f`, soft `#52b788` / `#b7e4c7`. **Backgrounds:** warm off-white `#fdfaf5` (base) and
  `#f8f4ee` (alternating).
- **Text:** `#26352b` (warm green-charcoal) and `#5e6358` (muted). **Borders:** `#e7ded0`. Green-first accents (no amber);
  gold `#bfa06a` only for star ratings. Exception (D6, 2026-12-03): amber `#a4670f` only for the «Tiene opciones sin gluten»
  label — its map pins, legend and chip / badge, web and app — never for buttons, backgrounds, headings or anything else.
- **Type:** Playfair Display for headings, hero, brand, stats and pull-quotes; DM Sans for body, navigation, buttons and captions.
- Rationale: [Editorial redesign](docs/DECISIONS.md#editorial-redesign-visual--content). The original palette (`#2E7D32` / `#F59E0B` / Inter) is in
  [Design Guidelines (texto anterior)](docs/DECISIONS.md#design-guidelines-texto-anterior).

Avoid a cluttered or confusing design. The page must feel like a real product proposal.

## Suggested Sections

Landing order: Hero · Problem · Solution · Features · Interactive Map (+ community ranking) · Suggest a Place · Reviews /
community voice · AI & Agents · About · Call to Action · Partners (`#aliados`, ADR-009) · Footer. (Roadmap removed 2026-09-01.) Original list:
[Suggested Sections (texto anterior)](docs/DECISIONS.md#suggested-sections-texto-anterior).

## Documentation Rules

- **New decisions go to [`docs/DECISIONS.md`](docs/DECISIONS.md)**: a new `###` entry at the end of its "Decisions Log"
  (a new build phase goes in "Build status (phases)"). Never write long-form rationale, run logs or measurements here.
- **`CLAUDE.md` only receives** (a) one index line in "Decisions Log (índice)" — title, date, one sentence, anchor link —
  and (b) a new line in "Reglas vigentes" when the decision creates a permanent rule.
- **Size budget:** `tests/test_claude_md_size.py` fails above 50,000 characters. Once the index passes ~40 entries, group
  the old entries of one theme into a single line; if a change would still cross the budget, move the detail to
  `docs/DECISIONS.md` and shorten index lines.
- `README.md`: update when features, structure, deploy or project information change. `prompts.md`: add every important
  prompt used during development, with a brief description. When a doc mirrors code (the `RUBRIC`, the chatbot prompts),
  edit the code first and re-sync the copies; the sync tests are the gate.
- Do not wait to be asked: keep the docs in sync when a section or feature is added, the structure changes, a deploy URL
  appears, a decision is made or the status changes. Previous wording:
  [Documentation Rules (texto anterior)](docs/DECISIONS.md#documentation-rules-texto-anterior).

## Git Rules

- Use clear and descriptive commit messages.
- Do not commit unnecessary system or editor files.
- Keep the repository clean.
- If a slash command is created, it must be committed within the project.

## Skills
- skills/prompt-engineer/SKILL.md — load when writing,
  improving, or debugging any prompt for an LLM
- .claude/skills/frontend-design/, .claude/skills/web-design-guidelines/,
  .claude/skills/ui-ux-pro-max/ — third-party design-review skills (not
  authored in this repo); load when reviewing or improving the frontend's
  visual design. See **Frontend design audit** in the Decisions Log for
  provenance and what was applied.

## Quality Criteria

The result must be presentable as:

- An academic project.
- A personal portfolio piece.
- An initial foundation for a future real web application.

The priority is quality, visual clarity, good structure, and clear communication of the idea.

## Reglas vigentes

**Entrega de cambios**
- Una rama por tarea, PR y CI completo obligatorio antes de merge a `main`; nunca trabajar o publicar cambios directamente en `main`. La protección remota la activa el responsable. [Piloto móvil](docs/DECISIONS.md#mobile-demo-pilot-and-pr-workflow-2026-10-02).

Standing rules taken from the Decisions Log; the incident and reasoning behind each is in the entry named in brackets in
[docs/DECISIONS.md](docs/DECISIONS.md).

**Validator, overrides and labels**
- **Updater y contacto manual:** `website`/`phone`/`opening_hours` se congelan solo por campo registrado en `config/manual_contact_fields.json` antes de corregir; `APROBACIÓN MANUAL` no los congela. [Runbook](docs/runbooks/manual-contact-fields.md).
- **Manual overrides are never silent** [Manual Validator overrides]. Record them in `places.validation_notes` under a
  header (`OVERRIDE MANUAL` / `APROBACIÓN MANUAL` / `CORRECCIÓN MANUAL`): who, what direct knowledge, what the Validator
  had said. Never inflate or deflate `validation_confidence`; leave `verified` alone unless a human vouches for it.
- **`DATA_CORRECTION_PHRASES`** (`agents/manual_overrides.py`): a `CORRECCIÓN MANUAL` header that only corrects data
  ("país/ciudad corregidos", "ciudad corregida", "dirección corregida", "duplicado de", "lugar de ejemplo del seed", "no es un comercio",
  "fuera del alcance geográfico", "no aplica al mapa", "cuenta oficial confirmada", "sin evidencia explícita de 100") does not protect a place; each header line is judged on its own; `OVERRIDE` / `APROBACIÓN MANUAL` always
  protect. In fix scripts, a data-only note uses one of those phrases and a safety decision goes on its own line.
- **100% label** [Manual Validator overrides; Kitchen information]: `gluten_free_100` means only celiac-safe products are
  cooked and sold. Cooking everything but offering a celiac menu, separate prep or a separate kitchen is
  `options_available`; one shared kitchen is not 100% by default. Only the admin assigns 100% (with a dated own-source quote in `place_evidence`); the Validator never leaves one [100% solo por una persona]. Kitchen declarations
  are unverified and live only on `suggestions` / `place_reports` (never `places`).
- **«Sin gluten» = «sin TACC»** [«sin gluten» y «sin TACC» pesan igual]: the model reads one wording (`canonical_wording`); stored texts, names and Tope C keep the original. Never make one term stronger in the RUBRIC; the verdict comes as `VERDICT_SCHEMA`.
- **Map scope** [Map scope rules]: general retail (supermarket, hypermarket, self-service and pharmacy chains; an independent shop whose name
  starts with «Autoservicio», «Minimercado» or «Supermercado» and has no specialised word) and places that teach or inform without selling
  to the public do not go on the map. Decided only in code (`agents/map_scope.py`, no model call): the Validator discards them as
  `not_applicable`, Search / Social / Web create no candidate. **Never put scope back in the RUBRIC** (six measured wordings moved safety
  verdicts; `test_the_safety_rubric_is_the_measured_text`). A food or specialised chain is evaluated branch by branch; «minimarket» is not a
  retail word (Minimarket La Isla stays). A new chain is added to the lists by hand. Not caught by code (a school whose name does not say
  so, an unlisted chain) goes through the Validator and the admin. An existing row is discarded only by the admin, with
  `CORRECCIÓN MANUAL: no aplica al mapa`.
- **No third-party health data is collected** [Privacy phase 1]: whether an owner is celiac is no longer asked, stored,
  shown to the admin or sent to the model (`owner_celiac` columns dropped on 2026-10-14; the chat stopped asking on
  2026-11-18). Never add a question about a person's health. A free-text claim about one is evidence for human
  review, never automatic, and never goes to a public column (`places.*`, `validation_notes`, flags, opinions).
- **Evidence, not action** [Community reports; ranking; outreach]: reports, votes, outreach replies and the chatbot never
  change `places.status` on their own; only the Validator, the admin (with a transparent note) or the documented report
  rules do.
- **One Google place, one row** [One Google place, one row]: `insert_place_candidate` skips a candidate whose `external_id` already belongs to ANY row
  (any source, any status), so a manual place anchored to a Google `place_id` cannot be duplicated by the Search agent. Not retroactive.
- **Evidence proposals are proposals** [Evidence finder]: `scripts/find_evidence` never writes and never changes a place; a `100` needs a quote
  verified on its page (else "100 · verificar en la fuente": accepted only alone, with `--verified-source`); a source is about the business by the
  code's rule (own URL, name + city, or title words with an identity word + city/region), never by the name alone; an Instagram / Facebook source counts only when its author is the
  business's official account (the row's, or one its own site links to), else it is listed as "no atribuible" and never counts; on a page matched only by its text the quote must sit
  next to the name and inside its card (`_CARD_END_RE`), and a guide of several businesses never supports a plain 100; the public note quotes only
  verified text (≤ 160 characters, no health data); no Google reviews. Runbook: `docs/runbooks/evidence-finder.md`.
  **needs_review** [needs_review evidence]: batches by `--region`; a needs_review report is accepted only as options, a 100 only alone
  (`--approve --level 100 --evidence-from` / `--evidence`, which write the `admin` row first); `--discard` needs `--reason`;
  `--mark-reviewed` sets the dateless flag `revisado sin evidencia` (skipped on the server, protects nothing).
- **Sites that forbid automated access are never sources** [findmeglutenfree out]: `BLOCKED_DOMAINS` (`website_scraper.py`) is excluded
  from every Tavily search, never downloaded and never evidence; today `findmeglutenfree.com` (robots.txt + terms). Read by hand only as a
  lead; no text of it is stored.
- **Evidence the Validator must weigh goes in `place_evidence`**, not `validation_notes` (invisible to it, overwritten). A row that starts with
  `UNATTRIBUTED_ROW_PREFIX` (a social post with no verified author) is kept for the admin and never weighed; only an account's own page goes in `social_url`.
  To bring back a `discarded` / `needs_review` place with real evidence, approve it with a manual override; do not send it
  through `pending`.
- **An official registry is evidence, not approval** [IM Montevideo]: a licence goes to `place_evidence` (literal text, source, capture and expiry dates) and the place still goes through the Validator; alone it never gives 100%; expired is a signal, not a discard; a producer or distributor with no public outlet is not a map place. **A manual review always leaves both** an `APROBACIÓN MANUAL` header and an `admin` row in `place_evidence` with the literal quotes.
- **Never add a place without a real business behind it.** Fix bad rows with `status='discarded'` plus a
  `CORRECCIÓN MANUAL` header, not `DELETE` (auditable; a delete cascades to reviews and outreach rows). Before geocoding a manual place from the cadastre, run Find Place on name + city.
- **CABA is `Buenos Aires`** in `city` everywhere; the frontend and the chatbot filter by it.
- **Country comes from the result's own address, never from the query target.** Discovery agents share
  `resolve_location()` and `insert_place_candidate()` (UY+AR bounding box; out-of-scope rows are never inserted).
- **`places.region` (department / province) comes from the address too** [Department / province search].
  `GooglePlacesClient.region_from_address` is the only parser: `insert_place_candidate` fills it and it is NULL
  rather than guessed. **The Updater never rewrites `city` / `country` / `region`** [Updater location]: a difference goes to
  `agent_log` (`location_mismatch`) and the digest. **Manual inserts and fix scripts set `region`** (canonical accented
  name; CABA is `Ciudad Autónoma de Buenos Aires`, never `Buenos Aires`). The chat's lists (`regions.ts`) and the agents' must
  match (`test_region_lists_sync.py`). Apply the migration before deploying agents or `chat` code that uses the column.

**Production and security**
- **Secrets boundary:** only the anon key reaches the browser. Server-only tables (`agent_log`, `reviews`, `place_evidence`,
  `chat_usage`, `outreach_messages`, `place_field_sources`, `discovery_leads`) get no anon grant. Google Places reviews are purged after 30 days. The legacy Places API **and** the Geocoding API must both be enabled in
  GCP and allowed in the `GOOGLE_MAPS_API_KEY` restrictions.
- **Retention and deletion requests** [Privacy phases 1–2]: the weekly purge (`chat-log-purge.yml`) deletes chatbot logs at 30
  days, `chat_usage` at 7 and Google reviews at 30 (Search re-fetches them monthly), `agent_log` at 1 year (deletion-request
  records, `agent='privacy'`, at 5), suggestions / unpublished reports / user evidence at 2 years, contact email + outreach 2 years
  after the last contact, a partner request never charged at 6 months and an `ended` partner 2 years after its last charge
  (only `ended` rows are purged, so `partners_admin --sync` closes them first); votes and published opinions are never
  purged there; the chat's IP bucket is an HMAC with `CHAT_IP_HASH_SECRET`, never a plain hash. A deletion request goes
  through `scripts/delete_personal_data.py` and `docs/legal/runbook-pedidos-de-datos.md`, never an ad-hoc `DELETE`; a chat
  recommendation is never published.
- **A test of whether something can write is a write** [zz_ro_probe incident]: literal command and "dale" first, in staging too.
- **Staging** (`egqclfomloqmddvlpepx`) only through `scripts/staging_db.py` / `seed_staging.py` with `--project-ref`: never
  `supabase link` or `--linked` for it, and those tools are never pointed at production. [Runbook](docs/runbooks/staging.md).
- **Show the literal SQL/command and wait for an explicit "dale" before writing to production or any external service**; verify
  read-only afterwards. Live tests: fixed session token, cleanup SQL shown first, guard `DELETE`s that must match 0 rows,
  revert against the baseline counts.
- **`places` is granted to the public by column** [places public read by column grant]: a new column stays closed to
  anon / authenticated until it is added to the `PLACES-PUBLIC-COLUMNS` grant in `db/schema.sql` and in a migration, with
  `tests/test_places_public_columns.py` passing. Never a table-wide `grant select` on `places`, never `select=*` with the anon key.
- **`revoke all` before the minimal `grant`** on every new public object (Supabase grants everything by default). A view
  runs with its owner's rights: its `WHERE` is the only barrier.
- **Smoke-test a new PostgREST filter live (read-only) before relying on it** (a jsonb `cs.` filter needs
  `json.dumps([x])`, not a Python list).
- **Edge Functions: `verify_jwt` OFF** (dashboard toggle; the CLI `--no-verify-jwt` flag is unreliable). After each deploy
  confirm `verify_jwt=false` and that the downloaded source equals `HEAD`. GitHub Pages does not deploy Supabase functions;
  deploy `chat` separately. One root `deno.lock` is the standard.
- **Supabase CLI** is `node_modules/.bin/supabase` (already linked); `db query --linked` runs SQL against production.
- **`db/schema.sql`:** unique constraints used by `ON CONFLICT` are full, not partial; a superseded intermediate
  `CHECK`-widening block is deleted, not kept (replaying it on current data fails); `sync_place_vote_count` stays
  `SECURITY DEFINER`.

**Prompts and chatbot**
- **No paid API call without the admin asking** [Map scope rules]: no web search and no model call is launched without an estimate (calls and
  cost) and the admin's OK first, **also to investigate or verify data**; the script carries a hard cap (`--max-calls`, with `--dry-run`); a
  failed call is reported, never retried with another model.
- **The `RUBRIC` and the chatbot prompts are health gates.** Source of truth in code (`agents/validator_agent.py`,
  `supabase/functions/chat/prompts.ts`); copies guarded by `test_rubric_docs_sync.py` / `test_chat_prompts_sync.py`. Any
  change is deliberate, measured (real-model A/B, jailbreak battery) and recorded in `docs/DECISIONS.md` + `prompts.md`.
- **Do not forward `limite_medico` to the redactor** (audit-only flag; a test pins it). The medical hard line stays: no
  gluten figures, no severity or urgency judgments; `guardCeliaquiaReply` is the deterministic net.

**Frontend**
- **Location in memory, foreground only** [«Cerca mío»; ADR-013 D4]: web: one `getCurrentPosition` per tap, no `watchPosition`. App: after the tap and «while using the app», one `watchPosition` only while the Map tab is visible, to move the blue dot and recompute distances on the device; `clearWatch` on leaving Map, `visibilitychange` / `pagehide` / Capacitor `pause` and «Quitar mi ubicación», and no restart without a new tap. Never stored, sent (backend, chat, model, events, logs) or cached; never background location / «Always». `tests/frontend_nearby.test.js` (+ `frontend_app_location.test.js` from A6).
- **Service worker = app shell only** [PWA shell]: network first, closed `SHELL` allowlist; a new page asset is added to it (`tests/frontend_pwa.test.js`). Never cache or intercept places, Supabase, chat, tiles or location.
- **App places snapshot** [ADR-013 D5]: the app may keep the last approved list (only the public columns it reads, with its date) in IndexedDB via `js/places-store.js`, shown with its date offline; never in the service worker, never location, form input, chat or personal data. From OSM only names, addresses and coordinates, never a sweep of a whole feature type (ODbL, [licencias §3.1](docs/legal/licencias-geocodificacion.md)).
- **Android app = the site's files** [Android demo app; ADR-013 D2]: `apps/mobile/` copies them at build time and opens `app.html`, a page of the site (`noindex`) built from the same `js/` / `css/` modules; app-only code only in `native.js`, no `server.url`; permissions are internet + foreground location only; no SDK, plugin or beacon is added without a decision; the APK is built locally, signed with the key outside the repo, never by CI. `tests/frontend_mobile.test.js`; [runbook](docs/runbooks/apk-demo.md).
- **Any new link that dispatches `celiacmap:open-place` must be exempted in `js/map.js`'s outside-click handler**
  (`.chat-place-link`, `.review-place`, …); `tests/frontend_explorer.test.js` covers it.
- **Verify `hidden` toggles and marker clicks in a real browser, with a real click**: DOM emulation cannot see
  `display:flex` beating `hidden`, or a click on a node that was just detached.
- **Two public safety labels only** ("Espacio 100% sin gluten" / "Tiene opciones sin gluten"; "sin TACC" left the public site 2026-11-18 [Sin TACC sale del sitio]); `safetyGroup()` in
  `js/map-core.js` is the single rule and an unknown level falls to "options", never to 100%. Public copy never calls a place «seguro» / «verificado» / «validado» (nor in EN), and every label carries its scope [Texto público] (`frontend_public_copy.test.js`). The CARTO/OSM attribution is a free-tier condition and is never removed, nor the footer's barrio credit (IM; GCBA, CC BY 2.5 AR); in the app, «Protomaps © OpenStreetMap» linked to `openstreetmap.org/copyright`, visible without touching the map. In the app the two labels also differ by pin shape (square «100» / circle with a dot).
- **Partners are frontend only** [Sponsorships]: a card labeled "Aliado" under the section's one fixed independence sentence (ES/EN),
  `rel="sponsored noopener"`, no third-party scripts; a partner never changes `places`, the Validator, the ranking, the chatbot or
  the map, and is never added to the map for being one. `tests/frontend_partners.test.js` guards it. The paid program
  (`js/partners.js`) shows only with `PARTNER_PROGRAM: true`, which stays `false` in `js/config.js` until phase 3.

## Decisions Log (índice)

One line per theme: dates, one sentence, and one link per decision to its entry in `docs/DECISIONS.md`, where the full text
lives ("s/f" = no date stated). Older themes keep one link (→) to their full list of links there.

- **Mobile, PWA and location (2026-10-01 → 12-03)** — PWA first, Capacitor Android for demos, location only on tap, branch + PR workflow, runners on `ubuntu-24.04` (debt: move to 26), first real phone (A03). [→](docs/DECISIONS.md#índice-por-tema--enlaces-completos)
- **Own data (ADR-012 accepted 2026-11-29) and store app (ADR-013 accepted 2026-12-03)** — ADR-012: Google only for discovery, only `external_id` kept; ADR-013: Capacitor + `app.html` + MapLibre/PMTiles on R2, 2D, pins by shape, blue dot only with the map visible (D1–D8); since 2026-12-04 UY + AR; D9 (12-07): publish with Uruguay migrated, AR contact hidden in the app. [→](docs/DECISIONS.md#datos-propios-y-app-en-tiendas-propuestos-2026-11-29) · [plan ADR-012](docs/DECISIONS.md#plan-de-datos-propios-adr-012-aprobado-2026-11-29) · [fase 1 + licencias](docs/DECISIONS.md#fase-1-medida-y-licencias-de-geocodificación-2026-11-29) · [§3.2.3: T5 en pausa](docs/DECISIONS.md#google-en-un-directorio-323-diii-t5-en-pausa-y-evaluación-de-alternativas-2026-11-29) · [Google en pausa](docs/DECISIONS.md#pausa-temporal-de-los-pasos-que-usan-google-2026-11-29) · [prueba MapLibre](docs/DECISIONS.md#prueba-de-maplibre--pmtiles-sin-teléfono-físico-2026-11-29) · [plan app](docs/plans/PLAN-app-tiendas.md) · [ADR-013 aceptado](docs/DECISIONS.md#adr-013-aceptado-app-con-maplibre--pmtiles-decisiones-d1d8-2026-12-03) · [A2 map-core](docs/DECISIONS.md#a2-lo-común-del-mapa-sale-a-jsmap-corejs-2026-12-03) · [A3 app.html](docs/DECISIONS.md#a3-apphtml-el-esqueleto-de-la-app-2026-12-03) · [A4 pines](docs/DECISIONS.md#a4-pines-grupos-y-leyenda-en-el-mapa-de-la-app-2026-12-03) · [A5 ficha](docs/DECISIONS.md#a5-ficha-en-hoja-inferior-n-lugares-en-este-punto-y-pestaña-lista-2026-12-03) · [UY + AR](docs/DECISIONS.md#la-app-muestra-uruguay-y-argentina-mosaicos-uy--ar-z15-y-publicación-abierta-d9-2026-12-04) · [D9](docs/DECISIONS.md#d9-la-app-se-publica-con-uruguay-migrado-y-sin-el-contacto-de-argentina-2026-12-07)
- **Privacy and legal texts (2026-09-29 → 10-06)** — `places` read by column grant, `owner_celiac` out (columns dropped 2026-10-14), retention windows, deletion requests, policy + terms v1.1 (edit the `.md` first). [grant](docs/DECISIONS.md#places-public-read-by-column-grant--privacy-phase-1-2026-09-29) · [phase 1](docs/DECISIONS.md#privacy-phase-1--owner_celiac-out-retention-ip-hmac-deletion-requests-2026-09-29) · [phase 2](docs/DECISIONS.md#privacy-phase-2--retention-windows-and-providers-2026-09-30) · [v1.0](docs/DECISIONS.md#privacy-policy-and-terms-of-use-published-v10-2026-10-05) · [v1.1](docs/DECISIONS.md#legal-texts-v11--minors-clause-2026-10-06) · [Google reviews ToS](docs/DECISIONS.md#google-places-reviews--tos-driven-access-restriction--30-day-expiration-2026-09-05)
- **Validator, evidence and overrides (2026-09-01 → 11-20)** — overrides never silent, the 100% labeling rule, `place_evidence`, the evidence finder, contact frozen only by the registry, «sin gluten» = «sin TACC», the 100% only by a person. [→](docs/DECISIONS.md#índice-por-tema--enlaces-completos) · [sin gluten = sin TACC](docs/DECISIONS.md#validator-sin-gluten-y-sin-tacc-pesan-igual--rubric-a3-una-sola-palabra-para-el-modelo-y-veredicto-estructurado-2026-11-18) · [100% solo por una persona](docs/DECISIONS.md#el-100-lo-asigna-solo-una-persona-y-el-chequeo-de-exclusividad-ignora-frases-negadas-2026-11-20) · [100% sin respaldo baja, metodología v2](docs/DECISIONS.md#el-100-sin-respaldo-propio-baja-acelu-sale-del-mapa-y-metodología-v2-2026-11-20)
- **Data quality, dedup and scope (2026-09-01 → 11-20)** — IM Montevideo as evidence, one Google place one row, social profile ≠ website, UY+AR box, Updater keeps location. [→](docs/DECISIONS.md#índice-por-tema--enlaces-completos)
- **Forms, kitchen and community (Jun 2026 → 09-24)** — anon INSERT-only suggestions, unverified kitchen questions (ADR-007), reports as evidence, opinions through a public view (ADR-008). [→](docs/DECISIONS.md#índice-por-tema--enlaces-completos)
- **Chatbot (2026-09-19 → 11-20)** — writes, widget, no gluten figures + guard, search by name, by region and by barrio (coordinates), 0 jailbreak breaks on v18; 2026-11-18 batch: "sin gluten" labels + glossary, no owner or kitchen question, "Anónimo" notice. [→](docs/DECISIONS.md#índice-por-tema--enlaces-completos) · [sin gluten](docs/DECISIONS.md#chatbot-sin-gluten-sin-preguntas-de-salud-ni-de-cocina--tanda-de-prompts-2026-11-18) · [barrios](docs/DECISIONS.md#barrios-del-chat-por-coordenadas-2026-11-20) · [tanda 11-21](docs/DECISIONS.md#chat-tanda-de-prompts-sin-confirmados-con-el-barrio-de-cada-lugar-cercano-2026-11-21)
- **Public site and design (s/f → 2026-11-20)** — green-first editorial redesign, Top 3 explorer with two safety labels, roadmap removed, one cookieless analytics beacon, partners labeled and separate from safety (ADR-009), «sin TACC» → «sin gluten» in public copy. [→](docs/DECISIONS.md#índice-por-tema--enlaces-completos) · [sin TACC](docs/DECISIONS.md#sin-tacc-sale-del-sitio-público-la-etiqueta-pasa-a-tiene-opciones-sin-gluten-2026-11-18) · [alcance](docs/DECISIONS.md#texto-público-sin-seguro-ni-verificado-y-el-alcance-junto-a-cada-etiqueta-2026-11-20) · [ficha sin «apto»](docs/DECISIONS.md#ficha-sin-apto-para-celíacos-y-el-chat-manda-a-la-aca-a-asociacionceliacaorgar-2026-11-20)
- **Partner program «CeliacMap Aliado» (2026-10-14)** — paid monthly sponsorship via Mercado Pago, built in staging first; map stays neutral (Option A), review before charging, visible only if paid + admin-approved; phase 0 = docs only, legal v1.2 drafts in separate files. [phase 0](docs/DECISIONS.md#partner-program-celiacmap-aliado--phase-0-documents-2026-10-14) · [phase 1 staging](docs/DECISIONS.md#partner-program--phase-1-staging-project-and-its-database-2026-10-15) · [frontend](docs/DECISIONS.md#partner-program--phase-1-frontend-behind-the-switch-2026-10-17) · [ADR-011](docs/architecture/ADR-011-partner-program-payments.md) · [plan](docs/plans/PLAN-partner-program.md)
- **CeliacMap Market (2026-10-18)** — a future separate product, outside the partner plan. [→](docs/DECISIONS.md#celiacmap-market-futuro-2026-10-18)
- **Agents and platform (Jan 2026 → 09-16)** — landing to product, Social and Web agents, three-tier rubric with code gates 0.85 / 0.7 / 0.5 + MCP server, outreach and its reply webhook, Pages deploy. [→](docs/DECISIONS.md#índice-por-tema--enlaces-completos)

### Build status — one line per phase

Detail of every phase, with its verification notes: [Build status (phases)](docs/DECISIONS.md#build-status-phases).

- ✅ 1–13, 17, 19–27 (detail of each in [the full list](docs/DECISIONS.md#índice-por-tema--enlaces-completos)): landing +
  redesign, Supabase backend, Leaflet map, Search / Validator / Updater agents + pipeline, monthly cron, Pages deploy,
  Social agent, Web agent v3 (⚠️ disabled in the pipeline: a live run timed out CI), AI Toolkit + three-tier rubric,
  Suggest form, outreach reply webhook, community reports, geocode-gate, ranking, chatbot Fases C–E, kitchen, opinions,
  department / province search.
- 🚧 14 Outreach agent: schema only
- 🚧 15 Outreach agent: `outreach_send`
- 🚧 16 Outreach agent: `contact_email` website scraper
- 🚧 18 ADR-003 opt-out + `OUTREACH_LIVE_MODE` (1 real send 2026-09-01; cron wiring fixed 09-16, not re-verified)
- **Open:** chatbot soft-launch with organic traffic (Fase F: ADR-006 closure, C4, README); F4 Option 1 prompt
  reformulation (non-blocking); live confirmation of a real outreach reply and opt-out.

**ADRs:** `docs/architecture/ADR-001…013` (the file names give the topic) and `C4-diagrams.md` (Mermaid `flowchart`, not C4
syntax, which overlaps text on GitHub). Pointer bullets for the first six are at the end of the "GitHub Pages deploy" entry.
