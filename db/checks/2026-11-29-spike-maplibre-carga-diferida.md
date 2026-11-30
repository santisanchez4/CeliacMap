# Informe: MapLibre con carga diferida en la web (2026-11-29)

**Pedido del responsable (2026-11-29):** antes de cambiar el mapa del sitio, medir la mitigación de cargar MapLibre solo
cuando la sección del mapa aparece en pantalla, con Slow 4G y CPU 4x / 6x.
**Base:** [informe de la prueba MapLibre](2026-11-29-spike-maplibre.md). **Código:** rama `spike/maplibre-pmtiles`
(`spike/maplibre/lazy.html`, `lazy-runner.mjs`). Las corridas en bruto están en `spike/maplibre/data/lazy-2026-11-30-01-56.json`,
ignorado por git.
**Origen de todos los valores:** [CHR-4x] / [CHR-6x], Chrome 158 de escritorio con el perfil Pixel 7 (412 × 915, DPR 2,625,
táctil), Slow 4G de DevTools (562,5 ms de latencia y 1,6 Mbps) y caché desactivada. Son 5 corridas por combinación; se informa
la mediana y, entre paréntesis, el peor valor. Un teléfono real queda **[REAL — PENDIENTE]**.

## Cómo se armó

**La página `lazy.html`**
- Tiene la geometría del landing en ese perfil, medida en `index.html`: el lienzo del mapa empieza a 1.718 px y mide
  412 × 494.
- Arriba hay un bloque de la misma altura y abajo el resto de la página.
- El estilo ya no tiene la capa `landcover`.

**El recorrido.** Después del evento `load` de la página, y tras una espera de 0 o 5 s, la página baja hasta el mapa en
1,5 s, como un deslizamiento del dedo.

**Variantes**

| Variante | Cuándo empieza a cargar el mapa |
|---|---|
| **Leaflet (hoy)** | Al cargar la página, como el sitio actual |
| **MapLibre al aparecer** | Cuando el mapa entra en pantalla: la mitigación pedida |
| **MapLibre una pantalla antes** | Cuando el mapa está a una pantalla. Con esta geometría equivale a «al cargar» |
| **MapLibre en segundo plano** | Apenas la página terminó de cargar (`requestIdleCallback`) |

**Métricas**
- **Espera con el mapa a la vista:** desde que el mapa entra en pantalla hasta que está útil (mosaicos y pines dibujados).
  Es lo que la persona ve vacío.
- **Carga de la página:** el evento `load`.
- **KB antes de bajar:** lo transferido antes de empezar a bajar.

## Resultados (Slow 4G)

| Variante | CPU | Baja enseguida: espera con el mapa a la vista (s) | Baja a los 5 s: espera con el mapa a la vista (s) | Carga de la página (s) | KB antes de bajar / total |
|---|---|---|---|---|---|
| **Leaflet (hoy)** | 4x | **0** (0) | **0** (0) | 4,25 | 176–214 / 214 |
| | 6x | **0** (0) | **0** (0) | 4,34 | 175–214 / 214 |
| **MapLibre al aparecer** | 4x | **8,35** (8,56) | **8,29** (8,36) | 1,38 | 21 / 643 |
| | 6x | **8,48** (8,63) | **8,53** (8,60) | 1,45 | 21 / 643 |
| MapLibre una pantalla antes | 4x | 7,94 (8,03) | 2,83 (3,14) | 1,38 | 21–442 / 643 |
| | 6x | 8,18 (8,44) | 3,07 (3,11) | 1,45 | 21–442 / 643 |
| MapLibre en segundo plano | 4x | 8,07 (8,09) | 2,86 (2,90) | 1,39 | 21–442 / 643 |
| | 6x | 8,27 (8,33) | 3,04 (3,25) | 1,47 | 21–442 / 643 |

**Notas**
- **Leaflet:** el mapa queda útil a los 4,4–4,6 s de abrir la página, antes de que la persona llegue a él. Por eso la espera
  es 0.
- **Carga de la página:** la de Leaflet incluye bajar Leaflet desde unpkg (el sitio real carga además otros recursos). La de
  MapLibre diferida no carga nada del mapa.
- **Tiempo de carga del mapa:** MapLibre necesita unos 8,3 s desde que empieza a cargar hasta estar útil, con o sin
  diferir. Diferir mueve ese tiempo, no lo achica.
- **Cuándo se empieza a bajar:** la espera de 5 s antes de bajar varió entre 5 y 9 s, porque el temporizador se atrasa con la
  CPU limitada. La métrica se mide desde que el mapa aparece de verdad, así que esa variación no la afecta.

## Conclusión

- **La mitigación pedida no alcanza.** Con «al aparecer» la página carga más rápido que hoy (1,4 s contra 4,2 s), pero quien
  llega al mapa lo ve vacío unos **8,3–8,5 s** con Slow 4G, con CPU 4x y 6x. Con Leaflet hoy no espera nada.
- **Precargar en segundo plano ayuda solo si la persona tarda en llegar.**
  - Si baja a los 5 s, la espera es de ~2,9–3,1 s.
  - Si baja enseguida, sigue en ~8 s.
- **El cuello de botella es la carga del mapa en sí:** la cadena de pedidos con latencia alta (JS, estilo, encabezado y
  directorio del PMTiles, mosaicos, fuentes), no el momento en que empieza.
- **Recomendación:** la web sigue con Leaflet + CARTO. Si se quiere volver a probar MapLibre en la web, los próximos
  candidatos (no medidos) son:
  - precargar el encabezado y el directorio raíz del PMTiles junto con el JS;
  - empaquetar el estilo dentro del JS;
  - menos rangos de fuentes;
  - un primer encuadre a zoom bajo con pocos mosaicos.

  Cada uno se mide igual antes de decidir.
- **La app no depende de esto:** el JS, el estilo, las fuentes y el sprite van dentro del APK, así que solo viajan los
  mosaicos. Se mide en el QA de la app (plan de ADR-013, A10).

## Corridas de la medición anterior y el emulador (pedido 5)

El responsable tuvo el emulador abierto entre las **21:04 y las 21:20** (hora de Uruguay). Contra esa ventana:

| Medición | Desde | Hasta | ¿Coincide? |
|---|---|---|---|
| Prueba corta de MapLibre y Leaflet (`--quick`, no se usó en el informe) | ~21:10 | 21:13 | Sí, pero no cuenta |
| **Medición completa** (MapLibre + Leaflet v1) | **21:17:59** | 21:46 | Solo el **primer intento** de la corrida 1 de MapLibre (CPU 4x, Fast 4G), entre las 21:18 y las ~21:22 |
| Leaflet repetido (zoom corregido, el que usa el informe) | 22:03 | 22:14 | No |
| Carga diferida (este informe) | 22:56 | 23:14 | No |

- **El primer intento no devolvió resultado y no se usó.** El script lo esperó hasta su límite (240 s) y repitió la
  corrida, que empezó a las ~21:22, después de la ventana.
- **El resto de las corridas del informe empezó después de las 21:22.** No hay corridas que repetir.
- **Para adelante:** desde esta medición, cada corrida guarda su hora de inicio (`startedAt`).
