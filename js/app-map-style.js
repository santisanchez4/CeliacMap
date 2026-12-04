/* =====================================================================
   CeliacMap — app-map-style.js (app.html, ADR-013 D8)
   The base map style: Protomaps "light" with the site's palette, 2D,
   points of interest only at street-block zoom, no land cover. Pure:
   no DOM, no network, no location; app-map.js passes the basemaps module.
   ===================================================================== */

export const TILES_URL = "https://mapa.celiacmap.org/uy-20261128.pmtiles";
export const URUGUAY_BOUNDS = [[-58.45, -35.0], [-53.1, -30.05]];
// The tiles cover Uruguay only (extract bbox -58.6,-35.1,-53.0,-30.0). The pan limit is taller than Uruguay: on a
// portrait phone the whole country is as wide as the screen and shows ~11° of latitude, and a shorter limit zooms in.
export const MAX_BOUNDS = [[-61.0, -40.0], [-50.5, -25.0]];
export const POI_MIN_ZOOM = 16;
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
      protomaps: { type: "vector", url: "pmtiles://" + TILES_URL, attribution: ATTRIBUTION }
    },
    layers
  };
}
