// Spike only: after `npm run sync:web` in apps/mobile, adds the MapLibre test page, the Uruguay z14 extract and the
// places snapshot to apps/mobile/www (generated, git-ignored) and makes the app open the test page. Never on main and
// never for a release: rebuild with plain `npm run build:debug` / `build:release` to get the normal app back.
//   cd apps/mobile && npm run sync:web && node ../../spike/maplibre/make-apk-www.mjs && npx cap sync android && node scripts/gradle.mjs assembleDebug
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const spike = dirname(fileURLToPath(import.meta.url));
const www = resolve(spike, "..", "..", "apps", "mobile", "www");
const file = process.argv[2] || "uy-z14";
if (!existsSync(join(www, "index.html"))) throw new Error("run `npm run sync:web` in apps/mobile first");

const out = join(www, "spike", "maplibre");
mkdirSync(join(out, "data"), { recursive: true });
for (const name of ["index.html", "app.js", "bench.js", "route.js", "spike.css"]) cpSync(join(spike, name), join(out, name));
for (const dir of ["vendor", "fonts"]) cpSync(join(spike, dir), join(out, dir), { recursive: true });
cpSync(join(spike, "data", "places.json"), join(out, "data", "places.json"));
cpSync(join(spike, "data", `${file}.pmtiles`), join(out, "data", `${file}.pmtiles`));
writeFileSync(join(www, "index.html"),
  `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=spike/maplibre/index.html?file=${file}&source=blob">`);
console.log(`spike page + ${file}.pmtiles added to ${www}`);
