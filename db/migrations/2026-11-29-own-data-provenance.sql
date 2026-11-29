-- ADR-012, T3 (docs/plans/PLAN-datos-propios.md §4): per-field provenance and the discovery-leads table.
-- Additive only: one nullable column on places and two new SERVER-ONLY tables. Nothing is backfilled, nothing public
-- changes: location_source is not in the PLACES-PUBLIC-COLUMNS grant, and the new tables get no grant and no policy.
-- Same statements as the OWN-DATA-PROVENANCE block of db/schema.sql; idempotent, one transaction.
-- Staging first: python -m scripts.staging_db --project-ref egqclfomloqmddvlpepx --file <this file> --apply
-- Production: only after the rollback rehearsal (db/checks/2026-11-29-own-data-provenance-rehearsal.sql) and the «dale».
-- Undo (refuses while any provenance row or lead exists): db/migrations/2026-11-29-own-data-provenance-revert.sql
begin;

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

-- Server-only: RLS on, no policy, no privilege for the public roles (Supabase grants everything by default).
alter table public.place_field_sources enable row level security;
alter table public.discovery_leads     enable row level security;
revoke all on public.place_field_sources from anon, authenticated;
revoke all on public.discovery_leads     from anon, authenticated;

commit;

notify pgrst, 'reload schema';
