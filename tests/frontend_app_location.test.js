// «Mi ubicación» and «Ver lugares cerca tuyo» in the app (js/app-location.js, ADR-013 D4, plan §5, A6). Runs app.html
// on linkedom with map-core, geo, app-shell, app-sheet and app-location, and a fake navigator.geolocation.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_location.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";

const html = await Deno.readTextFile("app.html");
const sources = {
  core: await Deno.readTextFile("js/map-core.js"),
  geo: await Deno.readTextFile("js/geo.js"),
  store: await Deno.readTextFile("js/places-store.js"),
  shell: await Deno.readTextFile("js/app-shell.js"),
  sheet: await Deno.readTextFile("js/app-sheet.js"),
  location: await Deno.readTextFile("js/app-location.js"),
};

const LEAK = [/34\.9001/, /56\.1601/, /34\.90010/, /56\.16010/];
const HERE = { latitude: -34.9001, longitude: -56.1601, accuracy: 25 };
const PLACES = [
  { id: "far", name: "Almacén Lejos", category: "shop", country: "Uruguay", city: "Salto", safety_level: "celiac_friendly",
    lat: -31.38, lng: -57.96 },
  { id: "near", name: "Café Cerca", category: "cafe", country: "Uruguay", city: "Montevideo",
    safety_level: "options_available", lat: -34.905, lng: -56.165 },
];

function load() {
  const { window, document } = parseHTML(html);
  window.HTMLElement.prototype.focus = function () { document.focused = this; };
  Object.defineProperty(document, "activeElement", { get: () => document.focused || document.body });
  let visibility = "visible";
  Object.defineProperty(document, "visibilityState", { get: () => visibility });

  const calls = { get: [], watch: [], clear: [] };
  let nextId = 0;
  const geolocation = {
    getCurrentPosition: (ok, fail, options) => calls.get.push({ ok, fail, options }),
    watchPosition: (ok, fail, options) => { calls.watch.push({ ok, fail, options, id: ++nextId }); return nextId; },
    clearWatch: (id) => calls.clear.push(id),
  };
  const requests = [];
  const storageWrites = [];
  const winListeners = {};
  const context = {
    document,
    CustomEvent: window.CustomEvent,
    CELIACMAP_CONFIG: { SUPABASE_URL: "https://abc.supabase.co/", SUPABASE_ANON_KEY: "anon-key" },
    navigator: { geolocation },
    setTimeout: () => 0,
    clearTimeout: () => {},
    localStorage: { getItem: () => null, setItem: (k, v) => storageWrites.push(k + "=" + v) },
    fetch: (url, init) => { requests.push({ url, body: init && init.body }); return new Promise(() => {}); },
    addEventListener: (name, fn) => { winListeners[name] = fn; },
  };
  context.window = context;

  const events = [];
  const dispatch = document.dispatchEvent.bind(document);
  document.dispatchEvent = (event) => {
    events.push({ type: event.type, detail: JSON.stringify(event.detail ?? null) });
    return dispatch(event);
  };

  for (const key of ["core", "geo", "store", "shell", "sheet", "location"]) vm.runInNewContext(sources[key], context);
  const $ = (id) => document.getElementById(id);
  const emit = (name, detail) => document.dispatchEvent(new window.CustomEvent(name, { detail }));
  const act = (root, name) => {
    const el = $(root).querySelector(`[data-locate-action="${name}"]`);
    assert.ok(el, `${root} has «${name}»`);
    el.click();
  };
  const fix = (watch, coords = HERE) => watch.ok({ coords });
  const positions = () => events.filter((e) => e.type === "celiacmap:app-position").map((e) => JSON.parse(e.detail));
  const hide = () => { visibility = "hidden"; document.dispatchEvent(new window.Event("visibilitychange")); };
  emit("celiacmap:app-places", PLACES);
  return { window, document, $, emit, act, fix, calls, positions, events, requests, storageWrites, winListeners, hide };
}

Deno.test("nothing is asked or read when the app opens; Lista offers «Ver lugares cerca tuyo»", () => {
  const { $, calls } = load();
  assert.equal(calls.get.length + calls.watch.length, 0);
  assert.equal($("app-locate").hidden, true);
  assert.equal($("app-fab-locate").getAttribute("aria-pressed"), "false");
  assert.equal($("app-list-near").querySelector('[data-locate-action="near"]').textContent, "Ver lugares cerca tuyo");
});

Deno.test("«Mi ubicación» explains first; «Usar mi ubicación» opens one watch and shows «Buscando tu ubicación…»", () => {
  const { $, act, calls, document } = load();
  $("app-fab-locate").click();
  assert.equal(calls.watch.length, 0, "no reading before the explanation is accepted");
  assert.equal($("app-locate").hidden, false);
  assert.match($("app-locate").textContent, /solo en este teléfono/);
  assert.match($("app-locate").textContent, /No la guardamos ni la enviamos a CeliacMap/);
  assert.equal(document.activeElement.getAttribute("data-locate-action"), "use");
  act("app-locate", "use");
  assert.equal(calls.watch.length, 1);
  assert.deepEqual({ ...calls.watch[0].options }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    "a system reading up to a minute old is accepted");
  assert.match($("app-locate").textContent, /Buscando tu ubicación…/);
  $("app-fab-locate").click();
  $("app-fab-locate").click();
  assert.equal(calls.watch.length, 1, "taps while searching never start another watch");
  assert.equal(calls.get.length, 0, "the map uses only the watch");
});

Deno.test("«Ahora no» closes the explanation, reads nothing and returns the focus to the button", () => {
  const { $, act, calls, document } = load();
  $("app-fab-locate").click();
  act("app-locate", "not-now");
  assert.equal($("app-locate").hidden, true);
  assert.equal(calls.watch.length + calls.get.length, 0);
  assert.equal(document.activeElement, $("app-fab-locate"));
});

Deno.test("a reading shows the dot (live, centred once), the distance in the sheet and the Lista sorted by distance", () => {
  const { $, act, fix, calls, positions, emit } = load();
  $("app-fab-locate").click();
  act("app-locate", "use");
  fix(calls.watch[0]);
  fix(calls.watch[0], { latitude: -34.9002, longitude: -56.1602, accuracy: 20 });
  const [first, second] = positions();
  assert.equal(first.live, true);
  assert.equal(first.center, true, "the first reading after the tap brings the map to it");
  assert.equal(second.center, false, "later readings only move the dot");
  assert.equal($("app-fab-locate").getAttribute("aria-pressed"), "true");
  assert.match($("app-locate").textContent, /Tu ubicación está activa/);

  emit("celiacmap:app-open-place", PLACES[1]);
  assert.match($("app-place-body").querySelector(".app-place-distance").textContent, /en línea recta/);
  const names = [...$("app-list").querySelectorAll(".app-list-item strong")].map((n) => n.textContent);
  assert.deepEqual(names, ["Café Cerca", "Almacén Lejos"], "nearest first");
  assert.ok($("app-list").querySelector(".app-list-distance"));
  assert.match($("app-list-near").textContent, /Ordenados por distancia en línea recta/);

  $("app-fab-locate").click();
  assert.equal(calls.watch.length, 1, "a tap while on recentres, it does not open another watch");
  assert.equal(positions().at(-1).center, true);
});

Deno.test("leaving the Map tab stops the watch and the dot; a late reading is ignored; Map does not restart it alone", () => {
  for (const tab of ["app-tab-list", "app-tab-suggest", "app-tab-more"]) {
    const { $, act, fix, calls, positions } = load();
    $("app-fab-locate").click();
    act("app-locate", "use");
    fix(calls.watch[0]);
    $(tab).click();
    assert.deepEqual(calls.clear, [calls.watch[0].id], `${tab}: clearWatch with the right id`);
    const last = positions().at(-1);
    assert.equal(last.live, false, `${tab}: the dot goes`);
    const before = positions().length;
    fix(calls.watch[0]);
    assert.equal(positions().length, before, `${tab}: a reading that arrives late is ignored`);

    $("app-tab-map").click();
    assert.equal(calls.watch.length, 1, `${tab}: back on Map, no watch without a new tap`);
    assert.equal($("app-fab-locate").getAttribute("aria-pressed"), "false");
    $("app-fab-locate").click();
    assert.equal(calls.watch.length, 2, `${tab}: a new tap starts it again, without the explanation`);
  }
});

Deno.test("in Lista the last reading keeps the order and the distances until «Quitar mi ubicación»", () => {
  const { $, act, fix, calls, positions, document } = load();
  $("app-fab-locate").click();
  act("app-locate", "use");
  fix(calls.watch[0]);
  $("app-tab-list").click();
  const names = [...$("app-list").querySelectorAll(".app-list-item strong")].map((n) => n.textContent);
  assert.deepEqual(names, ["Café Cerca", "Almacén Lejos"]);
  act("app-list-near", "clear");
  assert.equal(positions().at(-1), null, "the sheet and the list forget it");
  assert.equal($("app-list").querySelector(".app-list-distance"), null);
  assert.equal(document.activeElement.getAttribute("data-locate-action"), "near", "focus returns to the Lista button");
});

Deno.test("Android's permission dialog pauses the app but leaves the page visible: the reading goes on (Galaxy A03)", () => {
  const { $, act, fix, calls, positions, emit } = load();
  $("app-fab-locate").click();
  act("app-locate", "use");
  emit("celiacmap:app-pause");
  assert.equal(calls.clear.length, 0, "the watch the person just asked for is not cancelled");
  fix(calls.watch[0]);
  assert.equal(positions().at(-1).live, true, "the dot shows once the permission is granted");
});

Deno.test("background and screen lock (visibilitychange) and pagehide stop everything and forget the position", () => {
  for (const how of ["visibility", "pagehide"]) {
    const { $, act, fix, calls, positions, hide, winListeners } = load();
    $("app-fab-locate").click();
    act("app-locate", "use");
    fix(calls.watch[0]);
    if (how === "visibility") hide();
    if (how === "pagehide") winListeners.pagehide();
    assert.deepEqual(calls.clear, [calls.watch[0].id], how);
    assert.equal(positions().at(-1), null, how);
    assert.equal($("app-locate").hidden, true, how);
    assert.equal($("app-fab-locate").getAttribute("aria-pressed"), "false", how);
  }
});

Deno.test("«Quitar mi ubicación» on the map stops the watch, removes dot and distances and focuses the button", () => {
  const { $, act, fix, calls, positions, document } = load();
  $("app-fab-locate").click();
  act("app-locate", "use");
  fix(calls.watch[0]);
  act("app-locate", "clear");
  assert.deepEqual(calls.clear, [calls.watch[0].id]);
  assert.equal(positions().at(-1), null);
  assert.equal($("app-locate").hidden, true);
  assert.equal(document.activeElement, $("app-fab-locate"));
});

Deno.test("clear messages for a missing permission, a failure and a timeout; a later timeout keeps the dot", () => {
  const cases = [[1, /no tiene permiso/, false], [2, /No pudimos obtener tu ubicación/, true], [3, /está tardando demasiado/, true]];
  for (const [code, text, retry] of cases) {
    const { $, act, calls } = load();
    $("app-fab-locate").click();
    act("app-locate", "use");
    calls.watch[0].fail({ code });
    assert.match($("app-locate").textContent, text, `code ${code}`);
    assert.deepEqual(calls.clear, [calls.watch[0].id], `code ${code}: the watch stops`);
    assert.equal(Boolean($("app-locate").querySelector('[data-locate-action="retry"]')), retry, `code ${code}`);
    if (retry) {
      act("app-locate", "retry");
      assert.equal(calls.watch.length, 2, `code ${code}: «Probar de nuevo» tries again`);
    }
  }
  const { $, act, fix, calls, positions } = load();
  $("app-fab-locate").click();
  act("app-locate", "use");
  fix(calls.watch[0]);
  calls.watch[0].fail({ code: 3 });
  assert.equal(calls.clear.length, 0, "after a reading, a slow update does not stop the dot");
  assert.equal(positions().at(-1).live, true);
  calls.watch[0].fail({ code: 1 });
  assert.equal(positions().at(-1), null, "a permission taken away forgets the position");
});

Deno.test("«Ver lugares cerca tuyo» in Lista explains, then reads once (no watch) and sorts the list", () => {
  const { $, act, calls, document } = load();
  $("app-tab-list").click();
  act("app-list-near", "near");
  assert.match($("app-list-near").textContent, /solo en este teléfono/);
  assert.equal(calls.get.length + calls.watch.length, 0);
  act("app-list-near", "use");
  assert.equal(calls.get.length, 1);
  assert.equal(calls.watch.length, 0, "the watch only runs with the map visible");
  assert.equal(calls.get[0].options.maximumAge, 60000);
  assert.match($("app-list-near").textContent, /Buscando tu ubicación…/);
  calls.get[0].ok({ coords: HERE });
  const names = [...$("app-list").querySelectorAll(".app-list-item strong")].map((n) => n.textContent);
  assert.deepEqual(names, ["Café Cerca", "Almacén Lejos"]);
  $("app-tab-map").click();
  assert.equal(calls.watch.length, 0, "the map does not start following on its own");
  assert.match($("app-locate").textContent, /última ubicación/);
  assert.equal(document.activeElement === $("app-fab-locate"), false);
});

Deno.test("the position never reaches the page, storage, the network or any event but celiacmap:app-position", () => {
  const { $, act, fix, calls, events, requests, storageWrites, document, emit } = load();
  $("app-fab-locate").click();
  act("app-locate", "use");
  fix(calls.watch[0]);
  emit("celiacmap:app-open-place", PLACES[1]);
  $("app-tab-list").click();
  const surfaces = [
    document.documentElement.outerHTML,
    ...requests.map((r) => r.url + " " + (r.body || "")),
    ...storageWrites,
    ...events.filter((e) => e.type !== "celiacmap:app-position").map((e) => e.type + " " + e.detail),
  ];
  for (const surface of surfaces) for (const pattern of LEAK) assert.ok(!pattern.test(surface), "leak: " + pattern);
  assert.ok(events.some((e) => e.type === "celiacmap:app-position" && LEAK[0].test(e.detail)), "the in-memory channel");
});

Deno.test("the texts switch to English", () => {
  const { $, emit, document } = load();
  $("app-fab-locate").click();
  document.documentElement.setAttribute("lang", "en");
  emit("celiacmap:lang", "en");
  assert.match($("app-locate").textContent, /only on this phone/);
  assert.match($("app-list-near").textContent, /See places near you/);
});
