/* =====================================================================
   CeliacMap — app-pins.js (app.html, ADR-013 D6)
   The places on the app map: which pin each place gets, the map layers
   that draw them (a symbol layer, not DOM markers), their order, and the
   44 px touch target. Pure: no DOM, no network, no location.
   ===================================================================== */

export const SOURCE_ID = "places";
export const LAYER_IDS = { clusters: "places-clusters", clusterCount: "places-cluster-count", pins: "places-pins" };
// A6: the user-location dot goes below every CeliacMap layer, so it never hides a pin or a group's number.
export const USER_LOCATION_BEFORE = LAYER_IDS.clusters;

export const PIN_CSS_PX = 28;
export const TOUCH_PX = 44;
// 11 (the spike) stacked pins in central Montevideo on the A03; 14 keeps groups until street level.
export const CLUSTER_MAX_ZOOM = 14;
export const CLUSTER_RADIUS = 40;

export const COLORS = {
  dedicated: "#176b4d",
  options: "#a4670f",
  warning: "#b42318",
  cluster: "#2d6a4f",
  edge: "#fffdf9",
  glyph: "#ffffff"
};

// Shape follows the label (square = 100%, circle = options); colour only reinforces it.
export const PINS = {
  dedicated: { shape: "square", fill: COLORS.dedicated, glyph: "100" },
  options: { shape: "circle", fill: COLORS.options, glyph: "dot" },
  "dedicated-warning": { shape: "square", fill: COLORS.warning, glyph: "!" },
  "options-warning": { shape: "circle", fill: COLORS.warning, glyph: "!" }
};

export function pinKind(place, core) {
  const group = core.safetyGroup(place.safety_level) === "gluten_free_100" ? "dedicated" : "options";
  return core.hasWarning(place) ? group + "-warning" : group;
}

export function placeFeatures(places, core) {
  return {
    type: "FeatureCollection",
    features: places
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        properties: { id: p.id, pin: pinKind(p, core) }
      }))
  };
}

export function placesSource(data) {
  return { type: "geojson", data, cluster: true, clusterMaxZoom: CLUSTER_MAX_ZOOM, clusterRadius: CLUSTER_RADIUS };
}

// Added after every base-map layer, so the pins are always on top; in this order, bottom to top.
export function pinLayers() {
  return [
    {
      id: LAYER_IDS.clusters, type: "circle", source: SOURCE_ID, filter: ["has", "point_count"],
      paint: {
        "circle-color": COLORS.cluster,
        "circle-stroke-color": COLORS.edge,
        "circle-stroke-width": 2,
        "circle-radius": ["step", ["get", "point_count"], 17, 10, 21, 50, 26]
      }
    },
    {
      id: LAYER_IDS.clusterCount, type: "symbol", source: SOURCE_ID, filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-font": ["Noto Sans Medium"],
        "text-size": 14,
        "text-allow-overlap": true
      },
      paint: { "text-color": COLORS.glyph }
    },
    {
      id: LAYER_IDS.pins, type: "symbol", source: SOURCE_ID, filter: ["!", ["has", "point_count"]],
      layout: {
        "icon-image": ["get", "pin"],
        "icon-allow-overlap": true,
        "icon-ignore-placement": false,
        "symbol-sort-key": ["match", ["get", "pin"], "options", 0, "dedicated", 1, 2]
      }
    }
  ];
}

// The pin or group nearest to the tap within a TOUCH_PX square, from the features the map found in that box.
export function nearestHit(features, point, project) {
  const half = TOUCH_PX / 2;
  let best = null;
  let bestDistance = Infinity;
  for (const feature of features) {
    const at = project(feature.geometry.coordinates);
    const dx = at.x - point.x;
    const dy = at.y - point.y;
    if (Math.abs(dx) > half || Math.abs(dy) > half) continue;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      best = feature;
      bestDistance = distance;
    }
  }
  return best;
}

export function touchBox(point) {
  const half = TOUCH_PX / 2;
  return [[point.x - half, point.y - half], [point.x + half, point.y + half]];
}
