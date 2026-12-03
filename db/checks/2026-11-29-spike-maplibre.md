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
| **[REAL]** | Teléfono real, 2026-12-03: Samsung Galaxy A03 (SM-A035M), **gama baja, referencia del peor caso**. App de prueba en la WebView, mapa leído de R2, Wi-Fi sin limitar. Detalle en §6 |
| **[REAL + red simulada]** | El mismo teléfono y la misma app, con el throttling de DevTools («Fast 4G» / «Slow 4G») aplicado a la WebView desde la PC. No es una red 4G de verdad: falta repetir con una SIM con datos |
| **[REAL — PENDIENTE]** | Necesita un teléfono real ([procedimiento](../../docs/plans/SPIKE-maplibre-pmtiles.md#5-pendiente-de-un-teléfono-real-procedimiento-para-cuando-haya-uno-prestado)) y todavía no se midió |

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
| Primer mapa útil, Fast 4G (s) | **2,91** (2,98) | 3,27 (3,55) | 1,13 (1,15) | 1,33 (1,35) | 5,46 en frío / 3,92 en caliente¹ | **2,69** (3,10) [REAL + red simulada]; Leaflet 1,16 (1,25). Con Wi-Fi: 2,58 (3,17) [REAL]⁶ | ≤ 3 s con 4x | ✅ justo (❌ con 6x); ✅ en la app [REAL] |
| Primer mapa útil, Slow 4G (s) | 9,12 (9,28) | 9,51 (9,71) | 3,50 (3,51) | 3,67 (3,71) | — | **3,68** (3,72) [REAL + red simulada]; Leaflet 3,36 (3,38) | — | web: 2,6 veces más lento que hoy; app: casi igual que Leaflet⁶ |
| KB transferidos para la primera vista [PC]² | 721: JS 340, mosaicos 158, fuentes 143, lugares 38, otros 42 | igual | 250: JS 45, mosaicos 160, lugares 38, otros 7 | igual | — | — | — | — |
| KB de mosaicos en el recorrido de 60 s [PC] | 7.961 | 7.243 | 12.084 | 13.472 | — | — | — | menos que hoy |
| FPS al mover: mediano / p5 | **60 / 33** (60 / 29) | 55 / 22 (51 / 18) | 41 / 27 (36 / 24) | 24 / 15 (23 / 15) | 22 / 15 | **60 / 60** [REAL], en las 15 corridas; Leaflet 53 / 19 | mediana ≥ 30 | ✅ (mejor que hoy) |
| Tareas largas al mover: cantidad / máx. (ms) | 0 / 99 | 5 / 104 | 14 / 99 | 158 / 190 | 20 / 81 | 0 / 0 [REAL]; Leaflet 1 / 61 | ≤ 200 ms | ✅ |
| Tareas largas al cargar: cantidad / máx. (ms) | 5 / 268 | 8 / 407 | 4 / 142 | 4 / 211 | 6 / 846 | 5 / 291 [REAL]; Leaflet 3 / 128 | — | carga más pesada |
| Heap JS al cargar / después de 60 s (MB) | 19,6 / 52 (99,5) | 19,3 / 70,8 (106,5) | 2,9 / 5,9 (6,5)³ | 2,9 / 5,9 (6,8)³ | 12,8–13,6⁴ | 13,6 / 13,6 [REAL]⁴; Leaflet 9,5 / 9,5⁴ | ≤ 150 MB | ✅ |
| Memoria total de la app (PSS, MB) | — | — | — | — | 95,6 al cargar / 199,9 después del recorrido⁵ | **171 / 214** (175 / 217) [REAL]; Leaflet 228 / 458 (229 / 477) | — | ✅ menos de la mitad que Leaflet al mover |
| Arranque en frío de la app (`am start -W`, s) | — | — | — | — | — | 1,28 (1,30) [REAL]; la app normal 0.1.0: 1,03 (1,55) | — | ✅ el mapa no cambia el arranque nativo |
| F1–F9 | ver §2 | | | | ver §2 | F1 y F8 ✅ [REAL]; ficha (F4) y F7 ✅ a mano; F3, F5 y el toque de los pines, en A10 (§6) | sin bloqueantes | ✅ con 2 pendientes |
| Sin señal (Q7) | — | — | — | — | ✅ con la variante Blob; ❌ servido directo por Capacitor | [REAL — PENDIENTE] | se ve UY | ✅ condicionado (§3) |

1. App de prueba en el emulador, variante Blob. La lectura del archivo entero tarda 2,8 s en frío y 1,4 s en caliente; es
   el costo de esa variante, no de MapLibre.
2. Medido en las corridas Slow 4G, que no hacen el recorrido. Los mosaicos de PMTiles vienen comprimidos dentro del
   archivo.
3. El heap JS de Leaflet no incluye las imágenes de los mosaicos raster (memoria de imagen y de GPU), así que no es
   comparable uno a uno con MapLibre.
4. `performance.memory` en la WebView está cuantizado sin la bandera de memoria precisa.
5. Incluye el Blob de 92 MB de la variante sin señal.
6. En la app, el JS, el estilo, las fuentes y los lugares vienen dentro del APK; por la red pasan solo los rangos del
   PMTiles. Por eso la red lenta pesa mucho menos que en la web: en el A03 lo que más pesa es la CPU. La columna [REAL]
   mide desde que empieza a cargar la página del mapa, igual que [CHR]; desde que se toca el ícono hay que sumar ~1,5 s
   (§6). Mediana de 3 corridas en Wi-Fi y de 2 por perfil simulado; entre paréntesis, la peor.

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

**Condicionado a [REAL]** (medido el 2026-12-03 en un Galaxy A03, §6)
- ✅ el rendimiento con la GPU de un teléfono: 60 / 60 FPS al mover, contra 53 / 19 de Leaflet (el emulador por
  software dio 22 FPS y no decide);
- ✅ la memoria total de la app con el mapa: 214 MB después del recorrido, contra 458 MB de Leaflet;
- ✅ el arranque: 1,28 s, igual que la app normal; el mapa útil llega ~2,6 s después (Wi-Fi);
- los gestos con dedos reales: la ficha y «Cerca mío» funcionan, con ajustes para A4–A6 (§6); pellizcar, rotar y el
  tamaño de toque de los pines no se evaluaron en la prueba y se prueban en A10 con la app final;
- pendiente: 4G real (sin SIM con datos), sin señal (Q7) en el teléfono, y batería y temperatura en 5 minutos de uso
  sin USB.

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

## 6. Teléfono real: Galaxy A03 (2026-12-03)

**Equipo.** Samsung Galaxy A03 (SM-A035M), **gama baja: se toma como referencia del peor caso**. Android 13 (parche
2025-08-01); chip Unisoc T616 según `ro.soc.model`; GPU Mali-G57 (WebGL 2); 3,5 GB de RAM; pantalla 720 × 1600, viewport
384 × 781 a DPR 1,875. Chrome 158.0.8127.94 y Android System WebView 158.0.8127.46. Conectado por USB a la PC (cargando),
batería 83–85 %.

**Archivo.** El extracto `uy-z15` publicado en R2 (A1 del [plan](../../docs/plans/PLAN-app-tiendas.md)):
`https://mapa.celiacmap.org/uy-20261128.pmtiles`, 201.381.103 bytes, MD5 `c46cbffe42eea7a1821bdd25e32ef3ee`,
`Cache-Control: public, max-age=31536000, immutable`.

**Range desde la app.** Desde la WebView de la app debug normal (origen `https://localhost`): `bytes=0-126` → 206, 127
bytes, firma `PMTiles` versión 3, `ETag` igual al MD5; `bytes=100000000-100065535` → 206, 65.536 bytes. El CORS del bucket
expone solo `etag`, así que desde JS `Content-Range` se lee `null`. A `pmtiles` 4.5.0 no le hace falta: lo lee solo ante
un 416 en el primer pedido (archivo de menos de 16 KB); para el resto usa `Content-Length` y el `ETag`.

**Cómo se midió**
- **App de prueba**, sin commit: la app debug actual con la página del spike (`index.html` y `leaflet.html` de la rama
  `spike/maplibre-pmtiles`) dentro del APK. A `app.js` se le agregó en una copia el parámetro `src`, que reemplaza la URL
  del PMTiles local por la de R2. El APK no lleva el archivo de mosaicos. Misma firma de depuración que la app instalada;
  al terminar se reinstaló el APK que había, desde un respaldo hecho con `adb pull`.
- **Por qué no en Chrome.** El procedimiento del §5 del diseño corre `?bench=1` en Chrome con `adb reverse`. Con el
  archivo en R2 no se puede: el CORS del bucket admite solo `https://localhost` (la app) y `https://celiacmap.org`, y la
  página serviría desde `http://localhost:8765`.
- **Cada corrida:** app cerrada (`am force-stop`), caché HTTP de la WebView vaciada por DevTools
  (`Network.clearBrowserCache`), arranque en frío con `am start -W`, conexión a la WebView con `adb forward` al socket
  `webview_devtools_remote_<pid>`, `dumpsys meminfo` al marcar «useful» y después del recorrido de 60 s, y el
  `SPIKE_RESULT` de `bench.js`.
- **Red simulada:** la app arranca en una página quieta; desde la PC se aplica `Network.emulateNetworkConditions` con los
  mismos valores que [CHR] (Fast 4G: 165 ms y 9 Mbps; Slow 4G: 562,5 ms y 1,6 Mbps), con la caché desactivada, y después se
  navega al mapa. Se comprobó que el throttling se aplica en la WebView: un rango de 256 KB de R2 tarda 2.054 ms con
  Slow 4G y 235–688 ms sin limitar.
- **FPS:** `bench.js` cuenta `requestAnimationFrame` en el hilo principal, como en [CHR]; no ve cuadros que la GPU pierda
  después. Se comprobó que el mapa se mueve en el recorrido (zoom 7,7 → 15, inclinación 60°, rotación 30°) y con capturas
  ([Montevideo](spike-maplibre/real-a03-recorrido-montevideo.jpg), [Pocitos](spike-maplibre/real-a03-recorrido-pocitos.jpg)).
- **Dos tropiezos de método, corregidos y repetidos:**
  1. las tres primeras corridas «Leaflet» abrieron MapLibre (la página de inicio se elige con `localStorage`, y la app se
     cerró antes de que se grabara); valen como corridas de MapLibre con caché caliente;
  2. la caché HTTP de la WebView sobrevive entre corridas (R2 sirve el archivo como `immutable`): las corridas de la tabla
     «caché vacía» se repitieron vaciándola antes de cada una.

**Resultados [REAL].** Mediana y, entre paréntesis, la peor. «Mapa útil» se mide desde que empieza a cargar la página del
mapa; «desde el ícono» incluye el arranque nativo.

| Condición | Mapa | n | Arranque (`am start`, s) | Mapa útil (s) | Desde el ícono (s) | FPS mediano / p5 | Peor cuadro (ms) | Tareas largas al cargar / al mover (cant. / máx. ms) | PSS al cargar → después de 60 s (MB) | Gráficos después (MB) |
|---|---|---|---|---|---|---|---|---|---|---|
| Wi-Fi, caché vacía | MapLibre + R2 | 3 | 1,28 (1,30) | **2,58** (3,17) | 4,11 (4,64) | **60 / 60** | 33 | 5 / 291 · 0 / 0 | **171 → 214** (175 → 217) | 58 |
| Wi-Fi, caché vacía | Leaflet + CARTO | 3 | 1,30 (1,33) | 1,01 (1,19) | 2,57 (2,69) | 53 / 19 | 382 | 3 / 128 · 1 / 61 | 228 → 458 (229 → 477) | 285 |
| Fast 4G simulado | MapLibre + R2 | 2 | — | **2,69** (3,10) | — | 60 / 60 | 33 | 5 / 176 · 0 / 0 | 171 → 215 | 58 |
| Fast 4G simulado | Leaflet + CARTO | 2 | — | 1,16 (1,25) | — | 54 / 29 | 431 | 1 / 67 · 0 / 0 | 216 → 460 | 287 |
| Slow 4G simulado | MapLibre + R2 | 2 | — | **3,68** (3,72) | — | 60 / 60 | 33 | 6 / 182 · 0 / 0 | 168 → 210 | 53 |
| Slow 4G simulado | Leaflet + CARTO | 2 | — | 3,36 (3,38) | — | 57 / 32¹ | 431 | 2 / 70 · 1 / 55 | 218 → 332¹ | 164 |
| Wi-Fi, segunda apertura (caché cargada) | MapLibre + R2 | 2 | 1,31 (1,36) | 2,56 (2,67) | 4,12 (4,28) | 60 / 60 | 33 | 5 / 268 · 0 / 0 | 173 → 216 | 59 |
| Wi-Fi, segunda apertura (caché cargada) | Leaflet + CARTO | 2 | 1,24 (1,24) | 0,56 (0,58) | 2,00 (2,03) | 53 / 18 | 398 | 1 / 137 · 3 / 54 | 183 → 457 | 279 |

1. Con Slow 4G, Leaflet no termina de bajar los mosaicos raster durante el recorrido: dibuja menos, por eso da más FPS y
   menos memoria. No es una mejora.

- **Línea de base, la app normal 0.1.0** (el sitio, sin el spike): arranque 1,55 / 0,99 / 1,03 s; PSS 153 MB a los 15 s.
- **Temperatura:** 27,5–33 °C en ~1,5 h de corridas seguidas, sin calentamiento notable. Con el teléfono enchufado por USB
  la batería no se puede medir.
- **Errores en la consola:** solo el ícono `townhall` que falta en el sprite (ya visto en F1) y un `Error injecting safe
  area CSS` de Capacitor sobre la página de redirección del APK de prueba, que no tiene `<body>`; ninguno de MapLibre.

**Lectura**
- **MapLibre se mueve mejor y usa menos memoria que el mapa actual en el peor teléfono.** 60 FPS sin tareas largas al
  mover, contra 53 / 19 de Leaflet, cuyo peor cuadro llega a 431 ms. Memoria total: 214 MB contra 458 MB, porque Leaflet
  guarda los mosaicos raster como imágenes (285 MB de gráficos contra 58).
- **El primer mapa tarda más que Leaflet, pero cumple el umbral.** 2,6 s contra 1,0 s en Wi-Fi; el costo es CPU (cargar y
  compilar MapLibre y el estilo), no red: con la caché cargada MapLibre casi no mejora (2,56 s), y Leaflet sí (0,56 s).
- **En la app, la red lenta no es el problema que es en la web.** Con Slow 4G simulado, 3,7 s contra 3,4 s de Leaflet (en
  la web eran 9,1 contra 3,5), porque solo los rangos del PMTiles viajan.
- **Para ADR-013:** el riesgo de rendimiento en gama baja queda descartado para la app con el archivo en R2. Lo que sigue
  pendiente es lo del §3 (sin señal: lectura por rangos del lado nativo, `noCompress`).

**Gestos a mano [REAL]** (los probó el responsable en el A03, con la app de prueba y el mapa de R2)

| # | Qué | Resultado |
|---|---|---|
| F5 | Pellizcar para acercar y alejar | No evaluado en la prueba; se prueba en A10 con la app final |
| F5 | Rotar con dos dedos; la brújula responde | No evaluado en la prueba; se prueba en A10 con la app final |
| F4 | Tamaño de toque de los pines | No evaluado en la prueba; se prueba en A10 con la app final |
| F4 | La ficha se abre y se cierra | ✅ funciona |
| F7 | «Cerca mío» con la ubicación real | ✅ funciona, pero la primera lectura tarda ~6 s sin aviso (hallazgo 4) |

**Hallazgos, llevados al [plan de ADR-013](../../docs/plans/PLAN-app-tiendas.md):**
1. **La ficha queda abierta al alejarse o al tocar «Cerca mío»:** quedó abierta la de un lugar de Montevideo mientras se
   miraba Fray Bentos. Debe cerrarse al tocar «Cerca mío» o el mapa fuera de la ficha (A5).
2. **El punto de ubicación tapa el número de un grupo cercano.** En la prueba el punto es un marcador DOM, que siempre
   queda por encima del lienzo del mapa; hay que ajustar el orden de capas o el estilo para que no esconda los grupos ni
   los pines (A4 / A6).
3. **La tarjeta de la prueba es mínima**: el contenido de la ficha final quedó definido en el §4.3 del plan (A5).
4. **«Cerca mío» parece no responder.** Funciona (permiso concedido en primer plano, el punto aparece y el mapa va a zoom
   14), pero la primera lectura tardó 5,9 s, con precisión de 100 m, sin ninguna señal en pantalla. El código de la prueba
   pide precisión baja con `maximumAge: 0` y descarta el error en silencio. La app final muestra un estado de búsqueda,
   mensajes de error y acepta una posición reciente del sistema (A6).

**Pendiente**
- 4G real: repetir 2 corridas de cada mapa con una SIM con datos y el Wi-Fi apagado.
- Sin señal (Q7) en el teléfono: necesita el archivo dentro de la app (§3).
- Batería y temperatura en 5 minutos de uso sin USB.
