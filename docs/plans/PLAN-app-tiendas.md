# Plan de la app en tiendas (ADR-013)

**Fecha:** 2026-11-29. **Estado:** **aprobado el 2026-12-03** con las decisiones D1–D8 (§10). ADR-013 pasó a
**Aceptado** con los cambios de §2, ajustados por D8 (2D, sin edificios 3D). A0 aplicado; sigue A1. Lo que dicen los §2–§7
como propuesta quedó decidido como indica §10.
**Base:**
- [ADR-013](../architecture/ADR-013-app-tiendas-mapa-google.md), [ADR-010](../architecture/ADR-010-mobile-strategy.md) y el
  [plan móvil](PLAN-mobile-app.md);
- el [plan de datos propios](PLAN-datos-propios.md), §12;
- la [evaluación](EVAL-descubrimiento-y-mapa-app.md) y el [informe de la prueba MapLibre](../../db/checks/2026-11-29-spike-maplibre.md).

**Decisiones del responsable que este plan toma como dadas (2026-11-29):**
1. **App:** MapLibre GL JS + PMTiles. **Web:** sigue con Leaflet + CARTO hasta decidir con la medición de carga diferida.
2. **Sin mapa offline en la v1.** El APK no trae mapas: la app pide los mosaicos por partes a un `.pmtiles` publicado, así
   que no hace falta un lector nativo por rangos. Solo los lugares y sus fichas quedan en el teléfono para verse con mala
   señal, respetando la regla del service worker.
3. Sin la capa `landcover`. El crédito sobre el mapa es «Protomaps © OpenStreetMap», con enlace a
   `openstreetmap.org/copyright`.
4. El estilo (Q5) lo juzga el responsable con las capturas del PR #85.

**Referencia de experiencia:** iOverlander y Park4night. Se toman solo como patrón:
- mapa a pantalla completa;
- agrupación de pines;
- botones flotantes;
- hoja inferior.

No se copian sus colores, íconos ni estilo: la app usa la identidad de CeliacMap (paleta y tipografías de `CLAUDE.md`). Las
capturas de referencia no entran al repo.

## 1. Requisitos de experiencia (del responsable)

| # | Requisito | Cómo lo cumple el plan |
|---|---|---|
| a | Abre directo en el mapa a pantalla completa, centrado en Uruguay, sin portada | §4.1: `app.html` arranca en la pestaña Mapa con los límites de Uruguay |
| b | Dos tipos de pin distinguibles **por forma o ícono**, no solo por color. Agrupación con número al alejar | §4.2 |
| c | Botones flotantes (mi ubicación, filtros, lista), ficha en hoja inferior, barra inferior Mapa · Lista · Sugerir · Más | §4.1 y §4.3 |
| d | Ubicación solo «mientras se usa la app», nunca en segundo plano; el permiso se pide al tocar «Ver lugares cerca tuyo» | §5.1 |
| e | Punto azul con seguimiento continuo **solo con el mapa visible**: propuesta de regla, tests y privacidad, sin aplicar | §5.2 |
| f | Sin publicidad | §4.4 |
| g | Mapa offline por región: mejora futura | §9 |

## 2. Cambios propuestos a ADR-013 (a aplicar con el OK)

| Punto de ADR-013 | Hoy dice | Propuesta |
|---|---|---|
| Decisión 1 | Adaptador con Leaflet en la web y Google Maps nativo en la app (`@capacitor/google-maps`) | MapLibre GL JS + PMTiles en la app. La lógica común (filtros, etiquetas, búsqueda, ficha, «Cerca mío», distancias) sale de `js/map.js` a módulos compartidos; la web sigue con Leaflet. **Sin plugin nativo de mapas** |
| Decisión 2 | Mapa estilo GPS de Google, 3D donde Google lo tenga | Estilo propio sobre Protomaps («light» con la paleta del sitio, sin `landcover`). ~~Inclinación y edificios 3D desde OSM~~: **D8 lo dejó en 2D**, sin edificios 3D ni inclinación por defecto |
| Decisión 4 | El mapa base de Google necesita conexión | El mapa base necesita conexión; los lugares y fichas ya cargados se ven con mala señal (§6) |
| Decisión 5 | «Cerca mío»: una lectura al tocar; la capa de seguimiento de Google, apagada | La propuesta de §5.2, si el responsable la aprueba; si no, una lectura por toque como hoy |
| Decisión 8 | Google como proveedor del mapa en la política | El servidor de mosaicos (§3) y Protomaps / OSM como fuentes del mapa |
| Estado | No se publica hasta completar la Fase 4 de ADR-012 | La opción del §12 del plan de ADR-012 (§8 de este plan) |
| Fases | Fase 0 = spike del plugin de Google | La Fase 0 ya se hizo con MapLibre (informe del 2026-11-29) |
| Consecuencias | Sin offline; Google recibe el uso del mapa | Sin offline en la v1; el servidor de mosaicos recibe la IP y la zona mirada; no hay costo por carga dentro del plan gratuito (§3) |

## 3. Mosaicos: dónde se publica el `.pmtiles`

GitHub Pages no sirve: tiene un tope de 100 MB por archivo y el extracto no se debe guardar en git.

| Opción | Costo | A favor | En contra |
|---|---|---|---|
| **Cloudflare R2 + dominio propio** (p. ej. `mapa.celiacmap.org`) | 0 USD dentro del plan gratuito: 10 GB de almacenamiento y 10 M de lecturas por mes, sin costo de salida | Rango y CORS configurables; UY z15 (201 MB) y UY + AR z15 (2,32 GB) entran; el DNS de `celiacmap.org` ya está en Cloudflare (verificado el 2026-11-29) | Hay que crear una cuenta y una clave de subida (las hace el responsable) |
| API alojada de Protomaps | Plan gratuito para uso no comercial | Sin infraestructura | El programa de aliados puede volverlo «comercial»; depende de un tercero |
| MapTiler / Stadia | Desde ~USD 20–30/mes al pasar el plan gratuito | Sin infraestructura | Costo por uso; el estilo es de ellos |

**Recomendación:** R2. Los límites del plan gratuito se revalidan al crear la cuenta.
- **Contenido:** el extracto **UY + AR z15** (2,32 GB) desde la v1, porque la app muestra los dos países (decisión del
  responsable, 2026-12-04). El de **UY z15** (201 MB, publicado en A1) queda mientras alguna versión de la app lo use.
- **z14 o z15 para UY + AR (propuesta del 2026-12-04).** Los dos recortes ya existen en la PC, del build de Protomaps del
  2026-11-28 (el mismo del archivo de Uruguay publicado), con el área `-73.6,-55.1,-53.0,-21.7`:

  | | UY + AR z14 | UY + AR z15 |
  |---|---|---|
  | Tamaño | 1,13 GB (2.509.973 mosaicos) | 2,32 GB (10.036.485 mosaicos) |
  | R2, almacenamiento | 0 USD: 11 % de los 10 GB gratuitos | 0 USD: 23 % (25 % mientras conviva con el de UY) |
  | R2, lecturas | Iguales hasta zoom 14. Más cerca se estiran los mosaicos de z14, sin pedidos nuevos | Iguales hasta zoom 14. Más cerca pide los de z15: unos pocos más por vista, lejos de los 10 M |
  | Carga | Casi igual: PMTiles lee el encabezado, el directorio raíz (1,3 KB) y solo los mosaicos de la vista | La medida: el primer mapa útil de la prueba se midió con este archivo, 2,69 s en el A03 con Fast 4G simulada y 2,58 s con Wi-Fi ([informe §6](../../db/checks/2026-11-29-spike-maplibre.md)); directorio raíz de 4 KB |
  | Detalle a nivel cuadra | Uruguay **pierde** el nivel z15 que tiene hoy | Igual que hoy en Uruguay, y lo mismo en Buenos Aires y el resto de Argentina |
  | Subida | 1,13 GB | 2,32 GB, unas 440 partes de 5 MiB con rclone; a 20 Mbps de subida, unos 15 minutos |

  **Recomendado: z15.** Cuesta lo mismo (0 USD), su tiempo de carga ya está medido en el teléfono real y no le quita
  detalle a Uruguay. El costo es solo el archivo más grande en cada actualización (cada 3–6 meses). Tarea A1b.
- **Configuración:**
  - CORS limitado a `https://localhost` (la app de Capacitor) y `https://celiacmap.org`;
  - `Cache-Control` largo y un nombre versionado por fecha del build (`uy-20261128.pmtiles`);
  - las fuentes y el sprite van **dentro de la app** (≈ 0,9 MB), así las etiquetas no dependen de la red.
- **Estimación de uso:** con 1.000 personas × 10 sesiones × 60 pedidos de mosaicos son unos 600.000 pedidos por mes, lejos
  de los 10 millones gratuitos. Un tope y una alerta de facturación se configuran al crear la cuenta.
- **Actualización:** un script local (`scripts/update_map_tiles.py`, con `--dry-run`) recorta el build de Protomaps y lo
  sube. Corre a mano, con OK, cada 3–6 meses; nunca en CI.
- **Pendiente del responsable:** crear la cuenta y el bucket. La cuenta, la clave y la subida son acciones suyas o con su
  «dale».

## 4. La app: pantallas y componentes

### 4.1 Estructura

**Una página nueva del sitio, `app.html`** (decisión D2, §10).
- Es la entrada de la app y reutiliza los módulos de `js/` y `css/`.
- También se publica en la web (`celiacmap.org/app.html`, sin enlazar desde la portada), así no existe código que solo
  corra en la app, salvo `native.js`.
- Cambia la regla «Android app = the site's files … never a second UI» (texto en §7).

**Mapa a pantalla completa**
- Arranca en los límites de Uruguay.
- Atribución abajo a la derecha, sin compactar.

**Botones flotantes**
- Arriba a la derecha, en columna: **Mi ubicación**, **Filtros** y **Lista**.
- Redondos, de 48 px como mínimo, con la paleta del sitio (`#fffdf9` con borde `#2d6a4f`).

**Barra inferior: Mapa · Lista · Sugerir · Más**

| Pestaña | Qué tiene |
|---|---|
| **Mapa** | El mapa con los botones flotantes |
| **Lista** | Los lugares visibles o filtrados, con la distancia si hay ubicación activa. Mismo orden y etiquetas que la web |
| **Sugerir** | El formulario A actual (`suggest.js` + `kitchen.js`) |
| **Más** | Ranking, opiniones, asistente (chat), reportar un dato, idioma, «Cómo leer las etiquetas», privacidad, términos, «Licencias y datos del mapa» y contacto |

- Los aliados no van en la v1: `PARTNER_PROGRAM` sigue en `false` (ver §4.4).
- **Botón Atrás (Android):** cierra en orden la hoja inferior, los filtros y el teclado, y vuelve a la pestaña Mapa. En
  Mapa, minimiza la app. Se extiende `native.js`.

**Tipografía:** Playfair Display para títulos y DM Sans para el resto, como el sitio. Las fuentes van dentro de la app; hoy
el sitio las pide a Google Fonts.

### 4.2 Pines (requisito b)

| Etiqueta pública | Forma | Ícono | Color (refuerzo, no única señal) |
|---|---|---|---|
| «Espacio 100% sin gluten» | **cuadrado redondeado** | «100» en blanco, en negrita | verde `#176b4d` |
| «Tiene opciones sin gluten» | **círculo** | un punto blanco al centro | ámbar `#a4670f` |
| Aviso de la comunidad (`community_warning_at`) | la forma de su etiqueta | «!» en blanco | rojo `#b42318` |
| Grupo | círculo más grande | el número | verde `#2d6a4f` |

- **Sin la espiga tachada:** es una marca registrada de asociaciones celíacas y daría a entender una certificación.
- **Sin escudos ni tildes:** sugieren «seguro» o «verificado».
- **Sin estrellas:** sugieren una calificación.
- **Leyenda:** las dos formas aparecen en Filtros y en «Cómo leer las etiquetas», con el alcance de cada etiqueta, como en
  la web.
- **Contraste:** ≥ 3:1 contra el fondo del mapa.
- **Toque:** el área es de 44 px aunque el pin dibuje 24–28 px.
- **Agrupación:** se mantiene la de la prueba (`clusterMaxZoom` 11, radio 40); los parámetros finales se ajustan en QA.
- **Dibujo:** los pines son una capa de símbolos con dos íconos, no marcadores DOM; así se mantuvieron los 60 FPS de la
  prueba.

### 4.3 Ficha como hoja inferior

- Se abre al tocar un pin o un ítem de la lista.
- Tres alturas: asomada (nombre + etiqueta), media y completa. Se cierra deslizando hacia abajo, con Atrás, **al tocar el
  mapa fuera de la ficha y al tocar «Cerca mío»**. En el teléfono real la tarjeta de la prueba quedaba abierta: la de un
  lugar de Montevideo seguía a la vista mientras se miraba Fray Bentos ([informe §6](../../db/checks/2026-11-29-spike-maplibre.md)).
- **Contenido v1, definido por el responsable el 2026-12-03, todo gratis:**
  - nombre y etiqueta con su texto de alcance, como en la web;
  - aviso de la comunidad, si lo hay;
  - dirección corta: calle y número + ciudad, sin «Departamento de…, Uruguay» ni la ciudad repetida;
  - botones «Cómo llegar» · «Ver en Google Maps» (Maps URLs, sin clave ni `place_id`; L1b sigue abierta) ·
    Instagram o sitio web, este último solo con fuente propia, según ADR-012;
  - teléfono y horarios solo si tienen fuente propia;
  - votos y opiniones de la comunidad, y «Reportar o recomendar»;
  - distancia en línea recta, si «Cerca mío» está activo.
- **Nada de la ficha es Premium.** Un Premium futuro sería solo comodidad (§9).
- El texto público sigue sin «seguro», «verificado» ni «validado» (`frontend_public_copy.test.js` se extiende a
  `app.html`).
- No tapa la atribución: con la hoja abierta, la atribución sube por encima de ella.

### 4.4 Sin publicidad (requisito f)

- Sin SDK de anuncios, sin banners y sin lugares destacados pagos sobre el mapa.
- Los aliados (ADR-009) no son publicidad en el mapa, pero la v1 de la app no los muestra. Sumarlos después es una decisión
  aparte.
- Test estático: `app.html` no carga scripts de terceros fuera de la lista permitida (hoy, ninguno).

## 5. Ubicación

### 5.1 Permiso al tocar (requisito d)

- **Nada al abrir:** no se pide permiso ni se lee la ubicación.
- **El pedido:** «Mi ubicación» y «Ver lugares cerca tuyo» (en Lista) abren primero la explicación que ya existe. Recién al
  confirmar se pide el permiso del sistema.
- **Android:**
  - `ACCESS_COARSE_LOCATION` y `ACCESS_FINE_LOCATION`, el sistema ofrece «Solo esta vez» y «Mientras se usa la app»;
  - **nunca** `ACCESS_BACKGROUND_LOCATION` ni un servicio en primer plano.
- **iOS:** solo `NSLocationWhenInUseUsageDescription`, nunca «Always».
- **Si se rechaza:** el mapa, la lista y la búsqueda funcionan igual, con la opción de elegir una ciudad (como hoy).

### 5.2 Propuesta: punto azul continuo solo con el mapa visible (requisito e, **no se aplica sin OK**)

**Texto propuesto para «Reglas vigentes → Frontend»**, en reemplazo de «Location only on tap, in memory»:

> **Location in memory, foreground only** [«Cerca mío»; app ADR-013]: on the web, one `getCurrentPosition` per tap, no
> `watchPosition`. In the app, after the person taps «Mi ubicación» / «Ver lugares cerca tuyo» and grants «while using the
> app», one `watchPosition` may run **only while the Map tab is visible**, only to move the blue dot and recompute
> straight-line distances on the device. It stops (`clearWatch`) on leaving the Map tab, when the app goes to the
> background or the screen locks (`visibilitychange` / `pagehide`; A6 dropped Capacitor `pause`), and on «Quitar mi ubicación»;
> reopening the map does not restart it without a new tap. The position is never stored, sent (backend, chat, model,
> events, logs) or written to the DOM beyond the dot's on-screen position; no prefetch of tiles around it; never
> `ACCESS_BACKGROUND_LOCATION` / «Always». `tests/frontend_nearby.test.js` and `tests/frontend_app_location.test.js`
> guard it.

**Tests nuevos** (`tests/frontend_app_location.test.js`, con linkedom y un `navigator.geolocation` falso, como los de hoy):
1. Al cargar `app.html`: 0 llamadas a `getCurrentPosition` y a `watchPosition`, y 0 pedidos de permiso.
2. Antes de la explicación no hay lectura. Después del toque y la confirmación, se abre **un** `watchPosition`.
3. Nunca hay más de un seguimiento activo (dos toques no abren dos).
4. Cambiar a Lista, Sugerir o Más, `visibilitychange` a oculto o `pagehide` (el `pause` de Capacitor quedó fuera en A6): `clearWatch`
   con el id correcto, el punto se quita y una posición que llega tarde se ignora.
5. Volver a la pestaña Mapa **no** reabre el seguimiento sin un toque nuevo.
6. «Quitar mi ubicación»: `clearWatch`, se borran el punto y las distancias, y el foco vuelve al botón.
7. Fuga: la posición no aparece en pedidos, almacenamiento, eventos, mensajes del chat ni atributos del DOM. Es la misma
   batería `LEAK` del test actual, aplicada al camino continuo.
8. Guardia estática:
   - `watchPosition` aparece una sola vez y solo en el módulo de mapa de la app;
   - cada `watchPosition` tiene su `clearWatch`;
   - `js/map.js` (la web) sigue sin `watchPosition`;
   - el resto de `js/` no toca `geolocation`.
9. `frontend_mobile.test.js`: el `AndroidManifest.xml` no tiene `ACCESS_BACKGROUND_LOCATION` ni
   `FOREGROUND_SERVICE_LOCATION`; el `Info.plist`, cuando exista, no tiene `NSLocationAlways*`.

**Cambio propuesto en la política de privacidad, §3.10** (texto nuevo; va en la próxima versión publicada, coordinada con
el borrador v1.2 de aliados):

> Solo si tocás «Mi ubicación» o «Ver lugares cerca tuyo» y lo aceptás, tu dispositivo le da tu ubicación a CeliacMap. En
> la web la usamos **una vez** por toque. En la app, mientras el mapa está en pantalla, tu teléfono la actualiza para mover
> el punto azul y recalcular las distancias; el seguimiento se apaga al pasar a otra pestaña, al bloquear la pantalla, al
> salir de la app o al tocar «Quitar mi ubicación», y no vuelve a encenderse sin que lo pidas. La usamos únicamente en tu
> dispositivo: **no la guardamos** y **no la enviamos** a CeliacMap, al chat ni al sistema de inteligencia artificial. La
> app nunca usa tu ubicación en segundo plano. Al mostrar el mapa de tu zona, el servidor de las imágenes del mapa recibe
> los pedidos de esa zona, como con cualquier zona que mires, y por eso puede deducir aproximadamente qué zona estás
> viendo.

También cambian:
- **§3.9 y §7:** proveedores. En la app, el servidor de mosaicos (Cloudflare) y Protomaps / OSM como fuente de datos, sin
  CARTO; Google Fonts, solo en la web.
- **§3.7:** lo que queda en el teléfono (los lugares guardados, §6).

## 6. Lugares y fichas con mala señal

- **Qué se guarda:** la última lista de aprobados de Uruguay con las **mismas columnas públicas** que lee el mapa, con su
  fecha, en IndexedDB de la WebView.
  - Lo hace un módulo nuevo, `js/places-store.js`.
  - Ningún dato de la persona.
- **Service worker:** no cambia. La app no lo usa (`WEB_ONLY_FILES`), y en la web la regla sigue: nunca cachea lugares,
  Supabase, chat, mosaicos ni ubicación.
- **Al abrir:**
  1. se muestra lo guardado al instante;
  2. se pide la lista nueva;
  3. si llega, se reemplaza.

  Sin señal se ve el aviso «Lugares guardados el <fecha>; pueden no estar al día», y el mapa base puede faltar.
- **Las opiniones** (`community_opinions`) y el ranking necesitan red en la v1.
- **Regla propuesta (Reglas vigentes → Frontend):**

  > **App places snapshot** [ADR-013]: the app may keep the last approved-places list — only the `PLACES-PUBLIC-COLUMNS`
  > it reads, with its date — in IndexedDB via `js/places-store.js`, shown with its date when offline. Never the service
  > worker, never location, form input, chat or any personal data.

- **Tests:**
  - lo guardado tiene exactamente las columnas públicas;
  - la guardia estática de ubicación se extiende: `places-store.js` no toca `geolocation`;
  - el service worker sigue sin cachear lugares (`frontend_pwa.test.js`).
- **L7, replanteado y analizado el 2026-12-03** ([licencias](../legal/licencias-geocodificacion.md) §3.1). Las coordenadas
  ya se publican por la web y la API pública, así que la pregunta es si publicar coordenadas geocodificadas con OSM obliga
  al share-alike, por cualquier vía.
  - **Conclusión:** entra en el puerto seguro de la guía de la OSMF, con tres condiciones: de OSM solo nombres,
    direcciones y coordenadas; nunca un barrido de todos los objetos de un tipo; y atribución.
  - **No bloquea A7.**

## 7. Reglas vigentes que cambian (textos propuestos, sin aplicar)

1. **Android app = the site's files** → «La app abre `app.html`, una página del sitio publicada también en la web, que
   reutiliza los módulos de `js/` y `css/`; código solo de la app únicamente en `native.js`. Permisos: internet y ubicación
   en primer plano. Ningún SDK, plugin ni baliza sin decisión; el APK / AAB se compila localmente, firmado con la clave
   fuera del repo, nunca en CI.»
2. **Technical Scope:** MapLibre GL JS + `pmtiles` + `@protomaps/basemaps` (todas BSD-3) pasan a ser excepciones
   aprobadas, junto a Leaflet y el acceso REST de Supabase.
   - Van fijadas por versión y copiadas en `assets/vendor/`, con sus licencias.
   - La app no depende de un CDN para arrancar.
3. **Atribución** → «La atribución de OpenStreetMap no se quita nunca: en la web, la de CARTO / OSM; en la app,
   "Protomaps © OpenStreetMap" con enlace a `openstreetmap.org/copyright`, visible sin tocar el mapa, más "Licencias y datos
   del mapa" en Más.»
4. **«Cerca mío»** → §5.2, si se aprueba.
5. **Snapshot de lugares** → §6.

## 8. Países y publicación (revisado el 2026-12-04)

**Decidido por el responsable (2026-12-04):** la app muestra Uruguay y Argentina, como la web, sin filtro de países.
Necesita el recorte UY + AR en R2 (§3, A1b, hecha el 2026-12-07) y ampliar el paneo a toda Argentina (A1c). La app sigue
abriendo con Uruguay entero (decidido 2026-12-07).

**Decidido por el responsable (D9, 2026-12-07): opción B con la mitigación.** La app se publica cuando ADR-012 esté
completo para Uruguay. Los lugares argentinos se muestran como en la web, pero la ficha de la app no muestra su teléfono,
horarios ni sitio web hasta que Argentina termine su migración. Requisito y test en A1c (§11).

Las opciones, como se plantearon el 2026-12-04, con 110 lugares aprobados en Uruguay y 268 en Argentina (71 %):
- **Opción A: esperar ADR-012 también para Argentina** (T10, T10b, T11 y T12 sobre las filas argentinas).
  - A favor: ubicación y contacto con fuente propia en los dos países. La garantía de fuente propia de la ficha (A5) vale
    para todo lo que muestra la app, y la app en tiendas no muestra datos que hoy vienen de Google.
  - En contra: retrasa la publicación. Argentina tiene unas 2,5 veces las filas de Uruguay.
- **Opción B: publicar con ADR-012 completo para Uruguay**, asumiendo que los lugares argentinos siguen pendientes de
  migración, como ya pasa en la web.
  - A favor: publica antes, con el mismo contenido que la web.
  - En contra: la garantía de fuente propia de la ficha vale solo para Uruguay. En Argentina, teléfono, horarios, sitio
    web y ubicación pueden seguir viniendo de Google.
  - Mitigación (elegida): hasta que Argentina termine ADR-012, la ficha de la app no muestra teléfono, horarios ni sitio
    web de los lugares de Argentina. Sin cambio de base: es una regla del código de la app.

## 9. Fuera de la v1

- **Mapa offline por región:**
  - descargar «Uruguay» desde Más;
  - necesita el lector nativo por rangos y `noCompress` (informe §3);
  - va en una versión posterior.
- Cuentas, pagos, notificaciones, fotos, analítica con SDK, aliados en la app.
- **Premium (futuro, sin decidir):** solo comodidad: mapa offline, planificador de viaje, avisos, favoritos. La
  información de los lugares (etiqueta, dirección, contacto, opiniones, «Cómo llegar») es siempre gratis (§4.3).
- Mapas 3D fotorrealistas.
- «Buscar en esta zona» con consultas al servidor: la lista se filtra en el teléfono.

## 10. Decisiones del responsable (tomadas el 2026-12-03)

| # | Decisión | Qué se decidió |
|---|---|---|
| D1 | Publicación por país (§8) | **Sí.** Uruguay se publica al terminar ADR-012 para los lugares de Uruguay; Argentina sigue en paralelo. **Revisada el 2026-12-04:** la app muestra Uruguay y Argentina; la condición de publicación pasa a D9 |
| D2 | `app.html` como página del sitio (§7.1) | **Sí**, con `<meta name="robots" content="noindex">` |
| D3 | Dónde publicar el `.pmtiles` (§3) | **Cloudflare R2** con `mapa.celiacmap.org`. La cuenta y la alerta de facturación las crea el responsable |
| D4 | Punto azul continuo (§5.2) | **Sí**, con las condiciones de §5.2: solo con el mapa visible, nunca sale del teléfono, no se guarda, se apaga al salir del mapa |
| D5 | Lugares guardados en IndexedDB (§6) | **Sí.** L7 replanteado y analizado: no bloquea A7 (§6) |
| D6 | Pines (§4.2) | **Sí:** cuadrado verde `#176b4d` con «100» y círculo ámbar `#a4670f` con punto. El ámbar se mantiene para que las dos etiquetas se distingan claramente. Excepción a «no amber» en `CLAUDE.md`: el ámbar solo para la etiqueta «Tiene opciones sin gluten» (pines, leyenda y su chip o etiqueta, en web y app). La web ya lo usaba así. Contraste ≥ 3:1 verificado (mínimo 3,16:1) |
| D7 | iOS | **Después de Android**; el entorno de build se decide en la Fase 5 |
| D8 | Estilo del mapa (Q5) | **El de la prueba**: capturas `chr-cerca-mio`, `chr-buenosaires`, `chr-ciudadvieja`, `chr-montevideo` y `emu-sin-senal`. 2D, sin edificios 3D y sin inclinación por defecto, norte arriba (rotación permitida con brújula). Íconos de puntos de interés **solo con zoom alto, a nivel cuadra** (opción B). Pines de CeliacMap siempre por encima de cualquier ícono del mapa, con las formas de D6. **Antes de cerrar A4:** capturas de Montevideo, Ciudad Vieja y Fray Bentos para el responsable |
| D9 | Publicación con Argentina visible (§8) | **Opción B con la mitigación (2026-12-07).** Se publica cuando ADR-012 esté completo para Uruguay. Los lugares argentinos se ven como en la web, pero la ficha de la app no muestra su teléfono, horarios ni sitio web hasta que Argentina termine su migración (A1c) |

**Contraste de los pines contra el estilo efectivo** (los colores que redefinió la prueba más los de «light» 5.7.2 que
quedan), medido el 2026-12-03:

| Pin | Mínimo sobre superficies | Sobre agua `#cfe0e3` | Sobre líneas finas (límites, vías) |
|---|---|---|---|
| 100 `#176b4d` | 4,41 (túneles `#d5d5d5`) | 4,75 | 2,95–3,07 |
| Opciones `#a4670f` | **3,16** (túneles) | 3,41 | 2,12–2,21 |
| Aviso `#b42318` | 4,48 (túneles) | 4,83 | 3,00–3,12 |
| Grupo `#2d6a4f` | 4,35 (túneles) | 4,69 | 2,92–3,04 |

- Todos superan 3:1 sobre todas las superficies.
- Sobre las líneas finas, el borde `#fffdf9` de 2 px del pin lo separa del fondo. Se mantiene en A4.
- El texto blanco sobre el pin da 4,64:1 sobre el ámbar y más de 6:1 sobre los demás.
- Sin edificios 3D (D8), la extrusión `#e4d9c8` de la prueba sale del estilo.

## 11. Tareas

| # | Rama | Qué | Verificación |
|---|---|---|---|
| A0 ✅ | `docs/adr-013-maplibre` | Aplicar §2 en ADR-013 y §7 en `CLAUDE.md` / DECISIONS, con D1–D8 (2026-12-03) | Tests de docs y tamaño de `CLAUDE.md` |
| A1 ✅ | (operación) | Cuenta y bucket R2, CORS, subida de `uy-20261128.pmtiles` (D3), con los comandos literales y el «dale». Hecho el 2026-12-03 con rclone y un token del bucket solo, ya borrado | `curl` con `Range` desde la PC y, en lugar del emulador, desde la app en un teléfono real; CORS con origen `https://localhost` ([informe §6](../../db/checks/2026-11-29-spike-maplibre.md)) |
| A2 ✅ | `refactor/map-core` | Sacar de `js/map.js` lo común: etiquetas (`safetyGroup`), filtros, búsqueda, ficha, distancias. La web no cambia | Los tests de frontend de hoy pasan sin cambios de comportamiento; prueba en navegador real |
| A3 ✅ | `feat/app-shell` | `app.html`: mapa a pantalla completa, botones flotantes, barra inferior, Atrás en `native.js`, MapLibre en `assets/vendor/`. Lista, Sugerir y Más quedan como esqueleto; «Mi ubicación» solo avisa (A6) | Tests nuevos de estructura (pestañas, foco, Atrás) y de texto público; prueba en el emulador |
| A4 ✅ | `feat/app-map-pins` | Estilo de D8 (2D, norte arriba con brújula, íconos del mapa base solo con zoom alto), pines de D6 por encima de todo, agrupación, leyenda y atribución. **El punto de ubicación no tapa grupos ni pines**: en el teléfono real tapó el número de un grupo, porque en la prueba es un marcador DOM; va como capa del mapa, con el orden o el estilo que deje leer el número (junto con A6) | Tests de capas (filtro por etiqueta, 2 íconos, aviso, orden de capas, punto de ubicación debajo de los números de los grupos); contraste ≥ 3:1; **capturas de Montevideo, Ciudad Vieja y Fray Bentos para el responsable antes de cerrar** |
| A5 (PR #95, en revisión) | `feat/app-place-sheet` | Ficha en hoja inferior con el contenido v1 del §4.3, lista, enlaces de «Cómo llegar». La ficha se cierra al tocar el mapa fuera de ella y al tocar «Cerca mío». **Pines en el mismo punto (decidido 2026-12-03, A4):** si el toque encuentra más de un pin en su cuadrado de 44 px y el mapa ya no puede acercarse más (o los puntos coinciden), la misma hoja muestra una lista «N lugares en este punto», con la forma de cada etiqueta, y un toque abre su ficha; el pin de arriba lleva una marca chica (borde doble o el número) para que se note que hay otro debajo. Con los datos del 2026-12-03 son 5 pares a menos de 14 m | Tests de apertura y cierre (incluidos esos dos casos); lista de pines del mismo punto (dos pines a 0 m y a 12 m, la marca del pin de arriba); dirección corta sin departamento ni país; teléfono, horarios y sitio web solo con fuente propia; prueba con toque real (regla de navegador real) |
| A6 ✅ | `feat/app-location` | §5.1 y, si se aprueba D4, §5.2 con sus tests. **Hecho así (2026-12-07):** la ubicación vive en `js/app-location.js`, no en el módulo del mapa, y no se usa el `pause` de Capacitor, que Android también dispara bajo su diálogo de permiso ([DECISIONS](../DECISIONS.md#a6-la-ubicación-en-la-app-punto-azul-con-el-mapa-visible-distancias-y-lista-ordenada-2026-12-07)). La posición se pasa en memoria a la ficha y a la Lista con el evento `celiacmap:app-position` (`null` al apagar), que A5 ya escucha. El punto de ubicación respeta el orden de capas de A4. **«Cerca mío» responde al toque:** estado «Buscando tu ubicación…» desde el toque, sin lanzar otra búsqueda mientras tanto; mensaje claro si falta el permiso, si falla o si vence el tiempo; acepta una posición reciente del sistema (`maximumAge` de ~1 minuto: la guarda el sistema, no la app). En el A03 la primera lectura del spike tardó 5,9 s sin ninguna señal en pantalla y el error se descartaba en silencio ([informe §6](../../db/checks/2026-11-29-spike-maplibre.md)) | `frontend_app_location.test.js` (incluidos el estado de búsqueda, los tres mensajes y que un segundo toque no duplique la búsqueda); manifiesto sin permisos de segundo plano; emulador con ubicación simulada; en el teléfono, el punto no tapa el número de un grupo cercano y la respuesta al toque se ve enseguida |
| A7 ✅ | `feat/app-snapshot` | §6, después de L7. **Hecho así (2026-12-07, decisión del responsable):** la copia guarda solo los lugares de los países migrados (`MIGRATED_COUNTRIES`, hoy Uruguay, la misma lista que oculta el contacto en la ficha); Argentina se ve solo con conexión. Vence a los 30 días y se borra; sin conexión y vencida, un aviso en lugar de los lugares ([DECISIONS](../DECISIONS.md#a7-copia-de-los-lugares-de-uruguay-en-la-app-indexeddb-30-días-y-argentina-solo-en-línea-2026-12-07)) | Tests del snapshot; modo avión en el emulador |
| A8 ✅ | `feat/app-more-suggest` | **Hecho así (2026-12-07, decisiones del responsable):** Sugerir con el formulario A de la web (mismo `suggest.js` / `kitchen.js`); Más con idioma, leyenda, privacidad, términos, contacto, «Licencias y datos del mapa» y versión; la metodología espera una versión pública, y ranking, opiniones, asistente y reportar un dato quedan para otra tarea ([DECISIONS](../DECISIONS.md#a8-pestañas-sugerir-y-más-en-la-app-y-atribución-fija-del-mapa-2026-12-07)). Plan original: pestaña Más (ranking, opiniones, asistente, idioma, legales, licencias del mapa) | Tests de enlaces; ES / EN |
| A9 ✅ | `feat/app-legal` (#102) | **Hecho así (2026-12-07):** política y términos v1.2 desde la v1.1.3 / v1.1.1, los borradores de aliados pasan a v1.3, ficha y formulario de Play en `docs/legal/ficha-google-play.md`, copias de seguridad y traspaso excluidos en el manifiesto ([DECISIONS](../DECISIONS.md#a9-política-y-términos-v12-para-la-app-ficha-de-google-play-y-sin-copias-de-seguridad-2026-12-07)). Plan original: política (§5.2, §3.7, §3.9, §7), términos, «Licencias y datos del mapa», ficha de datos de Play | Revisión del responsable; versión y fecha nuevas |
| A10 ✅ | `feat/app-qa` (#103) | **Hecho así (2026-12-08):** QA en el Galaxy A03 con el APK de `main`: gestos, ubicación con apps recientes y pantalla dividida, copias de seguridad, repaso con datos y sin conexión. Tres errores arreglados con su test: el doble toque sobre un pin ya no abre la ficha, el mapa vuelve a encuadrar Uruguay en cada cambio de tamaño mientras no se movió, y la brújula pasa a 44 px. La rotación se mantiene (D8) ([DECISIONS](../DECISIONS.md#a10-qa-de-la-app-en-el-galaxy-a03-tres-errores-arreglados-2026-12-08)). Plan original: emulador y teléfono prestado: el §5 de la prueba MapLibre más la lista de la app. Rendimiento y memoria ya medidos en un Galaxy A03, el peor caso (informe §6, 2026-12-03); faltan 4G real, sin señal y batería sin USB. **Gestos con la app final en un teléfono real** (no se evaluaron en la prueba): pellizcar para acercar y alejar sin tirones, rotar con dos dedos con la brújula respondiendo y volviendo al norte, y tamaño de toque de los pines (se aciertan con el dedo, también con varios juntos). **Visto en A4 (Galaxy A03):** un pin en el borde derecho puede quedar debajo de los botones flotantes (decidir si el mapa reserva ese margen o los botones se achican), y un doble toque sobre un pin acerca el mapa y además abre su ficha (decidir si el primer toque espera al segundo antes de abrirla). **Visto en A5:** abierta con la pantalla apagada, Uruguay quedó corrido hacia el sur; con la pantalla prendida entra entero (decidir si se vuelve a encuadrar al primer `resize` mientras el mapa no se movió) | Informe con las marcas [EMU] / [REAL]; una fila por gesto con ✅ / ❌ |
| A1b ✅ | (operación) | Subir el recorte UY + AR z15 (`uy-ar-20261128.pmtiles`, 2.320.348.969 bytes, MD5 `7a40fcf3eb8de32409ef0f63f78a7c21`, ya en `spike/maplibre/data/`) a R2 con rclone y `Cache-Control: public, max-age=31536000, immutable`. El token nuevo, solo de `celiacmap-mapa`, lo crea el responsable; comandos literales, `--dry-run` y «dale». **Hecha el 2026-12-07:** token `celiacmap-mapa-upload-uyar`, ya borrado; `uy-20261128.pmtiles` queda en el bucket como respaldo | Tamaño, `rclone hashsum MD5` (la subida es multiparte: el ETag no es el MD5), 206 con `Range`, cabecera `PMTiles`, CORS como en A1 |
| A1c ✅ | `feat/app-uy-ar-map` | `TILES_URL` al archivo nuevo, `MAX_BOUNDS` que cubra toda Argentina (de La Quiaca a Tierra del Fuego, `[[-74.0, -55.5], [-50.5, -21.0]]`). **La app sigue abriendo con Uruguay entero**, como hasta ahora (decidido 2026-12-07, en lugar del encuadre de la web), y el test de Mercator sigue igual. Sin filtro de países. **Contacto de Argentina oculto (D9):** `country` entra en la lectura de la app (ya está en el grant público); `js/app-sheet.js` tiene una lista cerrada de países migrados a ADR-012 (hoy `["Uruguay"]`) y solo para esos muestra teléfono, horarios y sitio web. Un lugar de otro país o sin país no los muestra; nombre, dirección, etiqueta, «Cómo llegar», «Ver en Google Maps» e Instagram / Facebook (`social_url`, la cuenta oficial, no contenido de Google) siguen. La web y el chat no cambian. Argentina entra en la lista cuando termine su migración | Tests; en `frontend_app_sheet.test.js`, un lugar de Argentina con teléfono, horarios y sitio web no muestra ninguno de los tres, uno de Uruguay los muestra y uno sin país no los muestra; en el A03, capturas de Uruguay al abrir, Buenos Aires con mapa de fondo, Mendoza y la ficha de un lugar argentino sin contacto |
| A11 (PR en revisión) | `feat/app-play` | **Hecho así (2026-12-08):** AAB 1.0.0 con clave de subida propia (`npm run build:bundle`, se detiene sin la clave), gráficos en `docs/legal/play/` y la lista de Play Console en `docs/runbooks/play-console.md`. **D9:** se deja lista la prueba cerrada; producción espera a ADR-012 Uruguay ([DECISIONS](../DECISIONS.md#a11-todo-listo-para-la-prueba-cerrada-de-google-play-y-producción-después-de-adr-012-uruguay-2026-12-08)). La carga en Play la hace el responsable. La ficha de la app deja de mostrar votos y opiniones (entraron con A5 por error); **vuelven como tarea propia**, con política, formulario de datos y clasificación juntos. Pendiente: capturas nuevas de las fichas 03 y 04. Plan original: cuenta de Play como persona física (USD 25), prueba cerrada (12 personas durante 14 días) y producción, cuando ADR-012 esté completo para Uruguay y A1c esté mergeada (D9) | Cada paso con el OK; nada se publica sin «dale» |
| A12 | — | iOS (D7): fase posterior. Argentina ya se ve desde la v1 (§8) | — |

**Orden:**
1. A0;
2. A1 y A2 en paralelo;
3. A3;
4. A4 y A5;
5. A6;
6. A7 y A8;
7. A9;
8. A10;
9. A11.

En paralelo corre ADR-012 para Uruguay (T10, T10b, T11, T12). A11 espera a las dos cosas. A1b y A1c no dependen de ese
orden; A1c va antes de A11 (D9).

## 12. Costos

| Concepto | Costo |
|---|---|
| MapLibre, PMTiles, Protomaps (build), fuentes Noto | 0 (licencias abiertas) |
| Cloudflare R2 (mosaicos) | 0 dentro del plan gratuito (§3); tope y alerta al crear la cuenta |
| Google Play | USD 25, una vez |
| Apple Developer | USD 99 por año, recién en la Fase iOS |
| Llamadas pagas (Google, Anthropic, Tavily) | Ninguna nueva. El chat de la app usa la misma función y los mismos límites que la web |

## 13. Riesgos

- **Carga en redes lentas:** la prueba dio 9,1 s hasta el primer mapa útil con Slow 4G en Chrome.
  - En la app pesa menos, porque el JS, las fuentes y el sprite van dentro del APK; solo los mosaicos viajan.
  - Se mide en A10 contra el umbral de 3 s del plan móvil.
- **GPU real:** el emulador por software no decide. El rendimiento en un teléfono queda [REAL — PENDIENTE] hasta A10.
- **Huecos de OSM:** alturas de edificios y nombres de calles en ciudades chicas. Se puede contribuir a OSM, fuera de este
  plan.
- **Dependencia de R2:** si el servidor de mosaicos falla, se ven los pines y la lista sin mapa base. Se muestra un aviso y
  se puede cambiar de proveedor sin tocar la app (la URL va en la configuración).
- **ODbL del snapshot:** L7 (§6).
