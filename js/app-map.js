/* =====================================================================
   CeliacMap — app-map.js (app.html only; ADR-013)
   The full-screen MapLibre map over the PMTiles of Uruguay: 2D, north up,
   rotation allowed (the compass appears when the map is rotated and puts
   north back up). The approved places are drawn as pins (app-pins.js);
   a tap opens the place through app-shell.js. No location here (A6).
   ===================================================================== */
import * as maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import * as basemaps from "@protomaps/basemaps";
import { MAX_BOUNDS, URUGUAY_BOUNDS, mapStyle } from "./app-map-style.js";
import {
  LAYER_IDS, PINS, PIN_CSS_PX, SOURCE_ID, COLORS, nearestHit, pinLayers, placeFeatures, placesSource, touchBox
} from "./app-pins.js";

const container = document.getElementById("app-map");
const core = window.CeliacMapCore;
const cfg = window.CELIACMAP_CONFIG || {};
const PAGE_SIZE = 500;
// Room for a group at the edge of the country (radius up to 26 px).
const FIT = { padding: 32, animate: false };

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

async function addPins(map, places) {
  const ratio = Math.max(1, Math.round(window.devicePixelRatio || 1));
  try { await document.fonts.load("700 12px 'DM Sans'"); } catch (e) { /* the system font draws the glyph */ }
  for (const [id, spec] of Object.entries(PINS)) {
    if (!map.hasImage(id)) map.addImage(id, pinImage(spec, ratio), { pixelRatio: ratio });
  }
  map.addSource(SOURCE_ID, placesSource(placeFeatures(places, core)));
  for (const layer of pinLayers()) map.addLayer(layer);
}

function wireTaps(map, byId) {
  map.on("click", async (event) => {
    const found = map.queryRenderedFeatures(touchBox(event.point), { layers: [LAYER_IDS.pins, LAYER_IDS.clusters] });
    const hit = nearestHit(found, event.point, (coords) => map.project(coords));
    if (!hit) {
      emit("celiacmap:app-close-place");
      return;
    }
    if (hit.properties.cluster_id != null) {
      const zoom = await map.getSource(SOURCE_ID).getClusterExpansionZoom(hit.properties.cluster_id);
      map.easeTo({ center: hit.geometry.coordinates, zoom }, { originalEvent: event.originalEvent });
      return;
    }
    const place = byId.get(hit.properties.id);
    if (place) emit("celiacmap:app-open-place", place);
  });
}

function placesError() {
  emit("celiacmap:app-places-error");
}

function start() {
  if (!container) return;
  if (!hasWebGL()) { showFallback(); return; }
  maplibregl.addProtocol("pmtiles", new Protocol().tile);
  let map;
  try {
    map = new maplibregl.Map({
      container,
      style: mapStyle(basemaps, new URL("assets/vendor/", document.baseURI).href),
      bounds: URUGUAY_BOUNDS,
      fitBoundsOptions: FIT,
      maxBounds: MAX_BOUNDS,
      maxZoom: 18,
      maxPitch: 0,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: false },
      locale: {
        "NavigationControl.ResetBearing": "Volver al norte",
        "AttributionControl.ToggleAttribution": "Mostrar u ocultar la atribución",
        "Map.Title": "Mapa"
      }
    });
  } catch (e) {
    showFallback();
    return;
  }
  map.addControl(new maplibregl.NavigationControl({ showZoom: false, visualizePitch: false }), "top-left");
  map.on("rotate", () => container.classList.toggle("is-rotated", Math.abs(map.getBearing()) > 0.5));
  map.on("error", (e) => console.warn("map error", e && e.error && e.error.message));

  // The WebView can settle its size after the map is created; until the person moves the map, keep Uruguay whole.
  let moved = false;
  map.on("movestart", (event) => { if (event.originalEvent) moved = true; });
  const refit = () => { if (!moved) map.fitBounds(URUGUAY_BOUNDS, FIT); };
  map.on("resize", refit);
  map.once("load", refit);

  const places = core && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY ? fetchPlaces() : Promise.reject(new Error("no config"));
  // style.load, not load: the pins show even when the base-map tiles fail (no signal).
  const loaded = new Promise((resolve) => map.once("style.load", resolve));
  Promise.all([places, loaded])
    .then(async ([rows]) => {
      await addPins(map, rows);
      wireTaps(map, new Map(rows.map((p) => [p.id, p])));
    })
    .catch(placesError);
}

start();
