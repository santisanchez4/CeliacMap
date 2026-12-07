// The app's saved copy of the approved places (js/places-store.js, ADR-013 D5, A7): which fields are kept by country,
// the 30-day expiry, the order in which the copy and the fresh list are drawn, and that the web never uses it.
import assert from "node:assert/strict";
import vm from "node:vm";
import { parseHTML } from "npm:linkedom@0.18.12";

const sources = {
  core: await Deno.readTextFile("js/map-core.js"),
  store: await Deno.readTextFile("js/places-store.js"),
};
const DAY = 24 * 60 * 60 * 1000;
// Objects made inside the vm have another Object.prototype: compare their JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));
const T0 = Date.UTC(2026, 11, 7, 12);

// An in-memory IndexedDB with the calls places-store.js makes; `gate` holds every open until it resolves.
function fakeIndexedDB() {
  const data = new Map();
  const api = { data, opens: 0, gate: Promise.resolve() };
  api.open = () => {
    const req = {};
    api.opens += 1;
    const first = api.opens === 1;
    api.gate.then(() => {
      const db = {
        createObjectStore() {},
        close() {},
        transaction() {
          const tx = {};
          const done = (r, value) => queueMicrotask(() => { r.result = value; tx.oncomplete(); });
          tx.objectStore = () => ({
            get(key) { const r = {}; done(r, structuredClone(data.get(key))); return r; },
            put(value, key) { const r = {}; data.set(key, structuredClone(value)); done(r, key); return r; },
            delete(key) { const r = {}; data.delete(key); done(r, undefined); return r; },
          });
          return tx;
        },
      };
      req.result = db;
      if (first && req.onupgradeneeded) req.onupgradeneeded();
      req.onsuccess();
    });
    return req;
  };
  return api;
}

function load({ idb = fakeIndexedDB() } = {}) {
  const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
  const events = [];
  document.addEventListener("celiacmap:app-places-error", (e) => events.push(plain(e.detail)));
  const context = { document, CustomEvent: window.CustomEvent, indexedDB: idb || undefined };
  context.window = context;
  vm.runInNewContext(sources.core, context);
  vm.runInNewContext(sources.store, context);
  return { store: context.CeliacMapPlacesStore, core: context.CeliacMapCore, idb, events };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const code = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const CONTACT = { phone: "+598 2 000 0000", website: "https://example.org", opening_hours: { weekday_text: ["lunes: 9–18"] } };
const UY = {
  id: "uy", name: "Panadería Sol", lat: -34.9, lng: -56.15, category: "cafe", country: "Uruguay", city: "Montevideo",
  safety_level: "gluten_free_100", address: "Guayaquí 3270", source: "manual", social_url: "https://instagram.com/sol",
  community_warning_at: null, vote_count: 3, ...CONTACT,
};
const AR = { ...UY, id: "ar", name: "Café Sur", country: "Argentina", city: "Buenos Aires", social_url: "https://instagram.com/sur" };
const NO_COUNTRY = { ...UY, id: "none", country: null };

Deno.test("the copy keeps exactly the public columns the app reads (PLACES_QUERY), never another field", async () => {
  const { store, core, idb } = load();
  const select = core.PLACES_QUERY.match(/select=([^&]+)/)[1].split(",");
  assert.deepEqual([...store.FIELDS], select);
  const extra = { ...UY, validation_notes: "nota", contact_email: "a@b.c", distance: 350, userLat: -34.1, status: "approved" };
  await store.save([extra], T0);
  const saved = idb.data.get("approved").rows[0];
  assert.deepEqual(Object.keys(saved).sort(), [...select].sort());
});

Deno.test("only the places of the migrated countries (today Uruguay) enter the copy: never Argentina, never one without a country", async () => {
  const { store, idb } = load();
  assert.deepEqual([...store.MIGRATED_COUNTRIES], ["Uruguay"]);
  await store.save([UY, AR, NO_COUNTRY, { ...UY, id: "undef", country: undefined }, { ...UY, id: "lower", country: "uruguay" }], T0);
  const rows = idb.data.get("approved").rows;
  assert.deepEqual(rows.map((r) => r.id), ["uy"]);
  for (const field of ["phone", "website", "opening_hours", "name", "address"]) {
    assert.deepEqual(rows[0][field], UY[field], `Uruguay keeps ${field}`);
  }
  const copy = JSON.stringify(idb.data.get("approved"));
  for (const text of ["Argentina", AR.name, AR.social_url]) assert.ok(!copy.includes(text), `the copy holds ${text}`);
});

Deno.test("the sheet shows phone, hours and website for the same list of countries the copy keeps (one list)", () => {
  const sheet = Deno.readTextFileSync("js/app-sheet.js");
  assert.ok(sheet.includes("store.isMigrated(p)"));
  assert.ok(!/\[\s*"Uruguay"/.test(sheet), "app-sheet.js has no list of its own");
});

Deno.test("the copy is used for 30 days at most; past that it is deleted and never returned", async () => {
  const { store, idb } = load();
  await store.save([UY], T0);
  assert.equal((await store.load(T0 + 30 * DAY)).state, "fresh");
  const fresh = await store.load(T0 + 29 * DAY);
  assert.equal(fresh.savedAt, T0);
  assert.equal(fresh.rows[0].id, "uy");

  assert.deepEqual(plain(await store.load(T0 + 30 * DAY + 1)), { state: "expired" });
  assert.equal(idb.data.has("approved"), false, "the expired copy is deleted");
  assert.deepEqual(plain(await store.load(T0 + 30 * DAY + 1)), { state: "none" });

  await store.save([UY], T0);
  assert.deepEqual(plain(await store.load(T0 - DAY)), { state: "expired" }, "a copy dated in the future (clock moved) is not used");
});

Deno.test("with a connection the fresh copy shows first, then the list from Supabase replaces it and is saved", async () => {
  const { store, idb, events } = load();
  await store.save([UY], T0);
  const drawn = [];
  let answer;
  const network = new Promise((resolve) => { answer = resolve; });
  const done = store.boot(() => network, (rows) => { drawn.push(rows.map((r) => r.id)); }, T0 + DAY);
  await settle();
  assert.deepEqual(drawn, [["uy"]], "the copy is on screen before the network answers");
  answer([UY, AR]);
  await done;
  assert.deepEqual(drawn, [["uy"], ["uy", "ar"]], "online, Argentina shows too");
  assert.equal(idb.data.get("approved").savedAt, T0 + DAY);
  assert.deepEqual(idb.data.get("approved").rows.map((r) => r.id), ["uy"], "the new copy keeps only Uruguay");
  assert.deepEqual(events, [], "no notice with a connection");
});

Deno.test("if the network answers before the copy is read, the copy is never drawn", async () => {
  const idb = fakeIndexedDB();
  const { store } = load({ idb });
  await store.save([UY], T0);
  let open;
  idb.gate = new Promise((resolve) => { open = resolve; });
  const drawn = [];
  const done = store.boot(() => Promise.resolve([AR]), (rows) => { drawn.push(rows.map((r) => r.id)); }, T0 + DAY);
  await settle();
  open();
  await done;
  await settle();
  assert.deepEqual(drawn, [["ar"]]);
});

Deno.test("without a connection: the fresh copy with its date, or a notice and no places when it expired", async () => {
  const offline = () => Promise.reject(new Error("offline"));

  const a = load();
  await a.store.save([UY], T0);
  const drawnA = [];
  await a.store.boot(offline, (rows) => { drawnA.push(rows.length); }, T0 + 10 * DAY);
  assert.deepEqual(drawnA, [1]);
  assert.deepEqual(a.events, [{ reason: "saved", savedAt: T0 }]);

  const b = load();
  await b.store.save([UY], T0);
  const drawnB = [];
  await b.store.boot(offline, (rows) => { drawnB.push(rows.length); }, T0 + 31 * DAY);
  assert.deepEqual(drawnB, [], "an expired copy is never drawn");
  assert.deepEqual(b.events, [{ reason: "expired" }]);

  const c = load();
  await c.store.boot(offline, () => assert.fail("nothing to draw"), T0);
  assert.deepEqual(c.events, [{ reason: "none" }]);
});

Deno.test("without IndexedDB the app works as before: the list from Supabase, and the usual error offline", async () => {
  const { store, events } = load({ idb: null });
  const drawn = [];
  await store.boot(() => Promise.resolve([UY]), (rows) => { drawn.push(rows.length); }, T0);
  assert.deepEqual(drawn, [1]);
  await store.boot(() => Promise.reject(new Error("offline")), () => assert.fail(), T0);
  assert.deepEqual(events, [{ reason: "none" }]);
});

Deno.test("the web never uses the copy and the service worker never touches the places", async () => {
  const { document } = parseHTML(await Deno.readTextFile("index.html"));
  const scripts = [...document.querySelectorAll("script[src]")].map((n) => n.getAttribute("src"));
  assert.ok(!scripts.includes("js/places-store.js"), "index.html does not load the copy");
  for await (const entry of Deno.readDir("js")) {
    if (!entry.isFile || !entry.name.endsWith(".js") || entry.name === "places-store.js") continue;
    const source = await Deno.readTextFile("js/" + entry.name);
    assert.ok(!/indexedDB/i.test(source), `${entry.name} touches IndexedDB`);
    if (!entry.name.startsWith("app-")) assert.ok(!source.includes("CeliacMapPlacesStore"), `${entry.name} uses the copy`);
  }
  const sw = code(await Deno.readTextFile("service-worker.js"));
  for (const word of ["places-store", "indexeddb", "places", "supabase"]) assert.ok(!sw.toLowerCase().includes(word), `service-worker.js: ${word}`);
});

Deno.test("the copy module keeps nothing about the person: no location, storage, network or form input", () => {
  const store = code(sources.store);
  for (const word of [/geolocation/, /localStorage/, /sessionStorage/, /\bfetch\(/, /app-position/, /\bchat\b/, /\bform\b/, /cookie/]) {
    assert.ok(!word.test(store), `places-store.js: ${word}`);
  }
});
