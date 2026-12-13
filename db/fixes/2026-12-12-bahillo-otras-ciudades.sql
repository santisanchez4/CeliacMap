-- APLICADO en producción el 2026-12-12 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura):
-- aprobados de 384 a 389, 100% sigue en 69. Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría).
-- Base: el administrador confirma que la marca maneja igual todas sus sucursales para celíacos; visitó la de Puerto (Gualeguaychú),
-- ninguna de estas cinco.
-- 2026-12-12 · Heladería Bahillo (Entre Ríos): alta manual de 5 sucursales fuera de Gualeguaychú (las 3 de Gualeguaychú ya están: 2026-12-12-bahillo-gualeguaychu.sql), una fila por sucursal.
-- Nivel: options_available («Tiene opciones sin gluten»), nunca 100%: venden productos con y sin gluten.
-- Direcciones y teléfonos: su sitio oficial, https://www.bahillo.com/ («Sucursales»), leído el 2026-12-12. Cuenta oficial de
-- Instagram @helados.bahillo: la enlaza el propio sitio.
-- Fuente de marca: la carta del sitio oficial nombra la «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC». La imagen es de
-- agosto de 2019 (Last-Modified) y sigue publicada el 2026-12-12. Listado de ANMAT: en mantenimiento ese día, sin consultar.
-- Puntos: OpenStreetMap (Nominatim). Nada de Google: external_id null.
-- Afuera por no tener punto exacto en OSM: Costanera 154 (Gualeguaychú), La Boya y Blas Pareda 2402 (Paraná), Av. Libertad 365
-- (Urdinarrain), Bv. Schoeder 138 (Villa Elisa). Afuera por no tener dirección visible en el sitio: Gualeguay, Victoria, Pueblo Belgrano.
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-12-bahillo-otras-ciudades.sql
begin;

create temp table s (k text primary key, name text, address text, city text, lat float8, lng float8, phone text, osm_url text, osm_note text)
  on commit drop;
insert into s values
('parana-sm', 'Heladería Bahillo - San Martín', 'San Martín 1100 (y Perú), Paraná', 'Paraná', -31.7343963, -60.531179,
 '0343 4315000', 'https://www.openstreetmap.org/way/317682920', 'cruce de San Martín y Perú (way/1222370644), nodo compartido'),
('parana-carbo', 'Heladería Bahillo - Carbó', 'Carbó y Cura Álvarez, Paraná', 'Paraná', -31.7420711, -60.5219986,
 '0343 4315000', 'https://www.openstreetmap.org/way/32882173', 'cruce de Enrique Carbó y Cura Álvarez (way/30121675), nodo compartido'),
('cdelu', 'Heladería Bahillo', 'Galarza 776, Concepción del Uruguay', 'Concepción del Uruguay', -32.4840652, -58.2334588,
 '03442 433088', 'https://www.openstreetmap.org/node/5623048624', 'comercio «Bahillo», Galarza 776'),
('concordia', 'Heladería Bahillo', 'Urquiza 724, Concordia', 'Concordia', -31.3955542, -58.0174613,
 '0345 4225106', 'https://www.openstreetmap.org/node/10568930951', 'comercio «Bahillo», a 5 m de la puerta 724 (way/1036644680)'),
('federacion', 'Heladería Bahillo', 'Av. San Martín 176, Federación', 'Federación', -30.9881217, -57.9189673,
 '0345 6481494', 'https://www.openstreetmap.org/node/7126984933', 'comercio «Bahillo» sobre Avenida San Martín; OSM no trae el número de puerta');

-- El administrador no visitó ninguna de estas cinco.
create temp table v on commit drop as select null::text as k;

create temp table b on commit drop as
  select (select count(*) from public.places) as places,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.place_field_sources) as field_sources;

do $$
begin
  if (select count(*) from public.places where name ilike '%bahillo%' or social_url ilike '%bahillo%' or website ilike '%bahillo%') <> 3
     or exists (select 1 from public.places where name ilike '%bahillo%' and city <> 'Gualeguaychú') then
    raise exception 'guarda: se esperaban solo las 3 filas de Bahillo en Gualeguaychú';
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
         'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): alta manual como «Tiene opciones sin gluten»; nunca 100%: venden productos con y sin gluten. Confirmación del administrador (2026-12-12): la marca maneja igual todas sus sucursales para celíacos (cucuruchos cerrados aparte y helado separado; también venden productos con gluten). Visitada la sucursal de Puerto, Gualeguaychú. Fuente de marca: la carta de su sitio oficial nombra la «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC» (imagen de agosto de 2019, publicada en el sitio el 2026-12-12). Dirección y teléfono: su sitio oficial; punto: OpenStreetMap. No pasó por el Validator.'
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
       'Revisión manual (2026-12-12, Santiago Sánchez): sucursal cargada por el administrador como «Tiene opciones sin gluten». Confirmación del administrador (2026-12-12): la marca maneja igual todas sus sucursales para celíacos (cucuruchos cerrados aparte y helado separado; también venden productos con gluten). Visitada la sucursal de Puerto, Gualeguaychú. Carta del sitio oficial: «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC».',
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
  if (select count(*) from n) <> 5
     or (select count(*) from public.places) - (select places from b) <> 5
     or (select count(*) from public.places where status = 'approved') - (select approved from b) <> 5
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') <> (select cien from b)
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 10 + (select count(k) from v)
     or (select count(*) from public.place_field_sources) - (select field_sources from b) <> 10
     or (select count(*) from public.places p join n on n.id = p.id
          where p.safety_level = 'options_available' and p.external_id is null and p.region = 'Entre Ríos'
            and p.validation_notes like 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez)%') <> 5 then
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
