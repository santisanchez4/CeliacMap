-- APLICADO en producción el 2026-12-13 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura):
-- evidencias del lugar de 2 a 4; 100% sigue en 71 y aprobados en 391. Registro de auditoría: no se vuelve a correr (su guarda de
-- entrada fallaría).
-- 2026-12-13 · Rotiseria SIN Gluten (Rocamora 257, Gualeguaychú): el local respondió por WhatsApp a la consulta del administrador, y el
-- administrador, que lo visitó, confirma por conocimiento directo que es 100% sin gluten.
-- Solo agrega 2 filas en place_evidence y 2 líneas al principio de validation_notes. No cambian safety_level (ya está en
-- gluten_free_100 desde el 2026-12-12), status, validation_confidence, verified, dirección, punto ni teléfono.
-- La respuesta va con source 'admin' (la recibió y la transcribe el administrador), como en 2026-12-12-crisalida-100.sql: las filas
-- 'user' son aportes sin verificar y la purga semanal las borra a los 2 años.
-- Registro: docs/outreach/consultas-a-locales-2026-12.md
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-13-rotiseria-confirmacion-local.sql
begin;

create temp table b on commit drop as
  select validation_notes, to_jsonb(p) as j,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien
    from public.places p where id = '95028e87-1725-417d-bd45-4ede4131f182';

do $$
begin
  if (select count(*) from public.places
       where id = '95028e87-1725-417d-bd45-4ede4131f182'
         and name = 'Rotiseria SIN Gluten'
         and address = 'Rocamora 257, E2820 Gualeguaychú, Entre Ríos, Argentina'
         and status = 'approved'
         and safety_level = 'gluten_free_100'
         and validation_notes like 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): «Espacio 100% sin gluten». Su página oficial%') <> 1 then
    raise exception 'guarda: la fila no está como se leyó';
  end if;
  if (select count(*) from public.place_evidence where place_id = '95028e87-1725-417d-bd45-4ede4131f182') <> 2 then
    raise exception 'guarda: la fila no tiene las 2 evidencias del 2026-12-12';
  end if;
end $$;

create temp table u on commit drop as
with p as (
  update public.places
     set validation_notes =
           'CONFIRMACIÓN DEL LOCAL (2026-12-13, WhatsApp): el administrador preguntó si todo lo que elaboran y venden es sin gluten y si el nombre actual es «Rotiseria SIN Gluten»; respondieron: «Estamos en ROCAMORA 257, "si, si".» La dirección Rocamora 257 queda confirmada por el local.'
           || E'\n' || 'APROBACIÓN MANUAL (2026-12-13, Santiago Sánchez): el administrador visitó el local hace un tiempo y confirma por conocimiento directo que es 100% sin gluten. El nivel no cambia: ya estaba en «Espacio 100% sin gluten» desde el 2026-12-12. El Validator había dejado: approved @ 0.85, por el nombre.'
           || E'\n' || validation_notes
   where id = '95028e87-1725-417d-bd45-4ede4131f182'
  returning id
)
select id from p;

insert into public.place_evidence (place_id, source, text, url)
select id, 'admin',
       'Respuesta del propio negocio a la consulta del administrador. Canal: WhatsApp. Fecha: 2026-12-13. Se le preguntó si todo lo que elaboran y venden es sin gluten y si el nombre actual es «Rotiseria SIN Gluten». Cita textual: «Estamos en ROCAMORA 257, "si, si".»',
       null
  from u
union all
select id, 'admin',
       'Visita personal del administrador (Santiago Sánchez), hace un tiempo, sin fecha exacta; registrada el 2026-12-13: confirma por conocimiento directo que el local es 100% sin gluten.',
       null
  from u;

do $$
begin
  if (select count(*) from u) <> 1
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 2
     or (select count(*) from public.place_evidence where place_id = '95028e87-1725-417d-bd45-4ede4131f182') <> 4
     or (select count(*) from public.places where status = 'approved') <> (select approved from b)
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') <> (select cien from b)
     or (select count(*) from public.places p, b
          where p.id = '95028e87-1725-417d-bd45-4ede4131f182'
            and to_jsonb(p) - array['validation_notes', 'updated_at'] = b.j - array['validation_notes', 'updated_at']
            and right(p.validation_notes, length(b.validation_notes)) = b.validation_notes) <> 1 then
    raise exception 'guarda: cambió algo más que validation_notes, o no se insertaron las 2 evidencias';
  end if;
end $$;

select p.name, p.status, p.safety_level, p.address, p.validation_confidence, p.verified, p.flags,
       split_part(p.validation_notes, E'\n\n', 1) as nota,
       (select json_agg(json_build_object('source', e.source, 'text', e.text) order by e.created_at) from public.place_evidence e where e.place_id = p.id) as evidencia,
       (select cien from b) || ' -> ' || (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
       (select approved from b) || ' -> ' || (select count(*) from public.places where status = 'approved') as aprobados,
       (select evidence from b) || ' -> ' || (select count(*) from public.place_evidence) as evidencias
  from public.places p join u on u.id = p.id;

commit;
