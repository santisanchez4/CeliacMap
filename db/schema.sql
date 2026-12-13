-- =====================================================================
-- CeliacMap — db/schema.sql
-- Supabase (PostgreSQL). Run in the Supabase SQL Editor.
-- Idempotent: safe to re-run (uses IF NOT EXISTS / DROP POLICY IF EXISTS).
--
-- Security model:
--   * Frontend uses the public ANON key and may only read APPROVED places.
--     No anon writes; no anon access to logs. reviews is server-only (Google
--     Places ToS -- see CLAUDE.md Decisions Log "Google Places reviews").
--   * Python agents use the SERVICE_ROLE key (server-side only), which
--     bypasses RLS, to insert candidates, change status and write logs.
-- =====================================================================

-- gen_random_uuid() lives in pgcrypto (preinstalled on Supabase).
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Table: places
-- ---------------------------------------------------------------------
create table if not exists public.places (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null,
  lat                   double precision not null,
  lng                   double precision not null,
  category              text not null
                          check (category in ('restaurant', 'cafe', 'shop')),
  country               text not null,
  city                  text,
  safety_level          text not null
                          check (safety_level in
                            ('gluten_free_100', 'celiac_friendly', 'options_available')),
  verified              boolean not null default false,
  -- Agent flow: search inserts 'pending'; validator sets
  -- 'approved'/'rejected'(=discarded)/'needs_review'; the frontend shows only
  -- 'approved'. 'needs_review' is the human-review queue (held back from the map
  -- when the validator's confidence is below the 0.7 safety floor).
  status                text not null default 'pending'
                          check (status in
                            ('pending', 'approved', 'discarded', 'needs_review')),
  address               text,
  source                text not null default 'manual'
                          check (source in ('google_places', 'manual', 'user', 'social', 'web')),
  external_id           text,                 -- e.g. Google place_id (for dedup)
  validation_confidence numeric,              -- validator output: confidence_score (0..1)
  validation_notes      text,                 -- validator rationale: reasoning
  -- Validator rubric output (adopted Jun 2026): alert signals detected and the
  -- concrete action suggested for a human operator. See the Validator rubric in
  -- CLAUDE.md / skills/validator-rubric/SKILL.md.
  flags                 jsonb,                -- list of detected alert flags
  recommendation        text,                 -- suggested operator action
  -- Discovery agents (Social v2, Web v3) keep the originating profile / source
  -- URL here so the Validator (which overwrites validation_notes) can't clobber it.
  social_url            text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- Deduplication: a given external source id appears at most once.
-- A FULL (non-partial) unique constraint is required so the agents' upsert can
-- use ON CONFLICT (source, external_id) — PostgreSQL cannot infer a partial
-- index without its WHERE predicate, which PostgREST/supabase-py do not send.
-- Multiple manual rows with external_id = NULL stay allowed, because NULLs are
-- treated as distinct in a multi-column unique key.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'places_source_external_id_key'
  ) then
    -- Drop the legacy partial index if a previous schema created it.
    drop index if exists public.places_source_external_id_key;
    alter table public.places
      add constraint places_source_external_id_key unique (source, external_id);
  end if;
end $$;

create index if not exists places_status_idx        on public.places (status);
create index if not exists places_category_idx      on public.places (category);
create index if not exists places_country_city_idx  on public.places (country, city);

-- Allow places discovered by the Social agent (source='social') and the Web
-- discovery agent (source='web'). On an already-created table the inline check
-- above is a no-op, so widen it in place.
do $$
begin
  alter table public.places drop constraint if exists places_source_check;
  alter table public.places
    add constraint places_source_check
    check (source in ('google_places', 'manual', 'user', 'social', 'web'));
end $$;

-- The discovery agents store the originating source URL in its own column so the
-- Validator's validation_notes update can't overwrite it. Added idempotently for
-- databases created before this column existed.
alter table public.places add column if not exists social_url text;

-- The Validator now also persists its detected flags and suggested operator
-- action. Added idempotently for databases created before these columns existed.
alter table public.places add column if not exists flags jsonb;
alter table public.places add column if not exists recommendation text;

-- How a discovery agent (Social / Web / Suggestion promoter) resolved this
-- candidate's coordinates. 'find_place' = matched a real Google Place (a
-- business). 'address_only' = Find Place found no business, but the street
-- address geocoded to a real point in UY/AR (the place_id is the address, not a
-- business — the Validator treats this as weaker evidence). NULL for rows
-- predating this column and for the Search agent (always a real Google Place).
alter table public.places add column if not exists geocode_method text
  check (geocode_method is null or geocode_method in ('find_place', 'address_only'));

-- Rich Place Details fields the Search agent already fetches per candidate
-- (agents/clients/google_places.py DEFAULT_DETAIL_FIELDS: formatted_phone_number,
-- website, opening_hours, rating, user_ratings_total) and has attempted to
-- persist since _apply_place_details shipped — until now every one of these
-- five writes failed at the DB/PostgREST layer (no matching column) and was
-- silently caught + logged by the try/except in search_agent.py:95-100, so
-- the API cost was already being paid with the data discarded. Same root
-- cause for all five; added together, idempotently, for databases created
-- before these columns existed.
alter table public.places add column if not exists phone              text;
alter table public.places add column if not exists website            text;
-- opening_hours stores only weekday_text (a JSON array of strings), the same
-- shape as `flags` above — not Google's full nested opening_hours object.
alter table public.places add column if not exists opening_hours      jsonb;
alter table public.places add column if not exists rating             numeric;
alter table public.places add column if not exists user_ratings_total integer;

-- Outreach Agent (docs/plans/PLAN-outreach-agent.md): track whether a
-- needs_review place's business has been contacted for confirmation, and
-- through which channel, so the pipeline's send stage doesn't re-contact the
-- same place every run. outreach_channel stays null until the first attempt,
-- since not every place has resolvable contact info.
alter table public.places add column if not exists outreach_status text
  not null default 'not_sent'
  check (outreach_status in ('not_sent', 'sent', 'replied', 'no_response'));
alter table public.places add column if not exists outreach_channel text
  check (outreach_channel is null or outreach_channel in ('email', 'whatsapp'));

-- Outreach Agent (ADR-002): a business's outreach reply that strengthens
-- needs_review evidence lands in a new 'outreach_confirmed' status — still
-- awaiting final human approval, never auto-'approved'. On an already-created
-- table the inline check above is a no-op, so widen it in place.
do $$
begin
  alter table public.places drop constraint if exists places_status_check;
  alter table public.places
    add constraint places_status_check
    check (status in
      ('pending', 'approved', 'discarded', 'needs_review', 'outreach_confirmed'));
end $$;

-- Outreach Agent (PLAN-outreach-agent.md, ADR-002): full send/reply audit
-- thread, one row per message, so the Validator's re-evaluation and any human
-- review see the complete back-and-forth, not just the latest state.
create table if not exists public.outreach_messages (
  id          uuid primary key default gen_random_uuid(),
  place_id    uuid not null references public.places(id) on delete cascade,
  direction   text not null
                check (direction in ('sent', 'received')),
  channel     text not null
                check (channel in ('email', 'whatsapp')),
  content     text not null,
  created_at  timestamptz not null default now()
);

create index if not exists outreach_messages_place_id_idx on public.outreach_messages (place_id);

-- Outreach Agent Etapa 2 (reply webhook, supabase/functions/outreach-reply/):
-- stores Resend's email_id for a received reply so a redelivered webhook
-- (Resend retries on any non-2xx response) doesn't insert the same reply
-- twice. A FULL (non-partial) unique constraint, same reasoning as
-- places_source_external_id_key above: PostgREST/supabase-py's ON CONFLICT
-- can't infer a partial index. Sent messages keep external_id null (NULLs
-- are distinct in a multi-column unique key, so this doesn't dedup sends).
alter table public.outreach_messages add column if not exists external_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'outreach_messages_place_id_external_id_key'
  ) then
    alter table public.outreach_messages
      add constraint outreach_messages_place_id_external_id_key
      unique (place_id, external_id);
  end if;
end $$;

-- Outreach Agent (contact_email discovery): Google Places never exposes a
-- business email (see the sandbox-recipient constraint in the Outreach agent
-- design decisions above), so contact_email is populated separately by
-- scraping the place's own website (already stored in places.website) when
-- one is on file. contact_email_checked_at records the last scrape attempt
-- — found or not — so the same website isn't re-scraped every pipeline run.
-- Both nullable: not every place has a website, and not every website yields
-- an email.
alter table public.places add column if not exists contact_email text;
alter table public.places add column if not exists contact_email_checked_at timestamptz;

-- Outreach Agent (ADR-003, opt-out mechanism): a business's reply can
-- explicitly request no further contact. Once true, the place must never be
-- reselected as an outreach candidate again, regardless of outreach_status.
-- Not enforced by a DB constraint: like outreach_status/outreach_channel
-- above, eligibility is filtered in application code
-- (OutreachAgent._select_candidates / SupabaseClient.fetch_needs_review_for_outreach
-- must exclude outreach_opt_out = true once ADR-003 lands).
alter table public.places add column if not exists outreach_opt_out boolean
  not null default false;

-- Community ranking (ADR-005 / docs/plans/PLAN-community-ranking.md): a
-- denormalized vote counter, kept in sync with the place_votes table by the
-- sync_place_vote_count trigger below. Same denormalized-column pattern as
-- rating / user_ratings_total / outreach_status above. The frontend reads the
-- ranking straight off this column via the existing "public read approved
-- places" policy — place_votes itself is never exposed for read.
alter table public.places add column if not exists vote_count integer not null default 0;

-- Supports the ranking query (status='approved' & country=X order by
-- vote_count desc). Optional at 1.3k rows, but cheap and consistent with the
-- other places indexes.
create index if not exists places_country_vote_count_idx
  on public.places (country, vote_count desc);

-- ---------------------------------------------------------------------
-- Table: reviews
-- ---------------------------------------------------------------------
create table if not exists public.reviews (
  id          uuid primary key default gen_random_uuid(),
  place_id    uuid not null references public.places(id) on delete cascade,
  text        text,
  rating      int check (rating between 1 and 5),
  user_id     uuid references auth.users(id) on delete set null,  -- nullable: auth deferred
  source      text not null default 'seed'
                check (source in ('seed', 'agent', 'user', 'google')),
  created_at  timestamptz not null default now()
);

create index if not exists reviews_place_id_idx on public.reviews (place_id);

-- Allow review snippets harvested from Google Places (source='google') by the
-- Search agent's review enrichment. Widen the inline check on existing tables.
do $$
begin
  alter table public.reviews drop constraint if exists reviews_source_check;
  alter table public.reviews
    add constraint reviews_source_check
    check (source in ('seed', 'agent', 'user', 'google'));
end $$;

-- ---------------------------------------------------------------------
-- Table: agent_log
-- ---------------------------------------------------------------------
create table if not exists public.agent_log (
  id          uuid primary key default gen_random_uuid(),
  agent       text not null
                check (agent in ('search', 'validator', 'updater', 'social', 'web', 'pipeline', 'suggestion')),
  action      text not null,
  result      jsonb,
  status      text check (status in ('success', 'error')),
  place_id    uuid references public.places(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists agent_log_created_at_idx on public.agent_log (created_at);
create index if not exists agent_log_agent_idx      on public.agent_log (agent);

-- agent_log.agent was widened incrementally over time as new agents shipped:
-- base (search/validator/updater/social/web/pipeline/suggestion) -> +outreach
-- (Phase 15) -> +outreach_reply (Etapa 2) -> +review_handler (ADR-004,
-- docs/plans/PLAN-community-reviews.md) -> +chatbot (ADR-006,
-- docs/plans/PLAN-chatbot-rag.md — the chat Edge Function's turn log) ->
-- +admin_notify (audit plan step 9: the daily admin digest).
-- Collapsed into a single widening here instead of a chain of separate DO
-- blocks: applied one at a time, incrementally, each was always safe — but
-- with real production rows already using 'outreach' (19) and
-- 'outreach_reply' (6) (confirmed live via `supabase db query --linked`),
-- re-running the OLDER, narrower intermediate blocks against a
-- fully-populated table fails outright on a full fresh apply — the same bug
-- class found and fixed in places_status_check above.
do $$
begin
  alter table public.agent_log drop constraint if exists agent_log_agent_check;
  alter table public.agent_log
    add constraint agent_log_agent_check
    check (agent in
      ('search', 'validator', 'updater', 'social', 'web', 'pipeline', 'suggestion',
       'outreach', 'outreach_reply', 'review_handler', 'chatbot', 'admin_notify', 'privacy'));
end $$;
-- 'privacy' (2026-09-29): scripts/delete_personal_data.py records each deletion request it answers
-- (request reference, counts, deleted ids; never the content nor the searched text).

-- ---------------------------------------------------------------------
-- Table: suggestions  (public "Suggest a Place" form intake)
-- ---------------------------------------------------------------------
-- The public form (anon key) writes RAW user input here — no coordinates.
-- A place has NOT NULL lat/lng and needs the secret Google key to geocode, so
-- the browser cannot write to `places` directly. Instead the daily pipeline's
-- Suggestion promoter reads new suggestions, geocodes each via Google Find Place,
-- dedups, and inserts a real `places` candidate (source='user', status='pending')
-- for the Validator to judge. This keeps `places` always-mappable and every
-- secret server-side. `status` here is the promoter's processing state, NOT the
-- place's publish state.
create table if not exists public.suggestions (
  id                uuid primary key default gen_random_uuid(),
  name              text not null
                      check (char_length(name) between 2 and 120),
  -- Street address — required on the form. Used (with name + city) to geocode the
  -- lead via Google Find Place; without it the promoter often cannot resolve a
  -- real place_id, so the suggestion never reaches the map.
  address           text not null
                      check (char_length(address) between 2 and 200),
  city              text not null
                      check (char_length(city) between 2 and 80),
  country           text not null
                      check (country in ('Uruguay', 'Argentina')),
  -- Provisional; the Validator assigns the real category. Optional on the form.
  category          text
                      check (category is null or category in ('restaurant', 'cafe', 'shop')),
  evidence_url      text
                      check (evidence_url is null or char_length(evidence_url) <= 500),
  notes             text
                      check (notes is null or char_length(notes) <= 1000),
  -- Promoter processing state (not the place's publish state):
  --   new       -> awaiting the next pipeline run
  --   promoted  -> a places row was created (promoted_place_id set)
  --   duplicate -> geocoded place_id already exists in places
  --   rejected  -> could not geocode to a real Google place_id (legacy; since
  --                2026-09-24 an unresolved suggestion goes to needs_location)
  --   needs_location -> neither Find Place nor the address geocoded: waits for the
  --                admin to fix the address / coordinates (scripts/review_queue.py)
  status            text not null default 'new'
                      check (status in ('new', 'promoted', 'rejected', 'duplicate', 'needs_location')),
  promoted_place_id uuid references public.places(id) on delete set null,
  created_at        timestamptz not null default now()
);

create index if not exists suggestions_status_idx on public.suggestions (status);

-- Address column added after the table first shipped. On an already-created DB the
-- inline NOT NULL above is a no-op, so add it idempotently here (nullable, since a
-- pre-existing row may lack it); required-ness for new public submissions is
-- enforced by the RLS WITH CHECK below.
alter table public.suggestions add column if not exists address text;

-- Community reports (PLAN-community-reviews.md): distinguishes who a
-- suggestions row came from. Every current writer (js/suggest.js, and the
-- new report form's no-match fallback) sends 'community' explicitly — see
-- the RLS WITH CHECK below, which enforces it server-side too. 'business' is
-- reserved for a future self-onboarding flow (none exists yet); the column
-- ships now so that flow won't need its own migration later.
alter table public.suggestions add column if not exists origin text
  not null default 'community'
  check (origin in ('community', 'business'));

-- ---------------------------------------------------------------------
-- Table: place_reports  (community "recommend / report" form intake)
-- ---------------------------------------------------------------------
-- The public form (anon key) writes a report about a place ALREADY on the
-- map — unlike `suggestions`, which is for places not yet published. Per
-- ADR-004, a report never modifies `places` directly: it is evidence
-- reinjected into the same Validator rubric. A 'negative' report on an
-- 'approved' place triggers an automatic re-evaluation (real-time via a
-- Supabase Database Webhook -> Edge Function -> repository_dispatch, with a
-- monthly sweep as a safety net — see PLAN-community-reviews.md, "Barrido
-- mensual + idempotencia"); a 'positive' report, or a 'negative' report on a
-- place that isn't 'approved', or a report with no place_id match, never
-- triggers anything automatic (ADR-004 points 2-4) and stays for manual review.
create table if not exists public.place_reports (
  id               uuid primary key default gen_random_uuid(),
  -- Nullable: a report with no autocomplete match keeps place_id null and
  -- records the free-text name instead (see place_reports_has_target below).
  place_id         uuid references public.places(id) on delete set null,
  place_name_text  text
                     check (place_name_text is null or char_length(place_name_text) between 2 and 120),
  report_type      text not null
                     check (report_type in ('positive', 'negative')),
  description      text not null
                     check (char_length(description) between 5 and 2000),
  -- Processing state (not the place's publish state):
  --   new        -> just inserted; also the TERMINAL state for 'positive'
  --                 reports, 'negative' reports on a non-approved place, and
  --                 reports with no place_id match (ADR-004 points 2-4) —
  --                 nothing automated moves them past this.
  --   dispatched -> negative + place approved: the Edge Function fired the
  --                 repository_dispatch (best-effort — Supabase Database
  --                 Webhooks do not auto-retry on non-2xx/timeout, unlike
  --                 the Resend webhook Etapa 2 of outreach relies on; the
  --                 monthly sweep covers whatever is left stuck here).
  --   processing -> ReviewHandler.handle() atomically claimed this report
  --                 (CAS: new/dispatched -> processing) and is evaluating
  --                 it now. This state is what makes the real-time path and
  --                 the monthly sweep safe to race against each other.
  --   processed  -> review_handler.py finished re-evaluating and persisted
  --                 a Validator verdict.
  --   skipped    -> claimed, but the place was no longer 'approved' by the
  --                 time this ran (another report already moved it).
  --   error      -> the re-evaluation itself failed (LLM or persistence).
  status           text not null default 'new'
                     check (status in
                       ('new', 'dispatched', 'processing', 'processed', 'skipped', 'error')),
  created_at       timestamptz not null default now(),
  constraint place_reports_has_target
    check (place_id is not null or place_name_text is not null)
);

create index if not exists place_reports_place_id_idx on public.place_reports (place_id);
create index if not exists place_reports_status_idx   on public.place_reports (status);

-- ---------------------------------------------------------------------
-- Kitchen declarations (docs/superpowers/specs/2026-09-24-kitchen-info-design.md)
-- ---------------------------------------------------------------------
-- What the community says about HOW a place cooks: optional, UNVERIFIED, and
-- server-side only. suggestions / place_reports are anon INSERT-only (no SELECT
-- policy), so none of it is publicly readable. Deliberately NOT added to
-- public.places (public read). No question about a person's health is stored:
-- owner_celiac (whether the owner is celiac) was dropped on 2026-10-14
-- (db/migrations/2026-10-14-drop-owner-celiac.sql, docs/legal/owner-celiac-plan.md). The Validator
-- reads these via SupabaseClient.fetch_community_claims and treats them as
-- unverified evidence; only the admin can raise a place to gluten_free_100.
--   kitchen_exclusive  true  = only celiac-safe products are cooked/sold there
--                      false = the place also cooks with gluten
--   celiac_prep        (only when kitchen_exclusive is false) how the celiac food
--                      is prepared: separate_kitchen | separate_prep (same kitchen,
--                      separate utensils/surfaces/schedule) | shared_kitchen (no
--                      separation)
-- KITCHEN-DECLARATIONS-BEGIN
alter table public.suggestions   add column if not exists kitchen_exclusive boolean;
alter table public.suggestions   add column if not exists celiac_prep       text;
alter table public.place_reports add column if not exists kitchen_exclusive boolean;
alter table public.place_reports add column if not exists celiac_prep       text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'suggestions_celiac_prep_values_check') then
    alter table public.suggestions add constraint suggestions_celiac_prep_values_check
      check (celiac_prep is null or celiac_prep in ('separate_kitchen', 'separate_prep', 'shared_kitchen'));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'suggestions_celiac_prep_requires_mixed_check') then
    alter table public.suggestions add constraint suggestions_celiac_prep_requires_mixed_check
      check (celiac_prep is null or kitchen_exclusive is false);
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'place_reports_celiac_prep_values_check') then
    alter table public.place_reports add constraint place_reports_celiac_prep_values_check
      check (celiac_prep is null or celiac_prep in ('separate_kitchen', 'separate_prep', 'shared_kitchen'));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'place_reports_celiac_prep_requires_mixed_check') then
    alter table public.place_reports add constraint place_reports_celiac_prep_requires_mixed_check
      check (celiac_prep is null or kitchen_exclusive is false);
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'place_reports_kitchen_positive_only_check') then
    alter table public.place_reports add constraint place_reports_kitchen_positive_only_check
      check (report_type = 'positive'
             or (kitchen_exclusive is null and celiac_prep is null));
  end if;
end $$;
-- KITCHEN-DECLARATIONS-END

-- Community opinions (docs/superpowers/specs/2026-09-24-community-opinions-design.md)
-- ---------------------------------------------------------------------
-- A POSITIVE report can be shown on the public site once the admin approves it
-- (published_at = when). author_name is what the person chose to show; empty
-- means "Anonimo" (the frontend decides the label). place_reports itself stays
-- closed to the public: the ONLY public read path is the view below, with an
-- explicit column list, so kitchen_exclusive / celiac_prep, status and
-- place_name_text never leave.
-- The view runs with its owner's rights (that is what lets it read the closed
-- table); its WHERE is the only barrier and includes p.status = 'approved', so
-- an opinion disappears by itself if its place stops being published.
-- COMMUNITY-OPINIONS-BEGIN
alter table public.place_reports add column if not exists author_name  text;
alter table public.place_reports add column if not exists published_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'place_reports_author_name_check') then
    alter table public.place_reports add constraint place_reports_author_name_check
      check (author_name is null or char_length(btrim(author_name)) between 1 and 40);
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'place_reports_publish_positive_only_check') then
    alter table public.place_reports add constraint place_reports_publish_positive_only_check
      check (published_at is null or report_type = 'positive');
  end if;
end $$;

create or replace view public.community_opinions as
select r.id,
       r.description,
       r.author_name,
       r.published_at,
       p.id   as place_id,
       p.name as place_name,
       p.city,
       p.country
from public.place_reports r
join public.places p on p.id = r.place_id
where r.report_type = 'positive'
  and r.published_at is not null
  and p.status = 'approved';

-- Supabase grants every privilege on new objects to anon/authenticated by default,
-- and this view runs with its owner's rights (it bypasses RLS): reset to SELECT only,
-- so it can never become a write path if it is ever simplified into an updatable view.
revoke all on public.community_opinions from anon, authenticated;
grant select on public.community_opinions to anon, authenticated;
-- COMMUNITY-OPINIONS-END

-- ---------------------------------------------------------------------
-- Table: place_votes  (community "recommend / upvote" — the ranking signal)
-- ---------------------------------------------------------------------
-- One row per (place, browser). A vote is a single click, no text — the
-- qualitative channel stays place_reports 'positive' (ADR-004). The public
-- anon key may only INSERT here (never read back); the ranking count is read
-- via the denormalized places.vote_count column above, which the existing
-- "public read approved places" policy already exposes. Votes have NO
-- authority over places.status — the ranking only orders places the Validator
-- already approved. See ADR-005 / docs/plans/PLAN-community-ranking.md.
create table if not exists public.place_votes (
  id          uuid primary key default gen_random_uuid(),
  place_id    uuid not null references public.places(id) on delete cascade,
  -- Random client-minted dedup key (crypto.randomUUID or fallback). Not a
  -- secret — just prevents the same browser double-counting one place.
  voter_token text not null check (char_length(voter_token) between 8 and 64),
  source      text not null default 'community'
                check (source in ('community', 'seed')),
  created_at  timestamptz not null default now(),
  -- FULL (non-partial) unique constraint, same reasoning as
  -- places_source_external_id_key: PostgREST's on_conflict needs the plain
  -- column list. One vote per browser per place.
  constraint place_votes_place_voter_key unique (place_id, voter_token)
);

create index if not exists place_votes_place_id_idx on public.place_votes (place_id);

-- ---------------------------------------------------------------------
-- Table: chat_usage  (Chatbot RAG rate-limiting counters, ADR-006 / 2f)
-- ---------------------------------------------------------------------
-- One row per (bucket, day). The chat Edge Function (supabase/functions/chat/)
-- reads/increments this with the service_role key to enforce
-- CHAT_MAX_MESSAGES_PER_SESSION / CHAT_MAX_MESSAGES_PER_IP_DAY /
-- CHAT_DAILY_CALL_CAP before calling the model -- never exposed to anon (see
-- RLS + the function privilege revoke below). bucket_key is either
-- 'session:<localStorage token>', 'ip:<HMAC-SHA256 of the IP keyed with the
-- CHAT_IP_HASH_SECRET function secret>' (never the raw IP; since 2026-09-29 --
-- before, an unkeyed SHA-256, reversible by trying every IPv4), or the literal
-- 'global'. Pseudonymous data, not anonymous: purged after 7 days by the weekly
-- retention job (.github/workflows/chat-log-purge.yml, scripts/purge_chat_logs.py).
create table if not exists public.chat_usage (
  bucket_key  text not null,   -- 'session:<token>' | 'ip:<hmac-sha256-hex>' | 'global'
  day         date not null,
  count       integer not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (bucket_key, day)
);

-- ---------------------------------------------------------------------
-- Trigger: keep places.updated_at fresh on UPDATE
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists places_set_updated_at on public.places;
create trigger places_set_updated_at
  before update on public.places
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Trigger: a 100% label is lowered only on purpose (2026-12-12)
-- ---------------------------------------------------------------------
-- The UPDATE is rejected unless the same transaction names the place: `set local celiacmap.lower_100 = '<id>,<id>'` in a SQL
-- script, or the x-celiacmap-lower-100 header that only scripts/review_queue.py sends. There is no "allow all" value.
-- Migration: db/migrations/2026-12-12-protect-admin-100.sql
-- PROTECT-ADMIN-100-BEGIN
create or replace function public.protect_gluten_free_100()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  named text := concat_ws(',',
    current_setting('celiacmap.lower_100', true),
    nullif(current_setting('request.headers', true), '')::json ->> 'x-celiacmap-lower-100');
begin
  if old.id::text = any (regexp_split_to_array(lower(named), '[\s,]+')) then
    return new;
  end if;
  raise exception 'El lugar % (%) está en 100%% sin gluten y solo una persona puede bajarlo.', old.name, old.id
    using errcode = 'check_violation',
          hint = 'Con scripts/review_queue.py --approve ID --level options, o en SQL: set local celiacmap.lower_100 = ''ID'';';
end;
$$;

revoke all on function public.protect_gluten_free_100() from public, anon, authenticated;

drop trigger if exists places_protect_100 on public.places;
create trigger places_protect_100
  before update on public.places
  for each row
  when (old.safety_level = 'gluten_free_100' and new.safety_level is distinct from old.safety_level)
  execute function public.protect_gluten_free_100();
-- PROTECT-ADMIN-100-END

-- ---------------------------------------------------------------------
-- Trigger: keep places.vote_count in sync with place_votes (ADR-005)
-- ---------------------------------------------------------------------
-- SECURITY DEFINER is REQUIRED, not optional: an AFTER INSERT fired by the
-- anon role runs this function as anon (SECURITY INVOKER is the default), and
-- its "update public.places" is then subject to the places RLS for anon —
-- which has a SELECT policy but NO update policy, so Postgres silently
-- filters the UPDATE to 0 rows instead of erroring. Result without DEFINER:
-- every community vote inserts a place_votes row but vote_count never moves.
-- As DEFINER the function runs as its owner (postgres), which owns places and
-- bypasses its (non-forced) RLS. It only ever touches vote_count for the
-- place_id of a row that already passed place_votes' own RLS with-check, so
-- this is not a privilege-escalation surface. set search_path pins name
-- resolution (SECURITY DEFINER best practice).
create or replace function public.sync_place_vote_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if (tg_op = 'INSERT') then
    update public.places set vote_count = vote_count + 1 where id = new.place_id;
    return new;
  elsif (tg_op = 'DELETE') then
    -- greatest(): never let vote_count go negative, even if it drifts.
    update public.places set vote_count = greatest(vote_count - 1, 0) where id = old.place_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists place_votes_sync_count on public.place_votes;
create trigger place_votes_sync_count
  after insert or delete on public.place_votes
  for each row
  execute function public.sync_place_vote_count();

-- Reconciliation (NOT run automatically — run by hand only if vote_count ever
-- drifts, e.g. after bulk-deleting fraudulent rows):
--   update public.places p set vote_count = coalesce(v.n, 0)
--     from (select place_id, count(*) n from public.place_votes group by place_id) v
--     where v.place_id = p.id;
--   update public.places set vote_count = 0
--     where vote_count <> 0 and id not in (select place_id from public.place_votes);

-- ---------------------------------------------------------------------
-- Function: bump_chat_usage (ADR-006 / 2b — chat_usage rate-limit counters)
-- ---------------------------------------------------------------------
-- SECURITY DEFINER + search_path pinned, same mold as sync_place_vote_count
-- above -- not because the caller lacks privilege (the chat Edge Function
-- always calls this with the service_role key, which already bypasses RLS),
-- but so the increment (chat_usage.count = chat_usage.count + 1) is atomic
-- under concurrent turns without depending on the client to read-modify-write.
create or replace function public.bump_chat_usage(p_keys text[], p_day date)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.chat_usage (bucket_key, day, count)
    select k, p_day, 1 from unnest(p_keys) as k
  on conflict (bucket_key, day)
    do update set count = chat_usage.count + 1, updated_at = now();
end;
$$;

-- Postgres grants EXECUTE on every new function to PUBLIC by default, which
-- anon/authenticated inherit -- unlike sync_place_vote_count (a trigger
-- function, not directly callable via SQL/RPC), bump_chat_usage takes plain
-- arguments and Supabase auto-exposes it at POST /rest/v1/rpc/bump_chat_usage.
-- Left ungranted, anon could call it directly to pre-exhaust the shared
-- 'global' bucket (or forge session/ip keys), denying the chat to everyone --
-- bypassing the Edge Function's actual rate-limit-then-bump order entirely.
-- Revoke explicitly; only the service_role-authenticated Edge Function calls
-- this. Confirmed against the real anon role, not just checked by reading the
-- code -- see db/checks/2026-09-16-chat-usage.sql.
revoke execute on function public.bump_chat_usage(text[], date) from public, anon, authenticated;

-- SUGGESTION-NEEDS-LOCATION-BEGIN
-- Audit plan step 8: a suggestion whose address could not be placed waits for the admin
-- instead of being rejected silently. Widens the inline CHECK above for databases created
-- before this value existed (the anon INSERT policy still forces status='new').
do $$
begin
  alter table public.suggestions drop constraint if exists suggestions_status_check;
  alter table public.suggestions
    add constraint suggestions_status_check
    check (status in ('new', 'promoted', 'rejected', 'duplicate', 'needs_location'));
end $$;
-- SUGGESTION-NEEDS-LOCATION-END

-- COMMUNITY-WARNING-BEGIN
-- Audit plan step 7 (owner decision 2026-09-24). One or two distinct negative reports in 30
-- days keep a place on the map with a public "reportado por la comunidad" warning; the third
-- (or one credible contamination report) sends it to needs_review. community_warning_at is
-- when the last warning was set; the frontend shows it for 30 days. It says only that a report
-- exists — the report text is never public.
alter table public.places add column if not exists community_warning_at timestamptz;
-- One anonymous id per browser (like place_votes.voter_token), so "distinct reports" can be
-- counted. Optional: the chatbot and older rows carry none and count one by one.
alter table public.place_reports add column if not exists reporter_token text;
do $$
begin
  alter table public.place_reports drop constraint if exists place_reports_reporter_token_check;
  alter table public.place_reports
    add constraint place_reports_reporter_token_check
    check (reporter_token is null or char_length(reporter_token) between 8 and 64);
end $$;
create index if not exists place_reports_negative_recent_idx
  on public.place_reports (place_id, created_at) where report_type = 'negative';
-- COMMUNITY-WARNING-END

-- PLACE-REPORTS-REASON-BEGIN
-- ADR-014: the reason of a report sent from a place's card («Reportar un problema»). The note is optional there, so
-- description may be NULL only when there is a reason. The «Contanos» form and the chat send no reason.
alter table public.place_reports add column if not exists reason text;
alter table public.place_reports drop constraint if exists place_reports_reason_check;
alter table public.place_reports add constraint place_reports_reason_check
  check (reason is null or (report_type = 'negative' and place_id is not null and reason in
         ('not_100', 'no_gf_options', 'closed_moved', 'wrong_info', 'other')));
-- The column check (5 to 2000 characters) stays: a NULL passes it, a short note does not.
alter table public.place_reports alter column description drop not null;
alter table public.place_reports drop constraint if exists place_reports_has_content;
alter table public.place_reports add constraint place_reports_has_content
  check (description is not null or reason is not null);
-- PLACE-REPORTS-REASON-END

-- PLACES-REGION-BEGIN
-- The department (Uruguay) or province (Argentina) of a place, so the chatbot can answer
-- "lugares en Cerro Largo" when every place there is filed under a smaller city (Melo).
-- Derived from Google's own address by GooglePlacesClient.region_from_address (agents fill it at
-- insert; the Updater keeps it in step with the address); never from the search target. The value is
-- the accented canonical name ("Entre Ríos"); C.A.B.A. is "Ciudad Autónoma de Buenos Aires", never
-- the province "Buenos Aires". "Río Negro" exists in both countries: the row's `country` tells them
-- apart. NULL = the address names no region (out of scope, or unresolved). Public like `city`
-- (places is readable by anon, approved rows only); no CHECK and no index (1.3k rows).
alter table public.places add column if not exists region text;
-- PLACES-REGION-END

-- PLACE-EVIDENCE-BEGIN
-- ---------------------------------------------------------------------
-- Table: place_evidence  (audit plan 2026-09-24, step 1)
-- ---------------------------------------------------------------------
-- The text a discovery agent or a person gave us about a place: the Instagram /
-- Facebook snippet (Social), the "why is this GF" sentence + URL (Web), the note +
-- link from the suggest form (user), or the admin's own evidence (admin). The
-- Validator reads it and nothing ever overwrites it (validation_notes is rewritten on
-- every validation, so evidence kept there was lost). SERVER-ONLY: it can carry
-- unverified claims and third-party details, and places is publicly readable.
create table if not exists public.place_evidence (
  id         uuid primary key default gen_random_uuid(),
  place_id   uuid not null references public.places(id) on delete cascade,
  source     text not null
               check (source in ('social', 'web', 'user', 'admin')),
  text       text
               check (text is null or char_length(text) between 1 and 1000),
  url        text
               check (url is null or char_length(url) <= 500),
  created_at timestamptz not null default now(),
  constraint place_evidence_has_content check (text is not null or url is not null)
);
create index if not exists place_evidence_place_id_idx on public.place_evidence (place_id);
-- PLACE-EVIDENCE-END

-- OWN-DATA-PROVENANCE-BEGIN
-- ---------------------------------------------------------------------
-- ADR-012 (own data, Google only as a lead): places.location_source, place_field_sources, discovery_leads.
-- Migration: db/migrations/2026-11-29-own-data-provenance.sql. Both tables are SERVER-ONLY (RLS on, no policy,
-- revoke all below); location_source is not in the PLACES-PUBLIC-COLUMNS grant.
-- ---------------------------------------------------------------------

-- Where the published location (name, address, lat/lng, city, country, region) comes from. NULL = not confirmed
-- from an own source yet. Copy of the latest 'ubicacion' row of place_field_sources, read by the publish gate (T11).
alter table public.places add column if not exists location_source text;
alter table public.places drop constraint if exists places_location_source_check;
alter table public.places add constraint places_location_source_check
  check (location_source is null
         or location_source in ('negocio', 'comunidad', 'admin', 'registro_oficial', 'outreach', 'osm'));

-- One row per confirmation of a field group; the newest row of a (place, group) wins. No row = not confirmed.
create table if not exists public.place_field_sources (
  id          uuid primary key default gen_random_uuid(),
  place_id    uuid not null references public.places(id) on delete cascade,
  field_group text not null
                check (field_group in ('ubicacion', 'telefono', 'sitio', 'horarios', 'redes')),
  source_type text not null
                check (source_type in ('negocio', 'comunidad', 'admin', 'registro_oficial', 'outreach', 'osm')),
  url         text check (url is null or char_length(url) <= 500),
  captured_at timestamptz not null,
  note        text check (note is null or char_length(note) <= 500),
  created_at  timestamptz not null default now()
);
create index if not exists place_field_sources_latest_idx
  on public.place_field_sources (place_id, field_group, created_at desc);

-- A discovered business before it has own-source data. Holds nothing of Google except external_id (a place_id may be
-- kept without time limit); own_name / own_address / own_source_url come only from an own source (a post of the
-- official account, a suggestion, a registry, the admin).
create table if not exists public.discovery_leads (
  id              uuid primary key default gen_random_uuid(),
  external_id     text unique,
  found_by        text not null check (found_by in ('search', 'social', 'web', 'suggestion', 'imm')),
  query           text check (query is null or char_length(query) <= 300),
  target_city     text check (target_city is null or char_length(target_city) <= 120),
  target_country  text check (target_country is null or char_length(target_country) <= 60),
  own_name        text check (own_name is null or char_length(own_name) <= 200),
  own_address     text check (own_address is null or char_length(own_address) <= 300),
  own_source_url  text check (own_source_url is null or char_length(own_source_url) <= 500),
  status          text not null default 'new'
                    check (status in ('new', 'resolved', 'no_own_source', 'not_for_map', 'closed', 'duplicate',
                                      'discarded')),
  place_id        uuid references public.places(id) on delete set null,
  attempts        int not null default 0 check (attempts >= 0),
  last_checked_at timestamptz,
  created_at      timestamptz not null default now(),
  constraint discovery_leads_identifies_something check (external_id is not null or own_name is not null)
);
create index if not exists discovery_leads_status_idx on public.discovery_leads (status, created_at);
-- OWN-DATA-PROVENANCE-END

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.places      enable row level security;
alter table public.reviews     enable row level security;
alter table public.agent_log   enable row level security;
alter table public.suggestions enable row level security;
alter table public.outreach_messages enable row level security;
alter table public.place_reports enable row level security;
alter table public.place_votes enable row level security;
alter table public.chat_usage enable row level security;
alter table public.place_evidence enable row level security;
alter table public.place_field_sources enable row level security;
alter table public.discovery_leads enable row level security;

-- Table-level privileges (RLS still gates rows).
-- PLACES-PUBLIC-COLUMNS-BEGIN
-- places: the public read is a COLUMN allowlist (privacy phase 1, 2026-09-29). The anon key is
-- public, and places also holds business contact data and internal review columns
-- (contact_email, contact_email_checked_at, outreach_*, validation_notes, validation_confidence,
-- flags, recommendation, external_id, verified, geocode_method, created_at, updated_at): none of
-- them is granted. The list is exactly what the public readers select, filter or order by:
-- js/map.js, js/ranking.js, js/report.js and the chat Edge Function (anon key). id and status are
-- also read by the place_votes WITH CHECK subquery, which runs as anon. community_opinions runs
-- with its owner's rights and is not affected. tests/test_places_public_columns.py keeps this list
-- and the readers in step. A new public column needs a grant here (and a migration).
revoke all on public.places from anon, authenticated;
grant select (
  id, name, lat, lng, category, country, city, region, address, safety_level, status, source,
  phone, website, opening_hours, social_url, vote_count,
  community_warning_at
) on public.places to anon, authenticated;
-- rating / user_ratings_total left the grant on 2026-11-29 (ADR-012: Google Places content is not published;
-- db/migrations/2026-11-29-places-grant-without-rating.sql). The columns stay until T12 drops them.
-- PLACES-PUBLIC-COLUMNS-END
-- agent_log is server-only: make sure public roles cannot touch it.
revoke all on public.agent_log from anon, authenticated;
-- reviews is server-only as of 2026-09 (Google Places ToS: only place_id is
-- exempt from caching restrictions -- reviews must be requested live, not
-- served indefinitely from our own store. See CLAUDE.md Decisions Log
-- "Google Places reviews -- ToS-driven access restriction + 30-day
-- expiration"). The only legitimate reader, ValidatorAgent.fetch_reviews_for_place,
-- uses the service_role key and bypasses RLS. Explicit revoke (not just
-- omitting the old grant line) so re-running this file against the
-- already-migrated production database actually removes the prior access.
-- revoke ALL, not only SELECT (2026-10-15, db/migrations/2026-10-15-public-grants-revoke-all.sql): Supabase's
-- default grants had left anon/authenticated with INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER, and
-- TRUNCATE is not stopped by RLS.
revoke all on public.reviews from anon, authenticated;
-- outreach_messages is server-only (Outreach Agent), same as agent_log: make
-- sure public roles cannot touch it.
revoke all on public.outreach_messages from anon, authenticated;
-- suggestions: the public form may INSERT only — never read back others'
-- submissions, update or delete. (Reads/updates happen server-side via the
-- service_role key, which bypasses RLS.)
revoke all on public.suggestions from anon, authenticated;
grant insert on public.suggestions to anon, authenticated;
-- place_reports: same INSERT-only shape as suggestions — the public can
-- submit a report but never read back others' submissions, update or delete.
revoke all on public.place_reports from anon, authenticated;
grant insert on public.place_reports to anon, authenticated;
-- place_votes: same INSERT-only shape — the public casts a vote but never
-- reads back place_votes rows (the count is read via places.vote_count).
revoke all on public.place_votes from anon, authenticated;
grant insert on public.place_votes to anon, authenticated;
-- chat_usage is server-only (Chatbot RAG rate limiting), same pattern as
-- agent_log / outreach_messages: no grant, no policy => fully denied to the
-- public. Only the chat Edge Function (service_role key, bypasses RLS) reads
-- or writes it, via bump_chat_usage (itself EXECUTE-revoked from anon above).
revoke all on public.chat_usage from anon, authenticated;
-- place_evidence is server-only: no grant, no policy => fully denied to the public.
revoke all on public.place_evidence from anon, authenticated;
-- place_field_sources and discovery_leads (ADR-012) are server-only the same way: no grant, no policy.
revoke all on public.place_field_sources from anon, authenticated;
revoke all on public.discovery_leads from anon, authenticated;

-- places: anyone may read ONLY approved rows.
drop policy if exists "public read approved places" on public.places;
create policy "public read approved places"
  on public.places
  for select
  to anon, authenticated
  using (status = 'approved');

-- reviews: no public read policy (server-only, see the revoke above and
-- CLAUDE.md Decisions Log). This drop is kept so re-running this file
-- against a database created before 2026-09 removes the old policy.
drop policy if exists "public read reviews of approved places" on public.reviews;

-- agent_log: no policy for anon/authenticated => fully denied to the public.
-- (service_role bypasses RLS and retains full access.)
--
-- agent_log rows with agent='chatbot' can carry raw user/bot text on marked
-- turns (ADR-006 decision 10 -- refusals, rate-limit hits, out-of-scope
-- attempts). That is health-adjacent PII, so it is NOT left to a manual
-- delete snippet: it is purged automatically at 30
-- days by .github/workflows/chat-log-purge.yml (weekly schedule +
-- workflow_dispatch), which runs `python scripts/purge_chat_logs.py`. The
-- DELETE is hardcoded to agent='chatbot' -- it must never touch any other
-- agent's rows in this shared audit table.

-- outreach_messages: no policy for anon/authenticated => fully denied to the
-- public, same as agent_log. (service_role bypasses RLS and retains full access.)

-- chat_usage: no policy for anon/authenticated => fully denied to the public,
-- same as agent_log / outreach_messages. (service_role bypasses RLS and
-- retains full access; bump_chat_usage is additionally EXECUTE-revoked from
-- anon/authenticated above, so there is no RPC path around this either.)

-- suggestions: the public may only INSERT a fresh submission. The WITH CHECK
-- forces a safe initial state (status='new', not pre-promoted), requires a
-- non-empty address (needed to geocode), and forces origin='community' (the
-- only writer today is js/suggest.js and the report form's no-match
-- fallback — 'business' has no flow yet, so RLS refuses it defense-in-depth
-- even if a client tried); the column CHECKs above bound every field's
-- length so the table can't be abused as free storage. No SELECT/UPDATE/
-- DELETE policy => those are denied to anon.
drop policy if exists "public can submit suggestions" on public.suggestions;
create policy "public can submit suggestions"
  on public.suggestions
  for insert
  to anon, authenticated
  with check (
    status = 'new'
    and promoted_place_id is null
    and address is not null
    and char_length(address) between 2 and 200
    and origin = 'community'
  );

-- place_reports: the public may only INSERT a fresh report. The WITH CHECK
-- forces a safe initial state (status='new'), requires either a matched
-- place_id or a free-text place_name_text (place_reports_has_target already
-- enforces this at the column level, restated here for defense-in-depth),
-- and re-bounds description length (a report with a reason, ADR-014, may come without
-- a note; one without a reason still needs one); the column CHECKs above are the primary
-- enforcement. No SELECT/UPDATE/DELETE policy => those are denied to anon
-- (ReviewHandler reads/writes via the service_role key, which bypasses RLS).
-- published_at must be NULL on insert: only the admin (service_role) publishes,
-- otherwise the table-wide INSERT grant would let a client publish itself.
drop policy if exists "public can submit place reports" on public.place_reports;
create policy "public can submit place reports"
  on public.place_reports
  for insert
  to anon, authenticated
  with check (
    status = 'new'
    and published_at is null
    and (place_id is not null or place_name_text is not null)
    and (description is not null or reason is not null)
    and (description is null or char_length(description) between 5 and 2000)
  );

-- place_votes: the public may only INSERT a community vote. The WITH CHECK
-- forces source='community', bounds the token length, and — crucially —
-- requires the target place to be 'approved': the subquery runs as the anon
-- role, subject to the places RLS, so a non-approved place_id is rejected at
-- the DB level, not just hidden in the client (ADR-005 point 3). No SELECT/
-- UPDATE/DELETE policy => those are denied to anon; the ranking count is read
-- via places.vote_count.
drop policy if exists "public can cast a vote" on public.place_votes;
create policy "public can cast a vote"
  on public.place_votes
  for insert
  to anon, authenticated
  with check (
    source = 'community'
    and char_length(voter_token) between 8 and 64
    and exists (
      select 1 from public.places p
      where p.id = place_votes.place_id
        and p.status = 'approved'
    )
  );

-- ---------------------------------------------------------------------
-- Partner program «CeliacMap Aliado» (ADR-011). Mirrored in db/migrations/2026-10-14-partner-program.PENDING.sql.
-- PENDING: aplicado solo en staging; producción en la Fase 3, con el «dale» del responsable. Do not apply this block
-- (or this whole file) to production before then: partner_applications and partners_public must not exist there.
-- ---------------------------------------------------------------------
-- PARTNER-PROGRAM-BEGIN
-- One row per partner request: the request, its payment state and its publication state. Contracting and
-- publishing are separate steps (ADR-011): Mercado Pago sets payment_status, only the admin sets
-- publication_status, and nothing here ever touches places, place_votes, reviews or the Validator. place_id is an
-- informational link the admin may set; it is never written back to places.
-- The public form (anon key) may only INSERT the request columns; it never reads anything back. The only public
-- read is the view partners_public, whose WHERE is the visibility rule.
create table if not exists public.partner_applications (
  id                 uuid primary key default gen_random_uuid(),
  ref_code           text not null
                       check (ref_code ~ '^CM-[A-Z0-9]{6}$'),
  business_name      text not null
                       check (char_length(btrim(business_name)) between 2 and 120),
  city               text not null
                       check (char_length(btrim(city)) between 2 and 80),
  country            text not null
                       check (country in ('Uruguay', 'Argentina')),
  contact_name       text not null
                       check (char_length(btrim(contact_name)) between 2 and 120),
  contact_email      text not null
                       check (char_length(contact_email) between 6 and 254
                              and contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  contact_phone      text
                       check (contact_phone is null or char_length(contact_phone) between 6 and 40),
  links              text
                       check (links is null or char_length(links) <= 500),
  description        text
                       check (description is null or char_length(description) <= 300),
  on_map_claim       text not null
                       check (on_map_claim in ('yes', 'no', 'unsure')),
  consent_version    text not null
                       check (char_length(consent_version) between 1 and 40),
  place_id           uuid references public.places(id) on delete set null,
  payment_status     text not null default 'pending'
                       check (payment_status in ('pending', 'active', 'past_due', 'cancelled')),
  publication_status text not null default 'requested'
                       check (publication_status in
                         ('requested', 'eligible', 'approved', 'suspended', 'ended', 'rejected')),
  mp_preapproval_id  text
                       check (mp_preapproval_id is null or char_length(mp_preapproval_id) <= 100),
  -- The first approved payment of the subscription (Mercado Pago payment id). The payer's email is never stored: the
  -- admin script compares it in memory only, as a suggestion (scripts/partners_admin.py).
  mp_first_payment_id text
                       check (mp_first_payment_id is null or char_length(mp_first_payment_id) <= 40),
  paid_through       date,
  approved_at        timestamptz,
  admin_notes        text
                       check (admin_notes is null or char_length(admin_notes) <= 2000),
  public_name        text
                       check (public_name is null or char_length(btrim(public_name)) between 2 and 80),
  public_text_es     text
                       check (public_text_es is null or char_length(public_text_es) <= 400),
  public_text_en     text
                       check (public_text_en is null or char_length(public_text_en) <= 400),
  logo_path          text
                       check (logo_path is null or char_length(logo_path) <= 200),
  public_links       jsonb
                       check (public_links is null or jsonb_typeof(public_links) = 'array'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint partner_applications_ref_code_key unique (ref_code),
  constraint partner_applications_mp_preapproval_id_key unique (mp_preapproval_id),
  constraint partner_applications_mp_first_payment_id_key unique (mp_first_payment_id)
);

-- One open request per email + business: the form shows "ya tenemos tu solicitud" on this violation, and
-- generates a new ref_code and retries on partner_applications_ref_code_key. Partial on purpose: no ON CONFLICT
-- uses it, and a rejected or ended request does not block a new one.
create unique index if not exists partner_applications_open_request_idx
  on public.partner_applications (lower(contact_email), lower(business_name))
  where publication_status in ('requested', 'eligible', 'approved');

drop trigger if exists partner_applications_set_updated_at on public.partner_applications;
create trigger partner_applications_set_updated_at
  before update on public.partner_applications
  for each row
  execute function public.set_updated_at();

alter table public.partner_applications enable row level security;

-- INSERT only, and only on the request columns: anon cannot even name a state, a payment or a public field.
revoke all on public.partner_applications from anon, authenticated;
grant insert (
  ref_code, business_name, city, country, contact_name, contact_email, contact_phone, links, description,
  on_map_claim, consent_version
) on public.partner_applications to anon, authenticated;

-- Defense in depth behind the column grant: a public row always starts unpaid, unreviewed and unpublished.
drop policy if exists "public can request a partnership" on public.partner_applications;
create policy "public can request a partnership"
  on public.partner_applications
  for insert
  to anon, authenticated
  with check (
    payment_status = 'pending'
    and publication_status = 'requested'
    and place_id is null
    and mp_preapproval_id is null
    and mp_first_payment_id is null
    and paid_through is null
    and approved_at is null
    and admin_notes is null
    and public_name is null
    and public_text_es is null
    and public_text_en is null
    and logo_path is null
    and public_links is null
  );

-- The only public read. It runs with its owner's rights, so this WHERE is the only barrier: approved by the admin
-- AND paid up. A cancelled partnership stays visible until the end of the period already paid; a missed payment
-- (past_due) hides it until it is paid; after 30 days without payment the admin script ends it.
create or replace view public.partners_public as
select public_name,
       public_text_es,
       public_text_en,
       logo_path,
       public_links
from public.partner_applications
where publication_status = 'approved'
  and public_name is not null
  and (
    payment_status = 'active'
    or (payment_status = 'cancelled' and paid_through >= current_date)
  );

revoke all on public.partners_public from anon, authenticated;
grant select on public.partners_public to anon, authenticated;
-- PARTNER-PROGRAM-END
