-- APLICADO en producción el 2026-12-08 (ensayo con ROLLBACK primero; el primer COMMIT devolvió un 502 del gateway sin aplicar
-- nada, se repitió una vez con la guarda de entrada intacta). Registro de auditoría: no se vuelve a correr.
-- 2026-12-08 · Ramona Carrasco: el nombre pasa de «Panadería Ramona Gluten Free» a «Ramona Carrasco», como la llama el
-- linktree oficial de @ramona_uruguay (linktr.ee/ramona_uruguay, leído a mano el 2026-12-08: «Ramona Carrasco · Cafetería y
-- Panadería · Dr. Gabriel Otero 6458, Montevideo»). Solo cambia el nombre y se agrega su línea CORRECCIÓN MANUAL arriba de
-- las notas; no cambian status, safety_level, validation_confidence, verified ni la evidencia.
-- Ensayo: termina en ROLLBACK. La versión que se aplica cambia solo la última línea por COMMIT.
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-08-ramona-carrasco-nombre.sql
begin;

create temp table b on commit drop as
  select status, safety_level, validation_confidence, verified, address, lat, lng, social_url,
         (select count(*) from public.place_evidence where place_id = 'f2d1034d-0e38-488b-abd1-2e157ee59f1e') as evidence
    from public.places where id = 'f2d1034d-0e38-488b-abd1-2e157ee59f1e';

do $$
begin
  if (select count(*) from public.places
       where id = 'f2d1034d-0e38-488b-abd1-2e157ee59f1e'
         and name = 'Panadería Ramona Gluten Free'
         and status = 'approved'
         and safety_level = 'gluten_free_100'
         and updated_at = '2026-12-08 17:43:11.347711+00') <> 1 then
    raise exception 'guarda: la fila no está como se leyó';
  end if;
  if exists (select 1 from public.places where name ilike 'ramona carrasco') then
    raise exception 'guarda: ya hay una fila llamada Ramona Carrasco';
  end if;
end $$;

create temp table u on commit drop as
with p as (
  update public.places
     set name = 'Ramona Carrasco',
         validation_notes =
           'CORRECCIÓN MANUAL (2026-12-08, Santiago): nombre corregido: de «Panadería Ramona Gluten Free» a «Ramona Carrasco», como la llama el linktree oficial de @ramona_uruguay (linktr.ee/ramona_uruguay, leído el 2026-12-08).'
           || E'\n' || validation_notes
   where id = 'f2d1034d-0e38-488b-abd1-2e157ee59f1e'
  returning id
)
select id from p;

do $$
begin
  if (select count(*) from u) <> 1
     or (select count(*) from public.places p, b
          where p.id = 'f2d1034d-0e38-488b-abd1-2e157ee59f1e'
            and p.name = 'Ramona Carrasco'
            and p.status = b.status
            and p.safety_level = b.safety_level
            and p.validation_confidence is not distinct from b.validation_confidence
            and p.verified = b.verified
            and p.address = b.address and p.lat = b.lat and p.lng = b.lng
            and p.social_url is not distinct from b.social_url
            and (select count(*) from public.place_evidence e where e.place_id = p.id) = b.evidence) <> 1 then
    raise exception 'guarda: no cambió solo el nombre de esa fila';
  end if;
end $$;

select p.name, p.status, p.safety_level, p.validation_confidence, p.verified, p.address,
       left(p.validation_notes, 420) as notes_start
  from public.places p join u on u.id = p.id;

commit;
