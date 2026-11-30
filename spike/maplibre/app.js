// MapLibre GL JS + PMTiles spike page. Not published: see docs/plans/SPIKE-maplibre-pmtiles.md.
import * as maplibregl from "maplibre-gl";
import { FileSource, PMTiles, Protocol } from "pmtiles";
import { layers, namedFlavor } from "@protomaps/basemaps";

const B = window.SpikeBench;
const base = new URL(".", location.href).href;
const file = B.params.get("file") || "uy-ar-z15";
const ATTRIBUTION =
  '<a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a> © ' +
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) {
    return false;
  }
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

const labelOf = (level) => (level === "gluten_free_100" ? "Espacio 100% sin gluten" : "Tiene opciones sin gluten");
const placesPromise = fetch(base + "data/places.json").then((r) => r.json());

// The site's palette over Protomaps "light" (Positron-like): warm off-white land, muted water, brand greens for parks.
const flavor = {
  ...namedFlavor("light"),
  background: "#f8f4ee", earth: "#fdfaf5", water: "#cfe0e3",
  park_a: "#e4efe6", park_b: "#cfe6d7", wood_a: "#e4efe6", wood_b: "#d3e8da", scrub_a: "#e8efe4", scrub_b: "#dbe9dd",
  buildings: "#ece4d8", city_label: "#26352b", city_label_halo: "#fdfaf5", subplace_label: "#5e6358",
  subplace_label_halo: "#fdfaf5", state_label: "#8a8f86", state_label_halo: "#fdfaf5", country_label: "#5e6358",
  boundaries: "#b9b2a6"
};

function style() {
  return {
    version: 8,
    glyphs: base + "fonts/{fontstack}/{range}.pbf",
    sprite: base + "vendor/sprites/light",
    sources: {
      protomaps: { type: "vector", url: "pmtiles://" + base + "data/" + file + ".pmtiles", attribution: ATTRIBUTION }
    },
    // No "landcover": it is ESA WorldCover (CC BY 4.0) and would add a credit; decided 2026-11-29.
    layers: layers("protomaps", flavor, { lang: "es" }).filter((l) => l.id !== "landcover")
  };
}

function showFallback() {
  document.getElementById("fallback").hidden = false;
  placesPromise.then((places) => {
    const list = document.getElementById("fallback-list");
    list.innerHTML = places
      .slice()
      .sort((a, b) => String(a.city).localeCompare(String(b.city)) || String(a.name).localeCompare(String(b.name)))
      .map((p) => `<li><strong>${esc(p.name)}</strong> · ${esc(p.city)} · ${labelOf(p.safety_level)}</li>`)
      .join("");
  });
  B.mark("fallback");
}

function geojson(places) {
  return {
    type: "FeatureCollection",
    features: places
      .filter((p) => p.lat != null && p.lng != null)
      .map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        properties: {
          id: p.id, name: p.name, city: p.city, address: p.address || "",
          group: p.community_warning_at ? "warning" : p.safety_level === "gluten_free_100" ? "dedicated" : "options",
          level: p.safety_level
        }
      }))
  };
}

function addPins(map, places) {
  map.addSource("places", { type: "geojson", data: geojson(places), cluster: true, clusterMaxZoom: 11, clusterRadius: 40 });
  map.addLayer({
    id: "clusters", type: "circle", source: "places", filter: ["has", "point_count"],
    paint: {
      "circle-color": "#2d6a4f", "circle-opacity": 0.9, "circle-stroke-color": "#fffdf9", "circle-stroke-width": 2,
      "circle-radius": ["step", ["get", "point_count"], 14, 10, 18, 50, 24]
    }
  });
  map.addLayer({
    id: "cluster-count", type: "symbol", source: "places", filter: ["has", "point_count"],
    layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Medium"], "text-size": 13 },
    paint: { "text-color": "#ffffff" }
  });
  map.addLayer({
    id: "pins", type: "circle", source: "places", filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-radius": 8, "circle-stroke-width": 2, "circle-stroke-color": "#fffdf9",
      "circle-color": ["match", ["get", "group"], "dedicated", "#176b4d", "warning", "#b42318", "#a4670f"]
    }
  });
}

function add3d(map) {
  map.addLayer({
    id: "buildings-3d", type: "fill-extrusion", source: "protomaps", "source-layer": "buildings", minzoom: 15,
    paint: {
      "fill-extrusion-color": "#e4d9c8",
      "fill-extrusion-height": ["coalesce", ["get", "height"], 6],
      "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
      "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 15, 0, 15.5, 0.85]
    }
  }, "pins");
}

function wireCard(map) {
  const card = document.getElementById("card");
  const close = () => { card.hidden = true; };
  map.on("click", "pins", (e) => {
    const p = e.features[0].properties;
    card.innerHTML = `<h2>${esc(p.name)}</h2><p class="label">${labelOf(p.level)}</p>` +
      `<p>${esc(p.address)}</p><p>${esc(p.city)}</p><button type="button">Cerrar</button>`;
    card.hidden = false;
    card.querySelector("button").addEventListener("click", () => history.back());
    history.pushState({ card: true }, "");
  });
  map.on("click", "clusters", async (e) => {
    const f = e.features[0];
    const zoom = await map.getSource("places").getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom });
  });
  for (const id of ["pins", "clusters"]) {
    map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
  }
  window.addEventListener("popstate", close);
}

function wireNearby(map) {
  let marker = null;
  document.getElementById("nearby").addEventListener("click", () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const at = [pos.coords.longitude, pos.coords.latitude];
      const el = document.createElement("div");
      el.className = "user-dot";
      if (marker) marker.remove();
      marker = new maplibregl.Marker({ element: el }).setLngLat(at).addTo(map);
      map.flyTo({ center: at, zoom: 14 });
    }, () => {}, { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && marker) { marker.remove(); marker = null; }
  });
}

// ?source=blob: read the whole archive once into a Blob and serve ranges from it (a server that ignores Range, like
// Capacitor's local server, cannot serve PMTiles directly).
async function blobStyle(protocol) {
  const blob = await (await fetch(base + "data/" + file + ".pmtiles")).blob();
  const archive = new PMTiles(new FileSource(new File([blob], file + ".pmtiles")));
  protocol.add(archive);
  const s = style();
  s.sources.protomaps.url = "pmtiles://" + archive.source.getKey();
  B.mark("blob-ready");
  return s;
}

async function start() {
  if (!hasWebGL() || B.params.get("nowebgl") === "1") { showFallback(); return; }
  const protocol = new Protocol();
  maplibregl.addProtocol("pmtiles", protocol.tile);
  const map = new maplibregl.Map({
    container: "map", style: B.params.get("source") === "blob" ? await blobStyle(protocol) : style(), bounds: window.SPIKE_START.bounds, fitBoundsOptions: { padding: 24 },
    attributionControl: { compact: false }, maxPitch: 70, hash: B.params.get("hash") === "1"
  });
  window.__map = map;
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.on("error", (e) => console.warn("map error", e && e.error && e.error.message));
  map.once("idle", () => B.mark("tiles-idle"));
  map.on("load", async () => {
    B.mark("map-load");
    const places = await placesPromise;
    addPins(map, places);
    add3d(map);
    wireCard(map);
    wireNearby(map);
    B.mark("pins-ready");
    map.once("idle", () => {
      const move = (lng, lat, zoom, pitch, bearing, ms) =>
        map.easeTo({ center: [lng, lat], zoom, pitch, bearing, duration: ms, essential: true });
      B.ready("maplibre", window.SpikeRoute(move), { file, places: places.length, maplibre: maplibregl.getVersion() });
    });
  });
}

start();
