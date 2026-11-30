# Prueba de MapLibre + PMTiles — diseño (web y app)

**Fecha:** 2026-11-29. **Estado:** corrida el 2026-11-29 con [CHR], [EMU] y [PC]; falta [REAL]. Informe:
[`db/checks/2026-11-29-spike-maplibre.md`](../../db/checks/2026-11-29-spike-maplibre.md). Carga diferida en la web:
[`db/checks/2026-11-29-spike-maplibre-carga-diferida.md`](../../db/checks/2026-11-29-spike-maplibre-carga-diferida.md).
**Decide:** la recomendación B.6 de la [evaluación](EVAL-descubrimiento-y-mapa-app.md), un solo mapa con MapLibre + PMTiles en
la web y en la app, y el mapa de la app de ADR-013.
**Límite de hardware:** no hay un Android físico. Se usa el emulador `CeliacMap_Pixel` y Chrome de escritorio con modo
dispositivo. Cada resultado lleva una marca de origen (§6), y lo que solo un teléfono real puede medir queda **pendiente**
con su procedimiento (§5).

## 0. Qué tiene que responder

| # | Pregunta | Dónde se mide | Umbral propuesto (a confirmar) |
|---|---|---|---|
| Q1 | Tamaño del archivo PMTiles de Uruguay y de UY + AR, por nivel de zoom | PC | UY z0–14 ≤ 150 MB; UY + AR z0–14 ≤ 1,5 GB |
| Q2 | Tiempo hasta el primer mapa útil (mosaicos + pines) | Chrome 4x / 6x; emulador como referencia | ≤ 3 s con CPU 4x y red «Fast 4G» (meta del [plan móvil](PLAN-mobile-app.md) §9) |
| Q3 | Fluidez al mover el mapa | Chrome 4x / 6x | Mediana ≥ 30 FPS con 4x; ninguna tarea larga > 200 ms al mover |
| Q4 | Memoria | Chrome | Heap JS ≤ 150 MB después de 60 s de uso |
| Q5 | Parecido con la identidad actual (verdes, Positron) | Emulador + Chrome | Juicio del responsable con capturas lado a lado |
| Q6 | Funciona dentro de la WebView de la app (gestos, Atrás, teclado, «Cerca mío») | Emulador | Lista §3 sin bloqueantes |
| Q7 | Mapa base y lugares sin señal, desde un archivo local | Emulador, modo avión | El mapa de Uruguay y los pines se ven sin red |
| Q8 | Qué pasa sin WebGL | Emulador / Chrome con WebGL desactivado | Aviso claro y búsqueda o lista usables |

Siempre se compara con el mapa actual (Leaflet + CARTO), medido con el mismo procedimiento.

## 1. Entorno

**Emulador `CeliacMap_Pixel`** (lo abre `Abrir CeliacMap emulador.bat`, en el Escritorio)
- Configuración: x86_64, 1080 × 2400 a 420 dpi, 4 GB de RAM.
- **Aceleración gráfica apagada** (`hw.gpu.enabled = no`): WebGL corre por software, si es que corre.
- **Sus números de rendimiento no representan un teléfono.** Sirve para funcionalidad, estilo y uso sin señal.
- Si WebGL no arranca, se repite la prueba abriendo el emulador a mano con `-gpu swiftshader_indirect` (o `-gpu host`)
  desde la línea de comandos. No se toca el `.bat` ni la configuración del AVD; el informe anota qué modo se usó.

**Chrome de escritorio, en modo dispositivo**
- Perfil: 412 × 915, DPR 2,625, táctil (equivalente a un Pixel 7).
- Limitación de CPU 4x y 6x; red «Fast 4G» y «Slow 4G»; caché desactivada para la carga en frío; ventana de incógnito sin
  extensiones.
- Se anotan la versión de Chrome y el modelo de CPU y GPU de la PC.
- **Limitación:** frenar la CPU no imita la GPU ni la memoria de un teléfono. Q3 y Q4 son orientativos hasta tener el
  teléfono real.

**Nada se publica**
- La página de prueba vive en `spike/maplibre/`, fuera de lo que copian el deploy de Pages (lista explícita en
  `deploy-pages.yml`) y la app (`SITE_DIRS`).
- El service worker no la conoce.
- Los archivos `.pmtiles`, el snapshot de lugares y los resultados en bruto van a `spike/maplibre/data/`, ignorada por git.

## 2. Preparación (rama `spike/maplibre-pmtiles`, sin merge a `main` salvo el informe)

**Descargas, con OK previo** (regla de descargas; ninguna es paga):
1. `pmtiles`, el CLI de go-pmtiles: binario para Windows de su release oficial en GitHub, unos 10 MB.
2. **Extractos** desde un build diario de Protomaps. `pmtiles extract` baja solo los rangos del área pedida:
   ```
   pmtiles extract https://build.protomaps.com/<AAAAMMDD>.pmtiles spike/maplibre/data/uy-z14.pmtiles --bbox=-58.6,-35.1,-53.0,-30.0 --maxzoom=14
   pmtiles extract https://build.protomaps.com/<AAAAMMDD>.pmtiles spike/maplibre/data/uy-ar-z14.pmtiles --bbox=-73.6,-55.1,-53.0,-21.7 --maxzoom=14
   ```
   Más variantes `--maxzoom=12` y `15` de Uruguay, para la tabla de Q1. UY + AR a z15 solo si z14 queda bajo el umbral.
3. **Librerías de npm**, fijadas por versión dentro de `spike/maplibre/` (no en la raíz): `maplibre-gl`, `pmtiles` y
   `@protomaps/basemaps` (estilos «light» y «grayscale»).
4. **Fuentes y sprites** de `protomaps/basemaps-assets`: la copia de las fuentes en español que use el estilo.

**Snapshot de lugares**
- `spike/maplibre/data/places.json`: los aprobados con las columnas públicas, leídos con la clave anónima.
- Es un `GET` de solo lectura, igual al que hace el sitio. Se usa para la prueba sin señal y no se versiona.

**Página `spike/maplibre/index.html`**
- MapLibre GL JS + protocolo `pmtiles://`, con el estilo de Protomaps ajustado a la paleta del sitio (verdes `#2d6a4f` /
  `#52b788`, fondo `#fdfaf5`).
- Pines de los aprobados como capa GeoJSON con clustering; tocar un pin abre una ficha mínima.
- Inclinación y rotación; edificios 3D (`fill-extrusion` sobre la capa `buildings`) desde z15.
- Botón «Cerca mío» con la misma regla de ubicación (una lectura al tocar, en memoria).
- Atribución «© OpenStreetMap» visible en el mapa.
- **Instrumentación:**
  - marcas `performance.mark` en `nav-start`, `map-load` (evento `load`), `tiles-idle` (primer `idle`) y `pins-ready`;
  - un contador de FPS con `requestAnimationFrame`;
  - `PerformanceObserver` de tareas largas;
  - `performance.memory` (solo Chrome).
- `?bench=1` corre un recorrido fijo de 20 s (paneo, zoom de 8 a 15, inclinación a 60° y vuelta) e imprime en consola un
  JSON con los resultados.
- **Línea de base:** `spike/maplibre/leaflet.html`, el mapa actual con Leaflet + CARTO, con la misma instrumentación y el
  mismo recorrido.

**Variante para la app**
- Un build de depuración (`npm run build:debug` con `SPIKE=1`) que copia `spike/maplibre/` y el extracto de Uruguay dentro
  de `www/` y abre la página de prueba.
- Solo en esa rama: nunca en un release ni en `main`.

## 3. Prueba A — funcionalidad, estilo y uso sin señal (emulador)

**A0. WebGL**
- En el Chrome del emulador, abrir `chrome://gpu` y la página de prueba. Anotar si hay WebGL / WebGL2 y su renderizador
  (SwiftShader o el de la PC).
- Si no hay WebGL, repetir con `-gpu swiftshader_indirect` y anotar el modo.

**A1. En el Chrome del emulador**
- `http://10.0.2.2:8765/spike/maplibre/`. `10.0.2.2` es la PC vista desde el emulador; se sirve con
  `python -m http.server 8765 --bind 127.0.0.1`.
- Recorrer la lista de abajo.

**A2. En la WebView de la app**
- Instalar el APK de depuración de prueba con `adb install -r`.
- Recorrer la misma lista y anotar las diferencias con A1. Con `chrome://inspect` desde la PC se ve la consola de la
  WebView.

| # | Qué se prueba | Cómo | Resultado |
|---|---|---|---|
| F1 | El mapa base se dibuja, con nombres en español | Abrir en Montevideo y en Buenos Aires | |
| F2 | Estilo: verdes de marca, contraste, etiquetas legibles | Capturas lado a lado con el mapa actual, en los mismos encuadres | |
| F3 | Los 378 pines, agrupados al alejar | Zoom 6 → 15 | |
| F4 | Tocar un pin abre la ficha; Atrás la cierra | Toque real en el emulador | |
| F5 | Gestos: arrastrar, pellizcar, rotar con dos dedos, inclinar | Controles multitáctiles del emulador (Ctrl + clic) | |
| F6 | Edificios 3D | Ciudad Vieja y Pocitos a z16 con 60° de inclinación; anotar la cobertura de alturas en OSM | |
| F7 | «Cerca mío» | Ubicación simulada en los controles extendidos del emulador; una sola lectura al tocar | |
| F8 | Atribución visible sin tocar nada | Captura | |
| F9 | Sin WebGL | Chrome de escritorio con `--disable-webgl`: el aviso y la lista se ven | |

**A3. Sin señal (Q7)**
1. Abrir la variante de la app con el extracto de Uruguay **dentro del APK** y `places.json` local.
2. Modo avión: `adb shell cmd connectivity airplane-mode enable`, o el panel rápido del emulador.
3. Cerrar y abrir la app. Recorrer Montevideo, Maldonado y Fray Bentos a z10–14.
4. Anotar:
   - si el mapa y los pines se ven;
   - si el servidor local de Capacitor responde a pedidos con rango (`Range`) sobre el `.pmtiles`, o si hace falta leer el
     archivo con el plugin de archivos (decisión para el plan de ADR-013);
   - el tamaño del APK resultante.
5. Volver a la red: `adb shell cmd connectivity airplane-mode disable`.

En esta prueba el service worker no interviene: la regla de no cachear mosaicos ni lugares en él no cambia.

## 4. Prueba B — rendimiento (Chrome de escritorio, modo dispositivo)

Cada combinación se corre **5 veces** y se informa la mediana, más el peor valor:
- página: MapLibre / Leaflet;
- CPU: 4x / 6x;
- red: Fast 4G / Slow 4G.

| Métrica | Cómo se mide |
|---|---|
| **Carga inicial** (Q2) | Carga en frío (caché desactivada) hasta `pins-ready` y hasta `tiles-idle`. También el LCP del panel Performance y los KB transferidos en total, de JS y de mosaicos (panel Network) |
| **FPS al mover** (Q3) | `?bench=1`: FPS mediano y percentil 5 durante los 20 s, cantidad de tareas largas y la más larga. Una grabación del panel Performance por combinación, para revisar |
| **Memoria** (Q4) | `performance.memory.usedJSHeapSize` al terminar de cargar y después del recorrido de 60 s (3 vueltas del bench); una instantánea del heap en el panel Memory. La memoria de GPU no se puede medir en Chrome: queda pendiente del teléfono real |

**Procedimiento repetible**
1. `python -m http.server 8765 --bind 127.0.0.1` en la raíz del repo, sobre la rama de la prueba.
2. Chrome de incógnito → DevTools → modo dispositivo con el perfil de §1. En Performance, CPU 4x (después 6x); en Network,
   la red de turno y «Disable cache».
3. Abrir `http://127.0.0.1:8765/spike/maplibre/?bench=1`, esperar el JSON en consola y copiarlo al registro.
4. Repetir con `leaflet.html?bench=1`.
5. Los resultados en bruto van a `spike/maplibre/data/results-<fecha>.json`, ignorado por git. Las medianas van al
   informe.

## 5. Pendiente de un teléfono real (procedimiento para cuando haya uno prestado)

1. **Anotar el equipo:** modelo, versión de Android, versión de Chrome y de Android System WebView, RAM.
2. **Prueba B en el teléfono:**
   - activar la depuración USB y conectar;
   - en la PC, `chrome://inspect` y `adb reverse tcp:8765 tcp:8765`, así el teléfono abre `http://localhost:8765` sin
     exponer la PC en la red;
   - 3 corridas de `?bench=1` con MapLibre y con Leaflet, con la batería por encima del 50 % y el teléfono frío. Anotar si se
     calienta.
3. **Prueba A2 y A3** con el APK de depuración de prueba, incluido el modo avión.
4. **Lo que solo se mide ahí:**
   - el rendimiento real de GPU y WebGL;
   - la memoria total de la app (`adb shell dumpsys meminfo org.celiacmap.app`);
   - los gestos con dedos reales;
   - el tiempo de arranque de la app;
   - el consumo y la temperatura en 5 minutos de uso.
5. **Registro:** completar la columna «Teléfono real» del informe (§6), con fecha y equipo.

## 6. Informe

El informe se guarda en `db/checks/AAAA-MM-DD-spike-maplibre.md`, con capturas en `db/checks/spike-maplibre/`. Cada valor
lleva una de estas marcas:

- **[EMU]**: emulador `CeliacMap_Pixel` (y qué modo de GPU se usó);
- **[CHR-4x] / [CHR-6x]**: Chrome de escritorio con modo dispositivo y esa limitación de CPU;
- **[PC]**: medido en la PC sin emular un teléfono (tamaños de archivo, KB transferidos);
- **[REAL — PENDIENTE]**: necesita un teléfono real; la celda queda vacía hasta entonces.

Plantilla:

| Métrica | MapLibre [CHR-4x] | MapLibre [CHR-6x] | Leaflet [CHR-4x] | Leaflet [CHR-6x] | [EMU] | Teléfono real | Umbral | ¿Pasa? |
|---|---|---|---|---|---|---|---|---|
| Archivo UY z14 / UY + AR z14 [PC] | | | — | — | — | — | Q1 | |
| Primer mapa útil, Fast 4G (s) | | | | | ref. | [REAL — PENDIENTE] | ≤ 3 s | |
| Primer mapa útil, Slow 4G (s) | | | | | ref. | [REAL — PENDIENTE] | — | |
| KB transferidos (JS / mosaicos) [PC] | | | | | — | — | — | |
| FPS mediano / p5 al mover | | | | | ref. | [REAL — PENDIENTE] | ≥ 30 | |
| Tareas largas al mover (cantidad / máx. ms) | | | | | — | [REAL — PENDIENTE] | ≤ 200 ms | |
| Heap JS después de 60 s (MB) | | | | | — | [REAL — PENDIENTE] | ≤ 150 MB | |
| Memoria total de la app (MB) | — | — | — | — | ref. | [REAL — PENDIENTE] | — | |
| F1–F9 (funcionalidad) | — | — | — | — | | [REAL — PENDIENTE] | sin bloqueantes | |
| Sin señal (Q7) | — | — | — | — | | [REAL — PENDIENTE] | se ve UY | |

«ref.» significa que el valor del emulador se anota como referencia, pero no decide: su GPU por software lo hace peor que
un teléfono real.

**Conclusión del informe:**
- si se cumplen Q1, Q2 y Q5 (las tres condiciones de B.6) con los datos de [CHR] y [EMU];
- qué queda condicionado a [REAL];
- la recomendación para el plan de ADR-013.

Se registra en DECISIONS y en prompts.md.

## 7. Costo y reglas

- **Costo:** 0 USD. Ninguna llamada a Google, Anthropic ni Tavily; Protomaps y npm son descargas gratuitas.
- **Descargas** (CLI de `pmtiles`, extractos, paquetes de npm y fuentes): se listan con origen y tamaño, y se piden con OK
  antes de bajarlas.
- **Sin escrituras** en producción ni en staging. La única lectura de producción es el snapshot público de lugares con la
  clave anónima.
- **Sin publicación:** ni Pages, ni release, ni tienda. La rama de la prueba no se mergea; a `main` va solo el informe.
- **Al terminar:** se borran `spike/maplibre/data/`, el APK de prueba del emulador (`adb uninstall` o reinstalar el normal)
  y el servidor local.
