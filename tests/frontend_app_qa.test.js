// A10 (QA of the app on the Galaxy A03): what the real phone showed and the code now guards.
// - A double tap on a pin zoomed the map and also opened its sheet: a tap on a pin now waits for a second tap.
// - Opened while the screen was waking up, the map framed Uruguay for the wrong size: each resize frames it again
//   until something moves the map.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_qa.test.js
import assert from "node:assert/strict";
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX, tapGate, aboveSheet } from "../js/app-pins.js";
import { URUGUAY_BOUNDS, keepFramed } from "../js/app-map-style.js";

const mapSource = await Deno.readTextFile("js/app-map.js");

function fakeTimers() {
  let now = 0;
  let next = 1;
  const queue = new Map();
  return {
    schedule: (fn, ms) => { queue.set(next, { fn, at: now + ms }); return next++; },
    cancel: (id) => queue.delete(id),
    advance(ms) {
      now += ms;
      for (const [id, t] of [...queue]) if (t.at <= now) { queue.delete(id); t.fn(); }
    },
    get now() { return now; },
  };
}

Deno.test("a tap on a pin opens after Android's double-tap timeout; a double tap opens nothing", () => {
  assert.equal(DOUBLE_TAP_MS, 300);
  assert.equal(DOUBLE_TAP_PX, 30);
  const timers = fakeTimers();
  const gate = tapGate(timers.schedule, timers.cancel);
  const opened = [];

  assert.equal(gate.tap(timers.now, { x: 100, y: 100 }, () => opened.push("a")), true);
  timers.advance(DOUBLE_TAP_MS - 1);
  assert.deepEqual(opened, [], "nothing opens before the wait ends");
  timers.advance(1);
  assert.deepEqual(opened, ["a"]);

  timers.advance(1000);
  gate.tap(timers.now, { x: 100, y: 100 }, () => opened.push("b"));
  timers.advance(150);
  assert.equal(gate.tap(timers.now, { x: 110, y: 104 }, () => opened.push("c")), false, "the second tap of a double tap");
  timers.advance(1000);
  assert.deepEqual(opened, ["a"], "a double tap zooms and opens no sheet (seen on the A03)");
});

Deno.test("two taps far apart or slow are two taps; a zoom cancels the pending one", () => {
  const timers = fakeTimers();
  const gate = tapGate(timers.schedule, timers.cancel);
  const opened = [];
  gate.tap(timers.now, { x: 100, y: 100 }, () => opened.push("a"));
  timers.advance(100);
  assert.equal(gate.tap(timers.now, { x: 200, y: 100 }, () => opened.push("b")), true, "another pin, 100 px away");
  timers.advance(DOUBLE_TAP_MS);
  assert.deepEqual(opened, ["b"], "only the last tap opens");

  gate.tap(timers.now, { x: 100, y: 100 }, () => opened.push("c"));
  timers.advance(DOUBLE_TAP_MS + 1);
  gate.tap(timers.now, { x: 100, y: 100 }, () => opened.push("d"));
  timers.advance(DOUBLE_TAP_MS);
  assert.deepEqual(opened, ["b", "c", "d"], "a slow second tap is a new tap");

  gate.tap(timers.now, { x: 100, y: 100 }, () => opened.push("e"));
  gate.cancel();
  timers.advance(1000);
  assert.deepEqual(opened, ["b", "c", "d"]);
});

Deno.test("app-map.js opens a place or a stack only through the gate, and a zoom cancels it", () => {
  assert.match(mapSource, /const gate = tapGate\(setTimeout, clearTimeout\);/);
  assert.match(mapSource, /map\.on\("zoomstart", gate\.cancel\);/);
  const taps = mapSource.slice(mapSource.indexOf("function wireTaps"), mapSource.indexOf("celiacmap:app-show-place"));
  for (const name of ["celiacmap:app-open-place", "celiacmap:app-open-stack"]) {
    const at = taps.indexOf(`emit("${name}"`);
    assert.ok(at > 0, name);
    assert.ok(taps.lastIndexOf("gate.tap(Date.now(), event.point, () => {", at) > taps.lastIndexOf("return;", at), name);
  }
});

function fakeMap(camera) {
  const handlers = {};
  const map = {
    fits: 0,
    getCenter: () => ({ lng: camera.lng, lat: camera.lat }),
    getZoom: () => camera.zoom,
    getBearing: () => camera.bearing,
    on: (name, fn) => { (handlers[name] ||= []).push(fn); },
    fire: (name) => (handlers[name] || []).forEach((fn) => fn()),
    fitBounds(bounds, options) {
      this.fits++;
      (handlers.movestart || []).forEach((fn) => fn());
      assert.deepEqual(bounds, URUGUAY_BOUNDS);
      assert.deepEqual(options, { padding: 32 });
      camera.zoom = 5.5 + this.fits / 10;
      camera.lat = -32.5 - this.fits / 100;
    },
  };
  return map;
}

Deno.test("while nothing moved the map, each resize frames Uruguay again (opened with the screen waking, A03)", () => {
  const camera = { lng: -55.8, lat: -32.5, zoom: 4.2, bearing: 0 };
  const map = fakeMap(camera);
  keepFramed(map, URUGUAY_BOUNDS, { padding: 32 });
  map.fire("resize");
  map.fire("resize");
  assert.equal(map.fits, 2, "the size changed twice while the screen woke up");

  camera.zoom += 1;
  map.fire("resize");
  assert.equal(map.fits, 2, "a pinch (or a place, or the location) moved the map: the view is kept");
  camera.zoom -= 1;
  map.fire("resize");
  assert.equal(map.fits, 2, "and it never frames again");
});

Deno.test("1.0.2: a move that has only just started (a place from Lista) ends the framing before the next resize", () => {
  // A03: back from Lista the map resized while easeTo had not moved the camera yet, and it framed Uruguay over it.
  const camera = { lng: -55.8, lat: -32.5, zoom: 4.2, bearing: 0 };
  const map = fakeMap(camera);
  keepFramed(map, URUGUAY_BOUNDS, { padding: 32 });
  map.fire("resize");
  assert.equal(map.fits, 1, "its own framing does not end it");
  map.fire("movestart");
  map.fire("resize");
  assert.equal(map.fits, 1, "another move started: the view is that move's");
});

Deno.test("a rotation alone also ends the framing, and app-map.js calls it right after creating the map", () => {
  const camera = { lng: -55.8, lat: -32.5, zoom: 6, bearing: 0 };
  const map = fakeMap(camera);
  keepFramed(map, URUGUAY_BOUNDS, { padding: 32 });
  camera.bearing = 30;
  map.fire("resize");
  assert.equal(map.fits, 0);
  const created = mapSource.indexOf("new maplibregl.Map(");
  const framed = mapSource.indexOf("keepFramed(map, URUGUAY_BOUNDS, FIT);");
  assert.ok(created > 0 && framed > created);
  assert.ok(framed < mapSource.indexOf("map.addControl("), "before anything else can move the map");
});

Deno.test("the compass is a 44 px touch target (MapLibre's 29 px measured on the A03)", async () => {
  const css = await Deno.readTextFile("css/app.css");
  const rule = css.match(/\.app-map \.maplibregl-ctrl-group \.maplibregl-ctrl-compass \{([^}]*)\}/);
  assert.ok(rule, "a rule more specific than MapLibre's .maplibregl-ctrl-group button");
  assert.match(rule[1], /width: 44px;/);
  assert.match(rule[1], /height: 44px;/);
});

Deno.test("the first Play version is 1.0.0 and versionCode = major×10000 + minor×100 + patch", async () => {
  const gradle = await Deno.readTextFile("apps/mobile/android/app/build.gradle");
  const name = gradle.match(/versionName "(\d+)\.(\d+)\.(\d+)"/);
  const code = gradle.match(/versionCode (\d+)/);
  assert.ok(name && code, "a versionName MAJOR.MINOR.PATCH and a numeric versionCode");
  const [major, minor, patch] = name.slice(1).map(Number);
  assert.ok(minor < 100 && patch < 100, "minor and patch fit in two digits");
  assert.equal(Number(code[1]), major * 10000 + minor * 100 + patch);
  assert.ok(Number(code[1]) >= 10000, "never below the first Play version (1.0.0 = 10000)");
  const shown = (await Deno.readTextFile("app.html")).match(/<span id="app-version">([^<]+)<\/span>/);
  assert.equal(shown[1], name.slice(1).join("."), "Más shows the same version as the build");
});

Deno.test("1.0.2: the tapped place stays above the sheet as it really opens (a card that fits can be taller than half)", () => {
  // A03, AR card at its own height: the sheet top at 300 px of a 1300 px map hid the pin, which sat at 380.
  assert.equal(aboveSheet(380, 300, 1300), -500, "the pin goes to the middle of the map above the sheet");
  assert.equal(aboveSheet(100, 300, 1300), null, "already well above it: the map does not move");
  assert.equal(aboveSheet(270, 300, 1300), -500, "just above the sheet edge still moves it (48 px margin)");
  assert.equal(aboveSheet(380, 300, 1300, true), -500, "from the list it always centres, with its zoom");
  const taps = mapSource.slice(mapSource.indexOf("function wireTaps"));
  for (const name of ["celiacmap:app-open-place", "celiacmap:app-open-stack"]) {
    const at = taps.indexOf(`emit("${name}"`);
    assert.ok(at > 0 && taps.indexOf("keepAboveSheet(map,", at) > at, `${name}: the sheet opens first, then the map moves`);
  }
  assert.doesNotMatch(mapSource, /\* 0\.25/, "no more «a quarter of the height» guess");
});
