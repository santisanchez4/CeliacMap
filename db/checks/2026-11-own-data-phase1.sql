-- ADR-012, phase 1 (docs/plans/PLAN-datos-propios.md §3.1). READ-ONLY: SELECT only.
-- Approved places by source: own-address signals and which public fields hold a value.
-- Prints counts only (never validation_notes or business data).
--   node_modules/.bin/supabase db query --linked -f db/checks/2026-11-own-data-phase1.sql
with ap as (
  select p.id, p.source, p.external_id, p.geocode_method, p.outreach_status,
         coalesce(p.validation_notes ilike '%AGESIC%' or p.validation_notes ilike '%catastro%', false) as addr_cadastre,
         p.rating is not null as has_rating,
         nullif(btrim(p.phone), '') is not null as has_phone,
         nullif(btrim(p.website), '') is not null as has_website,
         nullif(btrim(p.social_url), '') is not null as has_social,
         (p.opening_hours is not null and p.opening_hours not in ('[]'::jsonb, '{}'::jsonb, 'null'::jsonb)) as has_hours
  from public.places p where p.status = 'approved'
), sig as (
  select ap.*,
    exists (select 1 from public.suggestions s where s.promoted_place_id = ap.id
            and nullif(btrim(s.address), '') is not null) as addr_community,
    exists (select 1 from public.place_evidence e where e.place_id = ap.id
            and (e.url ilike '%montevideo.gub.uy%' or e.text ilike '%Locales_Gluten_Free%')) as addr_registry,
    exists (select 1 from public.place_evidence e where e.place_id = ap.id and e.source = 'admin') as admin_evidence
  from ap
)
select source,
  count(*) as aprobados,
  count(*) filter (where addr_community or addr_registry or addr_cadastre) as direccion_fuente_propia,
  count(*) filter (where not (addr_community or addr_registry or addr_cadastre)) as sin_fuente_propia,
  count(*) filter (where admin_evidence) as con_evidencia_admin,
  count(*) filter (where outreach_status = 'replied') as respuesta_outreach,
  count(*) filter (where external_id is null) as sin_external_id,
  count(*) filter (where has_rating) as rating,
  count(*) filter (where has_phone) as telefono,
  count(*) filter (where has_website) as sitio,
  count(*) filter (where has_hours) as horarios,
  count(*) filter (where has_social) as redes
from sig group by rollup(source) order by source nulls last;
