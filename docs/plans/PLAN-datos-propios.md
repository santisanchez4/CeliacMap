# Plan — Datos propios: Google solo como pista (ADR-012)

**Fecha:** 2026-11-29. **Estado:** plan aprobado por el responsable el 2026-11-29; ADR-012 sigue **Propuesto**. Sin código ni
cambios en la base todavía: cada tarea de abajo es su propia rama y su propio PR.
**Decisión:** [ADR-012](../architecture/ADR-012-datos-propios-sin-google.md). Requisito de
[ADR-013](../architecture/ADR-013-app-tiendas-mapa-google.md): la app de Uruguay se publica al terminar este plan para
los lugares de Uruguay (D1, 2026-12-03; §12).
**Antecedente:** [auditoría de datos Google](../legal/auditoria-datos-google.md).

## 1. Contradicciones encontradas y cómo se resolvieron

Se leyeron los ADRs contra las reglas vigentes de `CLAUDE.md` y el código. Las reglas vigentes rigen hasta el PR que cambia cada
comportamiento; aprobar ese PR es la decisión.

| # | ADR-012 dice | Realidad / regla vigente | Decisión (2026-11-29) |
|---|---|---|---|
| C1 | Solo se persiste `external_id` | `places.name/lat/lng` son NOT NULL: un candidato de Search no puede existir sin datos de Google | **Tabla de pistas** `discovery_leads` (server-only). La fila en `places` se crea solo con nombre, dirección y coordenada de fuente propia |
| C2 | Un cierre va a `agent_log` + digest para revisión | El Updater descarta solo un `CLOSED_PERMANENTLY` | **Sigue descartando**: usa el estado en memoria, con nota + digest |
| C3 | Las reseñas no se guardan; el Validator las recibe en memoria | El Validator lee la tabla `reviews`, que llena Search | **En memoria**: Details con reseñas dentro del Validator, con tope. Mismo bloque para el modelo, sin cambio del RUBRIC ni A/B |
| C4 | El Updater deja de escribir campos de Google | Regla «Updater y contacto manual» (registro `config/manual_contact_fields.json`) | La regla rige hasta T8; ese PR la reescribe y retira el registro |
| C5 | — | Reglas «Google reviews at 30 (Search re-fetches monthly)» y «Places API **and** Geocoding API must be enabled» | Se reescriben en el PR que cambia cada comportamiento (T6/T7 y T12) |
| C6 | `ubicacion_geocode` (RUBRIC) = no hay ficha de Google | `geocode_method` hoy mezcla existencia y coordenada | `geocode_method` pasa a significar solo **evidencia de existencia** (`find_place` / `address_only`); la fuente de la coordenada va en `location_source`. El RUBRIC no cambia (el test de hash lo fija) |
| C7 | La región sale de la dirección confirmada | «`region_from_address` is the only parser» | El geocodificador arma la dirección canónica «Calle N, Ciudad, Departamento/Provincia, País» desde los componentes de OSM; el parser único no cambia |
| C8 | Fase 4: borrar los valores de Google salvo `external_id` | Unas 970 filas no aprobadas con nombre y coordenadas de Google; NOT NULL; regla «discarded, nunca `DELETE`» | Quitar el NOT NULL con un CHECK por `status` y poner en NULL el contenido de Google de las filas no aprobadas, sin `DELETE` |
| C9 | Lista de código: Search, Social, Updater, Validator | `resolve_location` / `extract_rich_fields` también se usan en Suggestion, Web, `import_imm_source.py` y `review_queue.py`. `insert_place_candidate` está en `agents/clients/supabase_client.py` y `resolve_location` en `agents/clients/google_places.py` | El plan los incluye |

## 2. Reglas que gobiernan todo el plan

- Rama + PR + CI por tarea, nunca en `main`.
- Staging (`egqclfomloqmddvlpepx`) primero, solo con `scripts/staging_db.py` / `seed_staging.py` y `--project-ref`.
- SQL o comando literal y «dale» antes de escribir en producción o en un servicio externo; después, verificación de solo
  lectura.
- Ninguna llamada paga (Google, Anthropic, Tavily) sin estimación y OK. Los scripts llevan `--dry-run` y `--max-calls`.
- Nunca un `DELETE` de lugares.
- `status`, `safety_level`, `validation_*` y `verified` no se tocan en ninguna tarea.
- Texto público sin «seguro», «verificado», «validado» ni «sin TACC».

## 3. Fase 1 — Medición (solo lectura, 0 llamadas pagas)

### 3.1 SQL contra la base (solo SELECT)

Archivo `db/checks/2026-11-own-data-phase1.sql` (se crea en T1). Comando literal, que no se corre sin «dale»:

```
node_modules/.bin/supabase db query --linked -f db/checks/2026-11-own-data-phase1.sql
```

```sql
with ap as (
  select p.id, p.source, p.external_id, p.geocode_method, p.outreach_status,
         coalesce(p.validation_notes ilike '%AGESIC%' or p.validation_notes ilike '%catastro%', false) as addr_cadastre,
         p.rating is not null as has_rating,
         nullif(btrim(p.phone), '') is not null as has_phone,
         nullif(btrim(p.website), '') is not null as has_website,
         nullif(btrim(p.social_url), '') is not null as has_social,
         (p.opening_hours is not null and p.opening_hours not in ('[]'::jsonb,'{}'::jsonb,'null'::jsonb)) as has_hours
  from public.places p where p.status = 'approved'
), sig as (
  select ap.*,
    exists (select 1 from public.suggestions s where s.promoted_place_id = ap.id
            and nullif(btrim(s.address), '') is not null) as addr_community,
    exists (select 1 from public.place_evidence e where e.place_id = ap.id
            and (e.url ilike '%montevideo.gub.uy%' or e.text ilike '%Locales_Gluten_Free%')) as addr_registry,
    exists (select 1 from public.place_evidence e where e.place_id = ap.id and e.source = 'admin') as admin_evidence
  from ap
)
select source,
  count(*) as aprobados,
  count(*) filter (where addr_community or addr_registry or addr_cadastre) as direccion_fuente_propia,
  count(*) filter (where not (addr_community or addr_registry or addr_cadastre)) as sin_fuente_propia,
  count(*) filter (where admin_evidence) as con_evidencia_admin,
  count(*) filter (where outreach_status = 'replied') as respuesta_outreach,
  count(*) filter (where external_id is null) as sin_external_id,
  count(*) filter (where has_rating) as rating,
  count(*) filter (where has_phone) as telefono,
  count(*) filter (where has_website) as sitio,
  count(*) filter (where has_hours) as horarios,
  count(*) filter (where has_social) as redes
from sig group by rollup(source) order by source nulls last;
```

Solo imprime conteos: nunca `validation_notes` ni datos de negocios.

Las filas **no aprobadas**, por `status` y `source`, se cuentan en un archivo aparte, para dimensionar C8. Va aparte porque
`supabase db query -f` con varias sentencias devolvería solo la última:

```
node_modules/.bin/supabase db query --linked -f db/checks/2026-11-own-data-phase1-not-approved.sql
```

### 3.2 Script de clasificación

`scripts/measure_own_data.py`, implementado en T1, se corre recién con «dale»:

```
python -m scripts.measure_own_data --dry-run --places 417   # sin red ni base: cuántos pedidos haría y cuánto tardaría
python -m scripts.measure_own_data --max-calls 1300         # lee la base (service key) + Nominatim público, 1 pedido cada 1,1 s
```

**Opciones:**
- `--limit` / `--ids`: corrida chica.
- `--auto-m` / `--review-m`: umbrales (50 / 200 m).
- `--radius-deg`: caja con punto, ± 0,01°.
- `--cache`: respuestas guardadas en `db/checks/own-data/nominatim-cache.json`; una segunda corrida no repite pedidos.

El tope `--max-calls` lo aplica el cliente antes de enviar cada pedido. Un 429 o un 503 detiene la corrida sin reintentar.
Geocodificador: `agents/clients/geocoder.py`. Tests: `tests/test_geocoder.py` y `tests/test_measure_own_data.py`, sin red.

Por cada lugar aprobado hace estas consultas a Nominatim, que es gratuito:

1. Búsqueda del negocio por nombre + ciudad/región, **sin** coordenada de Google (POI de OSM, comparado con `names_match`).
2. La misma búsqueda acotada alrededor del punto actual (`viewbox`/`bounded`). Así se mide cuánto cambia la tasa de match con
   y sin el punto de Google (§6, riesgo residual).
3. Geocodificación estructurada de la dirección (`countrycodes=uy,ar`, `addressdetails=1`).

Con los 417 aprobados de la auditoría: hasta 1.251 pedidos, unos 23 minutos (dry-run). El script calcula la distancia al punto actual y clasifica cada lugar:

- **P — fuente propia de dirección** (comunidad, registro IM, catastro): se re-geocodifica esa dirección.
- **A — automático**: POI de OSM con nombre coincidente, o dirección a nivel de número de puerta, dentro del umbral.
- **M — revisión manual**: el resto (sin match, solo nivel calle o ciudad, o distancia mayor al umbral).

Salida: un CSV/JSON por lugar en `db/checks/own-data/`, carpeta que se agrega a `.gitignore`. Se versiona solo un resumen de
conteos (`db/checks/2026-11-own-data-phase1.md`) con:
- el histograma de distancias;
- las dos tasas de match (con y sin punto) y en cuántos lugares cambia el POI elegido.

**Resultado (2026-11-29):** 378 aprobados, 1.126 pedidos; P 9, A 208, M 161, iguales en las dos variantes. Detalle en
[`db/checks/2026-11-own-data-phase1.md`](../../db/checks/2026-11-own-data-phase1.md).

**Umbrales decididos (2026-11-29):**

- ≤ 50 m y match a nivel puerta o POI → automático.
- 50–200 m → lista de revisión manual (suele ser la diferencia entre una puerta y el centro del edificio).
- \> 200 m, solo nivel calle, centroide o zona rural → manual.
- **A más de 500 m**, sea dirección (41 en la Fase 1) o POI (9) → siempre M, con la marca **«posible dirección distinta»**.
  Nunca automático.

## 4. Procedencia por campo

**Grupos de campos.** Cada grupo se confirma junto:

| Grupo | Campos |
|---|---|
| `ubicacion` | name, address, lat, lng, city, country, region |
| `telefono` | phone |
| `sitio` | website |
| `horarios` | opening_hours |
| `redes` | social_url |

`category` es una salida editorial del Validator: no necesita procedencia. `rating` y `user_ratings_total` se eliminan.

**Tipos de fuente:**
- `negocio`: sitio o cuenta oficial del negocio.
- `comunidad`: sugerencia o reporte.
- `admin`: conocimiento directo del administrador, con nota.
- `registro_oficial`: por ejemplo, la capa de la IM Montevideo.
- `outreach`: respuesta del negocio.
- `osm`: Nominatim/OSM, incluido lo importado del catastro de AGESIC.

Si un grupo no tiene fila, no está confirmado.

**Migración** `db/migrations/2026-12-xx-own-data.sql` (+ `-revert.sql`), reflejada en `db/schema.sql`:

- **`place_field_sources`**: `id`, `place_id` → places (`on delete cascade`), `field_group`, `source_type`, `url` (≤ 500),
  `captured_at`, `note` (≤ 500), `created_at`.
  - CHECK sobre `field_group` y `source_type`.
  - Índice `(place_id, field_group, created_at desc)`.
  - Gana la fila más reciente de cada grupo.
- **`places.location_source`**: `text`, nullable, con CHECK sobre los mismos tipos. Es la copia rápida del grupo `ubicacion`:
  la usan la puerta de publicación (T11) y los scripts.
- **`discovery_leads`**: `id`, `external_id` (unique), `found_by` (`search`, `social`, `web`, `suggestion`, `imm`), `query`,
  `target_city`, `target_country`, `own_name`, `own_address`, `own_source_url`, `status` (`new`, `resolved`,
  `no_own_source`, `not_for_map`, `closed`, `duplicate`, `discarded`), `place_id` → places, `attempts`,
  `last_checked_at`, `created_at`.
  - Solo guarda datos propios: nada de Google salvo `external_id`.
- **Grants**: `revoke all … from anon, authenticated` en las dos tablas nuevas, sin ningún `grant`. `location_source` **no**
  entra en `PLACES-PUBLIC-COLUMNS`.

**Tests**
- `tests/test_places_public_columns.py` sigue en verde y verifica que la columna nueva no se concede.
- `tests/test_own_data_schema.py` nuevo: `revoke all` en las dos tablas, ningún grant a anon, valores de los CHECK.
- Verificación en vivo de solo lectura con la anon key: 401 / `42501` sobre las tablas nuevas y sobre `location_source`.

## 5. Agentes (Fase 2)

### Geocodificador

`agents/clients/geocoder.py`, sobre Nominatim, con dos funciones: `find_osm_place(name, city, region, country)` y
`geocode_address(address, city, country)`.

- **Devuelve:** el punto, la dirección canónica (C7), el nivel del match y la URL del objeto de OSM.
- **Uso de Nominatim:**
  - Un solo hilo. Tareas únicas (backfill): 1 pedido cada 1,1 s.
  - **Jobs recurrentes (resolvedor del pipeline mensual): 4 pedidos por minuto, es decir 15 s, con tope por corrida.** Es lo
    que exige la política de Nominatim para scripts que corren a intervalos regulares
    ([licencias](../legal/licencias-geocodificacion.md) §2).
  - User-Agent genérico `CeliacMap-geocoder/1.0 (+https://celiacmap.org)`, sin datos personales.
  - Caché de resultados en la base.
  - Proveedor cambiable: Nominatim propio o un proveedor basado en OSM, si la OSMF lo pide.
- **Reemplaza** `_geocode_address`, el fallback actual por Google Geocoding.

### `resolve_location`

- Pasa a devolver solo existencia, toda en memoria: `place_id`, `business_status`, si coincide el nombre y si la dirección es
  extranjera.
- La coordenada sale del geocodificador.
- `address_only` deja `external_id` en NULL: el `place_id` de una dirección no es un negocio.

### Search

> **En pausa desde el 2026-11-29 (T5).** El §3.2.3 (d)(iii) de los términos de Maps Platform prohíbe usar los Core
> Services en un directorio: alcanza al uso de Places, no solo a guardar sus datos. Ver
> [licencias](../legal/licencias-geocodificacion.md) §5 y la
> [evaluación de alternativas](EVAL-descubrimiento-y-mapa-app.md).
> - T6 (Find Place en memoria), T7 (reseñas en memoria) y T8 (Details del Updater) también usan Google: se revisan con
>   esa evaluación.
> - T3, T4 y T9 siguen.

- Text Search sigue igual.
- En memoria aplica `to_candidate`, las reglas de alcance (`map_scope`), el filtro de cierre y el de dirección extranjera.
- Escribe solo la pista: `discovery_leads` con `external_id` + consulta.
- Sin Details, sin reseñas, sin `extract_rich_fields` y sin `_refresh_expired_reviews`.

### Resolvedor de pistas

`agents/lead_resolver.py`, paso nuevo del pipeline después de Search.

- **Por cada pista:**
  - Details en memoria: nombre, dirección, geometría, estado y tipos.
  - Busca un POI de OSM con `names_match`, **sin el punto de Google** (decisión del 2026-11-29). La coordenada de Google
    no se usa ni para buscar ni para validar la distancia.
  - **Aceptación automática:** solo si el POI queda a ≤ 50 m del punto de la dirección de fuente propia. Sin dirección
    propia, o un POI a más de 500 m, va a revisión manual: la Fase 1 encontró homónimos lejanos.
- **Con match:**
  - Inserta un candidato `pending` con `location_source='osm'` y su fila en `place_field_sources`.
  - `geocode_method='find_place'`: la existencia queda confirmada.
- **Sin match:** la pista queda en `no_own_source`.
- **Tope por corrida:** `LEAD_RESOLVER_MAX_DETAILS`.

**Herramienta del admin: `scripts/review_leads.py`**
- Subcomandos `--list`, `--resolve <lead> --address … --source-url … --source-type …` y `--discard --reason`, siempre con
  `--dry-run`.
- Muestra los datos de Google en memoria, sin guardarlos.
- Geocodifica la dirección propia e inserta el candidato.

### Social, Web, Suggestion, `import_imm_source.py`, `review_queue.py`

- La dirección del post, de la sugerencia o del registro es la fuente propia (`negocio` / `comunidad` / `registro_oficial` /
  `admin`). Se geocodifica con OSM.
- Find Place solo en memoria, para `external_id` y existencia.
- Sin dirección propia: se busca el POI de OSM. Si tampoco aparece, va a `discovery_leads` con `own_name` y `own_source_url`.
- Dedup de las filas `address_only` por `social_url` canónica.

### Validator (C3)

- Reseñas en memoria: `place_reviews(external_id)` + `extract_gf_snippets`.
  - Solo para filas con `external_id` y que no son `address_only`.
  - Tope por corrida `VALIDATOR_MAX_REVIEW_LOOKUPS`; por defecto, igual a `max_per_run`.
- Deja de leer la tabla `reviews`.
- El bloque «Community review signals» queda idéntico: ni el RUBRIC ni la entrada del modelo cambian.
- Verificar que `validator-midmonth.yml` tenga el secreto `GOOGLE_MAPS_API_KEY`.

### Updater (C2, C4)

- Details en memoria, solo con campos básicos.
- **Cierre:** `discarded`, con la nota «Updater: cerrado definitivamente según su ficha de Google (señal; no se copian
  datos)», y aviso en el digest.
- **Cambio de nombre o de dirección, o punto movido más que el umbral:** `agent_log` `google_signal` con `{kind,
  distancia_m}`, sin los valores nuevos.
- Nunca escribe un patch.
- Se eliminan `extract_rich_fields`, el fallback de categoría con Haiku, `protected_contact_fields` y
  `config/manual_contact_fields.json`.
- Se revisan los registros `agent_log` que hoy guardan valores de Google (`updated`, `location_mismatch`).

> **T8a, bloqueante para poner `GOOGLE_PAUSED` en `False` (anotada el 2026-12-08, sin implementar).** Hoy `_build_patch`
> copia `name` y `address` de Details cuando difieren de la fila, y nada los congela: `protected_contact_fields` cubre solo
> teléfono, sitio y horarios. Con Google reactivado se perderían las correcciones manuales; por ejemplo Ramona Carrasco
> (2026-12-08), con el nombre de su linktree oficial y la dirección de la visita del administrador + un punto de OSM.
> T8a: el Updater nunca reescribe `name` ni `address`, igual que `city` / `country` / `region` desde el 2026-11-20; una
> diferencia va a `agent_log` y al digest. Si T8 llega antes, la absorbe.
> Casos nuevos (2026-12-12), también expuestos: el nombre de Rotiseria SIN Gluten (Gualeguaychú; el contacto ya está protegido, el
> nombre no) y las direcciones corregidas de Crisálida, La Casita by Cari y Dulces Tentaciones.

## 6. Geocodificación, licencias y atribución

- **Fuente automática única:** Nominatim/OSM, en Uruguay y en Argentina. En Uruguay, OSM ya contiene los puntos de dirección
  del catastro de AGESIC (`ref:AGESIC`): es el precedente de Ta Bacana y Canela.
- **Casos manuales:** el admin, con el catastro o el visor de IDEuy, deja una nota con la fuente.
- **Licencias:** [`docs/legal/licencias-geocodificacion.md`](../legal/licencias-geocodificacion.md) (T2, 2026-11-29). Cubre la
  política de Nominatim, la ODbL (atribución, puerto seguro de la guía de geocodificación, share-alike solo si se distribuye
  la base) y la importación de AGESIC de 2019 en OSM.
- **Riesgo residual (T2):**
  - **Variante sin punto (decidido 2026-11-29).** Con la cifra de T1, el resolvedor usa la variante sin la coordenada de
    Google: 208 automáticos en las dos variantes, y más POI sin punto (21 contra 15).
  - **Usos que quedan.** El nombre de Google en memoria para buscar en OSM (pistas de Search) y el punto guardado como
    referencia de los umbrales durante el backfill (transición; T12 lo borra).
  - **Términos de Google.** El texto literal del §3.2.3 de los términos de Maps Platform queda por verificar a mano antes de
    T5 (pendiente L1 del documento).
- **Atribución pública:**
  - La del mapa ya existe (OSM/CARTO) y nunca se quita.
  - Se suma en el pie «Ubicaciones: © colaboradores de OpenStreetMap (ODbL)», y la misma línea en la metodología.

## 7. Ficha, ranking y chat (Fase 2, T9)

**`js/map.js`**
- Saca `rating` y `user_ratings_total` del `select`, y elimina el bloque de estrellas y la etiqueta «Datos de Google».
- «Cómo llegar» sigue con las coordenadas como destino.
- **Enlace «Ver en Google Maps» / «View on Google Maps», en el mismo PR:**
  - Maps URL de búsqueda armada solo con datos propios, sin `external_id`:
    `https://www.google.com/maps/search/?api=1&query=` + `encodeURIComponent(nombre + " " + dirección + " " + ciudad)`.
  - Sin clave; `target="_blank" rel="noopener noreferrer"`.
  - Un test fija la URL y comprueba que no contiene `place_id`.

**`js/ranking.js`**
- Orden `vote_count.desc,name.asc`, sin `rating` en el `select`.

**`supabase/functions/chat/index.ts`**
- `PLACES_SELECT_FIELDS` sin `rating` ni `user_ratings_total`, con el mismo orden que el ranking.
- Los prompts no cambian (`prompts.ts` no nombra el rating): no hace falta la batería y no se reinicia el conteo del
  soft-launch.
- Deploy aparte con «dale». Después, comprobar `verify_jwt=false` y que la fuente descargada sea igual a `HEAD`.

**Orden de despliegue**
1. Pages + `chat`.
2. **Después**, la migración que revoca `rating` y `user_ratings_total` del grant.

Si se invierte, el frontend anterior recibe 401.

**Tests**
- `tests/frontend_*.test.js`, `index.test.ts` (orden y allowlist) y `test_places_public_columns.py`.
- Un clic real en el navegador sobre una ficha.

## 8. Backfill (Fase 3)

**Orden de los lotes (decidido 2026-11-29): Uruguay completo primero, después Argentina por lotes.**

1. **Uruguay (110 aprobados en la Fase 1):** T10 y T10b se completan para todo el país antes de empezar con Argentina.
   - Lotes por departamento, empezando por Montevideo (51: P 5, A 35, M 11).
   - Siguen los demás departamentos, de mayor a menor (Maldonado 14, Salto 8, Río Negro 7…).
2. **Argentina (268):** lotes de hasta 50 por provincia, empezando por las de más lugares, cuando Uruguay esté cerrado.

**Cifras de cierre para Uruguay.** Antes de pasar a Argentina se muestran, para Uruguay:
- cuántos lugares quedaron con ubicación propia y cuántos siguen en M;
- cuántos campos de contacto se confirmaron.

### T10 — Ubicación, por lotes

`scripts/backfill_own_location.py --bucket P|A --batch 50 --dry-run|--apply`

- **Alcance:** solo filas aprobadas.
- **Backup:** antes de cada lote, exportación CSV de solo lectura de las columnas afectadas, fuera del repo.
- **Escribe:** dirección, coordenadas, ciudad, país y región; `location_source`; una fila en `place_field_sources`.
- **Guardas:**
  - el número de filas coincide con el dry-run;
  - nunca toca `status`, `safety_level`, `validation_*` ni `verified`.
- **Orden:**
  1. Ensayo completo en staging.
  2. Producción, un lote por «dale», con verificación de solo lectura después de cada uno.

**Bucket M:** tandas por región, con `review_queue` / `review_leads` y la nota `CORRECCIÓN MANUAL: dirección corregida`
(frase de solo datos, que no protege).

**Dirección de un post de la cuenta oficial (decidido 2026-11-29):** cuenta como fuente propia de tipo `negocio`.
- **Alcance:** lugares `source=social` con evidencia **atribuible**: una fila de `place_evidence` que no empieza con
  `UNATTRIBUTED_ROW_PREFIX` y cuyo autor es la cuenta oficial del negocio.
- **Cuenta oficial:** la del propio lugar (`social_url`), o una a la que enlaza su sitio. Es la misma regla del evidence
  finder.
- **Qué se usa:** la dirección que aparece en ese texto. Se geocodifica con OSM y se registra con la URL del post en
  `place_field_sources`.
- **Lo que nunca cuenta:** un post sin autor verificado, o el texto de Google Find Place.
- **Medición:** estos lugares no figuran como P en la Fase 1 (`measure_own_data` no lee esa evidencia). T10 los suma antes de
  armar los lotes.

### T10b — Contacto (teléfono, sitio, horarios, redes), antes de T12

1. **Confirmación con fuentes propias.**
   - Herramientas: `website_scraper` y las reglas del evidence finder (cuenta oficial atribuible, cita verificada en la página,
     nunca `BLOCKED_DOMAINS`).
   - **Sin llamadas pagas:** ni Tavily ni modelo.
   - Un script de propuestas que no escribe. El admin aplica con «dale» y queda una fila `negocio` en `place_field_sources`.
2. **Outreach para lo que quede.**
   - El agente existente, con sus reglas (opt-out, `OUTREACH_LIVE_MODE`), con estimación de envíos.
3. **Medición antes de vaciar nada.**
   - Cuántos campos se confirmaron y cuántos se vaciarían en T12, por grupo y por región.
   - Esas cifras se le muestran al responsable antes de T12.

## 9. Limpieza y verificación (Fase 4)

### T11 — Puerta de publicación

Se aplica **recién al terminar T10 y T10b**.

**Antes de aplicar**
- Una consulta de solo lectura muestra cuántos lugares aprobados quedarían fuera del mapa (`location_source is null`), por
  región y país.
- T11 espera el OK del responsable sobre ese número.

**El cambio**
- La política RLS anon de `places` pasa a `status = 'approved' and location_source is not null`.
- La vista `community_opinions` lleva la misma condición en su `WHERE`: corre con los derechos de su dueño, así que su `WHERE`
  es la única barrera.
- El `WITH CHECK` de `place_votes` la hereda por RLS.
- Un lugar sin coordenada propia queda `approved` pero fuera del mapa, con la nota `CORRECCIÓN MANUAL: sin ubicación de fuente
  propia`. Sin `DELETE` y sin tocar la etiqueta.

**En el mismo PR**
- Agregar «sin ubicación de fuente propia» a `DATA_CORRECTION_PHRASES` (`agents/manual_overrides.py`), con su test. Así la
  nota es de solo datos y no protege el lugar como una decisión de seguridad.
- Actualizar la línea de la regla `DATA_CORRECTION_PHRASES` en `CLAUDE.md`.

### T12 — Limpieza

SQL con guardas, mostrado y con «dale»:

1. Vaciar los campos de contacto que no tengan fila de procedencia.
2. `drop` de `rating` y `user_ratings_total`, y de su grant.
3. Vaciar y eliminar `reviews`, junto con su purga y su re-fetch.
4. Redactar los valores de Google en `agent_log`: acciones `updated`, `location_mismatch` y `reviews_enriched`.
5. **Filas no aprobadas (C8):**
   - Quitar el NOT NULL de `name` / `lat` / `lng`, con `CHECK (status <> 'approved' or (name is not null and lat is not null and lng is not null))`.
   - Poner en NULL el contenido de Google de las filas no aprobadas sin fuente propia.
   - Se conservan la fila, `external_id` y las columnas propias de CeliacMap. Sin `DELETE`.
   - Antes, revisar los lectores que asumen `name` / `lat` no nulos: `review_queue`, digest y MCP.

### Verificación final (solo lectura)

Todas las cifras deben dar 0:

```sql
select
  (select count(*) from public.places where status = 'approved' and location_source is null) as aprobados_sin_ubicacion_propia,
  (select count(*) from public.places p where nullif(btrim(p.phone), '') is not null and not exists
     (select 1 from public.place_field_sources f where f.place_id = p.id and f.field_group = 'telefono')) as telefono_sin_fuente,
  (select count(*) from public.places p where nullif(btrim(p.website), '') is not null and not exists
     (select 1 from public.place_field_sources f where f.place_id = p.id and f.field_group = 'sitio')) as sitio_sin_fuente,
  (select count(*) from public.places p where p.opening_hours is not null and not exists
     (select 1 from public.place_field_sources f where f.place_id = p.id and f.field_group = 'horarios')) as horarios_sin_fuente,
  (select count(*) from public.places p where nullif(btrim(p.social_url), '') is not null and not exists
     (select 1 from public.place_field_sources f where f.place_id = p.id and f.field_group = 'redes')) as redes_sin_fuente,
  (select count(*) from public.places where status <> 'approved' and location_source is null
     and (name is not null or lat is not null or address is not null)) as no_aprobados_con_contenido_google,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'places'
     and column_name in ('rating', 'user_ratings_total')) as columnas_rating,
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'reviews') as tabla_reviews;
```

**Límites declarados:** los literales históricos de `db/fixes/*.sql` y el historial de git conservan valores de Google. Se
documenta y no se reescribe la historia.

### Al cerrar

- Política de privacidad, editando primero el `.md` y coordinando con el borrador v1.2 de aliados:
  - §3.6 sin «calificación»;
  - §6 sin reseñas de Google;
  - §7: Google para encontrar lugares, y OSMF/Nominatim.
- Inventario de datos.
- Auditoría Google: sección «Resolución».
- `CLAUDE.md`: reglas de retención, secretos y Updater, y el riesgo Google.
- ADR-012 → Completado. Eso destraba la publicación de Argentina en ADR-013. Uruguay se destraba antes, al cerrar sus
  lugares (§12).

## 10. Tareas (una rama y un PR cada una)

| # | Rama | Qué | Tests / aceptación |
|---|---|---|---|
| T0 | `docs/plan-datos-propios` | Este plan; aclaraciones en ADR-012 (sigue Propuesto); prompts.md, DECISIONS, índice de CLAUDE.md | `test_claude_md_size` y suites de sincronización en verde |
| T1 | `feat/own-data-measure` | `geocoder.py` (solo lectura) + `measure_own_data.py` + SQL de §3.1 + `.gitignore`; mide el match con y sin el punto de Google | Tests offline con fixtures; `--dry-run` sin red; corrida con «dale»; resumen versionado con las dos tasas; umbrales acordados |
| T2 | `docs/licencias-geocodificacion` | Nominatim / ODbL / AGESIC + riesgo residual del uso en memoria; variante sin coordenada (decidida) | Revisión del responsable; pendientes L1–L6 del documento con fecha |
| T3 | `feat/own-data-schema` | Migración, tablas, columna, revocaciones | Tests de esquema y grants; staging → producción con «dale»; 401 en vivo |
| T4 | `feat/geocoder-osm` | Geocodificador completo + `record_field_source` | Unitarios con fixtures; sin llamadas reales en CI |
| T5 ⏸ | `feat/search-leads` | **En pausa (2026-11-29, §3.2.3 (d)(iii)).** Search → pistas, `lead_resolver`, `review_leads.py`, pipeline | `test_search_agent` reescrito; ningún insert en `places` con datos de Google |
| T6 | `feat/discovery-own-location` | Social / Web / Suggestion / IMM / review_queue con OSM | Tests actualizados; reglas de Geocoding y reseñas reescritas |
| T7 | `feat/validator-reviews-in-memory` | Reseñas en memoria con tope | El test del hash del RUBRIC pasa; mismo prompt con las mismas reseñas; secreto del workflow |
| T8 | `feat/updater-signals-only` | Updater sin patch; cierre → discarded | `test_updater_agent`; regla «Updater y contacto manual» reescrita |
| T8a ⛔ | `fix/updater-keeps-name-address` | **Bloqueante para poner `GOOGLE_PAUSED` en `False`** (2026-12-08). El Updater nunca reescribe `name` ni `address` (igual que `city` / `country` / `region`); una diferencia va a `agent_log` y al digest. T8 la absorbe si llega antes | `test_updater_agent`: un nombre o una dirección distintos no entran al patch, quedan en `agent_log` y salen en el digest |
| T9 | `feat/no-google-rating` | Ficha, ranking y chat sin rating + «Ver en Google Maps» (búsqueda con datos propios); revocar el grant al final | Frontend + Deno + grants; test de la URL sin `place_id`; clic real; deploy de `chat` con «dale» |
| T10 | (operación) | Backfill P/A por lotes; tandas manuales M | Dry-run = apply; verificación por lote |
| T10b | `feat/contact-own-sources` + operación | Contacto con `website_scraper` + reglas del evidence finder, sin llamadas pagas; después outreach | Propuestas sin escritura; cifras confirmadas / a vaciar por grupo y región, mostradas antes de T12 |
| T11 | `feat/publish-gate-own-location` | RLS + vista + frase en `DATA_CORRECTION_PHRASES`, después de T10 / T10b | Conteo por región y OK del responsable; tests de política y de la frase; verificación anon en vivo |
| T12 | `chore/google-content-cleanup` | Limpieza (C8 incluido) + docs legales + reglas | Consultas de §9 en 0 |

## 11. Costo y esfuerzo

**Llamadas pagas**
- La medición, el backfill y T10b no usan ninguna.
- En régimen, estas llamadas entran en las cuotas gratuitas mensuales de Places Legacy:
  - Text Search;
  - Details del resolvedor;
  - Details con reseñas del Validator.
- El Updater deja de usar Haiku.
- Cualquier corrida fuera del pipeline lleva estimación y OK.

**Esfuerzo:** 4–8 jornadas de mecanismo (auditoría §7), más la curación manual del bucket M. Esta se estima con la cifra de la
Fase 1.

## 12. Para el plan de ADR-013 (anotado 2026-11-29; aplicado el 2026-12-03 con D1)

**Decidido el 2026-12-03 (D1):** ADR-013 quedó Aceptado con esta opción. El crédito de OSM en la app va como
«Protomaps © OpenStreetMap» sobre el mapa de MapLibre, no junto a un mapa de Google. Texto original:
- La publicación de la app de **Uruguay** depende de terminar ADR-012 **para los lugares de Uruguay**: T10, T10b, T11 y la
  limpieza de T12 sobre las filas uruguayas.
- Argentina sigue en paralelo, con una fecha límite a definir.
- Hoy ADR-013 dice que no se publica hasta completar la Fase 4 de ADR-012 entera. Cambiarlo es una decisión del responsable.

**Revisado el 2026-12-04:** la app muestra Uruguay y Argentina, como la web. Con Argentina visible, si la publicación espera
ADR-012 también para Argentina o sale con Uruguay migrado es la decisión D9 del
[plan de la app](PLAN-app-tiendas.md) §8. **Decidida el 2026-12-07 (opción B):** la app se publica al terminar este plan
para Uruguay; hasta que Argentina termine T10, T10b, T11 y T12, la ficha de la app no muestra el teléfono, los horarios ni
el sitio web de sus lugares. Al cerrar Argentina se agrega a la lista de países migrados de la app (`js/app-sheet.js`).

**También para ese plan:** el crédito «Ubicaciones: © colaboradores de OpenStreetMap (ODbL)» va junto al mapa nativo de
Google o en una pantalla inicial, más «Acerca de» ([licencias](../legal/licencias-geocodificacion.md) §3, pendiente L5).
