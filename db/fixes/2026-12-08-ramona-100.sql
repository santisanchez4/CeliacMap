-- APLICADO en producción el 2026-12-08 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura).
-- Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría con las filas ya cambiadas).
-- 2026-12-08 · Ramona (Montevideo): los cuatro locales pasan a «Espacio 100% sin gluten»; Carrasco entra al mapa.
-- Visita en persona del administrador (diciembre de 2026) + cita fechada de la cuenta oficial, leída a mano el 2026-12-08:
--   @ramona_uruguay (bio): «Cafetería, restaurante y panadería 🥐 Comida del bien, 100% gluten free».
--   Es la cuenta oficial: @caferamona_uy, la que tenían las filas, dice «Cambiamos de Instagram! Seguinos en @ramona_uruguay».
--   Publicación del 2026-10-04 (instagram.com/p/DeElehamtvE, autor ramona_uruguay): nombra Centro San José 894, Pocitos
--   Luis A. de Herrera 1196 y Carrasco Gabriel Otero 6458. Su linktree separa Centro en cafetería (S. José 900) y panadería
--   (S. José 894): las dos filas de San José son dos locales, no un duplicado.
-- Nada de Google: ni fichas, ni reseñas, ni horarios, ni teléfonos. Carrasco: punto de Nominatim (node/944843848, a 12 m del
-- anterior), sin teléfono ni horario. No cambian validation_confidence ni verified.
-- Ensayo: termina en ROLLBACK. La versión que se aplica cambia solo la última línea por COMMIT.
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-08-ramona-100.sql
begin;

create temp table b on commit drop as
  select id, status, validation_confidence, verified
    from public.places
   where id in ('03ea2fae-834c-48c0-9f7e-b43b089dc4b4', '0c8ed54c-b0ef-430d-aa99-1a05da52be19',
                '896d2aa6-50b3-4398-8399-6ed933344c94', 'f2d1034d-0e38-488b-abd1-2e157ee59f1e');

create temp table n on commit drop as
  select (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.place_field_sources) as field_sources;

do $$
begin
  if (select count(*) from public.places
       where (id = '03ea2fae-834c-48c0-9f7e-b43b089dc4b4' and name = 'Café Ramona - Centro' and status = 'approved'
              and safety_level = 'celiac_friendly' and updated_at = '2026-11-20 21:53:43.027539+00')
          or (id = '0c8ed54c-b0ef-430d-aa99-1a05da52be19' and name = 'La Panadería de Ramona' and status = 'approved'
              and safety_level = 'celiac_friendly' and updated_at = '2026-11-20 21:53:43.027539+00')
          or (id = '896d2aa6-50b3-4398-8399-6ed933344c94' and name = 'Café Ramona - WTC' and status = 'approved'
              and safety_level = 'celiac_friendly' and updated_at = '2026-11-20 21:53:43.027539+00')
          or (id = 'f2d1034d-0e38-488b-abd1-2e157ee59f1e' and name = 'Panadería Ramona Gluten Free'
              and status = 'needs_review' and safety_level = 'gluten_free_100' and phone is null
              and updated_at = '2026-11-05 23:39:34.768805+00')) <> 4 then
    raise exception 'guarda: las filas no están como se leyeron';
  end if;
  if (select count(*) from public.places
       where name ilike '%ramona%'
          or address ilike '%otero%6458%' or address ilike '%herrera%1196%'
          or social_url ilike '%ramona_uruguay%' or social_url ilike '%lapanaderiaderamona%') <> 4 then
    raise exception 'guarda: hay otra fila de Ramona que no se leyó';
  end if;
  if exists (select 1 from public.place_evidence where place_id in (select id from b)) then
    raise exception 'guarda: ya hay evidencia para alguna de estas filas';
  end if;
end $$;

create temp table t on commit drop as
select
  'APROBACIÓN MANUAL (2026-12-08, Santiago): «Espacio 100% sin gluten» por visita en persona del administrador (diciembre de 2026) a los locales de Ramona en Montevideo, cocina exclusiva sin gluten; su cuenta oficial de Instagram (@ramona_uruguay) dice «Comida del bien, 100% gluten free». '
    as approval,
  'CORRECCIÓN MANUAL (2026-12-08, Santiago): cuenta oficial confirmada: social_url pasa a @ramona_uruguay'
    as social,
  'Revisión manual (2026-12-08, Santiago): visita en persona del administrador (diciembre de 2026) a los locales de Ramona en Montevideo: espacios 100% sin gluten, cocina exclusiva. Visita del administrador (diciembre de 2026): alimentos y bebidas 100% sin gluten, incluidas las cervezas. Fuentes propias leídas a mano el 2026-12-08. Bio de la cuenta oficial @ramona_uruguay: «Cafetería, restaurante y panadería 🥐 Comida del bien, 100% gluten free». Publicación del 2026-10-04 (instagram.com/p/DeElehamtvE): «Existe, se llama Panadería Ramona y tiene 3 sucursales en Montevideo»: Centro San José 894, Pocitos Luis A. de Herrera 1196, Carrasco Gabriel Otero 6458. Su linktree titula la carta «Carta 100% Libre de Gluten» y separa Centro en cafetería (S. José 900) y panadería (S. José 894). La cuenta anterior @caferamona_uy dice «Cambiamos de Instagram! Seguinos en @ramona_uruguay».'
    as evidence;

create temp table u on commit drop as
with c as (
  update public.places p
     set safety_level = 'gluten_free_100',
         flags = p.flags - '100% pendiente de confirmación del administrador',
         social_url = 'https://www.instagram.com/ramona_uruguay/',
         validation_notes =
           t.approval || 'El Validator había dejado: needs_review @ ' || to_char(p.validation_confidence, 'FM0.00')
           || '; antes de este cambio: approved, «Tiene opciones sin gluten» (2026-11-20).' || E'\n'
           || t.social || ' (antes @caferamona_uy, que dice «Cambiamos de Instagram! Seguinos en @ramona_uruguay»).'
           || E'\n\n' || p.validation_notes
    from t
   where p.id in ('03ea2fae-834c-48c0-9f7e-b43b089dc4b4', '896d2aa6-50b3-4398-8399-6ed933344c94')
  returning p.id
), pan as (
  update public.places p
     set safety_level = 'gluten_free_100',
         flags = p.flags - '100% pendiente de confirmación del administrador',
         validation_notes =
           t.approval || 'El Validator había dejado: needs_review @ ' || to_char(p.validation_confidence, 'FM0.00')
           || '; antes de este cambio: approved, «Tiene opciones sin gluten» (2026-11-20).'
           || E'\n\n' || p.validation_notes
    from t
   where p.id = '0c8ed54c-b0ef-430d-aa99-1a05da52be19'
  returning p.id
), car as (
  update public.places p
     set status = 'approved',
         flags = p.flags - '100% pendiente de confirmación del administrador' - 'revisado sin evidencia',
         social_url = 'https://www.instagram.com/ramona_uruguay/',
         address = 'Dr. Gabriel Otero 6458, Montevideo, Departamento de Montevideo, Uruguay',
         lat = -34.8888155,
         lng = -56.0568279,
         city = 'Montevideo',
         region = 'Montevideo',
         country = 'Uruguay',
         location_source = 'osm',
         validation_notes =
           t.approval || 'El Validator había dejado: needs_review @ 0.72, con gluten_free_100.' || E'\n'
           || 'CORRECCIÓN MANUAL (2026-12-08, Santiago): dirección corregida: Dr. Gabriel Otero 6458 esq. Arocena (visita del administrador y cuenta oficial @ramona_uruguay); punto de OpenStreetMap (Nominatim, node/944843848), a 12 m del anterior.' || E'\n'
           || t.social || ' (antes una página de búsqueda de Instagram, no una cuenta).'
           || E'\n\n' || p.validation_notes
    from t
   where p.id = 'f2d1034d-0e38-488b-abd1-2e157ee59f1e'
  returning p.id
)
select id from c union all select id from pan union all select id from car;

insert into public.place_evidence (place_id, source, text, url)
select u.id, 'admin',
       t.evidence
         || case u.id
              when '03ea2fae-834c-48c0-9f7e-b43b089dc4b4' then ' Registro IM: «RAMONA», San José 900, libre de gluten, habilitación vencida el 18/02/2025.'
              when '896d2aa6-50b3-4398-8399-6ed933344c94' then ' Registro IM: «RAMONA», Av. Luis Alberto de Herrera 1196, libre de gluten, habilitación vencida el 06/04/2024.'
              else ''
            end,
       'https://www.instagram.com/ramona_uruguay/'
  from u, t;

insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
values ('f2d1034d-0e38-488b-abd1-2e157ee59f1e', 'ubicacion', 'osm', 'https://www.openstreetmap.org/node/944843848',
        '2026-12-08', 'Nominatim: Doctor Gabriel Otero 6454,6456,6458, Montevideo. Dirección confirmada por la visita del administrador y la cuenta oficial @ramona_uruguay.');

do $$
begin
  if (select count(*) from u) <> 4
     or (select count(*) from public.place_evidence) - (select evidence from n) <> 4
     or (select count(*) from public.place_evidence e join u on u.id = e.place_id where e.source = 'admin') <> 4
     or (select count(*) from public.place_field_sources) - (select field_sources from n) <> 1
     or (select count(*) from public.places p join b on b.id = p.id
          where p.safety_level = 'gluten_free_100'
            and p.status = 'approved'
            and p.validation_confidence is not distinct from b.validation_confidence
            and p.verified = b.verified
            and p.verified = false
            and not coalesce(p.flags ?| array['100% pendiente de confirmación del administrador', 'revisado sin evidencia'], false)
            and p.validation_notes like 'APROBACIÓN MANUAL (2026-12-08, Santiago)%') <> 4 then
    raise exception 'guarda: no quedaron exactamente las 4 filas, 4 evidencias y 1 fuente de ubicación esperadas';
  end if;
end $$;

select p.name, p.address, p.lat, p.lng, p.status, p.safety_level, p.validation_confidence, p.verified, p.flags,
       p.social_url, p.phone, p.location_source, left(p.validation_notes, 700) as notes_start,
       (select char_length(e.text) from public.place_evidence e where e.place_id = p.id and e.source = 'admin') as evidence_len
  from public.places p join u on u.id = p.id
 order by p.name;

commit;
