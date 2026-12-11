// The app page (app.html, ADR-013 A3): structure, tabs and focus, floating buttons, the base map style (D8) and what
// it may load. No network, no browser: the tab bar runs on linkedom, the style is built from the real vendored module.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_shell.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";
import * as basemaps from "../assets/vendor/protomaps-basemaps/index.js";
import {
  ATTRIBUTION, MAX_BOUNDS, POI_MIN_ZOOM, TILES_URL, URUGUAY_BOUNDS, mapStyle,
} from "../js/app-map-style.js";

const html = await Deno.readTextFile("app.html");
const shellSource = await Deno.readTextFile("js/app-shell.js");
const mapSource = await Deno.readTextFile("js/app-map.js");
const styleSource = await Deno.readTextFile("js/app-map-style.js");
const mainSource = await Deno.readTextFile("js/main.js");
const coreSource = await Deno.readTextFile("js/map-core.js");
const pinsSource = await Deno.readTextFile("js/app-pins.js");
const sheetSource = await Deno.readTextFile("js/app-sheet.js");

function emulateFocus(window, document) {
  window.HTMLElement.prototype.focus = function () { document.focused = this; };
  window.HTMLElement.prototype.blur = function () { if (document.focused === this) document.focused = null; };
  Object.defineProperty(document, "activeElement", { get: () => document.focused || document.body });
}

function loadShell() {
  const { window, document } = parseHTML(html);
  emulateFocus(window, document);
  const timers = [];
  const context = {
    document,
    CustomEvent: window.CustomEvent,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
  };
  context.window = context;
  vm.runInNewContext(coreSource, context);
  vm.runInNewContext(shellSource, context);
  const $ = (id) => document.getElementById(id);
  const selected = () => [...document.querySelectorAll("[role='tab']")]
    .filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.getAttribute("data-tab"));
  const key = (el, k) => {
    const event = new window.Event("keydown", { bubbles: true, cancelable: true });
    event.key = k;
    el.dispatchEvent(event);
  };
  const emit = (name, detail) => document.dispatchEvent(new window.CustomEvent(name, { detail }));
  return { window, document, $, selected, key, timers, emit };
}

Deno.test("app.html is a noindex page with a full-screen map, three floating buttons and four tabs in order", () => {
  const { document } = parseHTML(html);
  assert.equal(document.querySelector('meta[name="robots"]').getAttribute("content"), "noindex");
  assert.equal(document.documentElement.getAttribute("lang"), "es");
  assert.ok(document.getElementById("app-map"));
  const fabs = [...document.querySelectorAll(".app-fabs button")].map((b) => b.textContent.trim());
  assert.deepEqual(fabs, ["Mi ubicación", "Filtros", "Lista"]);
  for (const button of document.querySelectorAll(".app-fabs button")) {
    assert.ok(button.querySelector("svg[aria-hidden='true']"), "the icon is decorative; the name is the hidden text");
  }
  const tabs = [...document.querySelectorAll("[role='tablist'] [role='tab']")];
  assert.deepEqual(tabs.map((t) => t.textContent.trim()), ["Mapa", "Lista", "Sugerir", "Más"]);
  for (const tab of tabs) {
    const panel = document.getElementById(tab.getAttribute("aria-controls"));
    assert.equal(panel.getAttribute("role"), "tabpanel");
    assert.equal(panel.getAttribute("aria-labelledby"), tab.id);
    assert.equal(panel.hasAttribute("hidden"), tab.getAttribute("aria-selected") !== "true");
  }
  assert.deepEqual(tabs.map((t) => t.getAttribute("aria-selected")), ["true", "false", "false", "false"]);
});

Deno.test("a tap on a tab shows its panel and moves focus to its heading; Map keeps focus on the tab", () => {
  const { $, selected, document } = loadShell();
  $("app-tab-list").click();
  assert.deepEqual(selected(), ["list"]);
  assert.equal($("app-panel-list").hidden, false);
  assert.equal($("app-panel-map").hidden, true);
  assert.ok(document.activeElement === $("app-panel-list").querySelector("h2"));
  assert.equal($("app-tab-list").getAttribute("tabindex"), "0");
  assert.equal($("app-tab-map").getAttribute("tabindex"), "-1");

  $("app-tab-map").click();
  assert.deepEqual(selected(), ["map"]);
  assert.equal($("app-panel-map").hidden, false);
  assert.equal($("app-panel-list").hidden, true);
});

Deno.test("the arrow, Home and End keys move between tabs and keep focus on the tab bar", () => {
  const { $, selected, key, document } = loadShell();
  key($("app-tab-map"), "ArrowRight");
  assert.deepEqual(selected(), ["list"]);
  assert.ok(document.activeElement === $("app-tab-list"));
  key($("app-tab-list"), "End");
  assert.deepEqual(selected(), ["more"]);
  key($("app-tab-more"), "ArrowRight");
  assert.deepEqual(selected(), ["map"], "wraps around");
  key($("app-tab-map"), "ArrowLeft");
  assert.deepEqual(selected(), ["more"]);
  key($("app-tab-more"), "Home");
  assert.deepEqual(selected(), ["map"]);
});

Deno.test("Filtros opens and closes its panel; focus goes in and comes back to the button", () => {
  const { $, document, key } = loadShell();
  const button = $("app-fab-filters");
  button.click();
  assert.equal($("app-filters").hidden, false);
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.ok(document.activeElement === $("app-filters-title"));

  $("app-filters-close").click();
  assert.equal($("app-filters").hidden, true);
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.ok(document.activeElement === button);

  button.click();
  key($("app-filters-title"), "Escape");
  assert.equal($("app-filters").hidden, true, "Escape closes it too");

  button.click();
  $("app-tab-more").click();
  assert.equal($("app-filters").hidden, true, "leaving the map closes the filters");
});

Deno.test("the Lista button opens the List tab; every tab change is announced; the shell leaves location to A6", () => {
  const { $, selected, timers, document } = loadShell();
  const tabs = [];
  document.addEventListener("celiacmap:app-tab", (e) => tabs.push(e.detail));
  $("app-fab-list").click();
  assert.deepEqual(selected(), ["list"]);
  $("app-tab-more").click();
  $("app-tab-map").click();
  assert.deepEqual(tabs, ["list", "more", "map"], "app-location.js learns whether the map is visible");

  $("app-fab-locate").click();
  assert.equal($("app-status").hidden, true, "«Mi ubicación» is app-location.js (frontend_app_location.test.js)");
  assert.equal(timers.length, 0);
});

Deno.test("every app.html text has its English entry in main.js", () => {
  const { document } = parseHTML(html);
  const keys = [...document.querySelectorAll("[data-i18n]")].map((n) => n.getAttribute("data-i18n"));
  assert.ok(keys.length >= 20);
  for (const key of keys) assert.ok(mainSource.includes(`"${key}":`), `main.js lacks the English text for ${key}`);
});

Deno.test("app.html loads only its own files: no CDN, no Google Fonts, no third-party script", () => {
  const { document } = parseHTML(html);
  const urls = [
    ...[...document.querySelectorAll("script[src]")].map((n) => n.getAttribute("src")),
    ...[...document.querySelectorAll("link[href]")].map((n) => n.getAttribute("href")),
  ];
  for (const url of urls) assert.ok(!/^(https?:)?\/\//.test(url), `${url} is not a local file`);
  const imports = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
  assert.deepEqual(Object.keys(imports).sort(), ["@protomaps/basemaps", "fflate", "maplibre-gl", "pmtiles"]);
  for (const path of Object.values(imports)) assert.ok(path.startsWith("./assets/vendor/"), path);
  assert.ok(!/fonts\.googleapis|fonts\.gstatic|unpkg|cdn/i.test(html));
  const css = Deno.readTextFileSync("css/app.css");
  assert.ok(!/https?:\/\//.test(css), "the app's fonts are local");
});

Deno.test("every vendored file is present, and each library, the fonts and the icons carry their licence", async () => {
  const { document } = parseHTML(html);
  const imports = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
  for (const path of Object.values(imports)) assert.ok((await Deno.stat(path)).isFile, path);
  assert.ok((await Deno.stat("assets/vendor/maplibre-gl/maplibre-gl-worker.mjs")).isFile);
  for (const dir of ["maplibre-gl", "pmtiles", "fflate", "protomaps-basemaps", "map-sprites", "map-fonts", "fonts"]) {
    const names = [];
    for await (const entry of Deno.readDir(`assets/vendor/${dir}`)) names.push(entry.name);
    assert.ok(names.some((n) => /^(LICENSE|OFL)/.test(n)), `assets/vendor/${dir} has no licence file`);
  }
  for (const font of ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"]) {
    for (const range of ["0-255", "256-511", "8192-8447"]) {
      assert.ok((await Deno.stat(`assets/vendor/map-fonts/${font}/${range}.pbf`)).isFile, `${font} ${range}`);
    }
  }
});

Deno.test("the base map style (D8): 2D, Spanish labels, map icons only at street-block zoom, no land cover", () => {
  const style = mapStyle(basemaps, "https://localhost/assets/vendor/");
  assert.equal(style.sources.protomaps.url, "pmtiles://" + TILES_URL);
  assert.equal(TILES_URL, "https://mapa.celiacmap.org/uy-ar-20261128.pmtiles", "Uruguay + Argentina z15 (A1b)");
  assert.equal(style.glyphs, "https://localhost/assets/vendor/map-fonts/{fontstack}/{range}.pbf");
  assert.equal(style.sprite, "https://localhost/assets/vendor/map-sprites/light");
  const ids = style.layers.map((l) => l.id);
  assert.ok(!ids.includes("landcover"));
  assert.ok(!style.layers.some((l) => l.type === "fill-extrusion"), "no 3D buildings");
  assert.equal(style.layers.find((l) => l.id === "pois").minzoom, POI_MIN_ZOOM);
  assert.equal(POI_MIN_ZOOM, 16);
  assert.ok(JSON.stringify(style.layers).includes("name:es"), "labels prefer the Spanish name");
  assert.ok(ATTRIBUTION.includes("https://www.openstreetmap.org/copyright"));
  assert.ok(ATTRIBUTION.includes("Protomaps"));
  const [[w, s], [e, n]] = URUGUAY_BOUNDS;
  const [[mw, ms], [me, mn]] = MAX_BOUNDS;
  assert.ok(mw < w && ms < s && me > e && mn > n, "the pan limit contains Uruguay");
  // A1c: the pan reaches all of Argentina, inside the tiles' extract (-73.6,-55.1,-53.0,-21.7) plus a margin.
  const reach = { "La Quiaca": [-65.59, -22.1], Iguazú: [-54.57, -25.6], Mendoza: [-68.84, -32.89],
    Córdoba: [-64.18, -31.42], Bariloche: [-71.31, -41.13], "El Calafate": [-72.28, -50.34],
    Ushuaia: [-68.3, -54.8], "Isla de los Estados": [-64.3, -54.8] };
  for (const [name, [lon, lat]] of Object.entries(reach)) {
    assert.ok(lon > mw && lon < me && lat > ms && lat < mn, `${name} is inside the pan limit`);
  }
  assert.ok(mw >= -75 && ms >= -56 && mn <= -20.5, "the limit does not reach far past the extract");
});

Deno.test("«Protomaps © OpenStreetMap» is a fixed credit, shown without the tiles (offline too, A8)", () => {
  // MapLibre shows a source's attribution only once that source has loaded tiles; a custom one is always there.
  assert.ok(mapSource.includes("attributionControl: { compact: false, customAttribution: ATTRIBUTION }"));
  assert.ok(/import \{[^}]*\bATTRIBUTION\b[^}]*\} from "\.\/app-map-style\.js"/.test(mapSource));
  const style = mapStyle(basemaps, "https://localhost/assets/vendor/");
  assert.equal(style.sources.protomaps.attribution, undefined, "not tied to the source, and not shown twice");
  assert.ok(ATTRIBUTION.includes('href="https://www.openstreetmap.org/copyright"'));
  assert.ok(/>Protomaps<\/a> © <a[^>]*>OpenStreetMap<\/a>$/.test(ATTRIBUTION));
});

Deno.test("the map is 2D with north up, keeps the attribution open, and the compass only shows when rotated", () => {
  for (const option of ["maxPitch: 0", "pitchWithRotate: false", "touchPitch: false", "compact: false"]) {
    assert.ok(mapSource.includes(option), option);
  }
  assert.ok(/NavigationControl\(\{ showZoom: false, visualizePitch: false \}\)/.test(mapSource));
  assert.ok(!/fill-extrusion|setPitch|pitch:\s*[1-9]/.test(mapSource + styleSource));
  const css = Deno.readTextFileSync("css/app.css");
  assert.ok(css.includes(".app-map:not(.is-rotated) .maplibregl-ctrl-top-left .maplibregl-ctrl-group { display: none; }"));
});

Deno.test("an open panel never covers the map attribution (it sits above it, as seen on the Galaxy A03)", () => {
  const css = Deno.readTextFileSync("css/app.css");
  const sheet = css.match(/\.app-sheet \{[^}]*\}/)[0];
  assert.ok(sheet.includes("bottom: var(--app-attribution-clearance);"), sheet);
  const clearance = Number(css.match(/--app-attribution-clearance: (\d+)px;/)[1]);
  assert.ok(clearance >= 40, "the attribution line is about 24 px tall plus its margin");
});

Deno.test("the app's modules read no location and store nothing; two reads only: places and a place's opinions", () => {
  const sources = [["app-shell.js", shellSource], ["app-map.js", mapSource], ["app-map-style.js", styleSource],
    ["app-pins.js", pinsSource], ["app-sheet.js", sheetSource]];
  for (const [name, source] of sources) {
    assert.ok(!/geolocation|getCurrentPosition|watchPosition/.test(source), `${name} touches location`);
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(source), `${name} stores something`);
    assert.ok(!/XMLHttpRequest|sendBeacon|service_role/i.test(source), `${name} calls the network`);
    if (name !== "app-map.js") {
      assert.ok(!/fetch\(|supabase/i.test(source), `${name} calls the network`);
    }
  }
  assert.ok(!/fetch\(|community_opinions|place_votes/.test(sheetSource), "A11: the sheet reads nothing");
  assert.equal((mapSource.match(/fetch\(/g) || []).length, 2, "the places, and (1.0.2) one byte of the tiles file");
  assert.match(mapSource, /fetch\(TILES_URL, \{ headers: \{ Range: "bytes=0-0" \}, cache: "no-store" \}\)/,
    "after a failure, to know their server answers again; it sends nothing");
  assert.ok(mapSource.includes("core.PLACES_QUERY"), "the same public columns as the web map");
  assert.ok(mapSource.includes("cfg.SUPABASE_ANON_KEY") && !/service_role/i.test(mapSource));
});

Deno.test("a portrait phone opens on the whole of Uruguay: the pan limit never forces a closer zoom", () => {
  assert.ok(/const FIT = \{ padding: 32, animate: false \};/.test(mapSource));
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const rad = (lon) => (lon * Math.PI) / 180;
  const [[w, s], [e, n]] = URUGUAY_BOUNDS;
  const [[mw, ms], [me, mn]] = MAX_BOUNDS;
  // Galaxy A03 (360 × 698 CSS px of map) and a taller 20:9 phone (360 × 780), 32 px of padding on each side.
  for (const [width, height] of [[360, 698], [360, 780]]) {
    const perPx = Math.max(rad(e - w) / (width - 64), (mercY(n) - mercY(s)) / (height - 64));
    assert.ok(height * perPx <= mercY(mn) - mercY(ms), `${width}×${height}: the visible height fits the pan limit`);
    assert.ok(width * perPx <= rad(me - mw), `${width}×${height}: the visible width fits the pan limit`);
  }
});

Deno.test("the list's «places in view» ignores the map while its tab is hidden (0 × 0 collapses the bounds; A03, A6)", () => {
  const report = mapSource.slice(mapSource.indexOf("function wireVisible"), mapSource.indexOf("map.on(\"moveend\", report)"));
  assert.ok(report.includes("if (!container.clientWidth || !container.clientHeight) return;"), report);
});

Deno.test("app.html loads the public config, map-core, the card's actions, geo and the saved copy (no ranking.js) before the shell, the sheet, the location and the map", () => {
  const { document } = parseHTML(html);
  const scripts = [...document.querySelectorAll("script[src]")].map((n) => n.getAttribute("src"));
  assert.deepEqual(scripts, ["js/main.js", "js/config.js", "js/map-core.js", "js/place-actions.js", "js/geo.js",
    "js/places-store.js", "js/kitchen.js", "js/suggest.js", "js/app-shell.js", "js/app-sheet.js", "js/app-location.js",
    "js/app-map.js"]);
});

Deno.test("if the places cannot be loaded, a notice stays on screen", () => {
  const { $, emit, timers } = loadShell();
  const before = timers.length;
  emit("celiacmap:app-places-error");
  assert.equal($("app-status").hidden, false);
  assert.equal($("app-status").querySelector('[data-app-msg="places-error"]').hidden, false);
  assert.equal(timers.length, before, "no timer hides it");
});

Deno.test("offline with the saved copy: the notice says so, with the copy's date, and stays (A7)", () => {
  const { $, emit, timers } = loadShell();
  const before = timers.length;
  emit("celiacmap:app-places-error", { reason: "saved", savedAt: Date.UTC(2026, 11, 7, 15) });
  const shown = [...$("app-status").querySelectorAll("[data-app-msg]")].filter((n) => !n.hidden);
  assert.deepEqual(shown.map((n) => n.getAttribute("data-app-msg")), ["places-saved"]);
  assert.equal(shown[0].textContent.replace(/\s+/g, " ").trim(),
    "Sin conexión. Lugares guardados el 7 de diciembre de 2026; pueden no estar al día. Los de Argentina necesitan conexión.");
  assert.equal(shown[0].querySelector("time").getAttribute("datetime"), "2026-12-07");
  assert.equal(timers.length, before, "no timer hides it");
});

Deno.test("offline with an expired copy: a clear notice and no places; with no copy, the usual error (A7)", () => {
  const { $, emit } = loadShell();
  const shown = () => [...$("app-status").querySelectorAll("[data-app-msg]")].filter((n) => !n.hidden)
    .map((n) => n.getAttribute("data-app-msg"));
  emit("celiacmap:app-places-error", { reason: "expired" });
  assert.deepEqual(shown(), ["places-expired"]);
  assert.match($("app-status").textContent, /más de 30 días y ya no se muestran/);
  emit("celiacmap:app-places-error", { reason: "none" });
  assert.deepEqual(shown(), ["places-error"]);
});

Deno.test("the app draws the places through the saved copy (places-store.js), never with its own fetch flow", () => {
  assert.ok(mapSource.includes("store.boot(fetchFresh, drawWhenReady, Date.now())"));
  assert.ok(mapSource.includes("map.getSource(SOURCE_ID).setData(placeFeatures(rows, core))"), "the fresh list replaces the copy");
});

Deno.test("the card and the panels never cover the map attribution", () => {
  const css = Deno.readTextFileSync("css/app.css");
  const { document } = parseHTML(html);
  for (const id of ["app-filters", "app-place"]) assert.ok(document.getElementById(id).classList.contains("app-sheet"), id);
  assert.ok(/\.app-sheet \{[^}]*bottom: var\(--app-attribution-clearance\);/.test(css));
});

// A11 kept votes out of the app; ADR-014 (2026-12-09) brings «Lo recomiendo» in, through js/place-actions.js only.
Deno.test("only js/place-actions.js, among the scripts the app loads, can vote or keep a voter token or the voted list", async () => {
  const { document } = parseHTML(html);
  const queue = [...document.querySelectorAll("script[src]")].map((n) => n.getAttribute("src"));
  queue.push("apps/mobile/native/native.js");
  const seen = new Set();
  while (queue.length) {
    const file = queue.shift().replace(/^\.\//, "");
    if (seen.has(file) || file.startsWith("assets/vendor/")) continue;
    seen.add(file);
    const source = await Deno.readTextFile(file);
    for (const key of ["celiacmap-voter-token", "celiacmap-voted", "celiacmap-vote-last", "place_votes"]) {
      assert.ok(file === "js/place-actions.js" || !source.includes(key), `${file} mentions ${key}`);
    }
    const dir = file.slice(0, file.lastIndexOf("/") + 1);
    for (const [, spec] of source.matchAll(/(?:import|from)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const parts = (dir + spec).split("/");
      const out = [];
      for (const part of parts) {
        if (part === "..") out.pop();
        else if (part !== ".") out.push(part);
      }
      queue.push(out.join("/"));
    }
  }
  assert.ok(seen.has("js/app-sheet.js") && seen.has("js/app-pins.js") && seen.has("js/place-actions.js") && seen.size >= 12,
    [...seen].join(", "));
});
