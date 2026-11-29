-- Production rehearsal of db/migrations/2026-11-29-own-data-provenance.sql: the same statements, then the checks of
-- db/checks/2026-11-29-own-data-provenance-checks.sql, in ONE transaction that never commits. The checks end with
-- RAISE EXCEPTION, which aborts the whole transaction; the final ROLLBACK is a second guard.
-- Run from the MAIN checkout, only with the «dale»:
--   node_modules/.bin/supabase db query --linked --file db/checks/2026-11-29-own-data-provenance-rehearsal.sql
-- Generated from the migration and the checks; tests/test_schema_own_data.py keeps the three files in step.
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


-- Checks for db/migrations/2026-11-29-own-data-provenance.sql, run inside one transaction that ALWAYS aborts: the block
-- ends with RAISE EXCEPTION, so the test rows it writes are rolled back whatever happens.
-- The message carries the result: "OWN-DATA PASSED" or "OWN-DATA FAILED", then one item per check.
do $$
declare
  out text := '';
  bad int := 0;
  n int;
  pid uuid;
  priv text;
begin
  select id into pid from public.places where status = 'approved' order by id limit 1;

  -- As the owner (the agents' service role bypasses RLS the same way): the CHECKs and the cascade key work.
  select count(*) into n from public.places where location_source is not null;
  if n = 0 then out := out || 'location_source empty; '; else out := out || 'location_source HAS VALUES; '; bad := bad + 1; end if;

  insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
  values (pid, 'ubicacion', 'osm', 'https://www.openstreetmap.org/node/1', now(), 'ensayo 2026-11-29');
  out := out || 'field source insert ok; ';
  begin
    insert into public.place_field_sources (place_id, field_group, source_type, captured_at)
    values (pid, 'ubicacion', 'google', now());
    out := out || 'source_type google ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'source_type google rejected; ';
  end;
  begin
    insert into public.place_field_sources (place_id, field_group, source_type, captured_at)
    values (pid, 'rating', 'admin', now());
    out := out || 'field_group rating ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'field_group rating rejected; ';
  end;
  begin
    update public.places set location_source = 'google' where id = pid;
    out := out || 'places.location_source google ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'places.location_source google rejected; ';
  end;
  begin
    insert into public.discovery_leads (found_by) values ('search');
    out := out || 'empty lead ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'empty lead rejected; ';
  end;
  insert into public.discovery_leads (external_id, found_by, query) values ('ensayo-own-data-2026-11-29', 'search', 'ensayo');
  out := out || 'lead insert ok; ';

  -- As anon: nothing on the new tables, no read of the new column, the public read of places unchanged.
  execute 'set local role anon';
  foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
    if has_table_privilege('anon', 'public.place_field_sources', priv)
       or has_table_privilege('anon', 'public.discovery_leads', priv) then
      out := out || 'anon HAS ' || priv || '; '; bad := bad + 1;
    end if;
  end loop;
  out := out || 'anon privileges checked; ';
  begin
    perform location_source from public.places limit 1;
    out := out || 'places.location_source READABLE; '; bad := bad + 1;
  exception when insufficient_privilege then out := out || 'places.location_source denied; ';
  end;
  begin
    perform 1 from public.place_field_sources limit 1;
    out := out || 'place_field_sources READABLE; '; bad := bad + 1;
  exception when insufficient_privilege then out := out || 'place_field_sources denied; ';
  end;
  select count(*) into n from (
    select id, name, lat, lng, category, country, city, region, address, safety_level, status, source, phone,
           website, opening_hours, social_url, rating, user_ratings_total, vote_count, community_warning_at
    from public.places where status = 'approved' limit 5) s;
  if n > 0 then out := out || 'places public read ok; '; else out := out || 'places public read EMPTY; '; bad := bad + 1; end if;

  if bad = 0 then
    raise exception 'OWN-DATA PASSED: %', out;
  else
    raise exception 'OWN-DATA FAILED (% problems): %', bad, out;
  end if;
end $$;

rollback;
