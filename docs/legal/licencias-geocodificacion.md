# Licencias de geocodificación y uso residual de Google — CeliacMap

**Fecha:** 2026-11-29. **Tarea:** T2 del [plan de datos propios](../plans/PLAN-datos-propios.md) ([ADR-012](../architecture/ADR-012-datos-propios-sin-google.md)).
**Alcance:** reglas de uso de Nominatim, obligaciones de la ODbL (OpenStreetMap), procedencia de los puntos del catastro
de AGESIC que están en OSM y riesgo residual del uso en memoria de datos de Google.

No es asesoramiento legal: es la base de hechos para decidir, con citas de las fuentes consultadas el 2026-11-29. Donde
algo no se pudo confirmar, se dice.

## 1. Resumen

- **Nominatim (público)** sirve para la medición y el backfill: tareas únicas, un hilo, 1 pedido/s y caché.
  - Para un uso **recurrente** (el resolvedor de pistas del pipeline mensual), su política baja el límite a **4 pedidos por
    minuto** y desaconseja el uso periódico. T4 fija ese ritmo para los jobs recurrentes.
  - Hay que poder cambiar de proveedor si la OSMF lo pide.
- **OSM / ODbL**: guardar coordenadas geocodificadas de unos cientos de lugares elegidos por un criterio propio (lugares
  sin gluten) entra, en principio, en la guía de geocodificación de la OSMF. Son extractos no sustanciales: piden
  atribución, no share-alike.
  - Queda abierto si alguna vez se **distribuye o licencia la base** (ADR-012 lo menciona como posibilidad). En ese caso hay
    que revisar la ODbL antes, y por eso se guarda la procedencia `osm` por campo.
- **Atribución**:
  - **Web**: el mapa ya acredita a OpenStreetMap con enlace a `openstreetmap.org/copyright`. Se suma la línea de
    ubicaciones en el pie y en la metodología.
  - **App de ADR-013** (MapLibre + mosaicos de Protomaps desde 2026-12-03): «Protomaps © OpenStreetMap» sobre el mapa, más la
    línea de ubicaciones en «Licencias y datos del mapa».
  - **Publicar las coordenadas** (web, API pública y app): entra en el puerto seguro de la guía con tres condiciones. Es L7,
    analizado el 2026-12-03 en §3.1.
- **AGESIC en OSM**: hay una importación documentada de 2019 que declara la Licencia de Datos Abiertos y una autorización
  escrita para OSM. No se pudo confirmar el estado de la importación ni el texto de esa autorización.
- **Google**:
  - **Decisión del 2026-11-29:** el resolvedor busca en OSM **sin la coordenada de Google**. La Fase 1 mostró que no se pierde
    ningún automático.
  - Sigue un riesgo residual: el nombre de Google en memoria para buscar en OSM, y el punto guardado como referencia durante
    el backfill.
  - **L1 cerrado (2026-11-29).** El responsable leyó el §3.2.3 de los términos de Maps Platform (§5).
    - El apartado (d)(iii) prohíbe usar los Core Services en un servicio de listados o directorio, y CeliacMap es un
      directorio.
    - Eso pone en riesgo el descubrimiento con Places (T5, en pausa) y el mapa de Google en la app (ADR-013).
    - **Riesgo abierto.**

## 2. Nominatim — política de uso

Fuente: <https://operations.osmfoundation.org/policies/nominatim/>, leída el 2026-11-29. La página no muestra fecha de
actualización y avisa que puede cambiar sin aviso.

| Regla | Texto de la política | Cómo lo cumple CeliacMap |
|---|---|---|
| Ritmo | «an absolute maximum of 1 request per second», por aplicación | `NominatimClient`: 1,1 s entre pedidos, un solo hilo |
| Identificación | «a valid HTTP Referer or User-Agent identifying the application (stock User-Agents … will not do)» | `CeliacMap-geocoder/1.0 (+https://celiacmap.org)`; no pide email y no se manda ninguno |
| Caché | En tareas masivas, «Results must be cached on your side». Repetir la misma consulta puede bloquear al cliente | Caché en `db/checks/own-data/nominatim-cache.json` (T1); en la base desde T4 |
| Masivo | «bulk geocoding of larger amounts of data is not encouraged». Tareas únicas más chicas «may be permissible»: un hilo, una máquina, sin scripts distribuidos | La medición de T1 (1.126 pedidos, 2026-11-29) y el backfill de T10 son tareas únicas desde una sola PC |
| Recurrente | Scripts de más de un día o que corren a intervalos regulares: «restricted to 4 requests per minute». Los pedidos periódicos de una app se consideran masivos y están «strongly discouraged» | **T4/T5:** el resolvedor del pipeline mensual usa 15 s entre pedidos, con tope por corrida. Unos 100 lugares nuevos × 2 consultas ≈ 50 minutos |
| Prohibido | Autocompletado; consultas sistemáticas («downloading all POIs in an area»); descargar la página de detalles; revender resultados | Solo consultas puntuales por lugar; nada en el navegador; sin autocompletado |
| Datos personales | No mandar datos personales ni confidenciales | Solo nombre y dirección de negocios. Una sugerencia de la comunidad puede ser de un emprendimiento en una casa: se manda solo la dirección del negocio, nunca texto libre ni datos de quien sugiere |
| Cambio de proveedor | Las apps deben poder cambiar de servicio a pedido de la OSMF | El geocodificador queda detrás de `agents/clients/geocoder.py`. Alternativas: Nominatim propio con un extracto de OSM, o un proveedor comercial basado en OSM |
| Atribución | «Clearly display attribution as suitable for your medium»; resultados bajo ODbL | §3 |

La política también pide que un desarrollador que la use haya tomado «a deliberate, informed decision». La decisión de usar
Nominatim la tomó el responsable en ADR-012 y en el plan, con esta política a la vista.

## 3. OpenStreetMap — ODbL y atribución

Fuentes: <https://www.openstreetmap.org/copyright>, <https://osmfoundation.org/wiki/Licence/Attribution_Guidelines> y la
[guía de geocodificación](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Geocoding_-_Guideline), aprobada por
la OSMF el 2017-08-24. El texto legal de la ODbL 1.0 (<https://opendatacommons.org/licenses/odbl/1-0/>) no se leyó en esta
sesión: las definiciones de abajo vienen de las guías. Se leyó el 2026-12-03 para L7 (§3.1).

**Qué pide la licencia**
- Citar a OpenStreetMap y dejar claro que los datos están bajo la ODbL, por ejemplo con un enlace a
  `openstreetmap.org/copyright`.
- Si se modifican los datos o se construye sobre ellos, el resultado se distribuye con la misma licencia (share-alike).

**Resultados de geocodificación (guía de la OSMF)**
- Un resultado individual es un extracto no sustancial: «Individual Geocoding Results are insubstantial database extracts».
  Se puede guardar y usar junto con datos propios sin efecto de share-alike, siempre que no se junten en una base que
  contenga el todo o una parte sustancial de OSM.
- Hay un puerto seguro para una colección de resultados. Aplica si:
  1. la colección tiene solo nombres, direcciones y/o lat-lng;
  2. no es «a systematic attempt to aggregate all or substantially all Primary Features» de un tipo en un área del tamaño de
     una ciudad o mayor.

  Uno de los ejemplos de la guía es una cadena que geocodifica sus locales: esos resultados no quedan sujetos a share-alike.
- **Aplicado a CeliacMap**:
  - La base guarda coordenadas OSM de unos cientos de negocios, seleccionados por un criterio propio (oferta sin gluten
    evaluada por CeliacMap). No es «todos los cafés de Montevideo», así que entra, en principio, en el puerto seguro.
  - La guía no da números ni extensión geográfica: no lo resuelve del todo para una lista de alcance nacional.
  - Si algún día la base se **distribuye como datos** (exportación, licencia a terceros), aplica la sección de bases de la
    guía: atribución más el texto o el enlace de la ODbL dentro de los datos o su README. Antes de hacerlo, revisar si la
    parte derivada de OSM queda sujeta a share-alike.
  - Por eso `place_field_sources` registra `source_type='osm'` y la URL del objeto OSM: así se puede separar o reemplazar esa
    parte.

**Atribución en pantalla (guías de atribución)**
- **Ubicación del crédito**: en un mapa navegable, «typically … in a corner of the map», o junto al mapa, o en una pantalla
  inicial.
- **Visibilidad**: el crédito tiene que verse sin que la persona tenga que interactuar.
- **Crédito colapsado**: si se colapsa, la licencia tiene que poder encontrarse desde un botón «(i)» o desde «Acerca de».
- **Aplicación que usa un geocodificador**: «Applications that incorporate such a geocoder must credit OpenStreetMap».

| Dónde | Hoy | A sumar |
|---|---|---|
| Mapa web (Leaflet/CARTO) | `© OpenStreetMap` (enlace a `/copyright`) `© CARTO`, en el mapa | Nada: ya cubre los datos de OSM del mapa. Nunca se quita (regla vigente) |
| Pie del sitio | Créditos de barrios (IM; GCBA, CC BY 2.5 AR) | «Ubicaciones: © colaboradores de OpenStreetMap (ODbL)», con enlace a `openstreetmap.org/copyright` (T9 o T10) |
| Metodología pública | — | La misma línea, más la mención del catastro de AGESIC vía OSM |
| App de ADR-013 (MapLibre + Protomaps, decidido el 2026-12-03) | — | «Protomaps © OpenStreetMap» sobre el mapa, con enlace a `/copyright` y visible sin tocar. En Más, «Licencias y datos del mapa» con la línea de ubicaciones de OSM |
| Exportación de datos (si alguna vez existe) | — | Atribución + ODbL en los datos / README, con la revisión de share-alike previa |

### 3.1 Publicar coordenadas geocodificadas con OSM: web, API y app (L7, 2026-12-03)

**La pregunta, replanteada por el responsable.** El plan de ADR-013 (§6) preguntaba si guardar la lista de lugares en el
teléfono es «distribuir la base». Pero esas coordenadas ya se publican hoy:
- en el mapa web;
- por la API REST pública: con la anon key, cualquiera puede leer todas las filas aprobadas con `lat` / `lng`.

La pregunta real es si **publicar una colección de coordenadas geocodificadas con OSM** obliga al share-alike de la ODbL,
por cualquier vía.

**Fuentes leídas el 2026-12-03.** La [guía de geocodificación](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Geocoding_-_Guideline)
(revisión 4907, «Endorsed by the OSMF board 2017-08-24») y el texto de la [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Citas textuales:

| Fuente | Texto |
|---|---|
| Guía | «Individual Geocoding Results are insubstantial database extracts» |
| Guía | «Geocoding Results may be stored (either permanently or temporarily) together with the external data used for querying.» |
| Guía, puerto seguro | «A collection of Geocoding Results is not a substantial extract of the OSM database provided:» (1) «only names, addresses, and/or latitude/longitude information are included in the Geocoding Results» y (2) «the collection is not a systematic attempt to aggregate all or substantially all Primary Features of a given type» «within a geographic area city-sized or larger.» |
| Guía | «A collection of Geocoding Results will be considered a systematic attempt to aggregate data if it is used as a general purpose geodatabase» |
| Guía | Pueden usarse «together with other proprietary or third party data without having a share-alike impact on such other data», «provided the Geocoding Results have not been aggregated to create a new database that contains the whole or a substantial part of the original OSM database.» |
| Guía, ejemplo de la cadena de locales | «The Geocoded Results added to the store location database are not subject to the share-alike requirements» |
| Guía, FAQ | «Applications that incorporate a geocoder must credit OpenStreetMap» |
| ODbL 4.4 | «Any Derivative Database that You Publicly Use must be only under the terms of:» esta licencia o una compatible |
| ODbL 4.4 c | Una base derivada se usa públicamente «if a Produced Work created from the Derivative Database is Publicly Used.» |
| ODbL, «Substantial» | «The repeated and systematic Extraction or Re-utilisation of insubstantial parts of the Contents may amount to» una parte sustancial |

**Análisis**
1. **El share-alike depende de qué es la colección, no del canal.** La ODbL lo exige a una base derivada que se usa
   públicamente. Si la colección fuera derivada, el mapa web ya la «usa públicamente»: un mapa es una «Produced Work» (4.4
   c), y la API la entrega entera. El guardado en el teléfono no cambia nada: es el mismo conjunto que ya está público. Si
   la colección **no** es derivada, ninguno de los tres canales dispara el share-alike.
2. **Condición 1 (campos): se cumple.** De OSM se toman solo `lat`, `lng`, la dirección y la ciudad / país / región que esa
   dirección nombra (`own_location_patch()` en `agents/clients/geocoder.py`). El nombre, la categoría, la etiqueta, la
   evidencia y el contacto son propios: el contacto de T10b sale de `website_scraper`, del evidence finder o de outreach,
   nunca de etiquetas de OSM.
3. **Condición 2 (no sistemática): se cumple.** Son unos cientos de negocios elegidos por un criterio propio: oferta sin
   gluten evaluada por el Validator y el admin, más el alcance del mapa. No es «todos los restaurantes o cafés» de ninguna
   ciudad, y la base no se usa ni se ofrece como geobase de uso general. Su contenido es temático y la API pública solo
   expone las columnas del mapa.
4. **Es el caso del ejemplo de la guía.** Una cadena geocodifica las direcciones de sus locales y los resultados «are not
   subject to the share-alike requirements». CeliacMap hace lo mismo con los locales que evalúa.
5. **Límite.** La guía no da cifras ni límite geográfico para una lista de alcance nacional. La otra guía de la OSMF, la de
   extractos sustanciales con su umbral de 100 objetos, es para otro caso. La conclusión es razonable, no una certeza. No
   es asesoramiento legal.

**Conclusión: L7 no bloquea A7.** Tampoco bloquea el mapa web ni la API. Para que siga valiendo, quedan tres condiciones:
- **De OSM solo se toman nombres, direcciones y coordenadas.** Nunca etiquetas como `opening_hours`, `phone`, `website`,
  `cuisine` o `diet:gluten_free`, ni geometrías. Tomar cualquiera de esas saca la colección del puerto seguro y pide una
  revisión nueva.
- **Nunca un barrido.** No se geocodifican ni se importan todos los objetos de un tipo de OSM en un área (por ejemplo,
  «todos los cafés de Montevideo» para filtrarlos después). Cada lugar entra por su propia pista y su evaluación.
- **Atribución.** Web: el crédito del mapa más la línea de ubicaciones en el pie (L4). App: «Protomaps © OpenStreetMap»
  sobre el mapa y «Licencias y datos del mapa» en Más, con la línea de ubicaciones (L5).

Si algún día la base se exporta o se licencia como datos, vale L6.

## 4. Catastro de AGESIC dentro de OSM

**Importación documentada** en <https://wiki.openstreetmap.org/wiki/En:Uruguay/Address_Import> (última edición
2019-10-13):
- La ejecutó el equipo de datos de Kaart en 2019. El comentario de los cambios es «Importación de datos de direcciones
  AGESIC 2019».
- La fuente de datos que declara la página: «The use of this data is Open, under the Open Data License (Licencia de Datos
  Abiertos). A written confirmation was also obtained, specifying the authorization to use the data for OSM.»

**Página de contribuyentes de OSM** (<https://wiki.openstreetmap.org/wiki/Contributors>, sección Uruguay › AGESIC):
- Dice que los datos de OSM pueden incluir información de «Direcciones Geográficas del Uruguay» de la IDE, y que AGESIC
  confirmó que se pueden usar en OSM.
- No pide un texto de atribución propio para este conjunto.

**Sin confirmar en esta sesión**
- El estado de la importación: la página dice estar en actualización y su tabla muestra 0 % por departamento. La medición
  de T1 sí encontró números de puerta en Uruguay, pero no prueba cuántos vienen de AGESIC.
- El contenido de la autorización escrita (imagen `AGESIC_confirmation_notice.png`, no abierta).
- La versión exacta de la Licencia de Datos Abiertos y si exige atribución. No se leyó <https://www.gub.uy/datos-abiertos>.
  La ficha del conjunto en el catálogo de datos abiertos respondió 404.
- Las etiquetas: la página de la importación lista `ref:ID`. La clave `ref:AGESIC` (la del precedente de Ta Bacana y Canela,
  `db/fixes/2026-09-22-fray-bentos-ta-bacana-canela.sql`) existe en la wiki, pero no se leyó su página.

**Consecuencia práctica**
- Lo que llega por Nominatim llega como dato de OSM, bajo la ODbL y con la atribución de OSM.
- Cuando el admin usa directamente el visor o el catastro de la IDE (casos manuales de T10), la nota registra la fuente «IDE
  Uruguay — Direcciones Geográficas» con su URL, y la metodología la nombra.
- Pendiente antes de T10: leer la Licencia de Datos Abiertos y confirmar si pide una atribución específica.

## 5. Uso residual de Google en memoria

ADR-012 deja a Google como pista: Search y `resolve_location()` consultan Google y solo se guarda `external_id`. Igual quedan
usos en memoria de contenido de Google:

| Uso | Dónde | Estado |
|---|---|---|
| Punto de Google como caja de búsqueda en OSM | Resolvedor de pistas (T5) | **Eliminado por decisión del 2026-11-29**: el resolvedor usa la variante sin punto. La Fase 1 dio 208 automáticos en las dos variantes; sin punto se encontraron más POI (21 contra 15). Ver `db/checks/2026-11-own-data-phase1.md` |
| Punto de Google para validar la distancia de un POI encontrado | Resolvedor (T5) | Tampoco se usa. Con match solo por nombre + ciudad/región se aceptan homónimos lejanos: 9 de los 21 POI quedaron a más de 500 m. Regla para T5: un POI se acepta automáticamente solo si su punto queda a ≤ 50 m del punto de la dirección de fuente propia; si no hay dirección propia, va a revisión manual |
| Nombre de Google para buscar en OSM | Resolvedor, para pistas de Search sin nombre propio | **Riesgo residual.** Se usa en memoria y no se guarda, pero orienta la búsqueda de un dato que sí se guarda. Mitigación: la identidad se confirma con una fuente propia antes de publicar (T10b, reglas del evidence finder), y el POI de OSM aporta solo la ubicación |
| Punto guardado hoy como referencia de los umbrales de 50 / 200 m | Backfill (T10) | **Riesgo residual de transición.** Es contenido que ya está guardado y que T12 borra. Se usa una sola vez para comparar, y nunca se copia al resultado. Las direcciones a más de 500 m y los POI a más de 500 m van siempre a M, con la marca «posible dirección distinta» (decisión del 2026-11-29) |
| Estado de cierre de Google | Updater (C2) | En memoria: descarta el lugar con una nota y no copia datos |
| Reseñas en memoria | Validator (C3) | Pasan al modelo y no se guardan |

**Términos de Google Maps Platform, §3.2.3 (L1 cerrado el 2026-11-29)**

El responsable leyó en el navegador <https://cloud.google.com/maps-platform/terms>, §3.2.3 («Restrictions Against Misusing
the Services»). La página no se pudo leer con la herramienta de esta sesión. Los apartados relevantes, con las frases
citadas por él:

| Apartado | Qué prohíbe | A qué parte de CeliacMap toca |
|---|---|---|
| (a)(iii) | «copy and save business names, addresses, or user reviews» | Lo que hoy guarda `places` (nombre, dirección) y `reviews` cuando salen de Google. ADR-012 lo resuelve dejando solo `external_id` |
| (c) | «create content based on Google Maps Content» | El catálogo propio armado a partir de lo que Google devuelve. Toca el nombre en memoria para buscar en OSM y el punto guardado como referencia del backfill (tabla de arriba) |
| (d)(iii) | «use the Google Maps Core Services in a listings or directory service» | **CeliacMap es un directorio.** Alcanza a cualquier uso de Google dentro del producto, guarde o no datos: el descubrimiento con Places (Search, T5), Find Place en Social / Web / Suggestion / IM, los Details del Updater (señales de cierre), las reseñas en memoria del Validator, y el mapa nativo de Google en la app (ADR-013) |
| (e) | «display or use Places content on a non-Google Map» | El mapa web Leaflet/CARTO con datos de Places: lo resuelve ADR-012 |

**Qué cambia**

- ADR-012 resuelve (a)(iii) y (e) al dejar solo `external_id` y datos propios.
- No resuelve (d)(iii): ese apartado prohíbe el **uso** de los Core Services en un directorio, no solo guardar sus datos.
  Que Places y el SDK nativo de Maps sean «Core Services» depende de la lista de servicios de Google (Services Summary):
  falta confirmarlo.

**Hoy en producción**

- El pipeline mensual (`agents-monthly.yml`, el día 1 a las 09:00 UTC; el próximo, el 2026-12-01) sigue usando Places:
  Text Search en Search, Find Place en Social, Details en Updater.
- `suggestions-weekly.yml` (los lunes) usa Find Place para ubicar las sugerencias.
- La medición de T1 no usó Google.
- Apagar o reducir esos usos es una decisión del responsable, pendiente de la evaluación de alternativas
  ([`EVAL-descubrimiento-y-mapa-app.md`](../plans/EVAL-descubrimiento-y-mapa-app.md)).

**Decisiones del 2026-11-29**

1. T5 (Search → pistas con Places) queda **en pausa**.
2. T3, T4 y T9 siguen: no dependen de Google.
3. Antes del plan de ADR-013 se evalúan dos alternativas:
   - descubrimiento sin Google;
   - mapa de la app con MapLibre y tiles basados en OSM.
4. ADR-012 y ADR-013 no se tocan hasta esa decisión.

**Otro contrato**

- Los términos para usuarios finales de Google Maps (<https://www.google.com/help/terms_maps/>) prohíben de forma parecida
  crear o ampliar «a navigation dataset or business listings database» con Google Maps.

## 6. Pendientes

| # | Qué | Cuándo |
|---|---|---|
| L1 | ~~Texto de los términos de Maps Platform §3.2.3~~ **Cerrado el 2026-11-29**: lo leyó el responsable (§5). Queda el **riesgo abierto (d)(iii)**: pendiente decidir el descubrimiento y el mapa de la app con la evaluación de alternativas | Antes de retomar T5 y antes del plan de ADR-013 |
| L1b | Confirmar en la lista de servicios de Google (Services Summary) que Places y el SDK nativo de Maps son «Core Services». **Abierto:** el responsable consulta a Google Maps Platform si un directorio puede usarlos con algún acuerdo; borrador en inglés en [`consulta-google-maps-platform.md`](consulta-google-maps-platform.md) | Con la respuesta de Google |
| L2 | Licencia de Datos Abiertos de Uruguay: versión y atribución exigida | Antes de T10 |
| L3 | Ritmo de 4 pedidos/min (15 s) y tope por corrida para los jobs recurrentes de Nominatim | T4 / T5 |
| L4 | Línea «Ubicaciones: © colaboradores de OpenStreetMap (ODbL)» en el pie y en la metodología | T9 o T10, antes de que se publique la primera coordenada OSM |
| L5 | Crédito de OSM en la app: «Protomaps © OpenStreetMap» sobre el mapa y la línea de ubicaciones en «Licencias y datos del mapa» (ADR-013, decisión 11) | A4 / A8 del plan de la app |
| L6 | Revisión de la ODbL (share-alike) antes de distribuir o licenciar la base | Si alguna vez se decide |
| L7 | ~~¿Guardar la lista en el teléfono es distribuir la base?~~ Replanteado: publicar coordenadas geocodificadas con OSM por la web, la API y la app. **Analizado el 2026-12-03 (§3.1):** entra en el puerto seguro con tres condiciones (de OSM solo nombres / direcciones / coordenadas, nunca un barrido, atribución). No bloquea A7 | Revisar si cambian las condiciones |
