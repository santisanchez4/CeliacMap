# Informe: prueba de MapLibre + PMTiles (2026-11-29)

**Diseño:** [SPIKE-maplibre-pmtiles.md](../../docs/plans/SPIKE-maplibre-pmtiles.md). **Decide:** la recomendación B.6 de la
[evaluación](../../docs/plans/EVAL-descubrimiento-y-mapa-app.md) (un solo mapa con MapLibre + PMTiles en la web y en la
app) y el mapa de la app de ADR-013.
**Código de la prueba:** rama `spike/maplibre-pmtiles` (`spike/maplibre/`). No se mergea; lo descargado y pesado está en
`.gitignore`. **Capturas:** [`spike-maplibre/`](spike-maplibre/).
**Costo:** 0 USD. No hubo llamadas a Google, Anthropic ni Tavily, ni escrituras en ninguna base. La única lectura de
producción fue un `GET` de los aprobados con la clave anónima, el mismo que hace el sitio.

## Marcas de origen

| Marca | Qué es |
|---|---|
| **[PC]** | Medido en la PC: tamaños de archivo y KB transferidos |
| **[CHR-4x] / [CHR-6x]** | Chrome 158 de escritorio con modo dispositivo Pixel 7 (412 × 915, DPR 2,625, táctil) y la CPU limitada a 4x o 6x |
| **[EMU]** | Emulador `CeliacMap_Pixel` (Android 16, WebView 133). **GPU por software:** `-gpu swiftshader_indirect`, porque el AVD tiene la aceleración apagada; WebGL corre en «Google SwiftShader». Es solo referencia |
| **[REAL — PENDIENTE]** | Necesita un teléfono real ([procedimiento](../../docs/plans/SPIKE-maplibre-pmtiles.md#5-pendiente-de-un-teléfono-real-procedimiento-para-cuando-haya-uno-prestado)) |

**PC:** AMD Ryzen 7 7730U con Radeon Graphics integrada, 15,3 GB de RAM.

**Versiones:**
- `maplibre-gl` 6.20.0, `pmtiles` 4.5.0 y `@protomaps/basemaps` 5.7.2, todas BSD-3;
- CLI `pmtiles` 1.31.2;
- build de Protomaps del 2026-11-28 (versión 4.15.2).

**Línea de base:** el mapa actual, Leaflet 1.9.4 + CARTO Positron con 378 pines sin agrupar, como lo dibuja `js/map.js`.
Las dos páginas usan los mismos `places.json` local, encuadre inicial y recorrido.

**Cómo se midió Chrome**
- `spike/maplibre/bench-runner.mjs` maneja Chrome por el protocolo de DevTools.
- Red con los valores de DevTools: Fast 4G = 165 ms de latencia y 9 Mbps; Slow 4G = 562,5 ms y 1,6 Mbps. Caché desactivada.
- 5 corridas por combinación; se informa la mediana y, entre paréntesis, el peor valor.
- El servidor local sirve con `Range` y gzip, como lo harían Pages o un CDN.
- MapLibre lee `uy-ar-z15.pmtiles` por rangos, a través de la red emulada.
- Hubo un intento sin resultado, en la primera corrida (arranque en frío de Chrome); se repitió.
- **Corrección:** la primera tanda de Leaflet hacía el recorrido un nivel de zoom más alejado, porque Leaflet cuenta el zoom
  con mosaicos de 256 px y MapLibre con 512 px. Se corrigió (zoom + 1) y se repitieron las 20 corridas de Leaflet; abajo van
  las corregidas.

## Resultados

| Métrica | MapLibre [CHR-4x] | MapLibre [CHR-6x] | Leaflet [CHR-4x] | Leaflet [CHR-6x] | [EMU] (ref.) | Teléfono real | Umbral | ¿Pasa? |
|---|---|---|---|---|---|---|---|---|
| Archivo UY z14 / UY z15 [PC] | 91,9 MB / 201,4 MB | | — | — | — | — | UY z14 ≤ 150 MB | ✅ |
| Archivo UY + AR z14 / z15 [PC] | 1,13 GB / 2,32 GB | | — | — | — | — | UY + AR z14 ≤ 1,5 GB | ✅ |
| Primer mapa útil, Fast 4G (s) | **2,91** (2,98) | 3,27 (3,55) | 1,13 (1,15) | 1,33 (1,35) | 5,46 en frío / 3,92 en caliente¹ | [REAL — PENDIENTE] | ≤ 3 s con 4x | ✅ justo (❌ con 6x) |
| Primer mapa útil, Slow 4G (s) | 9,12 (9,28) | 9,51 (9,71) | 3,50 (3,51) | 3,67 (3,71) | — | [REAL — PENDIENTE] | — | 2,6 veces más lento que hoy |
| KB transferidos para la primera vista [PC]² | 721: JS 340, mosaicos 158, fuentes 143, lugares 38, otros 42 | igual | 250: JS 45, mosaicos 160, lugares 38, otros 7 | igual | — | — | — | — |
| KB de mosaicos en el recorrido de 60 s [PC] | 7.961 | 7.243 | 12.084 | 13.472 | — | — | — | menos que hoy |
| FPS al mover: mediano / p5 | **60 / 33** (60 / 29) | 55 / 22 (51 / 18) | 41 / 27 (36 / 24) | 24 / 15 (23 / 15) | 22 / 15 | [REAL — PENDIENTE] | mediana ≥ 30 | ✅ (mejor que hoy) |
| Tareas largas al mover: cantidad / máx. (ms) | 0 / 99 | 5 / 104 | 14 / 99 | 158 / 190 | 20 / 81 | [REAL — PENDIENTE] | ≤ 200 ms | ✅ |
| Tareas largas al cargar: cantidad / máx. (ms) | 5 / 268 | 8 / 407 | 4 / 142 | 4 / 211 | 6 / 846 | [REAL — PENDIENTE] | — | carga más pesada |
| Heap JS al cargar / después de 60 s (MB) | 19,6 / 52 (99,5) | 19,3 / 70,8 (106,5) | 2,9 / 5,9 (6,5)³ | 2,9 / 5,9 (6,8)³ | 12,8–13,6⁴ | [REAL — PENDIENTE] | ≤ 150 MB | ✅ |
| Memoria total de la app (PSS, MB) | — | — | — | — | 95,6 al cargar / 199,9 después del recorrido⁵ | [REAL — PENDIENTE] | — | ref. |
| F1–F9 | ver §2 | | | | ver §2 | [REAL — PENDIENTE] | sin bloqueantes | ✅ con 2 pendientes |
| Sin señal (Q7) | — | — | — | — | ✅ con la variante Blob; ❌ servido directo por Capacitor | [REAL — PENDIENTE] | se ve UY | ✅ condicionado (§3) |

1. App de prueba en el emulador, variante Blob. La lectura del archivo entero tarda 2,8 s en frío y 1,4 s en caliente; es
   el costo de esa variante, no de MapLibre.
2. Medido en las corridas Slow 4G, que no hacen el recorrido. Los mosaicos de PMTiles vienen comprimidos dentro del
   archivo.
3. El heap JS de Leaflet no incluye las imágenes de los mosaicos raster (memoria de imagen y de GPU), así que no es
   comparable uno a uno con MapLibre.
4. `performance.memory` en la WebView está cuantizado sin la bandera de memoria precisa.
5. Incluye el Blob de 92 MB de la variante sin señal.

## 2. Funcionalidad (Prueba A)

| # | Qué | Resultado | Dónde |
|---|---|---|---|
| A0 | WebGL | WebGL 2 en el emulador con SwiftShader. El renderizador es «Android Emulator OpenGL ES Translator (Google SwiftShader)» | [EMU] |
| A1 | Chrome del emulador | **No se hizo.** Al abrir Chrome por primera vez pide aceptar sus términos de servicio, y eso le corresponde al responsable. A2 cubre lo mismo dentro de la app | [EMU] |
| F1 | Mapa base con nombres en español | ✅ Montevideo, Maldonado, Fray Bentos y Buenos Aires (Palermo). Una sola advertencia: falta el ícono `townhall` en el sprite v4 (cosmético) | [EMU] · [CHR] |
| F2 | Estilo frente al mapa actual | Capturas en los mismos encuadres: [inicio](spike-maplibre/chr-inicio-maplibre-vs-leaflet.jpg), [Montevideo](spike-maplibre/chr-montevideo-maplibre-vs-leaflet.jpg), [Ciudad Vieja](spike-maplibre/chr-ciudadvieja-maplibre-vs-leaflet.jpg), [Buenos Aires](spike-maplibre/chr-buenosaires-maplibre-vs-leaflet.jpg). MapLibre queda más cálido, con el fondo `#fdfaf5` y los parques verdes; muestra íconos de lugares de OSM que Positron no tiene. **Q5 lo juzga el responsable** | [CHR] |
| F3 | 378 pines agrupados al alejar | ✅ Grupos con el número, y se separan al acercar | [EMU] · [CHR] |
| F4 | Tocar un pin abre la ficha; Atrás la cierra | ✅ Con toque real en el emulador; Atrás cierra la ficha y la app sigue abierta | [EMU] |
| F5 | Gestos | ✅ Arrastrar y doble toque, con `adb input`. **Pellizcar, rotar e inclinar con dos dedos: pendiente.** `adb` no hace multitáctil; se prueba a mano con Ctrl + clic en el emulador, o en el teléfono real | [EMU] · [REAL — PENDIENTE] |
| F6 | Edificios 3D | ✅ Se dibujan a z16 con 60° ([captura](spike-maplibre/emu-ficha-y-edificios-3d.jpg)). OSM tiene huecos: en la vista de Ciudad Vieja, 23 de 41 edificios tienen altura; en Pocitos, 16 de 29 (con el archivo z14 sobre-ampliado). Sin altura se dibujan a 6 m | [EMU] |
| F7 | «Cerca mío» | ✅ en [CHR]: ubicación simulada en Pocitos y toque real; el mapa va al punto, aparece el marcador y no queda nada en `localStorage` ni en `sessionStorage` ([captura](spike-maplibre/chr-cerca-mio.jpg)). En [EMU] la lectura expira: el emulador tiene apagado el proveedor de ubicación por red, y el sitio pide `enableHighAccuracy: false`. Con precisión alta la lectura llega. Le pasa igual al mapa actual, no es de MapLibre | [CHR] · [EMU] |
| F8 | Atribución visible sin tocar nada | ✅ «Protomaps © OpenStreetMap» abajo a la derecha, en una línea a 412 px | [EMU] · [CHR] |
| F9 | Sin WebGL | ✅ Chrome con `--disable-webgl --disable-3d-apis`: se ven el aviso y la lista de los 378 lugares ([captura](spike-maplibre/chr-sin-webgl.jpg)) | [CHR] |

## 3. Sin señal y el archivo dentro de la app (Q7)

- **Servido directo, no funciona.** El servidor local de Capacitor contesta los pedidos con `Range` con un 206 y el
  `Content-Range` correcto, pero manda el archivo entero (92 MB) en cada pedido. Resultado: el mapa base no aparece
  («Failed to fetch») y el heap JS sube a 190 MB ([captura, izquierda](spike-maplibre/emu-rango-ignorado-vs-blob.jpg)).
- **Variante Blob, funciona.** La app lee el archivo una vez como Blob y le sirve los rangos a PMTiles.
  - Con modo avión y la app reabierta, se ven el mapa base y los pines en Montevideo, Maldonado y Fray Bentos a z10–14
    ([captura](spike-maplibre/emu-sin-senal-montevideo-maldonado-fraybentos.jpg)).
  - Costo: la lectura inicial (2,8 s en frío) y la memoria de la app, que lleva el Blob.
- **APK:**
  - 94,5 MB con el extracto de Uruguay z14, contra 5,1 MB de la app normal;
  - Gradle comprime el `.pmtiles` dentro del APK y gana solo un 4 %. Comprimido, el archivo no admite acceso aleatorio.
- **Para el plan de ADR-013:** con el archivo dentro de la app hacen falta tres cosas:
  1. guardar `.pmtiles` sin comprimir (`noCompress`);
  2. una lectura por rangos del lado nativo: un manejador de pedidos en el shell de Capacitor, o una fuente de PMTiles
     que lea por rangos con un plugin;
  3. decidir si el archivo va en el APK (+88 MB) o se baja en el primer uso.

  Ninguna de las tres está hecha: es una decisión de diseño.

## 4. Atribución: qué exigen OSM y Protomaps, y cómo quedaría

**Qué exige cada fuente**

| Fuente | Qué exige | ¿Obligatorio? |
|---|---|---|
| **OpenStreetMap** (ODbL; los mosaicos de Protomaps son una «Produced Work» de OSM) | El crédito «OpenStreetMap» («© OpenStreetMap» vale) visible **sin interactuar con el mapa**, en una esquina, con un enlace o un camino a `https://www.openstreetmap.org/copyright`. Puede achicarse después de una interacción o a los 5 s solo si sigue a mano (un botón «i» o «Acerca de»). En una app vale un aviso de inicio, si el enlace queda en un lugar fácil de encontrar. Fuente: OSMF Attribution Guidelines | **Sí** |
| **Protomaps** (proyecto, estilo y build) | Pide que se le dé crédito, y dice que no es obligatorio. Código BSD-3: hay que conservar el aviso de licencia en lo que se distribuye. Diseño del mapa: CC0. Si se publicara un fork modificado o una API de mosaicos, no puede llamarse «Protomaps» | Crédito: pedido. Aviso BSD: sí |
| **ESA WorldCover** (capa `landcover` del estilo, con colores de bosque y pastizal a zoom bajo) | CC BY 4.0: si la capa se muestra, hay que darle crédito | Sí, si se usa la capa |
| **Natural Earth** | Dominio público; no pide crédito | No |
| **Fuentes Noto** (`basemaps-assets`) | SIL OFL: el texto de la licencia acompaña a las fuentes que se distribuyen | Sí, al distribuirlas (app) |
| **Íconos** (sprite, derivado de `tangrams/icons`) | MIT: conservar el aviso | Sí, al distribuirlos |
| **MapLibre GL JS, pmtiles, fflate** | Conservar los avisos (BSD-3 y MIT) en lo que se distribuye | Sí |

**Cómo quedaría en la web**
- Control de atribución de MapLibre abajo a la derecha, **sin compactar**, con este texto:
  `Protomaps © OpenStreetMap`, donde «OpenStreetMap» enlaza a `openstreetmap.org/copyright` y «Protomaps» a
  `protomaps.com`.
  - Es el mismo lugar que ocupa hoy «© OpenStreetMap © CARTO».
  - En la prueba entra en una línea a 412 px.
- Si se deja la capa `landcover`, se agrega «ESA WorldCover»; si no, se saca la capa del estilo y la línea queda como está.
- Los avisos BSD, MIT y OFL van en los archivos que se publican (las librerías los traen). En el pie o en Términos se
  agrega una línea «Datos del mapa: © OpenStreetMap (ODbL)».
- La regla vigente del sitio («la atribución de CARTO/OSM no se quita nunca») pasaría a decir «la de OpenStreetMap no se
  quita nunca». La de CARTO deja de aplicar solo si CARTO deja de usarse.

**Cómo quedaría en la app**
- El mismo control sobre el mapa, visible sin tocar nada; la [captura del emulador](spike-maplibre/emu-sin-senal-montevideo-maldonado-fraybentos.jpg)
  muestra cómo queda.
- Una entrada «Licencias y datos del mapa» en el menú de la app, con:
  - el crédito a OpenStreetMap y el enlace a la página de copyright;
  - los textos de ODbL (enlace), BSD-3 (MapLibre, Protomaps, pmtiles), MIT (íconos, fflate), OFL (fuentes) y, si se usa,
    CC BY 4.0 (ESA WorldCover).
- Sin señal, el enlace no abre, pero el crédito sigue visible en el mapa; la guía no pide más para este caso.

## 5. Conclusión

**Condiciones de B.6, con los datos de [CHR], [EMU] y [PC]:**
- **Q1, tamaño: ✅**
  - Uruguay z14: 92 MB.
  - Uruguay + Argentina z14: 1,13 GB.
  - A z15 los archivos se duplican largo: 201 MB y 2,32 GB.
- **Q2, primer mapa útil: ✅ justo, solo con CPU 4x.**
  - 2,91 s de mediana con 4x (peor corrida 2,98 s) y 3,27 s con 6x.
  - Con Slow 4G tarda 9,1 s, contra 3,5 s del mapa actual. El peso viene de la cadena de pedidos con latencia alta:
    JS → estilo → encabezado y directorio del PMTiles → mosaicos → fuentes. En la web es el riesgo principal.
  - Mitigaciones a medir antes de decidir la web:
    - cargar el mapa solo cuando su sección entra en pantalla (en el landing no es lo primero);
    - `modulepreload` del JS;
    - menos rangos de fuentes;
    - el `.pmtiles` en un CDN.
- **Q3 y Q4, fluidez y memoria: ✅ y mejor que hoy al mover.**
  - Mediana de 60 FPS contra 41 de Leaflet.
  - Ninguna tarea larga de más de 200 ms al mover.
  - Heap de 106 MB como máximo.
- **Q5, estilo:** lo decide el responsable con las capturas.
- **Q6 a Q8:** sin bloqueantes en la WebView del emulador. Pendientes: los gestos de dos dedos y «Cerca mío» dentro del
  emulador.

**Condicionado a [REAL]**
- el rendimiento con la GPU de un teléfono (el emulador por software dio 22 FPS, y no decide);
- la memoria total de la app con el mapa;
- los gestos con dedos reales;
- el arranque, la batería y la temperatura.

**Para el plan de ADR-013 (recomendación, sin aplicar)**
- MapLibre + PMTiles sirve para la app y su uso sin señal en Uruguay. Para producción falta resolver la lectura por rangos
  del lado nativo y el `noCompress` (§3).
- Antes de una tienda: el tamaño (APK de 94,5 MB con el mapa adentro, o descarga en el primer uso) y la pantalla de
  licencias (§4).
- Para la web, B.6 sigue condicionado a Q2 en redes lentas: conviene medir las mitigaciones antes de cambiar el mapa del
  sitio.

**Limpieza hecha**
- El emulador quedó con la app normal reinstalada (0.1.0, como estaba), sin el permiso de ubicación de una sola vez que se
  dio para F7, fuera del modo avión y cerrado.
- No se tocaron el `.bat` ni el AVD.
- El servidor local está detenido.
- Siguen en la PC, ignorados por git: `spike/maplibre/data/` (los recortes ocupan 3,7 GB), `node_modules/`, `vendor/` y
  `fonts/`.
  - El §7 del diseño dice borrarlos al terminar. Se conservan hasta que el responsable revise el informe, porque la prueba
    con el teléfono prestado los usa.
  - Se borran cuando lo diga.
