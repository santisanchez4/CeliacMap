-- APLICADO en producción el 2026-12-12 (ensayo con ROLLBACK primero, después esta versión con COMMIT y verificación de solo lectura):
-- 100% de 69 a 70, aprobados sigue en 391. Registro de auditoría: no se vuelve a correr (su guarda de entrada fallaría).
-- 2026-12-12 · Crisálida Alimentos sin gluten (La Pedrera, Rocha): vuelve a «Espacio 100% sin gluten» con la respuesta propia del
-- negocio, recibida por WhatsApp (099 985 229, el teléfono de su ficha) el 2026-12-12 a la consulta del administrador.
-- Corrige la baja del 2026-11-20 (2026-11-20-cien-automaticos-a-opciones.sql), hecha por no tener una cita propia.
-- También: Instagram oficial @somos.crisalida.uy (social_url y cita de su bio) y dirección de esa cuenta, Av. Rocha 3780; el
-- administrador confirmó la cuenta y la calle. Punto: el administrador ubicó el local sobre Avenida Rocha, frente a donde termina la
-- Calle 9; es el nodo compartido de esas dos calles en OpenStreetMap, a 144 m del anterior (sin números de puerta en La Pedrera).
-- La captura la guarda el administrador; no se sube al repo. No cambian status, validation_confidence ni verified.
-- Subir a 100% no necesita autorización del trigger places_protect_100. Registro: docs/outreach/consultas-a-locales-2026-12.md
--   node_modules/.bin/supabase db query --linked --file db/fixes/2026-12-12-crisalida-100.sql
begin;

create temp table b on commit drop as
  select validation_notes, flags, to_jsonb(p) as j,
         (select count(*) from public.place_field_sources) as field_sources,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien
    from public.places p where id = '977642b3-e7fc-4f02-910a-b7369e764a5b';

do $$
begin
  if (select count(*) from public.places
       where id = '977642b3-e7fc-4f02-910a-b7369e764a5b'
         and name = 'Crisálida Alimentos sin gluten Veganos & Vegetariano'
         and phone = '099 985 229'
         and address = 'De Ose, 27400 La Pedrera, Departamento de Rocha, Uruguay'
         and social_url is null
         and lat = -34.5905765 and lng = -54.1275223 and location_source is null
         and status = 'approved'
         and safety_level = 'celiac_friendly'
         and flags ? '100% pendiente de confirmación del administrador'
         and validation_notes like 'CORRECCIÓN MANUAL (2026-11-20, Santiago Sánchez): sin evidencia explícita de 100%') <> 1 then
    raise exception 'guarda: la fila no está como se leyó';
  end if;
  if exists (select 1 from public.place_evidence where place_id = '977642b3-e7fc-4f02-910a-b7369e764a5b')
     or exists (select 1 from public.place_field_sources where place_id = '977642b3-e7fc-4f02-910a-b7369e764a5b') then
    raise exception 'guarda: la fila ya tiene evidencia o fuentes';
  end if;
end $$;

create temp table u on commit drop as
with p as (
  update public.places
     set safety_level = 'gluten_free_100',
         social_url = 'https://www.instagram.com/somos.crisalida.uy/',
         address = 'Av. Rocha 3780, La Pedrera, Rocha',
         lat = -34.5911192,
         lng = -54.1289526,
         location_source = 'osm',
         flags = flags - '100% pendiente de confirmación del administrador',
         validation_notes =
           'APROBACIÓN MANUAL (2026-12-12, Santiago Sánchez): «Espacio 100% sin gluten» por declaración del propio negocio, que respondió por WhatsApp el 2026-12-12 a la consulta del administrador: «Si, somos un espacio libre de gluten.» Corrige la baja del 2026-11-20, que se hizo por no tener una cita propia. El Validator había dejado: approved @ 0.86.'
           || E'\n' || 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): cuenta oficial confirmada: social_url pasa a @somos.crisalida.uy (antes vacío)'
           || E'\n' || 'CORRECCIÓN MANUAL (2026-12-12, Santiago Sánchez): dirección corregida: Av. Rocha 3780, La Pedrera, según su cuenta oficial (antes «De Ose»); punto de OpenStreetMap (cruce con la Calle 9, indicado por el administrador), a 144 m del anterior'
           || E'\n\n' || validation_notes
   where id = '977642b3-e7fc-4f02-910a-b7369e764a5b'
  returning id
)
select id from p;

insert into public.place_evidence (place_id, source, text, url)
select id, 'admin',
       'Revisión manual (2026-12-12, Santiago Sánchez): respuesta del propio negocio a la consulta del administrador. Canal: WhatsApp (099 985 229, el teléfono de su ficha). Fecha: 2026-12-12. Cita textual: «Si, somos un espacio libre de gluten.» Captura de la conversación en poder del administrador.',
       null
  from u
union all
select id, 'social',
       'Cuenta oficial del local en Instagram (@somos.crisalida.uy), bio, leída el 2026-12-12: «Tienda de alimentos naturales» / «Cocina Saludable, Artesanal y Sin TACC»',
       'https://www.instagram.com/somos.crisalida.uy/'
  from u;

insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
select id, 'ubicacion', 'osm', 'https://www.openstreetmap.org/way/113578431', '2026-12-12'::timestamptz,
       'Nominatim: cruce de Avenida Rocha (way/113578431) y Calle 9 (way/113578423), nodo compartido; el administrador ubicó el local frente a ese cruce. Dirección: cuenta oficial @somos.crisalida.uy, «Calle Rocha 3780, La Pedrera, Rocha».'
  from u;

do $$
begin
  if (select count(*) from u) <> 1
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 2
     or (select count(*) from public.place_field_sources) - (select field_sources from b) <> 1
     or (select count(*) from public.places where status = 'approved') <> (select approved from b)
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') - (select cien from b) <> 1
     or (select count(*) from public.places p, b
          where p.id = '977642b3-e7fc-4f02-910a-b7369e764a5b'
            and to_jsonb(p) - array['safety_level', 'flags', 'validation_notes', 'social_url', 'address', 'lat', 'lng', 'location_source', 'updated_at']
              = b.j - array['safety_level', 'flags', 'validation_notes', 'social_url', 'address', 'lat', 'lng', 'location_source', 'updated_at']
            and p.safety_level = 'gluten_free_100'
            and p.flags = b.flags - '100% pendiente de confirmación del administrador'
            and right(p.validation_notes, length(b.validation_notes)) = b.validation_notes) <> 1 then
    raise exception 'guarda: cambió algo más que lo previsto en la fila, o no se insertaron las 2 evidencias y la fuente';
  end if;
end $$;

select p.name, p.status, p.safety_level, p.validation_confidence, p.verified, p.flags, split_part(p.validation_notes, E'\n\n', 1) as nota, p.address, p.social_url, p.lat, p.lng, p.location_source,
       (select json_agg(json_build_object('source', e.source, 'text', e.text, 'url', e.url)) from public.place_evidence e where e.place_id = p.id) as evidencia,
       (select json_agg(json_build_object('grupo', f.field_group, 'tipo', f.source_type, 'url', f.url, 'nota', f.note)) from public.place_field_sources f where f.place_id = p.id) as fuentes,
       (select cien from b) || ' -> ' || (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
       (select approved from b) || ' -> ' || (select count(*) from public.places where status = 'approved') as aprobados,
       (select evidence from b) || ' -> ' || (select count(*) from public.place_evidence) as evidencias
  from public.places p join u on u.id = p.id;

commit;
