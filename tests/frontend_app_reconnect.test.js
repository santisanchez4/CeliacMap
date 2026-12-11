// App 1.0.2: the map comes back by itself when the connection does, and keeps its view across a legal page
// (js/app-map-session.js, used by js/app-map.js; the status line in js/app-shell.js and css/app.css).
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_reconnect.test.js
import assert from "node:assert/strict";
import { RETRY_MS, VIEW_KEY, keepTrying, readView, reloadTiles, saveView } from "../js/app-map-session.js";

const BOUNDS = [[-74.0, -55.5], [-50.5, -21.0]];
const mapSource = await Deno.readTextFile("js/app-map.js");
const sessionSource = await Deno.readTextFile("js/app-map-session.js");

function fakeWindow() {
  const listeners = {};
  const timers = [];
  return {
    addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
    fire: (name) => (listeners[name] || []).forEach((fn) => fn()),
    setTimeout: (fn, ms) => { timers.push({ fn, ms, live: true }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].live = false; },
    timers,
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

Deno.test("A03: after airplane mode the network took longer than three tries, so the app keeps trying, at most once a minute, until it works", async () => {
  const win = fakeWindow();
  let calls = 0;
  let fail = true;
  const again = keepTrying(win, () => { calls++; return fail ? Promise.reject(new Error("still offline")) : Promise.resolve(); });
  assert.deepEqual(win.timers.map((t) => t.ms), [RETRY_MS[0]], "the first try waits a moment");
  const failures = RETRY_MS.length + 2;
  for (let i = 0; i < failures; i++) {
    win.timers.at(-1).fn();
    await tick();
  }
  assert.equal(calls, failures);
  const last = RETRY_MS.at(-1);
  assert.deepEqual(win.timers.map((t) => t.ms), [...RETRY_MS, last, last, last], "longer waits, then the last one again and again");
  assert.equal(last, 60000, "at most one try a minute");
  fail = false;
  win.timers.at(-1).fn();
  await tick();
  assert.equal(calls, failures + 1);
  assert.equal(win.timers.length, failures + 1, "after a success nothing more is scheduled");
  win.fire("online");
  assert.equal(calls, failures + 1, "nothing failed since: «online» does nothing");

  again();
  again();
  assert.equal(win.timers.length, failures + 2, "a later failure starts it once more, and only once");
  assert.equal(win.timers.at(-1).ms, RETRY_MS[0]);
});

Deno.test("where «online» does fire, it tries at once instead of waiting, and never twice at the same time", async () => {
  const win = fakeWindow();
  let calls = 0;
  let release;
  keepTrying(win, () => { calls++; return new Promise((r, reject) => { release = reject; }); });
  win.fire("online");
  assert.equal(win.timers[0].live, false, "the waiting try is cancelled");
  win.fire("online");
  await tick();
  assert.equal(calls, 1, "a try is running: the second «online» waits for it");
  release(new Error("offline"));
  await tick();
  assert.equal(win.timers.at(-1).ms, RETRY_MS[1]);
});

function fakeMap() {
  const calls = [];
  return {
    calls,
    getSource: (id) => (id === "protomaps" ? { setUrl: (u) => calls.push(["setUrl", u]) } : undefined),
    refreshTiles: (id, tiles) => calls.push(["refreshTiles", id, tiles]),
  };
}

Deno.test("the archive header failed (started offline): pmtiles forgets it and the source asks for it again", () => {
  const tiles = new Map([["https://mapa.celiacmap.org/x.pmtiles", { failed: true }]]);
  const map = fakeMap();
  reloadTiles(map, { tiles }, "protomaps", "pmtiles://https://mapa.celiacmap.org/x.pmtiles", { header: true, tiles: [] });
  assert.equal(tiles.size, 0, "pmtiles keeps a rejected header promise for ever; a new archive object is made");
  assert.deepEqual(map.calls, [["setUrl", "pmtiles://https://mapa.celiacmap.org/x.pmtiles"]]);
  reloadTiles({ getSource: () => undefined }, { tiles }, "protomaps", "pmtiles://x", { header: true, tiles: [] });
});

Deno.test("A03: only some tiles failed (zoomed in offline): those tiles are asked for again, by name", () => {
  // MapLibre's own reload marks an errored tile «loading» and then waits for a request that already ended: it never
  // asks again. refreshTiles marks it «expired», which sends a new request.
  const tiles = new Map([["u", {}]]);
  const map = fakeMap();
  const failed = [{ z: 15, x: 11290, y: 19780 }, { z: 15, x: 11291, y: 19780 }];
  reloadTiles(map, { tiles }, "protomaps", "pmtiles://u", { header: false, tiles: failed });
  assert.equal(tiles.size, 0, "the failed directories are forgotten too");
  assert.deepEqual(map.calls, [["refreshTiles", "protomaps", failed]]);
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
  assert.match(mapSource, /keepTrying\(window,/);
  assert.match(mapSource, /failed\.tiles\.set\(/, "a failed tile is noted by its z / x / y");
  assert.match(mapSource, /else failed\.header = true;/, "an error without a tile is the archive header");
  assert.match(mapSource, /Range: "bytes=0-0"/, "the tiles are reloaded only once their server answers");
  assert.match(mapSource, /reloadTiles\(map, protocol, "protomaps", "pmtiles:\/\/" \+ TILES_URL, now\)/);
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
