# CeliacMap

A digital platform that helps the celiac / "sin TACC" community find safe,
gluten-free places — on a real interactive map, kept fresh by AI agents.

## Goal

Help people with celiac disease or gluten intolerance find trusted, verified
places nearby, starting in Uruguay and Argentina and scaling across Latin America.

## Status

🚧 Evolving from a portfolio landing page into a functional product.

- ✅ Landing page (single page, fully responsive, bilingual ES/EN).
- ✅ Supabase backend (`places` / `reviews` / `agent_log`, RLS, community-ranking seed).
- ✅ Live Leaflet map backed by Supabase (reads approved places, category filters).
- **UI update (2026-10-01, deployed):** larger CSS-animated assistant with four local
  shortcuts; original circular pins, directions, linked Top 3, manual exploration,
  and an expanded map. No new dependencies. [Decisions and local review](docs/DECISIONS.md#assistant-and-map-interaction-polish-2026-10-01).
- ✅ **Search agent** — discovers places via Google Places, inserts candidates as
  `pending`, and enriches them with gluten-free review snippets.
- ✅ **Social agent** — discovers public Instagram / Facebook pages via the Tavily
  Search API, parses each lead with `claude-haiku-4-5`, resolves it via
  `GooglePlacesClient.resolve_location` (Find Place, then a Geocoding-API address
  fallback), and inserts candidates as `pending`. _(Live: a run inserted 30 social
  candidates; the Validator approved 23.)_
- ✅ **Web agent (v3, autonomous)** — hands `claude-sonnet-4-6` the Anthropic web
  search tool and a single city, letting it reason freely about where to find
  gluten-free / sin TACC places (forums, blogs, FB groups, Instagram, news) instead
  of a fixed query matrix; geocodes each lead, dedups across sources, inserts as
  `pending` (`source='web'`). Opt-in per city via `web: true` in `targets.yaml`
  (Montevideo + Buenos Aires to start).
- ✅ **Suggest a Place form** — a public form (no login) lets anyone submit a
  gluten-free / sin TACC place that isn't on the map yet. The browser writes raw
  input (no coordinates) into a `suggestions` table via the anon key (RLS:
  INSERT-only); the daily **Suggestion promoter** resolves each via
  `resolve_location` (Find Place, then a Geocoding-API address fallback so a
  GF business that only exists on Instagram still lands on the map), dedups, and
  promotes it into `places` as `pending` (`source='user'`) for the Validator to
  judge. Honeypot + timing + cooldown guard against spam. The "add a place" form (and
  the chatbot, when someone adds a business) also asks two optional questions about **how the place cooks** —
  is the kitchen exclusively gluten free, and how is celiac food prepared if not (whether the owner is celiac is
  no longer collected: third-party health data, privacy phase 1). The answers are stored server-side as **unverified
  evidence** (never publicly readable): a community claim does not put a place at "Espacio 100% sin gluten"
  on its own — community-suggested places are capped in code, and the rubric
  (measured against the real model) keeps every other source from doing it too;
  the admin decides ([`ADR-007`](docs/architecture/ADR-007-kitchen-info-as-evidence.md)).
- ✅ **Community opinions** — the positive recommendations people leave in the
  "Recommend / report" form (optionally with their name, otherwise "Anónimo") show up in
  "La voz de la comunidad" **only after the admin approves them**; negative reports are never
  shown. The public reads a single view (`community_opinions`, 8 explicit columns); the
  underlying table stays closed. Moderate with `python -m scripts.moderate_opinions`
  (list pending) and `--approve ID --apply` / `--hide ID --apply`
  ([`ADR-008`](docs/architecture/ADR-008-published-community-opinions.md)).
- ✅ **Partners** — a separate "Aliados" section before the footer shows the project's first
  partner, Bienestar Gluten Free (Fray Bentos), labeled "Aliado" / "Partner" with the fixed
  sentence that partners have no influence on which places appear on the map or on their label.
  Linked from the header and the footer; under the card, an invitation to become a partner by email
  (hola@celiacmap.org).
  Frontend only: sponsored links (`rel="sponsored"`), no third-party scripts, and nothing in the
  map, the Validator, the ranking or the chatbot changes
  ([`ADR-009`](docs/architecture/ADR-009-sponsorships-separate-from-safety.md)).
- 🚧 **Partner program «CeliacMap Aliado»** ([ADR-011](docs/architecture/ADR-011-partner-program-payments.md), staging only) —
  `js/partners.js` adds the «Plan Fundador» card ($U 790/month), a request form and the published partners, shown only
  with `PARTNER_PROGRAM: true`; off on the site and in the app until phase 3. `node scripts/stage_site.mjs` builds a local
  copy against staging ([runbook](docs/runbooks/staging.md)). The admin's step by step and the email templates:
  [partner-program runbook](docs/runbooks/partner-program.md).
- 🚧 **Audit 2026-09-24** ([plan](docs/plans/PLAN-auditoria-2026-09-24.md), built, not deployed yet) —
  the Validator now reads the evidence the agents and people gave (post text, blog sentence,
  form note) and a place is "Espacio 100% sin gluten" only with an explicit exclusivity phrase
  or the admin's confirmation, never from its name; one or two negative reports put a red
  "Reportado por la comunidad" pin on the map and the third (or one credible contamination
  report) takes the place off it; unplaceable suggestions wait for the admin instead of being
  rejected; the chatbot can search "only 100%"; and the admin gets urgent emails plus a daily
  digest. Admin tool: `python -m scripts.review_queue`. For the 100% queue there is also an evidence finder
  (`python -m scripts.find_evidence`, read-only: it proposes 100 / options / insuficiente with literal, verified quotes;
  the admin confirms with `review_queue --proposals` / `--accept-proposals`; runbook in `docs/runbooks/evidence-finder.md`).
  Since 2026-11-05 it also works the needs_review queue by department (`--status needs_review --region …`), with
  `review_queue` exits for it: options in bulk, 100 one by one with its evidence, discard with a reason, `--mark-reviewed`.
- ✅ **Validator agent** — Claude `claude-sonnet-4-6` approves or discards each
  pending candidate (structured verdict + confidence/notes), using stored review
  snippets as extra context.
- ✅ **Updater agent** — re-checks approved places via Google Places; closes /
  updates / flags. Deterministic, with a narrow Haiku fallback.
- ✅ **Pipeline orchestrator** (`scripts/run_agents.py`) — runs all six agents
  (search → social → web → suggestion → validator → updater) under one combined
  daily budget, with a `--dry-run` mode.
- ✅ **GitHub Actions monthly cron** — runs the pipeline once per month (manual
  `workflow_dispatch` with a dry-run toggle for validation).
- ✅ **Deployed to GitHub Pages** — the frontend ships automatically from `main`
  via GitHub Actions ([live demo](https://santisanchez4.github.io/CeliacMap/)).
- ✅ **AI Toolkit** — documented prompts ([`prompts.md`](prompts.md)), a reusable
  Skill ([`skills/validator-rubric/SKILL.md`](skills/validator-rubric/SKILL.md)),
  and an **MCP server** ([`mcp_server/`](mcp_server/)) exposing 6 tools over Supabase
  + the Validator rubric for Claude Desktop / Claude Code / external agents.
- ✅ **Chatbot assistant** — a floating widget on the site (`js/chat.js`) backed by a
  Supabase Edge Function (`supabase/functions/chat/`, `claude-haiku-4-5`: a router
  call plus a redactor call per turn). It finds **approved** places in natural
  language (by city, neighborhood, **department or province** — each place carries a
  `region` derived from its Google address; a barrio of Montevideo or Buenos Aires is matched by the place's own
  coordinates against the official boundaries, credited below), helps leave a comment or recommend a place (writing to the same
  `place_reports` / `suggestions` intake tables as the public forms, under the same
  RLS), and answers general celiac-disease questions, always inside a closed scope.
  It has **zero authority over `places.status`**. Hardened with a 37-turn jailbreak
  battery, per-session / per-IP / global rate limits with its own budget, and a
  deterministic safety net that replaces any celiac-disease reply carrying a gluten
  figure or an urgency judgment. Accepted in
  [`ADR-006`](docs/architecture/ADR-006-chatbot-rag.md); the soft-launch with organic
  traffic is still pending.

See [`CLAUDE.md`](CLAUDE.md) → **Architecture** for the summary and [`docs/DECISIONS.md`](docs/DECISIONS.md) for the full technical design and every design decision.

## Tech Stack

**Frontend**
- HTML5 (semantic), CSS3 (mobile-first, custom properties, no frameworks)
- JavaScript (vanilla — nav, language toggle, scroll reveal, map)
- [Leaflet.js](https://leafletjs.com/) — interactive map
- Google Fonts — [Playfair Display](https://fonts.google.com/specimen/Playfair+Display)
  + [DM Sans](https://fonts.google.com/specimen/DM+Sans)
- [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/) — cookie-free page-view counts
  (one deferred beacon; no custom events, never the text of the chat or the forms)

**Backend / Database**
- [Supabase](https://supabase.com/) — PostgreSQL + REST API + Row Level Security
  (the browser reads only approved data via the public anon key)

**Agents**
- Python 3.14
- [Anthropic API](https://docs.anthropic.com/) (`claude-sonnet-4-6` Validator + Web,
  `claude-haiku-4-5` Social/Updater) — incl. the server-side **web search tool**
  (Web agent, v3)
- [Google Places API](https://developers.google.com/maps/documentation/places/web-service) — Search / Social / Web / Updater
- [Tavily Search API](https://tavily.com/) — Social agent (discovers public
  Instagram / Facebook pages)
- Key libraries: `supabase` (supabase-py), `anthropic`, `googlemaps`,
  `tavily-python`, `fastmcp` (MCP server), `python-dotenv`, `PyYAML`

**Automation**
- [GitHub Actions](https://docs.github.com/actions) — daily agent cron + Pages deploy

## Architecture

CeliacMap has three layers:

1. **Frontend** — static site + Leaflet map that reads **approved** places from
   Supabase and filters them by category (Restaurants, Cafés, Shops).
2. **Database** — Supabase Postgres (`places`, `reviews`, `agent_log`,
   `suggestions`) with RLS so the browser can only read approved data and submit
   suggestions (INSERT-only).
3. **Agents** — a daily Python pipeline: **Search** finds candidates via Google
   Places (status `pending`, plus GF review enrichment) → **Social** discovers
   Instagram / Facebook pages via the Tavily Search API → **Web** (v3) uses the
   Anthropic web search tool to discover places from forums/blogs/social →
   **Suggestion** promotes public form submissions into `pending` candidates →
   **Validator** uses Claude to approve/discard → **Updater** keeps published places
   current. Orchestrated by GitHub Actions.

Summary: [`CLAUDE.md`](CLAUDE.md#architecture). Full details, schema, and design decisions: [`docs/DECISIONS.md`](docs/DECISIONS.md).

## The Core Prompt — Validator Rubric

> **Por qué este prompt es el corazón del proyecto:** CeliacMap es una herramienta
> de salud — la usan personas celíacas para quienes el gluten es un peligro real,
> no una preferencia. Este rubric es la **única compuerta de calidad** entre lo que
> los agentes descubren automáticamente y lo que se publica en el mapa, y obliga al
> modelo a ser conservador cuando la evidencia es débil. Por eso **no debe perderse
> ni modificarse sin una consideración cuidadosa**: cambiarlo cambia directamente
> qué lugares se aprueban para una comunidad sensible a la salud.

This is the exact system prompt sent to `claude-sonnet-4-6` for every pending
candidate (the `RUBRIC` constant in
[`agents/validator_agent.py`](agents/validator_agent.py)). It is fixed across all
candidates in a run, so it is sent as a **cached system block**; the per-candidate
data goes in the user message. The model must reply with only the structured JSON
verdict `{verdict, confidence_score, category, safety_level, reasoning, flags,
recommendation}`. The **same `RUBRIC`** is reused on-demand by the MCP server's
`validate_place` tool.

**Three-tier verdict + code-enforced gates.** The verdict is `approved` /
`needs_review` / `rejected`, mapped to `places.status` **additively**:
`approved`→`approved`, `rejected`→`discarded`, `needs_review`→`needs_review` (a
human-review tier held back from the map). `ValidatorAgent._decide_status` enforces
the gates regardless of the model's stated verdict: auto-approval requires
`confidence_score >= 0.85`; `< 0.5` (or `rejected`) discards; everything between —
and the `< 0.7` safety floor — becomes `needs_review`.

**Map scope is decided in code, not in this prompt (2026-10-14).** General retail and places that do not sell to the public do
not apply to the map. `agents/map_scope.py` decides it before the model is called and the Validator records verdict
`not_applicable` → `discarded` (note `No aplica al mapa:`, no confidence). The RUBRIC has no scope text.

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
> unsure" rule directly affects which places are approved for celiac users. See
> [`skills/validator-rubric/SKILL.md`](skills/validator-rubric/SKILL.md) for the
> rubric documented as a reusable Skill.

## Design

Editorial, minimal and warm — closer to a high-end health/lifestyle brand than a
corporate SaaS page. Refined green palette (deep `#1a3a2a` / `#2d6a4f`, soft
`#52b788` / `#b7e4c7`) on warm off-white backgrounds (`#fdfaf5` / `#f8f4ee`),
serif display headings over a clean sans body, and generous spacing.

## Features

- 13 sections: Hero, Problem, Solution, Features, Interactive Map, Community Ranking,
  Suggest a Place, Reviews, AI & Agents, About, Call to Action, Partners, Footer.
- Bilingual interface: Spanish (default, "sin gluten") with a client-side ES/EN
  toggle (remembered via `localStorage`).
- Floating assistant chat (bottom-right; a bottom sheet on mobile) for finding places,
  leaving a comment and general celiac-disease questions, in Spanish or English.
- Conceptual interactive map built entirely with HTML/CSS (no map library).
- Accessible: semantic landmarks, skip link, focus styles, reduced-motion support.
- Installable PWA: manifest + network-first service worker for the app shell only.
- Privacy policy and terms of use (v1.0, Spanish): `privacidad.html` and `terminos.html`, static pages linked from the
  footer, both forms and the chat; their source text is `docs/legal/politica-de-privacidad.md` / `terminos-de-uso.md`.
- «Cerca mío» (near me): one location reading per tap, used only on the device and never
  stored or sent; the 10 nearest places within 5 km (20 on demand), with straight-line distances.

## Project Structure

```txt
/
├── index.html                  # frontend shell + Leaflet map
├── app.html                    # the page the Android app opens (noindex): full-screen MapLibre map + tab bar
├── manifest.webmanifest        # PWA manifest (installable app)
├── service-worker.js           # PWA: network-first app shell, never data/chat/tiles
├── css/styles.css · css/app.css   # site styles · app.html only (local fonts, layout)
├── apps/mobile/                # Android demo app (Capacitor): packages the files above into an APK
├── js/
│   ├── main.js                 # i18n, nav, reveal
│   ├── config.js               # Supabase URL + anon key (public)
│   ├── geo.js                  # «Cerca mío»: pure straight-line distance helpers
│   ├── map-core.js             # shared by the web and app maps: labels, search, filters, place details
│   ├── map.js                  # Leaflet + Supabase data + explorer + place panel
│   ├── app-shell.js            # app.html: tab bar (Mapa · Lista · Sugerir · Más) + floating buttons
│   ├── app-sheet.js            # app.html: place sheet (3 heights), «N lugares en este punto», Lista tab, legend
│   ├── app-location.js         # app.html: «Mi ubicación» — blue dot only with the map visible, distances, in memory only
│   ├── places-store.js         # app.html: saved copy of Uruguay's approved places (IndexedDB, 30 days); never the web
│   ├── app-map.js              # app.html: MapLibre over the PMTiles of Uruguay + Argentina (R2)
│   ├── app-map-style.js        # app.html: base map style (2D, map icons only at block zoom)
│   ├── app-pins.js             # app.html: pins by label shape, groups, layer order, 44 px touch
│   ├── kitchen.js              # "Sobre la cocina" block of the "add a place" form
│   ├── suggest.js              # public "Suggest a Place" form → suggestions table
│   ├── report.js               # public "recommend / report" form → place_reports
│   ├── ranking.js              # community ranking (#ranking) + place_votes voting
│   ├── opinions.js             # "La voz de la comunidad": approved community opinions
│   ├── chat.js                 # floating assistant widget → `chat` Edge Function
│   └── pwa.js                  # registers the service worker + offline notice
├── assets/{images,icons}/
├── assets/vendor/              # pinned MapLibre, pmtiles, basemaps, map fonts/icons, site fonts, with licences
├── agents/                     # Python agents
│   ├── base.py                 # shared base + agent_log helper
│   ├── search_agent.py         # Google Places → pending candidates (+ reviews)
│   ├── social_agent.py         # Tavily search → Haiku parse → geocode → pending
│   ├── web_agent.py            # Anthropic web search → geocode → pending (v3)
│   ├── suggestion_agent.py     # promotes public form suggestions → pending
│   ├── validator_agent.py      # Claude: approved / needs_review / rejected
│   ├── updater_agent.py        # re-checks approved places
│   ├── evidence_finder.py      # admin tool: public evidence for the 100% queue (read-only) · evidence_freeze.py = replay sources
│   └── clients/                # supabase / google_places / tavily_client / llm / geocoder (Nominatim, read-only)
├── mcp_server/                 # AI toolkit — MCP server (FastMCP, 6 tools)
│   ├── server.py
│   └── README.md
├── skills/                     # AI toolkit — reusable skills
│   └── validator-rubric/SKILL.md
├── supabase/functions/         # Deno/TypeScript Edge Functions
│   └── chat/                   # the chatbot: router + redactor, safety net, rate limits (ADR-006); regions.ts = department / province search; barrios.ts + generated barrios_data.ts = barrio by coordinates
├── config/
│   ├── settings.py             # env-driven config (python-dotenv)
│   └── targets.yaml            # countries/cities + search/social terms
├── scripts/
│   ├── check_setup.py          # connectivity / config preflight
│   ├── moderate_opinions.py    # list / approve / hide community opinions (dry-run unless --apply)
│   ├── review_queue.py         # admin queue: 100% pending, needs_review, unplaceable suggestions, warnings, evidence proposals
│   ├── find_evidence.py        # evidence finder CLI: reads the 100% or needs_review queue, writes a local report (never writes to the database)
│   ├── measure_own_data.py     # ADR-012 phase 1: approved places vs OSM (with / without Google's point), local report, read-only
│   ├── import_imm_source.py    # IM Montevideo licensed-premises layer -> evidence + Validator (dry-run unless --apply)
│   ├── admin_digest.py         # daily email to the admin (admin-digest.yml)
│   ├── delete_personal_data.py # answer a deletion request: find by text/date, dry-run unless --apply (docs/legal/runbook-pedidos-de-datos.md)
│   ├── purge_chat_logs.py      # weekly retention purge: chat logs 30 d, chat_usage 7 d, Google reviews 30 d
│   ├── build_barrios.py        # official barrio boundaries (IM / GCBA) -> supabase/functions/chat/barrios_data.ts, simplified to 10 m
│   └── run_agents.py           # pipeline: search → social → web → suggestion → validator → updater
├── db/
│   ├── schema.sql              # tables (+ suggestions, place_reports, place_votes), RLS, triggers
│   ├── seed.sql                # community-ranking votes on 15 real places (fictional sample places removed 2026-09-25)
│   └── checks/                 # verification evidence: BEGIN;…ROLLBACK; scripts, jailbreak battery, live runs, prompt A/B tool
├── docs/                       # DECISIONS.md (decisions log + design detail), architecture/ (ADRs, C4), plans/, runbooks/, metodologia/ (public methodology, ES, .md + .pdf)
├── tests/                      # offline unit tests (all external calls mocked)
├── .github/workflows/          # full PR CI, gated Pages deploy + operational jobs
├── requirements.txt
├── .env.example
└── README.md  CLAUDE.md  prompts.md  .gitignore
```

## Data Sources and Attribution

- **Places:** Google Places (search, details and reviews; reviews are server-only and purged after 30 days) and public
  pages, as described in [Architecture](#architecture) and [`docs/legal/auditoria-datos-google.md`](docs/legal/auditoria-datos-google.md).
- **Map tiles:** © OpenStreetMap contributors, © CARTO (credited on the map).
- **Own locations (ADR-012, in progress):** geocoded with Nominatim / OpenStreetMap (ODbL), which includes Uruguay's AGESIC
  address points. Usage policy, licence and attribution: [`docs/legal/licencias-geocodificacion.md`](docs/legal/licencias-geocodificacion.md).
- **Barrio boundaries the assistant uses** (`supabase/functions/chat/barrios_data.ts`, built by
  `scripts/build_barrios.py`, simplified to 10 m and rounded; credited in the site footer):
  - Montevideo: «Barrios de Montevideo según INE», Servicio de Geomática, Intendencia de Montevideo, origin Instituto
    Nacional de Estadística (Censo 2011). «De uso libre según resolución 640/10 del Intendente Municipal de Montevideo»
    (metadata `1277c8cd-3e7a-4afd-8289-aeae893ce0db`, [geoweb.montevideo.gub.uy](https://geoweb.montevideo.gub.uy/geonetwork/srv/spa/catalog.search#/home)).
  - Buenos Aires: «Barrios», Gobierno de la Ciudad Autónoma de Buenos Aires,
    [data.buenosaires.gob.ar/dataset/barrios](https://data.buenosaires.gob.ar/dataset/barrios),
    [CC BY 2.5 AR](https://creativecommons.org/licenses/by/2.5/ar/).

## How to Run

### Frontend

Open `index.html` in your browser — no build step. The map reads public,
read-only data from Supabase using the anon key in `js/config.js`.

### Android demo app

`apps/mobile/` wraps the same site in a Capacitor WebView and builds an APK for demos and, for Google Play, an AAB
signed with a separate upload key (`npm run build:bundle`), always on the maintainer's PC, never in CI. It needs
Node 22+, JDK 21 and the Android SDK; build, signing keys, install steps and the device checklist are in
[`docs/runbooks/apk-demo.md`](docs/runbooks/apk-demo.md). The Play Console checklist (closed test first; production
waits for ADR-012 in Uruguay) and the listing graphics are in [`docs/runbooks/play-console.md`](docs/runbooks/play-console.md)
and `docs/legal/play/`.

### Agents (Python)

Manual contact corrections are protected from Updater refreshes; see the
[manual contact fields runbook](docs/runbooks/manual-contact-fields.md) before editing those fields.

```bash
cp .env.example .env             # fill in Supabase service_role + API keys
pip install -r requirements.txt
python scripts/check_setup.py    # preflight: config + connectivity

# Run the full pipeline (search → social → web → validator → updater) under one budget:
python -m scripts.run_agents --dry-run   # rehearse: no database writes
python -m scripts.run_agents             # real run

# …or run any stage on its own:
python -m agents.search_agent    # discover candidates    → pending (+ reviews)
python -m agents.social_agent    # discover IG/FB pages   → pending
python -m agents.web_agent       # autonomous web search  → pending (v3)
python -m agents.validator_agent # approve / discard pending
python -m agents.updater_agent   # re-check approved places
```

### Tests

Unit tests cover the agents and config. They run fully offline — every external
call (Supabase, Google Places, Anthropic) is mocked, so no `.env` or network is
needed:

```bash
python -m pip install -r requirements-test.txt
python -m pytest tests/ -v
deno test --frozen --node-modules-dir=none --allow-read --allow-env=RESEND_BASE_URL,RESEND_USER_AGENT supabase/functions/
deno test --frozen --node-modules-dir=none --allow-read tests/frontend_*.test.js
```

Deno tests cover Edge Functions and the frontend DOM (Deno 2.9.4; dependency
downloads require network on the first run). Every PR runs all three suites,
including documentation-only PRs. Pages reruns the same suite before publishing
the exact commit. See [branch/PR workflow and main protection](docs/runbooks/pr-ci-main.md).

The [mobile pilot plan](docs/plans/PLAN-mobile-app.md) and
[ADR-010](docs/architecture/ADR-010-mobile-strategy.md) define PWA first, then
Capacitor Android for demos. Phase 1 (installable PWA shell) is implemented:
the site can be installed from the browser and opens offline with a notice;
places, the assistant and the forms still need a connection. Phase 2 («Cerca mío»)
is implemented: location on tap only, in memory, never sent.

In production the pipeline runs automatically once per month via the
`Agents — monthly pipeline` GitHub Actions workflow
([`.github/workflows/agents-monthly.yml`](.github/workflows/agents-monthly.yml)); it
can also be triggered manually (with a dry-run toggle) from the Actions tab.

Secrets (Supabase `service_role`, Google Places, Tavily, Anthropic) live only in
`.env` locally and in GitHub Actions Secrets — never in the frontend.

### MCP server (AI Toolkit)

The MCP server exposes the database + the Validator rubric as tools for Claude
Desktop / Claude Code / external agents. It reuses the same `.env` (no new vars):

```bash
python mcp_server/server.py          # run the server
claude mcp add celiacmap python mcp_server/server.py   # register with Claude Code
```

See [`mcp_server/README.md`](mcp_server/README.md) for the tool list and the
Claude Desktop config.

## Live Demo

**https://santisanchez4.github.io/CeliacMap/**

Deployed from `main` via GitHub Actions
([`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml)) on
every push that touches the frontend or its CI/deployment workflows, after the
complete test suite passes. Only `main` can deploy, including manual runs.

## Repository

**https://github.com/santisanchez4/CeliacMap**

## Author

Santiago Sanchez — [\[LinkedIn\]](https://www.linkedin.com/in/santisanchez4/) - [\[gitHub\]](https://github.com/santisanchez4/CeliacMap)
