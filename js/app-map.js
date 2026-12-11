/* =====================================================================
   CeliacMap — app-map.js (app.html only; ADR-013)
   The full-screen MapLibre map over the PMTiles of Uruguay and Argentina: 2D, north up,
   rotation allowed (the compass appears when the map is rotated and puts
   north back up). The approved places are drawn as pins (app-pins.js);
   a tap opens the place sheet (app-sheet.js), a group zooms in, and the
   list tab learns which places are in view. It never asks for the
   location: app-location.js passes it in memory (celiacmap:app-position)
   and this module only draws the dot while that position is live (A6).
   The places come from places-store.js (A7): the saved copy first, if it
   is fresh, then the list from Supabase, which replaces it.
   ===================================================================== */
import * as maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import * as basemaps from "@protomaps/basemaps";
import { ATTRIBUTION, MAX_BOUNDS, TILES_URL, URUGUAY_BOUNDS, keepFramed, mapStyle } from "./app-map-style.js";
import { keepTrying, readView, reloadTiles, saveView } from "./app-map-session.js";
import {
  LAYER_IDS, PINS, PIN_CSS_PX, SOURCE_ID, COLORS, STACK_BADGE, USER_LOCATION_BEFORE, USER_SOURCE_ID, pinLayers,
  aboveSheet, placeFeatures, placesSource, tapGate, tapTarget, touchBox, userLocationData, userLocationLayers
} from "./app-pins.js";

const container = document.getElementById("app-map");
const core = window.CeliacMapCore;
const store = window.CeliacMapPlacesStore;
const cfg = window.CELIACMAP_CONFIG || {};
const PAGE_SIZE = 500;
// Room for a group at the edge of the country (radius up to 26 px).
const FIT = { padding: 32, animate: false };
// Set once «Mi ubicación» passes a position on this page: from then on the map's view is not kept (ADR-013 D4).
let usedLocation = false;

// MapLibre's own labels (the compass, the attribution button, the map's name for screen readers), in both languages:
// fixed in Spanish they stayed Spanish with the app in English (1.0.2).
const MAP_LOCALE = {
  es: {
    "NavigationControl.ResetBearing": "Volver al norte",
    "AttributionControl.ToggleAttribution": "Mostrar u ocultar la atribución",
    "Map.Title": "Mapa"
  },
  en: {
    "NavigationControl.ResetBearing": "Reset bearing to north",
    "AttributionControl.ToggleAttribution": "Show or hide the attribution",
    "Map.Title": "Map"
  }
};

const mapLocale = () => MAP_LOCALE[core && core.lang() === "en" ? "en" : "es"];

// After a language change: the labels MapLibre already wrote on its controls and canvas.
function relabelMap() {
  const t = mapLocale();
  const set = (selector, text, attrs) => {
    const node = container.querySelector(selector);
    if (node) attrs.forEach((a) => node.setAttribute(a, text));
  };
  set(".maplibregl-ctrl-compass", t["NavigationControl.ResetBearing"], ["title", "aria-label"]);
  set(".maplibregl-ctrl-attrib-button", t["AttributionControl.ToggleAttribution"], ["title", "aria-label"]);
  set(".maplibregl-canvas", t["Map.Title"], ["aria-label"]);
}
document.addEventListener("celiacmap:lang", relabelMap);

function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch (e) {
    return false;
  }
}

function showFallback() {
  const fallback = document.getElementById("app-map-fallback");
  if (fallback) fallback.hidden = false;
}

function emit(name, detail) {
  document.dispatchEvent(new CustomEvent(name, { detail }));
}

async function fetchPlaces() {
  const base = cfg.SUPABASE_URL.replace(/\/+$/, "") + core.PLACES_QUERY;
  const headers = { apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY };
  let rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const res = await fetch(base + "&limit=" + PAGE_SIZE + "&offset=" + offset, { headers });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error("Invalid places response");
    rows = rows.concat(page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

// Draws one pin at the device's pixel ratio: rounded square or circle, light edge, white glyph.
function pinImage(spec, ratio) {
  const size = PIN_CSS_PX * ratio;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const edge = 2 * ratio;
  const inner = size - edge;
  ctx.fillStyle = spec.fill;
  ctx.strokeStyle = COLORS.edge;
  ctx.lineWidth = edge;
  ctx.beginPath();
  if (spec.shape === "square") {
    const r = 7 * ratio;
    const x = edge / 2;
    ctx.moveTo(x + r, x);
    ctx.arcTo(x + inner, x, x + inner, x + inner, r);
    ctx.arcTo(x + inner, x + inner, x, x + inner, r);
    ctx.arcTo(x, x + inner, x, x, r);
    ctx.arcTo(x, x, x + inner, x, r);
  } else {
    ctx.arc(size / 2, size / 2, inner / 2, 0, Math.PI * 2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.glyph;
  if (spec.glyph === "dot") {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 4.5 * ratio, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const px = spec.glyph === "!" ? 17 : 11.5;
    ctx.font = "700 " + px * ratio + "px 'DM Sans', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(spec.glyph, size / 2, size / 2 + ratio);
  }
  return ctx.getImageData(0, 0, size, size);
}

// The mark on the top pin of a stack: a small light disc with a dark edge; the number is a text on top of it.
function badgeImage(ratio) {
  const size = 18 * ratio;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - ratio, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.edge;
  ctx.fill();
  ctx.lineWidth = 1.5 * ratio;
  ctx.strokeStyle = COLORS.stackText;
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

async function addPins(map, places) {
  const ratio = Math.max(1, Math.round(window.devicePixelRatio || 1));
  try { await document.fonts.load("700 12px 'DM Sans'"); } catch (e) { /* the system font draws the glyph */ }
  for (const [id, spec] of Object.entries(PINS)) {
    if (!map.hasImage(id)) map.addImage(id, pinImage(spec, ratio), { pixelRatio: ratio });
  }
  if (!map.hasImage(STACK_BADGE)) map.addImage(STACK_BADGE, badgeImage(ratio), { pixelRatio: ratio });
  map.addSource(SOURCE_ID, placesSource(placeFeatures(places, core)));
  for (const layer of pinLayers()) map.addLayer(layer);
}

// Keeps the place in view above the sheet, measured once the sheet has opened at its real height (1.0.2).
function keepAboveSheet(map, place, zoom) {
  requestAnimationFrame(() => {
    // Back from Lista the map was hidden and may still have that size: measure it as it is now.
    map.resize();
    const sheet = document.getElementById("app-place");
    const height = container.clientHeight;
    const top = sheet && !sheet.hidden
      ? sheet.getBoundingClientRect().top - container.getBoundingClientRect().top
      : height;
    const offset = aboveSheet(map.project([place.lng, place.lat]).y, top, height, zoom !== undefined);
    if (offset === null) return;
    map.easeTo({ center: [place.lng, place.lat], offset: [0, offset], ...(zoom !== undefined ? { zoom } : {}) });
  });
}

function wireTaps(map, byId) {
  const gate = tapGate(setTimeout, clearTimeout);
  map.on("zoomstart", gate.cancel);
  map.on("click", async (event) => {
    const found = map.queryRenderedFeatures(touchBox(event.point), {
      layers: [LAYER_IDS.pins, LAYER_IDS.stackMark, LAYER_IDS.clusters]
    });
    const atMaxZoom = map.getZoom() >= map.getMaxZoom() - 0.05;
    const target = tapTarget(found, event.point, (coords) => map.project(coords), atMaxZoom);
    if (!target) {
      emit("celiacmap:app-close-place");
      return;
    }
    if (target.kind === "cluster") {
      const zoom = await map.getSource(SOURCE_ID).getClusterExpansionZoom(target.feature.properties.cluster_id);
      map.easeTo({ center: target.feature.geometry.coordinates, zoom });
      return;
    }
    if (target.kind === "stack") {
      const places = target.ids.map((id) => byId.get(id)).filter(Boolean);
      if (places.length) {
        gate.tap(Date.now(), event.point, () => {
          emit("celiacmap:app-open-stack", places);
          keepAboveSheet(map, places[0]);
        });
      }
      return;
    }
    const place = byId.get(target.id);
    if (!place) return;
    gate.tap(Date.now(), event.point, () => {
      emit("celiacmap:app-open-place", place);
      keepAboveSheet(map, place);
    });
  });

  // A place chosen in the list: the map goes to it (close enough to show the pin outside its group) and opens it.
  document.addEventListener("celiacmap:app-show-place", (event) => {
    const place = byId.get(event.detail);
    if (!place) return;
    emit("celiacmap:app-open-place", place);
    keepAboveSheet(map, place, Math.max(map.getZoom(), 15));
  });
}

// Tells the list which places are inside the map's current view.
function wireVisible(map, current) {
  const report = () => {
    // A hidden Map tab measures 0 × 0 and its resize ends in a moveend with collapsed bounds: keep the last list.
    if (!container.clientWidth || !container.clientHeight) return;
    const bounds = map.getBounds();
    emit("celiacmap:app-visible", current.rows.filter((p) => bounds.contains([p.lng, p.lat])).map((p) => p.id));
  };
  map.on("moveend", report);
  return report;
}

// The first list adds the pins; a later one (the fresh list after the saved copy) replaces their data.
function placesDrawer(map) {
  const byId = new Map();
  const current = { rows: [] };
  let report = null;
  return async (rows) => {
    byId.clear();
    for (const p of rows) byId.set(p.id, p);
    current.rows = rows;
    if (!report) {
      await addPins(map, rows);
      wireTaps(map, byId);
      report = wireVisible(map, current);
    } else {
      map.getSource(SOURCE_ID).setData(placeFeatures(rows, core));
    }
    emit("celiacmap:app-places", rows);
    report();
  };
}

// The dot: shown only while the position is live (the Map tab watch), removed when it pauses or stops. The first
// reading after a tap brings the map to it. Nothing is kept beyond the last live reading, in this closure.
function wireUserLocation(map, ready) {
  let live = null;
  let added = false;
  const draw = () => {
    if (added) map.getSource(USER_SOURCE_ID).setData(userLocationData(live));
  };
  document.addEventListener("celiacmap:app-position", (event) => {
    const d = event.detail;
    live = d && d.live ? { lat: d.lat, lng: d.lng, accuracy: d.accuracy } : null;
    if (live) usedLocation = true;
    draw();
    if (live && d.center) map.easeTo({ center: [live.lng, live.lat], zoom: Math.max(map.getZoom(), 14) });
  });
  ready.then(() => {
    map.addSource(USER_SOURCE_ID, { type: "geojson", data: userLocationData(null) });
    // Below the pins whether they are already there or come later (they are added on top); also with no places.
    const before = map.getLayer(USER_LOCATION_BEFORE) ? USER_LOCATION_BEFORE : undefined;
    for (const layer of userLocationLayers()) map.addLayer(layer, before);
    added = true;
    draw();
  });
}

function placesError() {
  emit("celiacmap:app-places-error");
}

function start() {
  if (!container) return;
  if (!hasWebGL()) { showFallback(); return; }
  const protocol = new Protocol();
  maplibregl.addProtocol("pmtiles", protocol.tile);
  // Back from a legal page, the map opens where it was (1.0.2); otherwise on the whole of Uruguay.
  const saved = readView(MAX_BOUNDS);
  const view = saved ? { center: [saved.lng, saved.lat], zoom: saved.zoom } : { bounds: URUGUAY_BOUNDS, fitBoundsOptions: FIT };
  let map;
  try {
    map = new maplibregl.Map({
      container,
      style: mapStyle(basemaps, new URL("assets/vendor/", document.baseURI).href),
      ...view,
      maxBounds: MAX_BOUNDS,
      maxZoom: 18,
      maxPitch: 0,
      pitchWithRotate: false,
      touchPitch: false,
      // A fixed credit: a source's attribution shows only after its tiles load, and offline they never do (A8).
      attributionControl: { compact: false, customAttribution: ATTRIBUTION },
      locale: mapLocale()
    });
  } catch (e) {
    showFallback();
    return;
  }
  if (!saved) keepFramed(map, URUGUAY_BOUNDS, FIT);
  window.addEventListener("pagehide", () => saveView(
    { lng: map.getCenter().lng, lat: map.getCenter().lat, zoom: map.getZoom() }, usedLocation));
  map.addControl(new maplibregl.NavigationControl({ showZoom: false, visualizePitch: false }), "top-left");
  map.on("rotate", () => container.classList.toggle("is-rotated", Math.abs(map.getBearing()) > 0.5));
  // Offline the tiles fail (and pmtiles keeps the failure); the places come from the copy, or not at all.
  const failed = { header: false, tiles: new Map() };
  let placesFresh = false;
  let again = null;
  // After a failure it keeps trying until the connection is back (1.0.2): the tiles once their server answers, and the
  // places if they came from the copy.
  const recover = async () => {
    if (!placesFresh && store) {
      const rows = await fetchFresh();
      await drawWhenReady(rows);
      await store.save(rows, Date.now());
      emit("celiacmap:app-places-online");
    }
    if (failed.header || failed.tiles.size) {
      const probe = await fetch(TILES_URL, { headers: { Range: "bytes=0-0" }, cache: "no-store" });
      if (!probe.ok) throw new Error("tiles " + probe.status);
      const now = { header: failed.header, tiles: [...failed.tiles.values()] };
      failed.header = false;
      failed.tiles.clear();
      reloadTiles(map, protocol, "protomaps", "pmtiles://" + TILES_URL, now);
    }
  };
  const retry = () => { if (again) again(); else again = keepTrying(window, recover); };
  map.on("error", (e) => {
    if (e && e.sourceId === "protomaps") {
      const id = e.tile && e.tile.tileID && e.tile.tileID.canonical;
      if (id) failed.tiles.set(id.z + "/" + id.x + "/" + id.y, { z: id.z, x: id.x, y: id.y });
      else failed.header = true;
      retry();
    }
    console.warn("map error", e && e.error && e.error.message);
  });

  const fetchFresh = () => (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY ? fetchPlaces() : Promise.reject(new Error("no config")))
    .then((rows) => { placesFresh = true; return rows; });
  // style.load, not load: the pins show even when the base-map tiles fail (no signal).
  const loaded = new Promise((resolve) => map.once("style.load", resolve));
  wireUserLocation(map, loaded);
  const draw = placesDrawer(map);
  const drawWhenReady = (rows) => loaded.then(() => draw(rows));
  if (!core || !store) {
    placesError();
    return;
  }
  store.boot(fetchFresh, drawWhenReady, Date.now()).catch(placesError).finally(() => { if (!placesFresh) retry(); });
}

start();
