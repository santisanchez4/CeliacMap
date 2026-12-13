-- APLICADO en producción el 2026-12-12 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura):
-- 100% de 70 a 71, aprobados sigue en 391. Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría).
-- 2026-12-12 · Rotisería El Maestro (Rocamora 257, Gualeguaychú): pasa a «Espacio 100% sin gluten» con la descripción de su página
-- oficial de Facebook, que el administrador abrió y confirmó (misma dirección; última publicación vista: 2026-12-06).
-- También: nombre actual «Rotiseria SIN Gluten», teléfono de esa página y social_url.
-- El nivel había bajado el 2026-11-06 por no tener evidencia explícita. No cambian status, validation_confidence, verified ni el punto.
-- El teléfono se protege del Updater en config/manual_contact_fields.json: mergear eso antes de aplicar (runbook manual-contact-fields).
-- Subir a 100% no necesita autorización del trigger places_protect_100. Registro: docs/outreach/consultas-a-locales-2026-12.md
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-12-rotiseria-sin-gluten-100.sql
begin;

create temp table b on commit drop as
  select validation_notes, flags, to_jsonb(p) as j,
         (select count(*) from public.place_field_sources) as field_sources,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien
    from public.places p where id = '95028e87-1725-417d-bd45-4ede4131f182';

do $$
begin
  if (select count(*) from public.places
       where id = '95028e87-1725-417d-bd45-4ede4131f182'
         and name = 'Rotiseria EL MAESTRO SIN GLUTEN'
         and address = 'Rocamora 257, E2820 Gualeguaychú, Entre Ríos, Argentina'
         and phone is null
         and social_url is null
         and status = 'approved'
         and safety_level = 'options_available'
         and flags = '["100% pendiente de confirmación del administrador"]'::jsonb
         and validation_notes like 'CORRECCIÓN MANUAL (2026-11-06): la etiqueta baja de «Espacio 100% sin gluten»%') <> 1 then
    raise exception 'guarda: la fila no está como se leyó';
  end if;
  if exists (select 1 from public.place_evidence where place_id = '95028e87-1725-417d-bd45-4ede4131f182')
     or exists (select 1 from public.place_field_sources where place_id = '95028e87-1725-417d-bd45-4ede4131f182') then
    raise exception 'guarda: la fila ya tiene evidencia o fuentes';
  end if;
end $$;

create temp table u on commit drop as
with p as (
  update public.places
     set safety_level = 'gluten_free_100',
         name = 'Rotiseria SIN Gluten',
         phone = '+54 9 3446 53-4113',
         social_url = 'https://www.facebook.com/p/Rotiseria-SIN-Gluten-100063812932275',
         flags = flags - '100% pendiente de confirmación del administrador',
         validation_notes =
           'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): «Espacio 100% sin gluten». Su página oficial de Facebook dice «Todo sin tacc para el celíaco .Fábrica de pastas. Confitería. Panificacion. Rotiseria»; el administrador la abrió y confirmó que es del local (coincide la dirección). Corrige la baja del 2026-11-06, que se hizo por no tener evidencia explícita. El Validator había dejado: approved @ 0.85, por el nombre.'
           || E'\n' || 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): nombre corregido: «Rotiseria SIN Gluten», el de su página oficial (antes «Rotiseria EL MAESTRO SIN GLUTEN»)'
           || E'\n' || 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): cuenta oficial confirmada: social_url pasa a su página de Facebook (antes vacío); teléfono +54 9 3446 53-4113, de esa página (antes vacío)'
           || E'\n\n' || validation_notes
   where id = '95028e87-1725-417d-bd45-4ede4131f182'
  returning id
)
select id from p;

insert into public.place_evidence (place_id, source, text, url)
select id, 'social',
       'Página oficial del local en Facebook («Rotiseria SIN Gluten»), descripción, leída el 2026-12-12: «Todo sin tacc para el celíaco .Fábrica de pastas. Confitería. Panificacion. Rotiseria»',
       'https://www.facebook.com/p/Rotiseria-SIN-Gluten-100063812932275'
  from u
union all
select id, 'admin',
       'Revisión manual (2026-12-12, Santiago Sánchez): espacio 100% sin gluten. Página oficial de Facebook abierta por el administrador; coincide la dirección (Rocamora 257, Gualeguaychú) y está activa (publicación del 2026-12-06). Descripción: «Todo sin tacc para el celíaco .Fábrica de pastas. Confitería. Panificacion. Rotiseria».',
       'https://www.facebook.com/p/Rotiseria-SIN-Gluten-100063812932275'
  from u;

insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
select id, 'telefono', 'negocio', 'https://www.facebook.com/p/Rotiseria-SIN-Gluten-100063812932275', '2026-12-12'::timestamptz,
       'Página oficial de Facebook, leída por el administrador.'
  from u;

do $$
begin
  if (select count(*) from u) <> 1
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 2
     or (select count(*) from public.place_field_sources) - (select field_sources from b) <> 1
     or (select count(*) from public.places where status = 'approved') <> (select approved from b)
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') - (select cien from b) <> 1
     or (select count(*) from public.places p, b
          where p.id = '95028e87-1725-417d-bd45-4ede4131f182'
            and to_jsonb(p) - array['safety_level', 'name', 'phone', 'social_url', 'flags', 'validation_notes', 'updated_at']
              = b.j - array['safety_level', 'name', 'phone', 'social_url', 'flags', 'validation_notes', 'updated_at']
            and p.safety_level = 'gluten_free_100'
            and p.flags = '[]'::jsonb
            and right(p.validation_notes, length(b.validation_notes)) = b.validation_notes) <> 1 then
    raise exception 'guarda: cambió algo más que lo previsto en la fila, o no se insertaron las 2 evidencias y la fuente';
  end if;
end $$;

select p.name, p.status, p.safety_level, p.address, p.phone, p.social_url, p.validation_confidence, p.verified, p.flags,
       split_part(p.validation_notes, E'\n\n', 1) as nota,
       (select json_agg(json_build_object('source', e.source, 'text', e.text)) from public.place_evidence e where e.place_id = p.id) as evidencia,
       (select json_agg(json_build_object('grupo', f.field_group, 'tipo', f.source_type, 'url', f.url)) from public.place_field_sources f where f.place_id = p.id) as fuentes,
       (select cien from b) || ' -> ' || (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
       (select approved from b) || ' -> ' || (select count(*) from public.places where status = 'approved') as aprobados,
       (select evidence from b) || ' -> ' || (select count(*) from public.place_evidence) as evidencias
  from public.places p join u on u.id = p.id;

commit;
