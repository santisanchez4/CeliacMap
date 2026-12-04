// The pins of the app map (js/app-pins.js, ADR-013 D6): which pin a place gets, the layers that draw them and their
// order, the 44 px touch target and the contrast of each pin against every surface of the real base-map style.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_pins.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";
import * as basemaps from "../assets/vendor/protomaps-basemaps/index.js";
import { mapStyle } from "../js/app-map-style.js";
import {
  CLUSTER_MAX_ZOOM, CLUSTER_RADIUS, COLORS, LAYER_IDS, PINS, PIN_CSS_PX, SOURCE_ID, TOUCH_PX, USER_LOCATION_BEFORE,
  nearestHit, pinKind, pinLayers, placeFeatures, placesSource, touchBox,
} from "../js/app-pins.js";

const { document } = parseHTML("<!doctype html><html lang='es'><body></body></html>");
const browser = { document };
browser.window = browser;
vm.runInNewContext(await Deno.readTextFile("js/map-core.js"), browser);
const core = browser.CeliacMapCore;
const recent = new Date(Date.now() - 2 * 864e5).toISOString();
const old = new Date(Date.now() - 60 * 864e5).toISOString();

Deno.test("each place gets the pin of its public label; a recent community report adds the warning", () => {
  assert.equal(pinKind({ safety_level: "gluten_free_100" }, core), "dedicated");
  assert.equal(pinKind({ safety_level: "options_available" }, core), "options");
  assert.equal(pinKind({ safety_level: "celiac_friendly" }, core), "options");
  assert.equal(pinKind({ safety_level: "something_new" }, core), "options", "an unknown level is never 100%");
  assert.equal(pinKind({ safety_level: "gluten_free_100", community_warning_at: recent }, core), "dedicated-warning");
  assert.equal(pinKind({ safety_level: "options_available", community_warning_at: recent }, core), "options-warning");
  assert.equal(pinKind({ safety_level: "options_available", community_warning_at: old }, core), "options");
});

Deno.test("the shapes follow the label (square 100, circle with a dot) and the colours are D6's", () => {
  assert.deepEqual(PINS.dedicated, { shape: "square", fill: "#176b4d", glyph: "100" });
  assert.deepEqual(PINS.options, { shape: "circle", fill: "#a4670f", glyph: "dot" });
  assert.deepEqual(PINS["dedicated-warning"], { shape: "square", fill: "#b42318", glyph: "!" });
  assert.deepEqual(PINS["options-warning"], { shape: "circle", fill: "#b42318", glyph: "!" });
  assert.equal(COLORS.cluster, "#2d6a4f");
});

Deno.test("the features carry only the id and the pin, and places without coordinates are left out", () => {
  const data = placeFeatures([
    { id: "a", name: "A", lat: -34.9, lng: -56.2, safety_level: "gluten_free_100", city: "Montevideo" },
    { id: "b", name: "B", lat: null, lng: -56.2, safety_level: "options_available" },
    { id: "c", name: "C", lat: -33.1, lng: -58.3, safety_level: "options_available" },
  ], core);
  assert.deepEqual(data.features.map((f) => f.properties), [{ id: "a", pin: "dedicated" }, { id: "c", pin: "options" }]);
  assert.deepEqual(data.features[0].geometry.coordinates, [-56.2, -34.9]);
  const source = placesSource(data);
  assert.equal(source.cluster, true);
  assert.equal(source.clusterMaxZoom, CLUSTER_MAX_ZOOM);
  assert.ok(CLUSTER_MAX_ZOOM >= 14, "dense centres stay grouped until street level (A03, Ciudad Vieja)");
  assert.equal(source.clusterRadius, CLUSTER_RADIUS);
});

Deno.test("layers: groups, their number, then the pins on top; the location dot (A6) goes below all of them", () => {
  const layers = pinLayers();
  assert.deepEqual(layers.map((l) => l.id), [LAYER_IDS.clusters, LAYER_IDS.clusterCount, LAYER_IDS.pins]);
  assert.ok(layers.every((l) => l.source === SOURCE_ID));
  assert.equal(USER_LOCATION_BEFORE, layers[0].id, "the dot is inserted before the first CeliacMap layer");
  const pins = layers.find((l) => l.id === LAYER_IDS.pins);
  assert.equal(pins.type, "symbol", "a symbol layer, not DOM markers");
  assert.deepEqual(pins.layout["icon-image"], ["get", "pin"]);
  assert.equal(pins.layout["icon-allow-overlap"], true, "a pin is never hidden by a base-map label");
  const count = layers.find((l) => l.id === LAYER_IDS.clusterCount);
  assert.equal(count.layout["text-allow-overlap"], true, "a group always shows its number");
  assert.deepEqual(count.layout["text-font"], ["Noto Sans Medium"], "a font packaged with the app");
});

Deno.test("pins are larger than the spike's (16 px) and the touch target is 44 px around the tap", () => {
  assert.ok(PIN_CSS_PX >= 24 && PIN_CSS_PX <= 28 && PIN_CSS_PX > 16);
  assert.equal(TOUCH_PX, 44);
  assert.deepEqual(touchBox({ x: 100, y: 200 }), [[78, 178], [122, 222]]);
});

Deno.test("a tap picks the nearest pin within 22 px, even outside the drawn pin, and nothing further away", () => {
  const at = { a: { x: 118, y: 200 }, b: { x: 100, y: 210 }, c: { x: 140, y: 200 } };
  const f = (id) => ({ id, geometry: { coordinates: id } });
  const project = (id) => at[id];
  assert.equal(nearestHit([f("a"), f("b")], { x: 100, y: 200 }, project).id, "b");
  assert.equal(nearestHit([f("a")], { x: 100, y: 200 }, project).id, "a", "18 px away still counts");
  assert.equal(nearestHit([f("c")], { x: 100, y: 200 }, project), null, "40 px away does not");
  assert.equal(nearestHit([], { x: 0, y: 0 }, project), null);
});

function luminance(hex) {
  const n = hex.replace("#", "");
  const c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

Deno.test("every pin and group colour keeps ≥ 3:1 against every surface of the map, and its glyph ≥ 4.5:1", () => {
  const style = mapStyle(basemaps, "https://localhost/assets/vendor/");
  const surfaces = new Set();
  for (const layer of style.layers) {
    if (layer.type !== "fill" && layer.type !== "background") continue;
    for (const m of JSON.stringify(layer.paint || {}).matchAll(/#[0-9a-fA-F]{6}\b/g)) surfaces.add(m[0].toLowerCase());
  }
  assert.ok(surfaces.size >= 10, "the surfaces were read from the real style");
  for (const name of ["dedicated", "options", "warning", "cluster"]) {
    for (const surface of surfaces) {
      const ratio = contrast(COLORS[name], surface);
      assert.ok(ratio >= 3, `${name} ${COLORS[name]} on ${surface}: ${ratio.toFixed(2)}`);
    }
    assert.ok(contrast(COLORS[name], COLORS.glyph) >= 4.5, `white on ${name}`);
  }
});
