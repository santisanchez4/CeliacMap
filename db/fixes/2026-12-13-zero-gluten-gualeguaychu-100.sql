-- APLICADO en producción el 2026-12-13 (ensayo con ROLLBACK primero, después la versión completa con COMMIT y verificación de solo
-- lectura): 100% de 71 a 72, aprobados sigue en 391, evidencias de 156 a 157. Registro de auditoría: no se vuelve a correr (su guarda
-- de entrada fallaría).
-- 2026-12-13 · Zero Gluten (Lavalle 131, Gualeguaychú): vuelve a «Espacio 100% sin gluten» con la respuesta propia del negocio, recibida
-- por Instagram el 2026-12-13 a la consulta del administrador: confirmó que solo venden productos sin gluten.
-- Corrige la baja del 2026-11-06, hecha por no tener evidencia explícita y no por evidencia en contra.
-- El repo es público: acá va solo el resumen. La cita textual está solo en la base (validation_notes y place_evidence); la versión que se
-- ejecuta se arma fuera del repo reemplazando {{CITA_TEXTUAL}}. Con el marcador sin reemplazar, la guarda final corta y no se aplica nada.
-- También: Instagram oficial @zerogluten.gchu en social_url; el administrador verificó que su perfil da la misma dirección, Lavalle 131.
-- Cambian solo safety_level, flags, social_url y validation_notes, más 1 fila en place_evidence. No cambian status,
-- validation_confidence, verified, dirección ni punto.
-- Subir a 100% no necesita autorización del trigger places_protect_100. Registro: docs/outreach/consultas-a-locales-2026-12.md
begin;

create temp table b on commit drop as
  select validation_notes, flags, to_jsonb(p) as j,
         (select count(*) from public.place_evidence) as evidence,
         (select count(*) from public.places where status = 'approved') as approved,
         (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') as cien
    from public.places p where id = '930c328a-d1f6-42b1-81fa-6fdb2bc03c99';

do $$
begin
  if (select count(*) from public.places
       where id = '930c328a-d1f6-42b1-81fa-6fdb2bc03c99'
         and name = 'Zero Gluten'
         and address = 'Lavalle 131, E2820 Gualeguaychú, Entre Ríos, Argentina'
         and status = 'approved'
         and safety_level = 'options_available'
         and social_url is null
         and flags ? '100% pendiente de confirmación del administrador'
         and validation_notes like 'CORRECCIÓN MANUAL (2026-11-06): la etiqueta baja de «Espacio 100% sin gluten»%') <> 1 then
    raise exception 'guarda: la fila no está como se leyó';
  end if;
  if exists (select 1 from public.place_evidence where place_id = '930c328a-d1f6-42b1-81fa-6fdb2bc03c99') then
    raise exception 'guarda: la fila ya tiene evidencia';
  end if;
end $$;

create temp table u on commit drop as
with p as (
  update public.places
     set safety_level = 'gluten_free_100',
         social_url = 'https://www.instagram.com/zerogluten.gchu/',
         flags = flags - '100% pendiente de confirmación del administrador',
         validation_notes =
           'CONFIRMACIÓN DEL LOCAL (2026-12-13, Instagram): el administrador preguntó si todo lo que elaboran y venden es sin gluten; respondieron: «{{CITA_TEXTUAL}}»'
           || E'\n' || 'APROBACIÓN MANUAL (2026-12-13, Santiago Sánchez): «Espacio 100% sin gluten» por declaración del propio negocio. Corrige la baja del 2026-11-06, que se hizo por no tener evidencia explícita. El Validator había dejado: approved @ 0.92, por el nombre.'
           || E'\n' || 'CORRECCIÓN MANUAL (2026-12-13, Santiago Sánchez): cuenta oficial confirmada; su perfil de Instagram coincide con la dirección Lavalle 131'
           || E'\n\n' || validation_notes
   where id = '930c328a-d1f6-42b1-81fa-6fdb2bc03c99'
  returning id
)
select id from p;

insert into public.place_evidence (place_id, source, text, url)
select id, 'admin',
       'Respuesta del propio negocio a la consulta del administrador. Canal: Instagram (@zerogluten.gchu, la cuenta a la que se escribió). Fecha: 2026-12-13. Se le preguntó si todo lo que elaboran y venden es sin gluten. Cita textual: «{{CITA_TEXTUAL}}»',
       null
  from u;

do $$
begin
  if (select count(*) from u) <> 1
     or (select count(*) from public.place_evidence) - (select evidence from b) <> 1
     or (select count(*) from public.places where status = 'approved') <> (select approved from b)
     or (select count(*) from public.places where status = 'approved' and safety_level = 'gluten_free_100') - (select cien from b) <> 1
     or (select count(*) from public.places p, b
          where p.id = '930c328a-d1f6-42b1-81fa-6fdb2bc03c99'
            and to_jsonb(p) - array['safety_level', 'flags', 'validation_notes', 'social_url', 'updated_at']
              = b.j - array['safety_level', 'flags', 'validation_notes', 'social_url', 'updated_at']
            and p.safety_level = 'gluten_free_100'
            and p.social_url = 'https://www.instagram.com/zerogluten.gchu/'
            and p.flags = b.flags - '100% pendiente de confirmación del administrador'
            and right(p.validation_notes, length(b.validation_notes)) = b.validation_notes) <> 1 then
    raise exception 'guarda: cambió algo más que lo previsto en la fila, o no se insertó la evidencia';
  end if;
  if exists (select 1 from public.places where id = '930c328a-d1f6-42b1-81fa-6fdb2bc03c99' and validation_notes like '%{{%')
     or exists (select 1 from public.place_evidence where place_id = '930c328a-d1f6-42b1-81fa-6fdb2bc03c99' and text like '%{{%') then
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
