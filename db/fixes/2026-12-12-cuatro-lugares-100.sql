-- APLICADO en producción el 2026-12-12 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura):
-- aprobados de 379 a 381, 100% de 65 a 69. Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría).
-- 2026-12-12 · Cuatro lugares pasan a «Espacio 100% sin gluten» por decisión del administrador, con cita de su cuenta oficial:
--   Chivas Resto Ciclyng (Minas), Oliva y Romero (Salto), La Casita by Cari (Punta del Este), Dulces Tentaciones (Gualeguaychú).
-- El administrador abrió las cuatro cuentas de Instagram el 2026-12-12 y confirmó que son del local y que las frases siguen ahí.
-- Oliva y Romero y La Casita by Cari estaban en needs_review: también se publican.
-- place_evidence.source solo admite social / web / user / admin: la cita de la cuenta oficial va como 'social' (con su enlace) y
-- la revisión del administrador como 'admin'.
-- Dulces Tentaciones: la fila no tenía calle. Dirección confirmada por el administrador; punto = cruce de las dos calles en
-- OpenStreetMap (nodo compartido por way/89655324 España y way/126487276 Regimiento 3 de Caballería), a 10 m del anterior.
-- La Casita by Cari: la dirección estaba cortada («Av. Pedragosa sierra y»). La esquina sale de la bio de su cuenta oficial; punto =
-- cruce en OpenStreetMap (nodo compartido por way/101195613 Av. Orlando Pedragosa Sierra y way/101195597 San Ciro), a 6 m del anterior.
-- Nada de Google. No cambian validation_confidence, verified, teléfono ni horarios. La nota anterior queda debajo, como historial.
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-12-cuatro-lugares-100.sql
begin;

create temp table d (
  id uuid primary key, name text, city text, status text, safety_level text, old_social text, new_social text,
  note_start text, approval text, data_note text, admin_text text
) on commit drop;

insert into d values
('337adfb3-c2aa-4ad5-bb29-23a6ed52d7b8', 'Chivas Resto Ciclyng', 'Minas', 'approved', 'celiac_friendly',
 'https://www.instagram.com/chivas.resto', 'https://www.instagram.com/chivasresto.cycling/',
 'CORRECCIÓN MANUAL (2026-11-20, Santiago Sánchez): sin evidencia explícita de 100%',
 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): «Espacio 100% sin gluten». Su cuenta oficial de Instagram (@chivasresto.cycling) dice «Restaurante Gourmet 100% Libre de gluten!!»; el administrador la abrió y confirmó que es del local (coinciden dirección y teléfono). El Validator había dejado: approved @ 0.91; antes de este cambio: approved, «Tiene opciones sin gluten» (2026-11-20).',
 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): cuenta oficial confirmada: social_url pasa a @chivasresto.cycling (antes @chivas.resto)',
 'Revisión manual (2026-12-12, Santiago Sánchez): espacio 100% sin gluten. Cuenta oficial @chivasresto.cycling abierta por el administrador; coinciden dirección y teléfono. Bio: «Restaurante Gourmet 100% Libre de gluten!!».'),
('c14c866a-f12a-4768-b7b2-fbcd87c38369', 'Oliva y Romero', 'Salto', 'needs_review', 'options_available',
 null, 'https://www.instagram.com/olivayromero/',
 'RE-VALIDACIÓN RETROACTIVA (2026-11-20)%',
 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): se publica como «Espacio 100% sin gluten». Su cuenta oficial de Instagram (@olivayromero) se llama «O&R Almacén - Sin Gluten» y dice «Cocina libre de gluten»; el administrador la abrió y confirmó que es del local (coinciden dirección y teléfono). El Validator había dejado: needs_review @ 0.50.',
 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): cuenta oficial confirmada: social_url pasa a @olivayromero (antes vacío)',
 'Revisión manual (2026-12-12, Santiago Sánchez): espacio 100% sin gluten. Cuenta oficial @olivayromero abierta por el administrador; coinciden dirección y teléfono. Nombre del perfil: «O&R Almacén - Sin Gluten». Bio: «Cocina libre de gluten».'),
('ccc37788-fcd6-4c9f-9c7d-cc19f8b3b809', 'La Casita by Cari', 'Punta del Este', 'needs_review', 'options_available',
 null, 'https://www.instagram.com/lacasitabycari/',
 'RE-VALIDACIÓN RETROACTIVA (2026-11-20)%',
 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): se publica como «Espacio 100% sin gluten». Su cuenta oficial de Instagram (@lacasitabycari) dice «Todo es sin gluten, artesanal y hecho con amor» y «Todo lo que ves es 100% sin gluten, sin mezclas, sin improvisar»; el administrador la abrió y confirmó que es del local (coinciden dirección y WhatsApp). El Validator había dejado: needs_review @ 0.45.',
 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): cuenta oficial confirmada: social_url pasa a @lacasitabycari (antes vacío)' || E'\n'
 || 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): dirección corregida: Av. Pedragosa Sierra y San Ciro, según la bio de su cuenta oficial (antes «Av. Pedragosa sierra y»); punto de OpenStreetMap (cruce de las dos calles), a 6 m del anterior',
 'Revisión manual (2026-12-12, Santiago Sánchez): espacio 100% sin gluten. Cuenta oficial @lacasitabycari abierta por el administrador; coinciden dirección y WhatsApp. Citas: «Todo es sin gluten, artesanal y hecho con amor» (instagram.com/p/DTxo1WninRV) y «Todo lo que ves es 100% sin gluten, sin mezclas, sin improvisar» (instagram.com/reel/DUD8G0qCmEE). Dirección según su bio: Av. Pedragosa Sierra y San Ciro, Punta del Este.'),
('5553bbc1-9596-412a-9176-3beff6fb5416', 'Dulces Tentaciones (Sin TACC)', 'Gualeguaychú', 'approved', 'options_available',
 null, 'https://www.instagram.com/dulcestentacionesgualeguaychu/',
 'CORRECCIÓN MANUAL (2026-11-06)%',
 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): «Espacio 100% sin gluten» confirmado por el administrador; su cuenta oficial de Instagram (@dulcestentacionesgualeguaychu) dice «¡Tu pastelería amiga, libre de gluten!». El Validator había dejado: approved @ 0.82, por el nombre; antes de este cambio: approved, «Tiene opciones sin gluten» (2026-11-06).',
 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): cuenta oficial confirmada: social_url pasa a @dulcestentacionesgualeguaychu (antes vacío)' || E'\n'
 || 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): dirección corregida: España y 3 de Caballería (antes solo la ciudad); punto de OpenStreetMap (cruce de las dos calles), a 10 m del anterior',
 'Revisión manual (2026-12-12, Santiago Sánchez): el administrador confirma que es un espacio 100% sin gluten. Cuenta oficial @dulcestentacionesgualeguaychu abierta por el administrador. Bio: «¡Tu pastelería amiga, libre de gluten!». Dirección confirmada: España y 3 de Caballería, Gualeguaychú.');

create temp table q (place_id uuid, text text, url text) on commit drop;
insert into q values
('337adfb3-c2aa-4ad5-bb29-23a6ed52d7b8',
 'Cuenta oficial del local en Instagram (@chivasresto.cycling), bio, leída el 2026-12-12: «Restaurante Gourmet 100% Libre de gluten!!»',
 'https://www.instagram.com/chivasresto.cycling/'),
('c14c866a-f12a-4768-b7b2-fbcd87c38369',
 'Cuenta oficial del local en Instagram (@olivayromero), nombre del perfil y bio, leídos el 2026-12-12: «O&R Almacén - Sin Gluten» / «Cocina libre de gluten»',
 'https://www.instagram.com/olivayromero/'),
('ccc37788-fcd6-4c9f-9c7d-cc19f8b3b809',
 'Cuenta oficial del local en Instagram (@lacasitabycari), publicación leída el 2026-12-12: «Todo es sin gluten, artesanal y hecho con amor»',
 'https://www.instagram.com/p/DTxo1WninRV'),
('ccc37788-fcd6-4c9f-9c7d-cc19f8b3b809',
 'Cuenta oficial del local en Instagram (@lacasitabycari), reel leído el 2026-12-12: «Todo lo que ves es 100% sin gluten, sin mezclas, sin improvisar»',
 'https://www.instagram.com/reel/DUD8G0qCmEE'),
('5553bbc1-9596-412a-9176-3beff6fb5416',
 'Cuenta oficial del local en Instagram (@dulcestentacionesgualeguaychu), bio, leída el 2026-12-12: «¡Tu pastelería amiga, libre de gluten!»',
 'https://www.instagram.com/dulcestentacionesgualeguaychu/');

create temp table b on commit drop as
  select p.id, to_jsonb(p) as j from public.places p join d on d.id = p.id;

create temp table n on commit drop as
  select (select count(*) from public.places) as places,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.place_field_sources) as field_sources;

do $$
begin
  if (select count(*) from public.places p join d on d.id = p.id
       where p.name = d.name and p.city = d.city and p.status = d.status and p.safety_level = d.safety_level
         and p.social_url is not distinct from d.old_social
         and p.flags ? '100% pendiente de confirmación del administrador'
         and p.validation_notes like d.note_start || '%') <> 4 then
    raise exception 'guarda: las filas no están como se leyeron';
  end if;
  if (select address from public.places where id = '5553bbc1-9596-412a-9176-3beff6fb5416')
       <> 'E3269 Gualeguaychú, Entre Ríos Province, Argentina' then
    raise exception 'guarda: la dirección de Dulces Tentaciones no es la que se leyó';
  end if;
  if (select address from public.places where id = 'ccc37788-fcd6-4c9f-9c7d-cc19f8b3b809')
       <> 'Av. Pedragosa sierra y, 20100 Punta del Este, Departamento de Maldonado, Uruguay' then
    raise exception 'guarda: la dirección de La Casita by Cari no es la que se leyó';
  end if;
  if exists (select 1 from public.place_evidence where place_id in (select id from d))
     or exists (select 1 from public.place_field_sources where place_id in (select id from d)) then
    raise exception 'guarda: ya hay evidencia o fuente de ubicación para alguna de estas filas';
  end if;
end $$;

update public.places p
   set safety_level = 'gluten_free_100',
       status = 'approved',
       flags = p.flags - '100% pendiente de confirmación del administrador',
       social_url = d.new_social,
       validation_notes = d.approval || E'\n' || d.data_note || E'\n\n' || p.validation_notes
  from d
 where p.id = d.id;

update public.places
   set address = 'España y 3 de Caballería, Gualeguaychú',
       lat = -33.0139787,
       lng = -58.5175583,
       location_source = 'osm'
 where id = '5553bbc1-9596-412a-9176-3beff6fb5416';

update public.places
   set address = 'Av. Pedragosa Sierra y San Ciro, Punta del Este',
       lat = -34.9407213,
       lng = -54.9299346,
       location_source = 'osm'
 where id = 'ccc37788-fcd6-4c9f-9c7d-cc19f8b3b809';

insert into public.place_evidence (place_id, source, text, url)
select place_id, 'social', text, url from q
union all
select id, 'admin', admin_text, new_social from d;

insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
values ('5553bbc1-9596-412a-9176-3beff6fb5416', 'ubicacion', 'osm', 'https://www.openstreetmap.org/way/126487276',
        '2026-12-12', 'Nominatim: cruce de España (way/89655324) y Regimiento 3 de Caballería (way/126487276), nodo compartido. Dirección confirmada por el administrador.'),
       ('ccc37788-fcd6-4c9f-9c7d-cc19f8b3b809', 'ubicacion', 'osm', 'https://www.openstreetmap.org/way/101195613',
        '2026-12-12', 'Nominatim: cruce de Avenida Orlando Pedragosa Sierra (way/101195613) y San Ciro (way/101195597), nodo compartido. Dirección: bio de su cuenta oficial @lacasitabycari.');

do $$
begin
  if (select count(*) from public.places) <> (select places from n)
     or (select count(*) from public.places where status = 'approved') - (select approved from n) <> 2
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') - (select cien from n) <> 4
     or (select count(*) from public.place_evidence) - (select evidence from n) <> 9
     or (select count(*) from public.place_evidence e join d on d.id = e.place_id where e.source = 'social') <> 5
     or (select count(*) from public.place_evidence e join d on d.id = e.place_id where e.source = 'admin') <> 4
     or (select count(*) from public.place_field_sources) - (select field_sources from n) <> 2 then
    raise exception 'guarda: los totales no son los esperados';
  end if;
  if (select count(*) from public.places p join b on b.id = p.id join d on d.id = p.id
       where p.status = 'approved' and p.safety_level = 'gluten_free_100' and p.social_url = d.new_social
         and not p.flags ? '100% pendiente de confirmación del administrador'
         and p.validation_notes like 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez)%'
         and right(p.validation_notes, length(b.j ->> 'validation_notes')) = b.j ->> 'validation_notes'
         and to_jsonb(p) - array['status', 'safety_level', 'flags', 'social_url', 'validation_notes', 'updated_at',
                                 'address', 'lat', 'lng', 'location_source']
           = b.j - array['status', 'safety_level', 'flags', 'social_url', 'validation_notes', 'updated_at',
                         'address', 'lat', 'lng', 'location_source']
         and ((p.id in ('5553bbc1-9596-412a-9176-3beff6fb5416', 'ccc37788-fcd6-4c9f-9c7d-cc19f8b3b809') and p.location_source = 'osm')
              or (p.address = b.j ->> 'address' and to_jsonb(p.lat) = b.j -> 'lat' and to_jsonb(p.lng) = b.j -> 'lng'
                  and p.location_source is null))) <> 4 then
    raise exception 'guarda: cambió algo más que lo previsto en alguna fila';
  end if;
end $$;

select p.name,
       jsonb_build_object('status', b.j -> 'status', 'safety_level', b.j -> 'safety_level', 'social_url', b.j -> 'social_url',
                          'address', b.j -> 'address', 'lat', b.j -> 'lat', 'lng', b.j -> 'lng', 'flags', b.j -> 'flags') as antes,
       jsonb_build_object('status', p.status, 'safety_level', p.safety_level, 'social_url', p.social_url,
                          'address', p.address, 'lat', p.lat, 'lng', p.lng, 'flags', p.flags,
                          'confianza', p.validation_confidence, 'verified', p.verified) as despues,
       split_part(p.validation_notes, E'\n\n', 1) as nota_nueva,
       (select jsonb_agg(jsonb_build_object('source', e.source, 'text', e.text, 'url', e.url) order by e.source, e.url)
          from public.place_evidence e where e.place_id = p.id) as evidencia,
       (select approved || ' -> ' || (select count(*) from public.places where status = 'approved') from n) as aprobados,
       (select cien || ' -> ' || (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') from n) as cien,
       (select evidence || ' -> ' || (select count(*) from public.place_evidence) from n) as evidencias,
       (select field_sources || ' -> ' || (select count(*) from public.place_field_sources) from n) as fuentes
  from public.places p join b on b.id = p.id
 order by p.name;

commit;
