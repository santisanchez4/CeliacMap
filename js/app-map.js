/* =====================================================================
   CeliacMap — app-map.js (app.html only; ADR-013)
   The full-screen MapLibre map over the PMTiles of Uruguay: 2D, north up,
   rotation allowed (the compass appears when the map is rotated and puts
   north back up). The places and their pins arrive in A4.
   ===================================================================== */
import * as maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import * as basemaps from "@protomaps/basemaps";
import { MAX_BOUNDS, URUGUAY_BOUNDS, mapStyle } from "./app-map-style.js";

const container = document.getElementById("app-map");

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
      fitBoundsOptions: { padding: 24 },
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
}

start();
