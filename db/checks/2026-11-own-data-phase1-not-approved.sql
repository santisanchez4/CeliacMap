-- ADR-012, phase 1, for decision C8 (docs/plans/PLAN-datos-propios.md §3.1, §9). READ-ONLY: SELECT only.
-- Rows that are not approved, by status and source: how many carry content to be nulled in T12.
--   node_modules/.bin/supabase db query --linked -f db/checks/2026-11-own-data-phase1-not-approved.sql
select status, source,
  count(*) as filas,
  count(external_id) as con_external_id,
  count(nullif(btrim(address), '')) as direccion,
  count(nullif(btrim(phone), '')) as telefono,
  count(nullif(btrim(website), '')) as sitio,
  count(*) filter (where opening_hours is not null
                     and opening_hours not in ('[]'::jsonb, '{}'::jsonb, 'null'::jsonb)) as horarios,
  count(rating) as rating
from public.places
where status <> 'approved'
group by rollup(status, source)
order by status nulls last, source nulls last;
