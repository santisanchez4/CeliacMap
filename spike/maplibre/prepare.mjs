// Copies the pinned library builds from node_modules into vendor/ (both git-ignored), so the spike pages and the
// debug APK load only local files. Run after `npm install --ignore-scripts`: node prepare.mjs
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const files = {
  "node_modules/maplibre-gl/dist/maplibre-gl.mjs": "vendor/maplibre-gl/maplibre-gl.mjs",
  "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs": "vendor/maplibre-gl/maplibre-gl-worker.mjs",
  "node_modules/maplibre-gl/dist/maplibre-gl-shared.mjs": "vendor/maplibre-gl/maplibre-gl-shared.mjs",
  "node_modules/maplibre-gl/dist/maplibre-gl.css": "vendor/maplibre-gl/maplibre-gl.css",
  "node_modules/maplibre-gl/LICENSE.txt": "vendor/maplibre-gl/LICENSE.txt",
  "node_modules/pmtiles/dist/esm/index.js": "vendor/pmtiles/index.js",
  "node_modules/fflate/esm/browser.js": "vendor/fflate/browser.js",
  "node_modules/fflate/LICENSE": "vendor/fflate/LICENSE",
  "node_modules/@protomaps/basemaps/dist/esm/index.js": "vendor/basemaps/index.js",
};
for (const [from, to] of Object.entries(files)) {
  mkdirSync(dirname(join(here, to)), { recursive: true });
  cpSync(join(here, from), join(here, to));
}
console.log(`copied ${Object.keys(files).length} files to vendor/`);
