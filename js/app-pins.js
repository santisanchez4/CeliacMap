/* =====================================================================
   CeliacMap — app-pins.js (app.html, ADR-013 D6)
   The places on the app map: which pin each place gets, the map layers
   that draw them (a symbol layer, not DOM markers), their order, the
   44 px touch target, and the places that share one spot (a stack: one
   pin on top with a mark, and a list on tap), and the layers of the
   location dot (A6). Pure: no DOM, no network, and it never asks for or
   keeps a position: userLocationData only turns the one it is given into
   map data.
   ===================================================================== */

export const SOURCE_ID = "places";
export const LAYER_IDS = {
  clusters: "places-clusters", clusterCount: "places-cluster-count", pins: "places-pins", stackMark: "places-stack-mark"
};
// A6: the user-location dot goes below every CeliacMap layer, so it never hides a pin or a group's number.
export const USER_LOCATION_BEFORE = LAYER_IDS.clusters;
export const USER_SOURCE_ID = "user-location";
export const USER_LAYER_IDS = { accuracy: "user-location-accuracy", dot: "user-location-dot" };
// The web's dot colour (css/styles.css .user-location-dot), so both read as «you are here».
export const USER_COLOR = "#1d4ed8";
const EARTH_CIRCUMFERENCE_M = 40075016.686;

export const PIN_CSS_PX = 28;
export const TOUCH_PX = 44;
// 11 (the spike) stacked pins in central Montevideo on the A03; 14 keeps groups until street level.
export const CLUSTER_MAX_ZOOM = 14;
export const CLUSTER_RADIUS = 40;
// At the maximum zoom (18) a 28 px pin covers about 14 m: closer places stay on top of each other.
export const STACK_METERS = 14;
export const STACK_BADGE = "stack-badge";

export const COLORS = {
  dedicated: "#176b4d",
  options: "#a4670f",
  warning: "#b42318",
  cluster: "#2d6a4f",
  edge: "#fffdf9",
  glyph: "#ffffff",
  stackText: "#26352b"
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

export function metersBetween(a, b) {
  const dy = (a[1] - b[1]) * 111320;
  const dx = (a[0] - b[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

// Places closer than STACK_METERS form a stack; the first of each (in the given order) is drawn on top and carries
// `stack` = how many places share that point, so the map can mark it.
function markStacks(features) {
  const group = features.map((_, i) => i);
  const root = (i) => (group[i] === i ? i : (group[i] = root(group[i])));
  for (let i = 0; i < features.length; i++) {
    for (let j = i + 1; j < features.length; j++) {
      if (metersBetween(features[i].geometry.coordinates, features[j].geometry.coordinates) < STACK_METERS) {
        group[root(j)] = root(i);
      }
    }
  }
  const members = new Map();
  features.forEach((_, i) => {
    const r = root(i);
    if (!members.has(r)) members.set(r, []);
    members.get(r).push(i);
  });
  for (const list of members.values()) {
    if (list.length > 1) features[Math.min(...list)].properties.stack = list.length;
  }
  return features;
}

export function placeFeatures(places, core) {
  return {
    type: "FeatureCollection",
    features: markStacks(places
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        properties: { id: p.id, pin: pinKind(p, core) }
      })))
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
        "symbol-sort-key": ["+", ["match", ["get", "pin"], "options", 0, "dedicated", 1, 2], ["case", ["has", "stack"], 10, 0]]
      }
    },
    {
      // The small mark on the top pin of a stack: how many places share that point.
      id: LAYER_IDS.stackMark, type: "symbol", source: SOURCE_ID,
      filter: ["all", ["!", ["has", "point_count"]], ["has", "stack"]],
      layout: {
        "icon-image": STACK_BADGE,
        "icon-offset": [12, -12],
        "icon-allow-overlap": true,
        "text-field": ["to-string", ["get", "stack"]],
        "text-font": ["Noto Sans Medium"],
        "text-size": 11,
        "text-offset": [1.09, -1.09],
        "text-allow-overlap": true
      },
      paint: { "text-color": COLORS.stackText }
    }
  ];
}

// The dot as map data: one point, or nothing. k is the accuracy circle's radius in pixels at zoom 0 (512 px tiles).
export function userLocationData(position) {
  const empty = { type: "FeatureCollection", features: [] };
  if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return empty;
  const accuracy = Number.isFinite(position.accuracy) && position.accuracy > 0 ? position.accuracy : 0;
  const k = (accuracy * 512) / (EARTH_CIRCUMFERENCE_M * Math.cos((position.lat * Math.PI) / 180));
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "Point", coordinates: [position.lng, position.lat] }, properties: { k } }]
  };
}

// The accuracy circle (how far off the reading may be) and the dot, both below the pins (USER_LOCATION_BEFORE).
export function userLocationLayers() {
  return [
    {
      id: USER_LAYER_IDS.accuracy, type: "circle", source: USER_SOURCE_ID,
      paint: {
        "circle-color": USER_COLOR,
        "circle-opacity": 0.12,
        "circle-stroke-color": USER_COLOR,
        "circle-stroke-opacity": 0.45,
        "circle-stroke-width": 1,
        "circle-pitch-alignment": "map",
        "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 0, ["get", "k"], 22, ["*", ["get", "k"], 4194304]]
      }
    },
    {
      id: USER_LAYER_IDS.dot, type: "circle", source: USER_SOURCE_ID,
      paint: { "circle-color": USER_COLOR, "circle-radius": 8, "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 }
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

// What a tap means. A group zooms in; one pin opens its place; several pins under the finger open the list «N lugares
// en este punto» when the map cannot zoom further or when they are in the same spot (closer than STACK_METERS).
export function tapTarget(features, point, project, atMaxZoom) {
  const seen = new Set();
  const unique = features.filter((f) => {
    const key = f.properties.cluster_id != null ? "c" + f.properties.cluster_id : "p" + f.properties.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const hit = nearestHit(unique, point, project);
  if (!hit) return null;
  if (hit.properties.cluster_id != null) return { kind: "cluster", feature: hit };
  const half = TOUCH_PX / 2;
  const pins = unique.filter((f) => {
    if (f.properties.cluster_id != null) return false;
    const at = project(f.geometry.coordinates);
    return Math.abs(at.x - point.x) <= half && Math.abs(at.y - point.y) <= half;
  });
  const together = atMaxZoom
    ? pins
    : pins.filter((f) => metersBetween(f.geometry.coordinates, hit.geometry.coordinates) < STACK_METERS);
  if (together.length > 1) return { kind: "stack", ids: together.map((f) => f.properties.id) };
  return { kind: "place", id: hit.properties.id };
}

// A tap on a pin waits for a possible second tap before it opens anything: a double tap zooms the map and opens
// nothing (seen on the A03 in A4 and A10). 300 ms is Android's own double-tap timeout; MapLibre zooms on a second tap
// closer than 30 px.
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_PX = 30;

export function tapGate(schedule, cancel, delay = DOUBLE_TAP_MS) {
  let timer = null;
  let last = null;
  const stop = () => {
    if (timer !== null) cancel(timer);
    timer = null;
  };
  return {
    // Returns false when this tap is the second of a double tap: the pending action is dropped.
    tap(time, point, action) {
      const second = last !== null && time - last.time < delay &&
        Math.hypot(point.x - last.x, point.y - last.y) < DOUBLE_TAP_PX;
      stop();
      if (second) {
        last = null;
        return false;
      }
      last = { time, x: point.x, y: point.y };
      timer = schedule(() => {
        timer = null;
        action();
      }, delay);
      return true;
    },
    cancel: stop
  };
}

export function touchBox(point) {
  const half = TOUCH_PX / 2;
  return [[point.x - half, point.y - half], [point.x + half, point.y + half]];
}

// Where the camera moves so a place sits in the middle of the map above the sheet (1.0.2: the sheet's real top, since
// a card that fits can be taller than half). null: the pin is already well above it. `always`: from the list.
export function aboveSheet(pinY, sheetTop, height, always = false, margin = 48) {
  if (!always && pinY < sheetTop - margin) return null;
  return (sheetTop - height) / 2;
}
