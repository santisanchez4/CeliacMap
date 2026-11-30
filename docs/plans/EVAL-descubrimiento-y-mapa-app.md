# Evaluación — descubrimiento sin Google y mapa de la app con MapLibre

**Fecha:** 2026-11-29. **Estado:** documento para decidir; no cambia código, datos, ADR-012 ni ADR-013.

**Motivo.** El §3.2.3 (d)(iii) de los términos de Google Maps Platform prohíbe «use the Google Maps Core Services in a
listings or directory service». CeliacMap es un directorio. Ese apartado alcanza al **uso** de Google, no solo a guardar
sus datos: el descubrimiento con Places (T5, en pausa) y el mapa nativo de Google que proponía ADR-013. Detalle en
[licencias](../legal/licencias-geocodificacion.md) §5.

**Fuentes.**
- La base: [Fase 1](../../db/checks/2026-11-own-data-phase1.md) y las dos consultas SQL de solo lectura del 2026-11-29.
- El registro IM: la entrada «IM Montevideo as an evidence source» de [DECISIONS](../DECISIONS.md).
- Las páginas de los proveedores, leídas ese día. Lo que no se pudo confirmar está marcado.

## A. Descubrimiento sin Google

### A.1 Qué aporta hoy cada fuente (378 aprobados)

| Origen | Aprobados | Uruguay | Argentina | Cómo encuentra | ¿Usa Google? |
|---|---:|---:|---:|---|---|
| Search (`google_places`) | 331 (88 %) | 81 | 250 | Text Search de Places | Sí: es Places |
| Social (`social`) | 27 (7 %) | 9 | 18 | Tavily sobre Instagram / Facebook + Haiku | **Sí**: ubica cada pista con Find Place |
| Admin (`manual`) | 18 (5 %) | 18 | 0 | Conocimiento directo, registro IM, sucursales | Parcial: varias cargas usaron Find Place para el punto |
| Comunidad (`user`) | 2 (0,5 %) | 2 | 0 | Formulario y chat | Sí: el Suggestion agent usa Find Place |
| Registro IM Montevideo | — | — | — | 35 habilitaciones (2026-10-13). De ahí salieron 14 lugares del mapa: 11 ya estaban, 3 se sumaron. La señal de la Fase 1 detecta 5: subcuenta | No |
| Outreach | — | — | — | Confirma, no descubre: 1 respuesta entre los aprobados | No |
| OSM (POI) | — | — | — | Fase 1: 16 `google_places` tienen un POI de OSM con el mismo nombre, 8 de ellos a ≤ 50 m. Un POI no dice si el lugar es sin gluten, salvo la etiqueta `diet:gluten_free`, que no se midió | No |

**Ninguna vía de descubrimiento está hoy libre de Google:** Social, Suggestion e IM ubican sus pistas con Find Place.
Quitar Google exige sacar también `resolve_location()` de esos agentes. T6 del plan ya lo prevé: dirección propia + OSM.

### A.2 Cuántos de los 378 se habrían encontrado sin Places

| Escenario | Lugares | % | Uruguay | Argentina | Base |
|---|---:|---:|---:|---:|---|
| **Piso** (fuentes que hoy no son Search) | 47 | 12 % | 29 de 110 (26 %) | 18 de 268 (7 %) | `source` ≠ `google_places` |
| + `google_places` con habilitación IM | 50 | 13 % | 32 (29 %) | 18 (7 %) | Señal `registro_oficial` de la Fase 1 (subcuenta) |
| **Techo optimista**: + `google_places` con un perfil social cargado | ≈ 139–142 | ≈ 37 % | sin desglose | sin desglose | 92 filas con `social_url` (SQL 1a). Supone que Social las encontraría. El perfil pudo venir del campo `website` de Google, así que no prueba que Tavily las indexe |
| + OSM con `diet:gluten_free` | desconocido | — | — | — | Hay que medirlo (A.4) |

**Lectura**
- Sin Places, el descubrimiento automático habría traído entre un octavo y algo más de un tercio del mapa actual.
- **Argentina** es la más afectada: 93 % de sus lugares vino por Places.
- **Uruguay** parte de un 26–29 %. Ya tiene fuentes propias que pesan: el registro IM, el admin y la comunidad, que la app
  puede hacer crecer.

### A.3 Qué pasa con los usos de Google que no son descubrimiento

| Uso | Hoy | Sin Google |
|---|---|---|
| Find Place para ubicar pistas (Social / Suggestion / IM / `review_queue`) | Punto + `external_id` + existencia | Dirección propia + OSM (T6). El dedup pasa a hacerse por `social_url` canónica y por nombre normalizado + cercanía; `external_id` deja de llenarse en filas nuevas |
| Señal de cierre (Updater) | Details: `CLOSED_PERMANENTLY` → `discarded` | Reportes de la comunidad, rebote de outreach, sitio o cuenta inactivos. El tiempo hasta detectar un cierre puede crecer: el aviso «Reportado por la comunidad» y los reportes siguen |
| Reseñas para el Validator (C3) | En memoria | Sin reseñas de Google. **Cambia lo que ve el modelo:** por la regla vigente hace falta un A/B real (pago, con estimación y OK) |
| Bloque `ubicacion_geocode` del RUBRIC | `address_only` = no hay ficha de Google | Sin Google no hay «ficha que confirme». Revisar con el A/B cómo se expresa la evidencia de existencia sin tocar el RUBRIC; el RUBRIC solo se cambia con medición |
| «Cómo llegar» y «Ver en Google Maps» (T9) | Maps URLs sin clave | Confirmar si Maps URLs cuenta como «Core Service» (pendiente L1b). Alternativa neutra: un enlace `geo:` o Apple / OSM |

### A.4 Opciones

1. **Sin Google en el producto.**
   - Discovery: Social con OSM en lugar de Find Place, sugerencias, registros oficiales y outreach.
   - Medición nueva, gratuita: bajar los extractos OSM de Uruguay y Argentina (Geofabrik, ODbL) y contar en local los POI con
     `diet:gluten_free`. Hacerlo con Nominatim sería una consulta sistemática, prohibida por su política.
   - Costo: Tavily dentro del free tier (1.000 créditos/mes, compartido) y 0 USD de Google.
   - Consecuencia: el crecimiento automático baja, sobre todo en Argentina.
2. **Consulta a Google o a un abogado** sobre si un directorio puede licenciar Places de otra forma. No hay garantía, y Places
   UI Kit sigue siendo Places.
3. **No es opción:** investigar a mano en `google.com/maps` y copiar. Los términos para usuarios finales también prohíben
   armar una base de listados con Google Maps.

**Decisión pendiente, con fecha cercana:** el pipeline mensual vuelve a usar Places el **2026-12-01 a las 09:00 UTC**
(`agents-monthly.yml`), y `suggestions-weekly.yml` usa Find Place los lunes. Hay que decidir si se pausan Search / Updater /
Find Place antes de esa corrida o se sigue hasta cerrar T10 / T10b en Uruguay. Pausar no borra datos: es configuración del
workflow o de `targets.yaml`, por PR.

## B. Mapa de la app: MapLibre + tiles OSM

### B.1 Motor: MapLibre GL JS dentro de la WebView

| Tema | Dato | Fuente / estado |
|---|---|---|
| Versión y licencia | v6.20.0 (2026-11-27), BSD-3-Clause, fork abierto de Mapbox GL JS | Releases y README de `maplibre-gl-js` |
| Inclinación | `maxPitch: 85` en el ejemplo «3D Terrain»; `setPitch` / `setMaxPitch` | Ejemplos oficiales. El valor por defecto no se confirmó |
| Edificios 3D | Capa `fill-extrusion` sobre `building` con altura | Ejemplo «Display buildings in 3D» |
| Relieve / globo | `raster-dem` + `terrain`; `setProjection({type: 'globe'})` | Ejemplos oficiales |
| WebView | Pensado para «webview based apps» (README). La app oficial del IGN de Francia (Cartes IGN) usa MapLibre GL JS con Capacitor | Requisito de WebGL1/2 **no confirmado** |
| Plugin nativo de Capacitor | Ninguno mantenido: repositorios con 0–2 estrellas | Búsqueda en GitHub; npm no respondió |

**Recomendación técnica: MapLibre GL JS en la WebView**, no un plugin nativo.
- Mantiene «Android app = the site's files» y una sola interfaz.
- Evita el dibujo debajo de la WebView que obligaba a un QA fino con `@capacitor/google-maps`.
- El mismo código puede servir a la web y a la app. Se puede elegir mantener Leaflet/CARTO en la web (sin cambio visual) o
  migrar los dos con el mismo adaptador. Eso decide el plan de ADR-013.

### B.2 Proveedores de tiles vectoriales (precios publicados el 2026-11-29, USD)

| | MapTiler | Stadia Maps | PMTiles propio (Protomaps) |
|---|---|---|---|
| Gratis | 5.000 sesiones / 100.000 pedidos por mes. «personal, or non-commercial use», con el logo de MapTiler. Al pasarse, se corta hasta el mes siguiente | 200.000 créditos por mes. **Uso comercial no permitido** | Software y datos abiertos (OSM, ODbL); pagás el almacenamiento |
| Pago más barato | Flex: 30/mes, 25.000 sesiones y 500.000 pedidos; extra 0,15 por 1.000 pedidos | Starter: 20/mes, 1.000.000 créditos; extra 0,03 por 1.000. Standard: 80/mes, 7,5 millones | Cloudflare Workers: 5/mes con 10 millones de pedidos (+0,30 por millón). R2: almacenamiento y lecturas, sin costo de salida; tarifas de R2 no leídas |
| Cómo cuenta con MapLibre | Por pedido: 1 por tile vectorial (estilo y fuentes gratis). Las sesiones son solo con su SDK | 1 crédito por tile vectorial | Pedidos HTTP con rango al archivo `.pmtiles` |
| Offline | Términos no leídos: **no confirmado** | Caché en el dispositivo de hasta 100 MB; caché del cliente hasta 7 días o lo que digan las cabeceras; caché en servidor prohibida; requiere plan pago | Un extracto `.pmtiles` de Uruguay podría ir dentro de la app. Protomaps no documenta el uso con archivo local: **hay que probarlo** |
| 3D / relieve | Relieve incluido (inclinación limitada a 65° en sesiones). Edificios: no confirmado | Hay datos de relieve y un tutorial de edificios 3D; plan no confirmado | Capa `buildings` con `height` / `min_height`. Relieve: no incluido (DEM aparte) |
| Atribución | No confirmada en las páginas leídas (logo en el plan Free) | «© Stadia Maps © OpenMapTiles © OpenStreetMap» | OpenStreetMap (ODbL, Produced Work) |

### B.3 Costo para nuestro volumen

No hay cifras de tráfico en el repositorio (Cloudflare Analytics no se exporta). Se usan escenarios, con unos 20 tiles
vectoriales por sesión (MapTiler cita unos 4 por vista).

| Sesiones de mapa / mes | Tiles / mes | MapTiler | Stadia | PMTiles en Cloudflare |
|---:|---:|---:|---:|---:|
| 1.000 | 20.000 | 30 (Flex: el Free no es para uso comercial) | 20 (Starter) | 5 si se usa un Worker; si no, almacenamiento de R2 (centavos, no confirmado) |
| 10.000 | 200.000 | 30 | 20 | 5 |
| 100.000 | 2.000.000 | 30 + 1,5 M × 0,15/1.000 = **255** | 80 (Standard) | 5 |

CeliacMap se considera **uso comercial** porque tiene aliados (decisión de ADR-010). Eso deja afuera los planes gratuitos de
MapTiler y Stadia. Hoy la web usa CARTO raster con 1 millón de pedidos gratis por mes, compartidos.

### B.4 Mapas offline

- Es lo que más pesa al elegir proveedor. Con PMTiles, el mapa base de Uruguay puede viajar dentro de la app o bajarse una
  vez.
- No depende de los términos de un proveedor: los datos son OSM y piden atribución.
- **Falta medir:**
  - el tamaño del extracto de Uruguay entre z0 y z14 (Protomaps no da tamaños por país; el planeta pesa unos 120 GB entre z0
    y z15, y cada nivel de zoom duplica el tamaño);
  - si MapLibre GL JS lee el archivo desde el almacenamiento de la app con el protocolo `pmtiles://`.
- La regla del service worker (nunca cachear tiles en él) no cambia: el archivo offline lo maneja la app, no el SW.
- Los lugares y fichas sin señal siguen siendo un tema aparte del plan de ADR-013.

### B.5 Spike propuesto (sin publicar nada)

> Diseño detallado (emulador + Chrome con limitación de CPU, procedimiento para un teléfono real y plantilla del informe):
> [`SPIKE-maplibre-pmtiles.md`](SPIKE-maplibre-pmtiles.md).
>
> **Resultado (2026-11-29):** [`db/checks/2026-11-29-spike-maplibre.md`](../../db/checks/2026-11-29-spike-maplibre.md).
> Q1 pasa; Q2 pasa justo con CPU 4x, y con Slow 4G tarda 2,6 veces lo que el mapa actual; al mover rinde mejor que hoy.
> Sin señal funciona leyendo el archivo como Blob: el servidor de Capacitor ignora `Range`. Falta el teléfono real.
>
> **Decisión (2026-11-29):** la app usa MapLibre + PMTiles ([plan de ADR-013](PLAN-app-tiendas.md)); la web sigue con
> Leaflet: con carga diferida, el mapa tarda 8,3–8,5 s en verse con Slow 4G
> ([medición](../../db/checks/2026-11-29-spike-maplibre-carga-diferida.md)).

1. `pmtiles extract` de Uruguay desde un build de Protomaps (descarga gratuita): tamaño en z0–z12 / z14 / z15.
2. Página de prueba con MapLibre GL JS + `pmtiles://`, servida localmente:
   - estilo con los colores de marca;
   - edificios 3D en Montevideo (cobertura de alturas en OSM);
   - inclinación;
   - pines de los lugares aprobados desde Supabase;
   - clustering con la fuente GeoJSON de MapLibre.
3. La misma página dentro del APK de demo (`apps/mobile`): rendimiento en un Android real, gestos, teclado.
4. El archivo del extracto como asset o descarga de la app, para probar offline.
5. Registro del resultado en DECISIONS con números (tamaño, FPS o fluidez, memoria) antes del plan de ADR-013.
6. **Web (agregado 2026-11-29):** la misma página de prueba en Chrome y Safari de escritorio y móvil, comparada con el mapa
   actual:
   - peso de la descarga y tiempo hasta el primer mapa;
   - parecido visual con Positron;
   - teclado y lector de pantalla;
   - qué pasa sin WebGL.

### B.6 Un solo mapa: MapLibre + PMTiles también en la web (agregado 2026-11-29)

**Pedido del responsable.** Evaluar reemplazar CARTO en la web por el mismo MapLibre + PMTiles de la app, para tener un
solo mapa y no mantener un adaptador con dos implementaciones.

**Qué toca hoy el mapa web**
- Leaflet se usa solo en `js/map.js` (1.421 líneas), con unas diez llamadas a su API: `L.map`, `L.tileLayer`,
  `L.marker` + `L.divIcon`, `L.layerGroup`, `L.featureGroup`, `L.latLngBounds` y `L.circle` (el radio de «Cerca mío»).
- Lo demás (filtros, ficha, ranking, chat, «Cerca mío») llega al mapa por eventos (`celiacmap:open-place`) y no conoce
  Leaflet.
- Dos tests simulan Leaflet: `frontend_explorer` y `frontend_nearby`.

| | **A. Web con CARTO, app con MapLibre** | **B. Un solo mapa: MapLibre + PMTiles en las dos** |
|---|---|---|
| Código | Un adaptador en `js/` con dos implementaciones: Leaflet raster y MapLibre vectorial. Cada función nueva del mapa se hace dos veces | Una implementación. `js/map.js` cambia de motor una vez; no hace falta adaptador |
| Esfuerzo inicial (orientativo, jornadas de 6 h) | Adaptador + implementación MapLibre para la app: 4–7 | Spike compartido 2–3, más migrar `js/map.js` (pines como `Marker` HTML o capa GeoJSON con clustering, ficha, encuadre, círculo de «Cerca mío») y los mocks de los tests: 5–8 |
| Mantenimiento | Dos motores, dos estilos y dos juegos de tests; diferencias visuales entre web y app | Uno |
| Aspecto | La web no cambia; la app se ve distinta (vectorial) | La web cambia de raster Positron a vectorial. El sabor «light» de Protomaps se le parece; el spike lo compara |
| Peso | Leaflet, unos 150 KB, sin WebGL | MapLibre GL JS, unos 800 KB minificado + CSS, y **necesita WebGL**. Sin WebGL hay que mostrar un aviso y la búsqueda o lista sin mapa (plan B del spike) |
| Mosaicos | CARTO (web, PWA y APK suman la misma cuota) y PMTiles (app) | PMTiles propio para todo: un archivo UY (+ AR) en Cloudflare R2, servido por un Worker |
| Offline | Solo la app | La app, y la web podría hacerlo más adelante. El service worker sigue sin cachear mosaicos (regla vigente) |
| Privacidad | CARTO recibe la IP y la zona que se mira (política §3.9) | Cloudflare, que ya es proveedor por la analítica, recibe esos pedidos. CARTO sale de la política; hay que actualizar §3.9 y §7 |
| Atribución | «© OpenStreetMap © CARTO» en la web; OSM en la app | «© OpenStreetMap» en todos lados (más Protomaps, opcional). La regla vigente de no quitar la atribución de CARTO/OSM pasa a aplicarse a OSM |
| Dependencia | La cuota y el precio de CARTO | Solo almacenamiento y Worker propios; no hay un proveedor del que depender |

**Costo mensual de los mosaicos (USD)**

Sumando web, PWA y app. Supuestos:
- CARTO comercial gratis hasta 1 millón de pedidos por mes y después 500/mes hasta 10 millones
  ([plan móvil](PLAN-mobile-app.md) §17).
- Workers: 5/mes con 10 millones de pedidos.
- Las tarifas de R2 (almacenamiento y lecturas) no se leyeron; con un archivo de pocos GB son centavos, a confirmar.

| Pedidos de mosaicos por mes | A: CARTO en la web + PMTiles en la app | B: PMTiles en las dos |
|---:|---:|---:|
| 200.000 | 0 + ~5 | ~5 |
| 1.000.000 | 0 (al tope) + ~5 | ~5 |
| 2.000.000 | **500** + ~5 | ~5 |
| 10.000.000 | 500 + ~5 | ~5–8 |

Los raster de CARTO cuentan más pedidos por vista que los vectoriales: el mismo tráfico llega antes al tope.

**Riesgos de B**
- **Tamaño del archivo.** Argentina es grande; con z0–z14 y sobre-zoom el archivo baja mucho. Lo mide el spike.
- **WebGL obligatorio.** Navegadores viejos o sin aceleración quedan con un plan B sin mapa.
- **Primer mapa más pesado.** Más bytes en la primera carga; después, el navegador los guarda en su caché normal.
- **Cambio visual en la web.** El sitio público cambia de aspecto: es una decisión del responsable, no un detalle técnico.

**Recomendación:** **B, un solo mapa**, si el spike confirma estas tres cosas:
1. que el archivo de UY + AR entra en un tamaño razonable;
2. que el primer mapa carga en un tiempo parecido al actual en un teléfono medio;
3. que el estilo se acerca a la identidad actual.

Elimina el adaptador y la doble implementación que ADR-013 asumía, deja a la web fuera de la cuota de CARTO y deja todo
listo para el uso offline. Si el spike falla en alguno de esos puntos, A sigue siendo viable, con un costo de mantenimiento
mayor.

## C. Qué decidir

1. **Descubrimiento:** opción A.4-1 (sin Google en el producto) o consulta (A.4-2). Si se elige la primera, en qué orden
   salen Search, Find Place, Updater y las reseñas del Validator. Las reseñas exigen un A/B real.
2. ~~**Corrida del 2026-12-01:** pausar o no los usos de Places antes de esa fecha.~~ **Decidido el 2026-11-29:** se pausan
   solo los pasos que usan Google (`config/google_pause.py`, PR #82).
3. **Mapa de la app:** MapLibre GL JS en la WebView con PMTiles propio (recomendado: offline y costo fijo bajo) o con
   Stadia / MapTiler. Si sí, el spike B.5 va antes del plan de ADR-013.
4. **Web:** mantener Leaflet/CARTO (sin cambio visual) o migrar también a MapLibre con el mismo motor que la app. B.6
   recomienda un solo mapa si el spike pasa sus tres condiciones.
5. **ADR-012 y ADR-013:** cuándo se reescriben con estas decisiones. Este documento no los toca.

## Fuentes

- Términos de Maps Platform §3.2.3: lectura del responsable, 2026-11-29. Detalle en
  [licencias](../legal/licencias-geocodificacion.md) §5.
- MapLibre:
  - <https://maplibre.org/maplibre-gl-js/docs/>
  - <https://github.com/maplibre/maplibre-gl-js/releases>
  - [ejemplo de edificios 3D](https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/)
  - [ejemplo de relieve](https://maplibre.org/maplibre-gl-js/docs/examples/3d-terrain/)
  - <https://github.com/IGNF/cartes-ign-app>
- MapTiler:
  - <https://www.maptiler.com/cloud/pricing/>
  - [pedidos y sesiones](https://docs.maptiler.com/guides/maps-apis/maps-platform/tile-requests-and-map-sessions-compared/)
- Stadia Maps:
  - <https://stadiamaps.com/pricing/>
  - [términos de servicio](https://stadiamaps.com/terms-of-service/) (vigentes desde el 2026-11-09)
  - <https://docs.stadiamaps.com/attribution/>
- Protomaps:
  - <https://docs.protomaps.com/>
  - [descargas](https://docs.protomaps.com/basemaps/downloads)
  - <https://docs.protomaps.com/pmtiles/>
  - <https://docs.protomaps.com/deploy/>
  - [Cloudflare](https://docs.protomaps.com/deploy/cloudflare)
