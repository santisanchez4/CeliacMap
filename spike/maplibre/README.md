# Spike MapLibre + PMTiles (no se publica)

Prueba de [docs/plans/SPIKE-maplibre-pmtiles.md](../../docs/plans/SPIKE-maplibre-pmtiles.md). Nada de esta carpeta llega a
Pages ni a la app normal. Lo pesado o descargado (`data/`, `node_modules/`, `vendor/`, `fonts/`) está en `.gitignore`.

## Preparar (descargas con OK previo)

1. CLI `pmtiles` (go-pmtiles v1.31.2, release oficial de GitHub) en una carpeta propia, fuera del repo.
2. Recortes desde el build diario de Protomaps (`https://build-metadata.protomaps.dev/builds.json` da el último):
   ```
   pmtiles extract https://build.protomaps.com/20261128.pmtiles spike/maplibre/data/uy-z14.pmtiles --bbox=-58.6,-35.1,-53.0,-30.0 --maxzoom=14
   pmtiles extract https://build.protomaps.com/20261128.pmtiles spike/maplibre/data/uy-z15.pmtiles --bbox=-58.6,-35.1,-53.0,-30.0 --maxzoom=15
   pmtiles extract https://build.protomaps.com/20261128.pmtiles spike/maplibre/data/uy-ar-z14.pmtiles --bbox=-73.6,-55.1,-53.0,-21.7 --maxzoom=14
   pmtiles extract https://build.protomaps.com/20261128.pmtiles spike/maplibre/data/uy-ar-z15.pmtiles --bbox=-73.6,-55.1,-53.0,-21.7 --maxzoom=15
   ```
3. `cd spike/maplibre && npm install --ignore-scripts && node prepare.mjs` (copia las librerías a `vendor/`).
4. Fuentes `Noto Sans Regular / Medium / Italic`, rangos `0-255`, `256-511`, `8192-8447`, de `protomaps/basemaps-assets`
   en `fonts/<fuente>/<rango>.pbf`; sprites `sprites/v4/light{,@2x}.{json,png}` en `vendor/sprites/`.
5. `data/places.json`: el mismo `GET` de aprobados que hace `js/map.js`, con la clave anónima.

## Correr

- Servidor (solo 127.0.0.1, con `Range` y gzip): `python spike/maplibre/serve.py 8765`.
- Páginas: `http://localhost:8765/spike/maplibre/` (MapLibre; `?file=uy-z14`, `?bench=1`, `?nowebgl=1`) y `leaflet.html`
  (línea de base: Leaflet + CARTO, como el sitio).
- Prueba B automática: `node spike/maplibre/bench-runner.mjs --runs 5` (Chrome de escritorio por DevTools Protocol:
  412 × 915, DPR 2,625, táctil, CPU 4x/6x, Fast/Slow 4G con los valores de DevTools, caché desactivada). Resultados en
  `data/results-<fecha>.json`.
- Emulador: desde el emulador, `http://10.0.2.2:8765/spike/maplibre/`.
- App de prueba (solo emulador o teléfono de prueba): ver el encabezado de `make-apk-www.mjs`.
- Carga diferida en la web (decisión del 2026-11-29): `node spike/maplibre/lazy-runner.mjs --runs 5 --delays 0,5000`, sobre
  `lazy.html` (geometría del landing; `?map=maplibre|leaflet&trigger=eager|appear|ahead|idle&delay=<ms>`).
