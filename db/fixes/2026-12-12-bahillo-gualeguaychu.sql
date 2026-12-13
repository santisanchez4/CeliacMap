-- APLICADO en producción el 2026-12-12 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura):
-- aprobados de 381 a 384, 100% sigue en 69. Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría).
-- 2026-12-12 · Heladería Bahillo (Entre Ríos): alta manual de las 3 sucursales de Gualeguaychú con punto exacto, pedida por el administrador, una fila por sucursal.
-- Nivel: options_available («Tiene opciones sin gluten»), nunca 100%: venden productos con y sin gluten.
-- Direcciones y teléfonos: su sitio oficial, https://www.bahillo.com/ («Sucursales»), leído el 2026-12-12. Cuenta oficial de
-- Instagram @helados.bahillo: la enlaza el propio sitio.
-- Fuente de marca: la carta del sitio oficial nombra la «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC». La imagen es de
-- agosto de 2019 (Last-Modified) y sigue publicada el 2026-12-12. Listado de ANMAT: en mantenimiento ese día, sin consultar.
-- Puntos: OpenStreetMap (Nominatim). Nada de Google: external_id null.
-- Afuera: Costanera 154 (sin punto exacto en OSM). Las sucursales de otras ciudades esperan una confirmación actual de la marca.
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-12-bahillo-gualeguaychu.sql
begin;

create temp table s (k text primary key, name text, address text, city text, lat float8, lng float8, phone text, osm_url text, osm_note text)
  on commit drop;
insert into s values
('gchu-25', 'Heladería Bahillo - 25 de Mayo', '25 de Mayo 801 (e Italia), Gualeguaychú', 'Gualeguaychú', -33.0095335, -58.5152725,
 '03446 430001', 'https://www.openstreetmap.org/node/3080301229', 'puerta 25 de Mayo 801'),
('gchu-junta', 'Heladería Bahillo - Primera Junta', 'Primera Junta 159, Gualeguaychú', 'Gualeguaychú', -33.0064912, -58.5216667,
 '03446 430001', 'https://www.openstreetmap.org/node/5074268979', 'comercio «Heladería Bahillo», a 8 m de la puerta 159 (way/1177112259)'),
('gchu-puerto', 'Heladería Bahillo - Puerto', 'Caseros y Nicaragua, Gualeguaychú', 'Gualeguaychú', -33.0179542, -58.5070454,
 '03446 430001', 'https://www.openstreetmap.org/way/984444841', 'cruce de Caseros y Paseo de la República de Nicaragua, nodo compartido');

-- Sucursal visitada por el administrador: Puerto (Caseros y Nicaragua). Su evidencia va solo en esa.
create temp table v on commit drop as select 'gchu-puerto'::text as k;

create temp table b on commit drop as
  select (select count(*) from public.places) as places,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.place_field_sources) as field_sources;

do $$
begin
  if exists (select 1 from public.places where name ilike '%bahillo%' or social_url ilike '%bahillo%' or website ilike '%bahillo%') then
    raise exception 'guarda: ya hay una fila de Bahillo';
  end if;
  if exists (select 1 from public.places p join s on abs(p.lat - s.lat) < 0.0002 and abs(p.lng - s.lng) < 0.0002
              where p.name ~* 'helad') then
    raise exception 'guarda: ya hay una heladería en uno de los puntos';
  end if;
  if exists (select 1 from v where k is not null and k not in (select k from s)) then
    raise exception 'guarda: la sucursal visitada no está en la lista';
  end if;
end $$;

create temp table n on commit drop as
with p as (
  insert into public.places
    (name, lat, lng, category, country, city, region, safety_level, status, address, source, external_id, location_source,
     website, social_url, phone, verified, validation_confidence, validation_notes)
  select s.name, s.lat, s.lng, 'cafe', 'Argentina', s.city, 'Entre Ríos', 'options_available', 'approved', s.address, 'manual', null, 'osm',
         'https://www.bahillo.com/', 'https://www.instagram.com/helados.bahillo/', s.phone, false, null,
         'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): alta manual como «Tiene opciones sin gluten»; nunca 100%: venden productos con y sin gluten. Fuente de marca: la carta de su sitio oficial nombra la «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC» (imagen de agosto de 2019, publicada en el sitio el 2026-12-12). Dirección y teléfono: su sitio oficial; punto: OpenStreetMap. No pasó por el Validator.'
    from s
  returning id, address
)
select p.id, s.* from p join s on s.address = p.address;

insert into public.place_evidence (place_id, source, text, url)
select id, 'web',
       'Sitio oficial de la marca (bahillo.com), carta publicada, leída el 2026-12-12; la imagen es de agosto de 2019: «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC». La misma carta ofrece tortas, tartas y alfajores sin esa indicación. Es una declaración de la marca, no de esta sucursal.',
       'https://www.bahillo.com/images/fulls/carta01.jpg'
  from n
union all
select id, 'admin',
       'Revisión manual (2026-12-12, Santiago Sánchez): sucursal cargada por el administrador como «Tiene opciones sin gluten». Carta del sitio oficial: «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC».',
       'https://www.bahillo.com/comunicacion.html'
  from n
union all
select n.id, 'admin',
       '(2026-12-12, Santiago Sánchez) Visitada por el administrador. Para celíacos tiene cucuruchos cerrados aparte y helado separado; el local también vende productos con gluten.',
       null
  from n join v on v.k = n.k;

insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
select id, 'ubicacion', 'osm', osm_url, '2026-12-12'::timestamptz, 'Nominatim: ' || osm_note || '. Dirección: sitio oficial de Bahillo.' from n
union all
select id, 'telefono', 'negocio', 'https://www.bahillo.com/', '2026-12-12'::timestamptz, 'Sitio oficial, «Sucursales».' from n;

do $$
begin
  if (select count(*) from n) <> 3
     or (select count(*) from public.places) - (select places from b) <> 3
     or (select count(*) from public.places where status = 'approved') - (select approved from b) <> 3
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') <> (select cien from b)
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 6 + (select count(k) from v)
     or (select count(*) from public.place_field_sources) - (select field_sources from b) <> 6
     or (select count(*) from public.places p join n on n.id = p.id
          where p.safety_level = 'options_available' and p.external_id is null and p.region = 'Entre Ríos'
            and p.validation_notes like 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez)%') <> 3 then
    raise exception 'guarda: no se insertó exactamente lo previsto';
  end if;
end $$;

select p.name, p.address, p.city, p.region, p.lat, p.lng, p.phone, p.category, p.safety_level, p.status, p.source, n.osm_url,
       (select string_agg(e.source, ', ' order by e.source) from public.place_evidence e where e.place_id = p.id) as evidencia,
       (select approved || ' -> ' || (select count(*) from public.places where status = 'approved') from b) as aprobados,
       (select cien || ' -> ' || (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') from b) as cien,
       (select evidence || ' -> ' || (select count(*) from public.place_evidence) from b) as evidencias
  from public.places p join n on n.id = p.id
 order by p.city, p.name;

commit;
