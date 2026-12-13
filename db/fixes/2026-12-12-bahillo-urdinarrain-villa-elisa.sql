-- APLICADO en producción el 2026-12-12 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura):
-- aprobados de 389 a 391, 100% sigue en 69. Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría).
-- 2026-12-12 · Heladería Bahillo (Entre Ríos): alta manual de Urdinarrain y Villa Elisa. Nivel: options_available, nunca 100%.
-- Base: la misma que las otras sucursales (2026-12-12-bahillo-otras-ciudades.sql): el administrador confirma que la marca maneja
-- igual todas sus sucursales para celíacos; visitó la de Puerto (Gualeguaychú), ninguna de estas dos.
-- Puntos: OpenStreetMap no tiene esas puertas. Se estimaron por la numeración más cercana de la misma calle y el administrador
-- los revisó en el mapa antes de cargarlos. Nada de Google: external_id null.
-- Direcciones: su sitio oficial, https://www.bahillo.com/ (allí «Bv. Schoeder»; en OSM, Bulevard Schroeder). El teléfono de Villa
-- Elisa no está visible en el sitio: queda vacío.
-- Siguen afuera: Costanera 154 (Gualeguaychú), La Boya y Blas Pareda 2402 (Paraná), sin un punto confirmado.
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-12-bahillo-urdinarrain-villa-elisa.sql
begin;

create temp table s (k text primary key, name text, address text, city text, lat float8, lng float8, phone text, osm_url text, osm_note text)
  on commit drop;
insert into s values
('urdinarrain', 'Heladería Bahillo', 'Av. Libertad 365, Urdinarrain', 'Urdinarrain', -32.6861528, -58.8897345,
 '03446 481319', 'https://www.openstreetmap.org/way/253109401', 'punto estimado sobre Avenida Libertad, a unos 48 m de la puerta 401 (node/5686376441)'),
('villa-elisa', 'Heladería Bahillo', 'Bv. Schroeder 138, Villa Elisa', 'Villa Elisa', -32.1691952, -58.4152073,
 null, 'https://www.openstreetmap.org/way/291847623', 'punto estimado sobre Bulevard Schroeder, a unos 39 m de la puerta 101');

create temp table b on commit drop as
  select (select count(*) from public.places) as places,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.place_field_sources) as field_sources;

do $$
begin
  if (select count(*) from public.places where name ilike '%bahillo%' or social_url ilike '%bahillo%' or website ilike '%bahillo%') <> 8
     or exists (select 1 from public.places where name ilike '%bahillo%' and city in ('Urdinarrain', 'Villa Elisa')) then
    raise exception 'guarda: se esperaban las 8 filas de Bahillo ya cargadas y ninguna en estas dos ciudades';
  end if;
  if exists (select 1 from public.places p join s on abs(p.lat - s.lat) < 0.0002 and abs(p.lng - s.lng) < 0.0002
              where p.name ~* 'helad') then
    raise exception 'guarda: ya hay una heladería en uno de los puntos';
  end if;
end $$;

create temp table n on commit drop as
with p as (
  insert into public.places
    (name, lat, lng, category, country, city, region, safety_level, status, address, source, external_id, location_source,
     website, social_url, phone, verified, validation_confidence, validation_notes)
  select s.name, s.lat, s.lng, 'cafe', 'Argentina', s.city, 'Entre Ríos', 'options_available', 'approved', s.address, 'manual', null, 'osm',
         'https://www.bahillo.com/', 'https://www.instagram.com/helados.bahillo/', s.phone, false, null,
         'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): alta manual como «Tiene opciones sin gluten»; nunca 100%: venden productos con y sin gluten. Confirmación del administrador (2026-12-12): la marca maneja igual todas sus sucursales para celíacos (cucuruchos cerrados aparte y helado separado; también venden productos con gluten). Visitada la sucursal de Puerto, Gualeguaychú. Fuente de marca: la carta de su sitio oficial nombra la «Línea Münsta: Reducido en calorías, Cero azúcar, Sin TACC» (imagen de agosto de 2019, publicada en el sitio el 2026-12-12). Dirección y teléfono (si figura): su sitio oficial; punto: OpenStreetMap, estimado por la numeración de la calle y revisado por el administrador. No pasó por el Validator.'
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
  from n;

insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
select id, 'ubicacion', 'osm', osm_url, '2026-12-12'::timestamptz, 'OpenStreetMap: ' || osm_note || '; revisado por el administrador' || '. Dirección: sitio oficial de Bahillo.' from n
union all
select id, 'telefono', 'negocio', 'https://www.bahillo.com/', '2026-12-12'::timestamptz, 'Sitio oficial, «Sucursales».' from n where phone is not null;

do $$
begin
  if (select count(*) from n) <> 2
     or (select count(*) from public.places) - (select places from b) <> 2
     or (select count(*) from public.places where status = 'approved') - (select approved from b) <> 2
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') <> (select cien from b)
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 4
     or (select count(*) from public.place_field_sources) - (select field_sources from b) <> 3
     or (select count(*) from public.places p join n on n.id = p.id
          where p.safety_level = 'options_available' and p.external_id is null and p.region = 'Entre Ríos'
            and p.validation_notes like 'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez)%') <> 2 then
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
