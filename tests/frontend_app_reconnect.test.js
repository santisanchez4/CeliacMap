// App 1.0.2: the map comes back by itself when the connection does, and keeps its view across a legal page
// (js/app-map-session.js, used by js/app-map.js; the status line in js/app-shell.js and css/app.css).
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_reconnect.test.js
import assert from "node:assert/strict";
import { RETRY_MS, VIEW_KEY, onReconnect, readView, reloadTiles, saveView } from "../js/app-map-session.js";

const BOUNDS = [[-74.0, -55.5], [-50.5, -21.0]];
const mapSource = await Deno.readTextFile("js/app-map.js");
const sessionSource = await Deno.readTextFile("js/app-map-session.js");

function fakeWindow() {
  const listeners = {};
  const timers = [];
  return {
    addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
    fire: (name) => (listeners[name] || []).forEach((fn) => fn()),
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    timers,
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

Deno.test("when the connection comes back, the app tries again, and again after a failure, then stops", async () => {
  const win = fakeWindow();
  let calls = 0;
  let fail = true;
  onReconnect(win, () => { calls++; return fail ? Promise.reject(new Error("still offline")) : Promise.resolve(); });
  assert.equal(win.timers.length, 0, "nothing runs before the connection comes back");
  win.fire("online");
  win.fire("online");
  assert.equal(win.timers.length, 1, "a second «online» while it is trying starts nothing new");
  assert.equal(win.timers[0].ms, RETRY_MS[0]);
  for (let i = 0; i < RETRY_MS.length; i++) {
    win.timers[i].fn();
    await tick();
  }
  assert.equal(calls, RETRY_MS.length, "one try per delay");
  assert.equal(win.timers.length, RETRY_MS.length, "after the last failure it waits for the next «online»");
  fail = false;
  win.fire("online");
  win.timers.at(-1).fn();
  await tick();
  assert.equal(calls, RETRY_MS.length + 1);
  win.fire("online");
  assert.equal(win.timers.length, RETRY_MS.length + 2, "after a success the next «online» tries again");
});

Deno.test("reloading the tiles forgets the failed archive header and asks the source for its tiles again", () => {
  const tiles = new Map([["https://mapa.celiacmap.org/x.pmtiles", { failed: true }]]);
  const urls = [];
  const map = { getSource: (id) => (id === "protomaps" ? { setUrl: (u) => urls.push(u) } : undefined) };
  reloadTiles(map, { tiles }, "protomaps", "pmtiles://https://mapa.celiacmap.org/x.pmtiles");
  assert.equal(tiles.size, 0, "pmtiles keeps a rejected header promise for ever; a new archive object is made");
  assert.deepEqual(urls, ["pmtiles://https://mapa.celiacmap.org/x.pmtiles"]);
  reloadTiles({ getSource: () => undefined }, { tiles }, "protomaps", "pmtiles://x");
});

function fakeStorage() {
  const data = {};
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

Deno.test("the map view (centre and zoom) survives a legal page in this session, and nothing else is kept", () => {
  const storage = fakeStorage();
  saveView({ lng: -56.1534567, lat: -34.9123456, zoom: 15.2345 }, false, storage);
  assert.deepEqual(Object.keys(storage.data), [VIEW_KEY]);
  assert.deepEqual(JSON.parse(storage.data[VIEW_KEY]), { lng: -56.15346, lat: -34.91235, zoom: 15.23 });
  assert.deepEqual(readView(BOUNDS, storage), { lng: -56.15346, lat: -34.91235, zoom: 15.23 });
});

Deno.test("after «Mi ubicación» the view is not kept: the map may be centred on the person (ADR-013 D4)", () => {
  const storage = fakeStorage();
  saveView({ lng: -56.15, lat: -34.91, zoom: 15 }, false, storage);
  saveView({ lng: -56.16, lat: -34.92, zoom: 16 }, true, storage);
  assert.deepEqual(storage.data, {}, "and the earlier view is removed too");
  assert.equal(readView(BOUNDS, storage), null);
});

Deno.test("a view that is not one the map could have had is ignored, and a storage that throws changes nothing", () => {
  const storage = fakeStorage();
  for (const bad of ["{", "null", '{"lng":"x","lat":-34,"zoom":5}', '{"lng":10,"lat":45,"zoom":5}',
    '{"lng":-56,"lat":-34,"zoom":40}', '{"lng":-56,"lat":-34}']) {
    storage.data[VIEW_KEY] = bad;
    assert.equal(readView(BOUNDS, storage), null, bad);
  }
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
  assert.equal(readView(BOUNDS, broken), null);
  saveView({ lng: -56, lat: -34, zoom: 5 }, false, broken);
  assert.equal(readView(BOUNDS, undefined), null, "no sessionStorage at all");
});

Deno.test("app-map.js wires it: a protocol it can reset, the saved view, «online» and the session-only save", () => {
  assert.match(mapSource, /const protocol = new Protocol\(\);/);
  assert.match(mapSource, /maplibregl\.addProtocol\("pmtiles", protocol\.tile\);/);
  assert.match(mapSource, /readView\(MAX_BOUNDS\)/);
  assert.match(mapSource, /if \(!saved\) keepFramed\(map, URUGUAY_BOUNDS, FIT\);/, "a kept view is not reframed on Uruguay");
  assert.match(mapSource, /onReconnect\(window,/);
  assert.match(mapSource, /reloadTiles\(map, protocol, "protomaps", "pmtiles:\/\/" \+ TILES_URL\)/);
  assert.match(mapSource, /emit\("celiacmap:app-places-online"\)/);
  assert.match(mapSource, /addEventListener\("pagehide", \(\) => saveView\(/);
  assert.match(mapSource, /if \(live\) usedLocation = true;/);
  assert.doesNotMatch(mapSource, /sessionStorage|localStorage/, "only app-map-session.js touches storage");
  assert.doesNotMatch(sessionSource, /localStorage|indexedDB|cookie|fetch\(|geolocation/);
  assert.doesNotMatch(sessionSource.replace(/globalThis\.sessionStorage/g, ""), /sessionStorage/,
    "only the session's own storage, as a default");
});

Deno.test("the offline notice never covers the explanation of «Mi ubicación»", () => {
  const css = Deno.readTextFileSync("css/app.css");
  assert.match(css, /#app-locate:not\(\[hidden\]\) ~ #app-status \{ display: none; \}/);
  const html = Deno.readTextFileSync("app.html");
  assert.ok(html.indexOf('id="app-locate"') < html.indexOf('id="app-status"'), "the selector needs this order");
});
