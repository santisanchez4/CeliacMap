-- Undo of 2026-12-12-protect-admin-100.sql: a 100% can be lowered by any UPDATE again. No data changes.
begin;

drop trigger if exists places_protect_100 on public.places;
drop function if exists public.protect_gluten_free_100();

commit;
