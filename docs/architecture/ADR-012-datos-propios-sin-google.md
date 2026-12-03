# ADR-012 — Datos propios: Google Places solo como pista (opción B de la auditoría)

## Estado

**Aceptado el 2026-11-29** por el responsable (propuesto el mismo día). Resuelve la decisión pendiente de la [auditoría de datos Google](../legal/auditoria-datos-google.md)
(§8). Requisito previo de [ADR-013](ADR-013-app-tiendas-mapa-google.md): la app de un país se publica en tiendas recién
cuando este ADR esté completo para los lugares de ese país (decisión D1 del 2026-12-03; antes decía «hasta completar la
Fase 4»). La implementación sigue el [plan de datos propios](../plans/PLAN-datos-propios.md).

## Contexto

La auditoría del 2026-10-02 contó 417 lugares aprobados: 374 con `source=google_places`, y coordenadas, rating, horarios,
teléfono y sitio web mostrados en la ficha sobre Leaflet/CARTO. Las condiciones de Google Maps Platform (§14, Places API
Legacy y New) prohíben usar contenido de Places junto con un mapa que no sea de Google y solo permiten guardar latitud y
longitud por 30 días; el `place_id` es lo único que se puede conservar sin plazo. Hoy no hay procedencia por campo ni
expiración, y el Updater mantiene los valores indefinidamente.

La auditoría dejó cinco caminos (A–E). El responsable decide el **B: catálogo propio verificable**, con Leaflet/CARTO en la
web. Con datos propios, el mapa que muestre cada lugar (CARTO en la web, MapLibre + Protomaps en la app de ADR-013) deja de ser un
problema de licencia del contenido.

## Decisión

1. **Google = descubrimiento, no fuente.** Search y `resolve_location()` siguen consultando Google para encontrar candidatos
   y para deduplicar. De Google se persiste **solo `external_id` (`place_id`)**; el resto se usa en memoria durante el
   procesamiento y no se guarda. La regla «One Google place, one row» se mantiene.
2. **Procedencia por campo.** Cada dato publicado guarda su fuente: tipo (negocio, comunidad, admin, registro oficial,
   catastro/OSM), URL cuando existe y fecha de captura. Sin fuente propia, el campo no se publica. El diseño concreto
   (columnas o tabla) lo define el plan.
3. **Qué pasa con cada campo público.**
   - `rating` y `user_ratings_total`: salen de la ficha, del ranking (desempate) y del catálogo del chat. La señal propia son
     los votos de la comunidad (ADR-005).
   - `opening_hours`, `phone`, `website`: se publican solo con fuente propia (sitio o cuenta oficial del negocio, respuesta
     de outreach, registro oficial, admin con fuente). Si no hay, se ocultan hasta confirmarlos.
   - `name` y `address`: se confirman con fuente propia; la dirección es la base de la coordenada.
   - `lat` / `lng`: se re-geocodifican desde la dirección confirmada con fuentes de licencia compatible (catastro
     AGESIC/OSM en Uruguay, como ya se hizo con Ta Bacana y Canela; OSM/Nominatim respetando su política de uso, o un
     proveedor OSM si el volumen lo pide). Un pin que se mueve más que el umbral que fije el plan va a revisión manual.
   - `city` / `country` / `region`: se derivan de la dirección confirmada, nunca de un resultado de Google.
   - La ficha puede enlazar a la ficha de Google con un enlace Maps URLs (sin clave, opción E de la auditoría).
4. **Agentes.** El Updater deja de escribir campos de Google; una señal de cierre o mudanza que vea en Google va a
   `agent_log` y al digest para revisión humana, sin copiar el contenido. Las reseñas de Google dejan de guardarse: si el
   Validator las necesita, las recibe en memoria durante la validación. Social deja de geocodificar con Google Find Place
   para persistir coordenadas.
5. **Migración por fases, con las reglas vigentes de producción** (staging primero, dry-run, backup, SQL literal y «dale»
   antes de escribir, verificación read-only después).
   - **Fase 1 — Medición (solo lectura):** clasificar los aprobados: cuáles tienen fuente propia de dirección, cuáles se
     re-geocodifican automáticamente, cuáles necesitan revisión manual. Cifras reales antes de decidir umbrales.
   - **Fase 2 — Código:** procedencia por campo, agentes sin persistencia de Google, ficha / ranking / chat sin rating.
   - **Fase 3 — Backfill:** re-geocodificación y confirmación de campos, por lotes y con revisión manual de los casos dudosos.
   - **Fase 4 — Limpieza y verificación:** borrar los valores originados en Google (salvo `external_id`) y comprobar por
     consulta que no queda contenido de Places guardado. Actualizar la política de privacidad y la auditoría.
6. **La etiqueta de seguridad no se toca.** `status`, `safety_level` y la evidencia son decisiones de CeliacMap: esta
   migración cambia de dónde salen los datos de contacto y ubicación, no qué lugares se aprueban. Un lugar que no logra una
   coordenada confiable queda fuera del mapa hasta resolverla, con nota `CORRECCIÓN MANUAL` y sin `DELETE`.

## Aclaraciones del plan (2026-11-29)

El responsable resolvió al aprobar el [plan](../plans/PLAN-datos-propios.md).

- **Candidatos de Search:** como `places.name/lat/lng` son NOT NULL, Search guarda solo la pista (`external_id` + consulta)
  en una tabla server-only `discovery_leads`. La fila en `places` se crea recién con nombre, dirección y coordenada de fuente
  propia.
- **Cierres (punto 4):** el Updater sigue pasando a `discarded` un lugar que Google marca cerrado definitivamente. Usa ese
  estado solo en memoria, no copia datos y lo avisa en el digest. Las demás señales (nombre, dirección, mudanza) van a
  `agent_log` sin los valores nuevos.
- **Reseñas (punto 4):** el Validator las pide en memoria con un tope por corrida y le pasa al modelo el mismo bloque que
  hoy. El RUBRIC no cambia.
- **Filas no aprobadas (Fase 4):** se quita el NOT NULL de `name/lat/lng` con un CHECK por `status` y se pone en NULL su
  contenido de Google, sin `DELETE`.
- **Enlace externo (punto 3):** «Ver en Google Maps» es un Maps URL de búsqueda armado con nombre, dirección y ciudad
  propios, sin `external_id`.

## Consecuencias positivas

La base pasa a ser de CeliacMap: se puede mostrar en cualquier mapa, usar sin conexión, mostrar en la app y licenciar en el
futuro. Desaparece el riesgo de corte de la clave de Google y es un argumento sólido ante asociaciones, aliados y fondos.
Cada dato público tiene una fuente auditable.

## Consecuencias negativas / trade-offs

Es trabajo de curación, no solo de código: la auditoría ya advirtió que 417 verificaciones no son una tarea automática.
Algunas fichas van a mostrar menos datos (sin rating, sin horarios) hasta confirmarlos, y algunos lugares pueden quedar
fuera del mapa temporalmente. La geocodificación OSM puede ser menos precisa en zonas rurales. OSM y el catastro tienen sus
propias licencias y atribuciones (ODbL y la que corresponda): revisarlas antes de publicar o licenciar la base.
