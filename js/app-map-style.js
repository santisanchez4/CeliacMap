/* =====================================================================
   CeliacMap — app-map-style.js (app.html, ADR-013 D8)
   The base map style: Protomaps "light" with the site's palette, 2D,
   points of interest only at street-block zoom, no land cover. Pure:
   no DOM, no network, no location; app-map.js passes the basemaps module.
   ===================================================================== */

// Uruguay + Argentina, zoom 0–15 (extract bbox -73.6,-55.1,-53.0,-21.7; A1b). uy-20261128.pmtiles stays in the bucket as a backup.
export const TILES_URL = "https://mapa.celiacmap.org/uy-ar-20261128.pmtiles";
// The app opens on the whole of Uruguay, as before.
export const URUGUAY_BOUNDS = [[-58.45, -35.0], [-53.1, -30.05]];
// The pan limit covers all of Argentina, from La Quiaca to Tierra del Fuego. East it keeps -50.5: on a portrait phone the
// whole of Uruguay is as wide as the screen and shows ~11° of latitude, and a narrower limit would zoom in.
export const MAX_BOUNDS = [[-74.0, -55.5], [-50.5, -21.0]];
export const POI_MIN_ZOOM = 16;

// Opened with the screen off or still waking up, the map is created while its size is changing, and its first frame
// of Uruguay is computed for the wrong size (A5, A10 on the A03). Each resize frames it again while the camera is still
// the one this function left; anything else that moved the map (a finger, a place, the location) ends it.
export function keepFramed(map, bounds, options) {
  const view = () => {
    const c = map.getCenter();
    return [c.lng, c.lat, map.getZoom(), map.getBearing()];
  };
  let framed = view();
  let fitting = false;
  // A move that has only just started (easeTo from Lista) has not changed the camera yet: it ends the framing too (1.0.2).
  map.on("movestart", () => { if (!fitting) framed = null; });
  map.on("resize", () => {
    if (!framed) return;
    const now = view();
    if (now.some((v, i) => Math.abs(v - framed[i]) > 1e-6)) {
      framed = null;
      return;
    }
    fitting = true;
    map.fitBounds(bounds, options);
    fitting = false;
    framed = view();
  });
}

export const ATTRIBUTION =
  '<a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a> © ' +
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

const PALETTE = {
  background: "#f8f4ee", earth: "#fdfaf5", water: "#cfe0e3",
  park_a: "#e4efe6", park_b: "#cfe6d7", wood_a: "#e4efe6", wood_b: "#d3e8da", scrub_a: "#e8efe4", scrub_b: "#dbe9dd",
  buildings: "#ece4d8", city_label: "#26352b", city_label_halo: "#fdfaf5", subplace_label: "#5e6358",
  subplace_label_halo: "#fdfaf5", state_label: "#8a8f86", state_label_halo: "#fdfaf5", country_label: "#5e6358",
  boundaries: "#b9b2a6"
};

export function mapStyle(basemaps, assetsBase) {
  const flavor = Object.assign({}, basemaps.namedFlavor("light"), PALETTE);
  const layers = basemaps.layers("protomaps", flavor, { lang: "es" })
    // Land cover is ESA WorldCover (CC BY 4.0) and would add a credit (decided 2026-11-29).
    .filter((layer) => layer.id !== "landcover")
    .map((layer) => (layer.id === "pois" ? Object.assign({}, layer, { minzoom: POI_MIN_ZOOM }) : layer));
  return {
    version: 8,
    glyphs: assetsBase + "map-fonts/{fontstack}/{range}.pbf",
    sprite: assetsBase + "map-sprites/light",
    sources: {
      protomaps: { type: "vector", url: "pmtiles://" + TILES_URL }
    },
    layers
  };
}
