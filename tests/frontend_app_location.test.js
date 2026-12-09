// «Mi ubicación» and «Ver lugares cerca tuyo» in the app (js/app-location.js, ADR-013 D4, plan §5, A6; 1.0.1: the button
// is the only switch, nothing stays fixed on the map, and leaving a tab forgets the position). Runs app.html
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
  const timers = new Map();
  let nextTimer = 0;
  // Runs the timers pending now (the brief notice's), as if their time had passed.
  const flush = () => { for (const [id, timer] of [...timers]) { timers.delete(id); timer.fn(); } };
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
    setTimeout: (fn, ms) => { timers.set(++nextTimer, { fn, ms }); return nextTimer; },
    clearTimeout: (id) => { timers.delete(id); },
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
  const label = () => $("app-fab-locate").getAttribute("aria-label");
  const active = () => $("app-fab-locate").classList.contains("is-active");
  // Turns the location on from the map: the first tap of the session explains, «Usar mi ubicación» opens the watch.
  const turnOn = () => {
    $("app-fab-locate").click();
    if ($("app-locate").querySelector('[data-locate-action="use"]')) act("app-locate", "use");
    fix(calls.watch.at(-1));
  };
  return { window, document, $, emit, act, fix, calls, positions, events, requests, storageWrites, winListeners, hide,
    flush, timers, label, active, turnOn };
}

Deno.test("nothing is asked or read when the app opens; Lista offers «Ver lugares cerca tuyo»", () => {
  const { $, calls } = load();
  assert.equal(calls.get.length + calls.watch.length, 0);
  assert.equal($("app-locate").hidden, true);
  assert.equal($("app-fab-locate").hasAttribute("aria-pressed"), false, "the label says the state: no aria-pressed");
  assert.equal($("app-fab-locate").getAttribute("aria-label"), "Mostrar mi ubicación");
  assert.equal($("app-fab-locate").classList.contains("is-active"), false);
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
  assert.equal($("app-fab-locate").getAttribute("aria-label"), "Quitar mi ubicación", "active from the tap on");
  $("app-fab-locate").click();
  assert.deepEqual(calls.clear, [calls.watch[0].id], "a tap while searching cancels the search");
  assert.equal($("app-locate").hidden, true);
  $("app-fab-locate").click();
  assert.equal(calls.watch.length, 2, "the next tap searches again, without the explanation");
  assert.equal(calls.clear.length, calls.watch.length - 1, "never two watches at once");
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

Deno.test("a reading shows the dot (live, centred once) and the distance; a brief notice, then nothing fixed on the map", () => {
  const { $, act, fix, calls, positions, emit, flush, timers, label, active } = load();
  $("app-fab-locate").click();
  act("app-locate", "use");
  fix(calls.watch[0]);
  assert.equal($("app-locate").hidden, false);
  assert.equal($("app-locate").textContent.trim(), "Tu ubicación se usa solo en tu teléfono.");
  assert.equal($("app-locate").querySelector("button"), null, "the notice has no «Quitar mi ubicación»");
  assert.equal(timers.size, 1);
  assert.ok([...timers.values()][0].ms >= 3000 && [...timers.values()][0].ms <= 4000, "it goes away in 3–4 s");
  fix(calls.watch[0], { latitude: -34.9002, longitude: -56.1602, accuracy: 20 });
  const [first, second] = positions();
  assert.equal(first.live, true);
  assert.equal(first.center, true, "the first reading after the tap brings the map to it");
  assert.equal(second.center, false, "later readings only move the dot: the map moves freely");
  assert.equal(label(), "Quitar mi ubicación");
  assert.equal(active(), true);

  flush();
  assert.equal($("app-locate").hidden, true, "nothing stays fixed on the map");
  assert.equal($("app-locate").innerHTML, "");
  fix(calls.watch[0]);
  assert.equal(positions().at(-1).live, true, "the location goes on after the notice");
  assert.equal($("app-locate").hidden, true, "a new reading does not bring the notice back");
  assert.equal(active(), true);
  emit("celiacmap:app-open-place", PLACES[1]);
  assert.match($("app-place-body").querySelector(".app-place-distance").textContent, /en línea recta/);
});

Deno.test("a second tap on the button turns it off: watch, dot, distances and notice go, the focus stays", () => {
  const { $, calls, positions, document, timers, label, active, turnOn } = load();
  turnOn();
  $("app-fab-locate").click();
  assert.deepEqual(calls.clear, [calls.watch[0].id]);
  assert.equal(positions().at(-1), null);
  assert.equal($("app-locate").hidden, true, "the notice goes with it");
  assert.equal(timers.size, 0, "its timer too");
  assert.equal(label(), "Mostrar mi ubicación");
  assert.equal(active(), false);
  assert.equal(document.activeElement, $("app-fab-locate"));
  const before = positions().length;
  calls.watch[0].ok({ coords: HERE });
  assert.equal(positions().length, before, "a reading that arrives late is ignored");
  assert.equal(calls.watch.length, 1, "turning it off does not search again");
});

Deno.test("turned off and on again before the notice ends: the old timer never hides the new notice", () => {
  const { $, calls, timers, flush, turnOn } = load();
  turnOn();
  $("app-fab-locate").click();
  turnOn();
  assert.equal(calls.watch.length, 2);
  assert.equal(timers.size, 1, "one notice, one timer");
  assert.equal($("app-locate").textContent.trim(), "Tu ubicación se usa solo en tu teléfono.");
  flush();
  assert.equal($("app-locate").hidden, true);
});

// The error found on the Galaxy A03 (1.0.0): on, to Lista, back to Map → the dot was gone but the banner and «Quitar mi
// ubicación» were still there, with the button off.
Deno.test("leaving the map turns everything off; back on Map nothing is left and only a new tap turns it on", () => {
  for (const tab of ["app-tab-list", "app-tab-suggest", "app-tab-more", "app-fab-list"]) {
    const { $, calls, positions, timers, label, active, turnOn } = load();
    turnOn();
    $(tab).click();
    assert.deepEqual(calls.clear, [calls.watch[0].id], `${tab}: clearWatch with the right id`);
    assert.equal(positions().at(-1), null, `${tab}: the position is forgotten, not kept for Lista`);
    assert.equal($("app-locate").hidden, true, `${tab}: no notice`);
    assert.equal(timers.size, 0, `${tab}: no pending notice`);
    assert.equal(active(), false, `${tab}: the button is off`);
    const before = positions().length;
    calls.watch[0].ok({ coords: HERE });
    assert.equal(positions().length, before, `${tab}: a reading that arrives late is ignored`);

    $("app-tab-map").click();
    assert.equal($("app-locate").hidden, true, `${tab}: back on Map, no banner`);
    assert.ok(!/Quitar mi ubicación|última ubicación|activa/.test($("app-panel-map").textContent), tab);
    assert.equal(label(), "Mostrar mi ubicación", tab);
    assert.equal(active(), false, tab);
    assert.equal(calls.watch.length, 1, `${tab}: back on Map, no watch without a new tap`);
    $("app-fab-locate").click();
    assert.equal(calls.watch.length, 2, `${tab}: a new tap starts it again, without the explanation`);
  }
});

Deno.test("leaving the map with the explanation or the search open leaves nothing behind", () => {
  for (const step of ["explain", "locating"]) {
    const { $, act, calls, label } = load();
    $("app-fab-locate").click();
    if (step === "locating") act("app-locate", "use");
    $("app-tab-list").click();
    $("app-tab-map").click();
    assert.equal($("app-locate").hidden, true, step);
    assert.equal(label(), "Mostrar mi ubicación", step);
    assert.equal(calls.clear.length, calls.watch.length, `${step}: no watch left open`);
  }
});

Deno.test("tapping the Map tab while on the map does not turn the location off", () => {
  const { $, calls, positions, active, turnOn } = load();
  turnOn();
  $("app-tab-map").click();
  assert.equal(calls.clear.length, 0);
  assert.equal(positions().at(-1).live, true);
  assert.equal(active(), true);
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
    assert.equal($("app-fab-locate").getAttribute("aria-label"), "Mostrar mi ubicación", how);
  }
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
  const { $, act, calls, document, positions } = load();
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
  assert.match($("app-list-near").textContent, /Ordenados por distancia en línea recta/);
  assert.ok($("app-list-near").querySelector('[data-locate-action="clear"]'), "Lista keeps its own «Quitar mi ubicación»");
  $("app-tab-map").click();
  assert.equal(calls.watch.length, 0, "the map does not start following on its own");
  assert.equal(positions().at(-1), null, "leaving Lista forgets its reading: no distances with the button off");
  assert.equal($("app-locate").hidden, true);
  assert.equal($("app-fab-locate").getAttribute("aria-label"), "Mostrar mi ubicación");
  assert.equal(document.activeElement === $("app-fab-locate"), false);
});

Deno.test("Lista's «Quitar mi ubicación» forgets its reading and returns the focus to «Ver lugares cerca tuyo»", () => {
  const { $, act, calls, positions, document } = load();
  $("app-tab-list").click();
  act("app-list-near", "near");
  act("app-list-near", "use");
  calls.get[0].ok({ coords: HERE });
  act("app-list-near", "clear");
  assert.equal(positions().at(-1), null, "the sheet and the list forget it");
  assert.equal($("app-list").querySelector(".app-list-distance"), null);
  assert.equal(document.activeElement.getAttribute("data-locate-action"), "near");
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
  const { $, emit, document, label, turnOn } = load();
  $("app-fab-locate").click();
  document.documentElement.setAttribute("lang", "en");
  emit("celiacmap:lang", "en");
  assert.match($("app-locate").textContent, /only on this phone/);
  assert.match($("app-list-near").textContent, /See places near you/);
  assert.equal(label(), "Remove my location", "the explanation is open: the button is on until it is closed");
  $("app-fab-locate").click();
  assert.equal(label(), "Show my location");
  turnOn();
  assert.equal($("app-locate").textContent.trim(), "Your location is only used on your phone.");
  assert.equal(label(), "Remove my location");
});

Deno.test("the button does not rely on colour alone: label and icon change, no aria-pressed", async () => {
  const source = await Deno.readTextFile("js/app-location.js");
  assert.ok(!/aria-pressed/.test(source), "the changing label already says the state (ARIA APG)");
  const css = await Deno.readTextFile("css/app.css");
  const rule = css.match(/#app-fab-locate\.is-active svg circle:first-of-type \{([^}]*)\}/);
  assert.ok(rule, "the inner circle of the icon fills in when the location is on");
  assert.match(rule[1], /fill: currentColor;/);
});
