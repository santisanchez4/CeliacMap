-- Undo of db/migrations/2026-11-29-own-data-provenance.sql. Refuses (and changes nothing) while any provenance row, any
-- lead or any places.location_source value exists: those are the audit trail of ADR-012 and must not be lost by a revert.
-- Apply only with the «dale»: node_modules/.bin/supabase db query --linked --file <this file>
begin;

do $$
begin
  if to_regclass('public.place_field_sources') is not null
     and exists (select 1 from public.place_field_sources) then
    raise exception 'OWN-DATA REVERT REFUSED: place_field_sources has rows';
  end if;
  if to_regclass('public.discovery_leads') is not null and exists (select 1 from public.discovery_leads) then
    raise exception 'OWN-DATA REVERT REFUSED: discovery_leads has rows';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'places' and column_name = 'location_source')
     and exists (select 1 from public.places where location_source is not null) then
    raise exception 'OWN-DATA REVERT REFUSED: places.location_source has values';
  end if;
end $$;

drop table if exists public.discovery_leads;
drop table if exists public.place_field_sources;
alter table public.places drop constraint if exists places_location_source_check;
alter table public.places drop column if exists location_source;

commit;

notify pgrst, 'reload schema';
