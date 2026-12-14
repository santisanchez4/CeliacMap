-- APLICADO en producción el 2026-12-14 (ensayo con ROLLBACK primero, después la versión completa con COMMIT y verificación de solo
-- lectura): 100% de 72 a 73, aprobados sigue en 391, evidencias de 157 a 158. Registro de auditoría: no se vuelve a correr (su guarda
-- de entrada fallaría).
-- 2026-12-14 · Hoy Café (La Barra, Maldonado): vuelve a «Espacio 100% sin gluten» con la respuesta propia del negocio, recibida por
-- Instagram el 2026-12-14 a la consulta del administrador: confirmó que todo es 100% sin gluten.
-- Corrige la baja del 2026-11-20, hecha por no tener evidencia explícita y no por evidencia en contra.
-- El repo es público: acá va solo el resumen. La cita textual está solo en la base (validation_notes y place_evidence); la versión que se
-- ejecuta se arma fuera del repo reemplazando {{CITA_TEXTUAL}}. Con el marcador sin reemplazar, la guarda final corta y no se aplica nada.
-- También: se quita el flag que decía que faltaba la confirmación del operador, y social_url queda en la dirección limpia del mismo perfil,
-- @hoy___________; el administrador confirmó que respondió esa cuenta y que su perfil corresponde al local de La Barra.
-- Cambian solo safety_level, flags, social_url y validation_notes, más 1 fila en place_evidence. No cambian status,
-- validation_confidence, verified, dirección ni punto.
-- Subir a 100% no necesita autorización del trigger places_protect_100. Registro: docs/outreach/consultas-a-locales-2026-12.md
begin;

create temp table b on commit drop as
  select validation_notes, flags, to_jsonb(p) as j,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien
    from public.places p where id = '23a3eb38-752d-41c9-9afb-a8c4405132fb';

do $$
begin
  if (select count(*) from public.places
       where id = '23a3eb38-752d-41c9-9afb-a8c4405132fb'
         and name = 'Hoy Café'
         and address = 'entre Ruta 10 y, Las Estrellas, 20100 La Barra, Departamento de Maldonado, Uruguay'
         and city = 'La Barra'
         and status = 'approved'
         and safety_level = 'celiac_friendly'
         and social_url = 'https://www.instagram.com/hoy___________/profilecard/?igsh=d3VjM3hjamM1Z21i'
         and flags ? '100% pendiente de confirmación del administrador'
         and flags ? 'Evidencia basada únicamente en reseñas de comunidad, sin confirmación del operador'
         and validation_notes like 'CORRECCIÓN MANUAL (2026-11-20, Santiago Sánchez): sin evidencia explícita de 100 del propio local.%') <> 1 then
    raise exception 'guarda: la fila no está como se leyó';
  end if;
  if exists (select 1 from public.place_evidence where place_id = '23a3eb38-752d-41c9-9afb-a8c4405132fb') then
    raise exception 'guarda: la fila ya tiene evidencia';
  end if;
end $$;

create temp table u on commit drop as
with p as (
  update public.places
     set safety_level = 'gluten_free_100',
         social_url = 'https://www.instagram.com/hoy___________/',
         flags = flags - '100% pendiente de confirmación del administrador'
                       - 'Evidencia basada únicamente en reseñas de comunidad, sin confirmación del operador',
         validation_notes =
           'CONFIRMACIÓN DEL LOCAL (2026-12-14, Instagram): el administrador preguntó si todo lo que elaboran y venden es sin gluten; respondieron: «{{CITA_TEXTUAL}}»'
           || E'\n' || 'APROBACIÓN MANUAL (2026-12-14, Santiago Sánchez): «Espacio 100% sin gluten» por declaración del propio negocio. Corrige la baja del 2026-11-20, que se hizo por no tener evidencia explícita. El Validator había dejado: approved @ 0.88, por reseñas de la comunidad.'
           || E'\n' || 'CORRECCIÓN MANUAL (2026-12-14, Santiago Sánchez): cuenta oficial confirmada; respondió la consulta desde @hoy___________ y su perfil corresponde al local de La Barra'
           || E'\n\n' || validation_notes
   where id = '23a3eb38-752d-41c9-9afb-a8c4405132fb'
  returning id
)
select id from p;

insert into public.place_evidence (place_id, source, text, url)
select id, 'admin',
       'Respuesta del propio negocio a la consulta del administrador. Canal: Instagram (@hoy___________, la cuenta oficial del local). Fecha: 2026-12-14. Se le preguntó si todo lo que elaboran y venden es sin gluten. Cita textual: «{{CITA_TEXTUAL}}»',
       null
  from u;

do $$
begin
  if (select count(*) from u) <> 1
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 1
     or (select count(*) from public.places where status = 'approved') <> (select approved from b)
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') - (select cien from b) <> 1
     or (select count(*) from public.places p, b
          where p.id = '23a3eb38-752d-41c9-9afb-a8c4405132fb'
            and to_jsonb(p) - array['safety_level', 'flags', 'validation_notes', 'social_url', 'updated_at']
              = b.j - array['safety_level', 'flags', 'validation_notes', 'social_url', 'updated_at']
            and p.safety_level = 'gluten_free_100'
            and p.social_url = 'https://www.instagram.com/hoy___________/'
            and p.flags = b.flags - '100% pendiente de confirmación del administrador'
                                  - 'Evidencia basada únicamente en reseñas de comunidad, sin confirmación del operador'
            and right(p.validation_notes, length(b.validation_notes)) = b.validation_notes) <> 1 then
    raise exception 'guarda: cambió algo más que lo previsto en la fila, o no se insertó la evidencia';
  end if;
  if exists (select 1 from public.places where id = '23a3eb38-752d-41c9-9afb-a8c4405132fb' and validation_notes like '%{{%')
     or exists (select 1 from public.place_evidence where place_id = '23a3eb38-752d-41c9-9afb-a8c4405132fb' and text like '%{{%') then
    raise exception 'guarda: falta reemplazar la cita textual; esta es la versión del repo';
  end if;
end $$;

select p.name, p.status, p.safety_level, p.address, p.social_url, p.validation_confidence, p.verified, p.flags,
       split_part(p.validation_notes, E'\n\n', 1) as nota,
       (select json_agg(json_build_object('source', e.source, 'text', e.text, 'url', e.url)) from public.place_evidence e where e.place_id = p.id) as evidencia,
       (select cien from b) || ' -> ' || (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien,
       (select approved from b) || ' -> ' || (select count(*) from public.places where status = 'approved') as aprobados,
       (select evidence from b) || ' -> ' || (select count(*) from public.place_evidence) as evidencias
  from public.places p join u on u.id = p.id;

commit;
