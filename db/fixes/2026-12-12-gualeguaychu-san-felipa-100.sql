-- APLICADO en producción el 2026-12-12 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura): 100% de 64 a 65.
-- 2026-12-12 · San Felipa - Sin gluten (Gualeguaychú): vuelve a «Espacio 100% sin gluten».
-- El administrador la confirma como 100% por conocimiento directo. La confirmación ya constaba en
-- docs/plans/PLAN-auditoria-2026-09-24.md («Los Leños, Dalbertt y San Felipa son 100%»), pero no se anotó en la fila porque la
-- etiqueta ya decía 100% (la había puesto el Validator). Sin esa nota, la tanda del 2026-11-06 la bajó con otras 198.
-- No cambian status, validation_confidence ni verified. La nota anterior queda debajo, como historial.
-- La guarda compara la nota y no updated_at: un voto del ranking cambia updated_at sin tocar la decisión.
-- Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría con la fila ya cambiada).
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-12-gualeguaychu-san-felipa-100.sql
begin;

create temp table b on commit drop as
  select status, validation_confidence, verified, validation_notes,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien
    from public.places where id = '609898e0-2bc3-417f-9faf-b06a45a07894';

do $$
begin
  if (select count(*) from public.places
       where id = '609898e0-2bc3-417f-9faf-b06a45a07894'
         and name = 'San Felipa - Sin gluten'
         and external_id = 'ChIJ21ib_2ypupURnTHPrLRkkIw'
         and address = 'Italia 38, E2820 Gualeguaychú, Entre Ríos, Argentina'
         and status = 'approved'
         and safety_level = 'options_available'
         and flags = '["100% pendiente de confirmación del administrador"]'::jsonb
         and validation_notes like 'CORRECCIÓN MANUAL (2026-11-06): la etiqueta baja de «Espacio 100% sin gluten»%') <> 1 then
    raise exception 'guarda: la fila no está como se leyó';
  end if;
  if exists (select 1 from public.place_evidence where place_id = '609898e0-2bc3-417f-9faf-b06a45a07894') then
    raise exception 'guarda: la fila ya tiene evidencia';
  end if;
end $$;

create temp table u on commit drop as
with p as (
  update public.places
     set safety_level = 'gluten_free_100',
         flags = flags - '100% pendiente de confirmación del administrador',
         validation_notes =
           'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): «Espacio 100% sin gluten» confirmado por conocimiento directo del administrador. Corrige la baja del 2026-11-06, que se hizo porque su confirmación no estaba anotada en la fila. El Validator había dejado: approved @ 0.82, gluten_free_100, por el nombre.'
           || E'\n\n' || validation_notes
   where id = '609898e0-2bc3-417f-9faf-b06a45a07894'
  returning id
)
select id from p;

insert into public.place_evidence (place_id, source, text, url)
select id, 'admin',
       'Revisión manual (2026-12-12, Santiago Sánchez): el administrador confirma, por conocimiento directo, que San Felipa (Italia 38, Gualeguaychú) es un espacio 100% sin gluten. Todavía no hay guardada una cita del propio local.',
       null
  from u;

do $$
begin
  if (select count(*) from u) <> 1
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 1
     or (select count(*) from public.place_evidence e join u on u.id = e.place_id where e.source = 'admin') <> 1
     or (select count(*) from public.places where status = 'approved') <> (select approved from b)
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') - (select cien from b) <> 1
     or (select count(*) from public.places p, b
          where p.id = '609898e0-2bc3-417f-9faf-b06a45a07894'
            and p.status = b.status
            and p.validation_confidence is not distinct from b.validation_confidence
            and p.verified = b.verified
            and p.safety_level = 'gluten_free_100'
            and p.flags = '[]'::jsonb
            and p.validation_notes like 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez)%'
            and right(p.validation_notes, length(b.validation_notes)) = b.validation_notes) <> 1 then
    raise exception 'guarda: cambió algo más que el nivel, el flag y la nota de una fila, o no se insertó una evidencia';
  end if;
end $$;

select p.id, p.name, p.city, p.status, p.safety_level, p.validation_confidence, p.verified, p.flags, p.validation_notes,
       (select e.text from public.place_evidence e where e.place_id = p.id and e.source = 'admin') as admin_evidence,
       (select cien from b) as cien_antes,
       (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien_despues
  from public.places p join u on u.id = p.id;

commit;
