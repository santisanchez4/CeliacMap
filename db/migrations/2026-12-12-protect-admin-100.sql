-- A «Espacio 100% sin gluten» label is lowered only on purpose (2026-12-12). Only a person assigns gluten_free_100, so an
-- UPDATE that takes a place away from it is rejected unless the same transaction names that place:
--   * SQL script:        set local celiacmap.lower_100 = '<place id>,<place id>';   (after begin; ids written out by hand)
--   * admin tool (REST): header x-celiacmap-lower-100 with the id, sent by scripts/review_queue.py only.
-- There is no «allow all» value. Raising a place to 100%, changing its status, notes or any other column, and deleting a row
-- are not affected. No data changes here; idempotent, one transaction.
-- Same statements as the PROTECT-ADMIN-100 block of db/schema.sql.
-- Staging first: python -m scripts.staging_db --project-ref egqclfomloqmddvlpepx --file <this file> --apply
-- Production: only with the «dale». Undo: db/migrations/2026-12-12-protect-admin-100-revert.sql
begin;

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

commit;
