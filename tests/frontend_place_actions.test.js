// ADR-014: «Lo recomiendo», «Compartir» and «Reportar un problema» on a place's card (web panel and app sheet), and the
// per-place link https://celiacmap.org/?lugar=<id>. js/place-actions.js holds the logic; js/map.js and js/app-sheet.js
// only mount it. fetch, localStorage, the Capacitor Share plugin and navigator.share are stubs.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_place_actions.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";

const read = (p) => Deno.readTextFile(p);
// Objects made inside a vm context have that context's prototypes: compare them as plain data.
const plain = (x) => JSON.parse(JSON.stringify(x));
const src = {
  core: await read("js/map-core.js"),
  geo: await read("js/geo.js"),
  store: await read("js/places-store.js"),
  shell: await read("js/app-shell.js"),
  sheet: await read("js/app-sheet.js"),
  terms: await read("js/terms-date.js"),
  actions: await read("js/place-actions.js"),
  map: await read("js/map.js"),
  ranking: await read("js/ranking.js"),
};
const appHtml = await read("app.html");
const indexHtml = await read("index.html");

// 1.2.2 applies from 2026-12-17 00:44 in Uruguay (js/terms-date.js). The tests run after that date unless they say so.
const IN_FORCE_AT = Date.UTC(2026, 11, 17, 3, 44);

const ID_100 = "0b6f3a52-7c1e-4c8e-9a51-2f4d6e8a1b11";
const ID_OPT = "5d2c9e10-3b7a-4f21-8c44-9e0a1b2c3d22";
const DEDICATED = { id: ID_100, name: "Panadería Sol", city: "Montevideo", country: "Uruguay", category: "cafe",
  safety_level: "gluten_free_100", lat: -34.9, lng: -56.15, vote_count: 3 };
const OPTIONS = { id: ID_OPT, name: "A la Pala", city: "Fray Bentos", country: "Uruguay", category: "restaurant",
  safety_level: "options_available", lat: -33.12, lng: -58.3, vote_count: 0,
  community_warning_at: new Date(Date.now() - 864e5).toISOString() };

// One page (app.html by default) with map-core and place-actions loaded; `app` adds the Capacitor Share stub.
function load({ html = appHtml, app = false, lang = "es", store = {}, extra = [], now = IN_FORCE_AT, terms = true } = {}) {
  const { window, document } = parseHTML(html);
  document.documentElement.setAttribute("lang", lang);
  window.HTMLElement.prototype.focus = function () { document.focused = this; };
  const requests = [];
  const shared = [];
  const context = {
    document,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    CELIACMAP_CONFIG: { SUPABASE_URL: "https://abc.supabase.co/", SUPABASE_ANON_KEY: "anon-key" },
    setTimeout: () => 0,
    clearTimeout: () => {},
    Date: class extends Date { static now() { return now; } },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    crypto: { randomUUID: () => "11111111-2222-4333-8444-555555555555" },
    fetch: (url, init) => new Promise((resolve, reject) => requests.push({ url: String(url), init, resolve, reject })),
    navigator: {},
  };
  context.window = context;
  if (app) {
    context.Capacitor = { Plugins: { Share: { share: (opts) => { shared.push(opts); return Promise.resolve({}); } } } };
  }
  vm.runInNewContext(src.core, context);
  if (terms) vm.runInNewContext(src.terms, context);
  vm.runInNewContext(src.actions, context);
  for (const s of extra) vm.runInNewContext(s, context);
  const reply = async (i, status = 201) => {
    requests[i].resolve({ ok: status < 300, status, json: async () => [] });
    for (let k = 0; k < 3; k++) await new Promise((r) => setTimeout(r, 0));
  };
  const settle = async () => { for (let k = 0; k < 3; k++) await new Promise((r) => setTimeout(r, 0)); };
  return { window, document, context, PA: context.CeliacMapPlaceActions, requests, shared, store, reply, settle };
}

/* ------------------------------- Link and share text ------------------------------- */

Deno.test("each place has a link on celiacmap.org by its id; only a uuid counts as a place id", () => {
  const { PA } = load();
  assert.equal(PA.placeUrl(DEDICATED), "https://celiacmap.org/?lugar=" + ID_100);
  assert.equal(PA.isPlaceId(ID_100), true);
  for (const bad of ["", "abc", ID_100 + "x", "../app.html", "<script>", null]) assert.equal(PA.isPlaceId(bad), false, String(bad));
});

Deno.test("the shared text carries the label with its scope, the community notice when there is one, and the link", () => {
  const { PA } = load();
  assert.equal(PA.shareText(DEDICATED),
    "Panadería Sol — Espacio 100% sin gluten, según lo que declara el local. En CeliacMap: https://celiacmap.org/?lugar=" + ID_100);
  assert.equal(PA.shareText(OPTIONS),
    "A la Pala — Tiene opciones sin gluten, según el local o sus clientes · Reportado por la comunidad. En CeliacMap: " +
    "https://celiacmap.org/?lugar=" + ID_OPT);
  const en = load({ lang: "en" }).PA;
  assert.equal(en.shareText(DEDICATED),
    "Panadería Sol — 100% gluten-free venue, as stated by the venue. On CeliacMap: https://celiacmap.org/?lugar=" + ID_100);
});

Deno.test("the shared text never carries a distance or a position, even when the place object has them", () => {
  const { PA } = load();
  const text = PA.shareText({ ...DEDICATED, distance_km: 1.234, distance: "A 1,2 km", user_lat: -34.1, user_lng: -56.2 });
  assert.doesNotMatch(text, /km|1,2|1\.2|-34\.1|-56\.2|distancia|ubicación/i);
  assert.doesNotMatch(src.actions, /app-position|geolocation|watchPosition|getCurrentPosition/);
});

Deno.test("in the app, Compartir opens Android's chooser through the Share plugin, never navigator.share", async () => {
  const { PA, shared, context } = load({ app: true });
  context.navigator.share = () => assert.fail("the WebView has no navigator.share");
  assert.equal(await PA.share(DEDICATED), "shared");
  assert.deepEqual(plain(shared), [{ title: "Panadería Sol", text: PA.shareText(DEDICATED), dialogTitle: "Compartir" }]);
});

Deno.test("closing Android's chooser is not an error", async () => {
  const { PA, context } = load({ app: true });
  context.Capacitor.Plugins.Share.share = () => Promise.reject(new Error("Share canceled"));
  assert.equal(await PA.share(DEDICATED), "cancelled");
});

Deno.test("on the web: navigator.share where it exists, else the link is copied; a cancel is not an error", async () => {
  const a = load();
  const calls = [];
  a.context.navigator.share = (data) => { calls.push(data); return Promise.resolve(); };
  assert.equal(await a.PA.share(DEDICATED), "shared");
  assert.deepEqual(plain(calls), [{ title: "Panadería Sol", text: a.PA.shareText(DEDICATED) }]);

  a.context.navigator.share = () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" }));
  assert.equal(await a.PA.share(DEDICATED), "cancelled");

  const b = load();
  const copied = [];
  b.context.navigator.clipboard = { writeText: (t) => { copied.push(t); return Promise.resolve(); } };
  assert.equal(await b.PA.share(DEDICATED), "copied");
  assert.deepEqual(copied, ["https://celiacmap.org/?lugar=" + ID_100]);

  assert.equal(await load().PA.share(DEDICATED), "error", "no share and no clipboard");
});

/* ---------------------------------- Lo recomiendo ---------------------------------- */

Deno.test("the count reads «N personas lo recomiendan», singular for 1 and nothing for 0", () => {
  const { PA } = load();
  assert.equal(PA.countText(0), "");
  assert.equal(PA.countText(1), "1 persona lo recomienda");
  assert.equal(PA.countText(3), "3 personas lo recomiendan");
  const en = load({ lang: "en" }).PA;
  assert.equal(en.countText(1), "1 person recommends it");
  assert.equal(en.countText(4), "4 people recommend it");
});

Deno.test("recommending posts exactly {place_id, voter_token} to place_votes, reusing the web's token and voted list", async () => {
  const store = { "celiacmap-voter-token": "tok-web-123456", "celiacmap-voted": JSON.stringify(["other"]) };
  const { PA, requests, reply } = load({ store });
  const result = PA.recommend(ID_100);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://abc.supabase.co/rest/v1/place_votes");
  assert.equal(requests[0].init.method, "POST");
  assert.deepEqual(JSON.parse(requests[0].init.body), { place_id: ID_100, voter_token: "tok-web-123456" });
  assert.equal(requests[0].init.headers.apikey, "anon-key");
  await reply(0, 201);
  assert.equal(await result, "ok");
  assert.deepEqual(JSON.parse(store["celiacmap-voted"]), ["other", ID_100]);
  assert.equal(PA.hasRecommended(ID_100), true);
  assert.equal(await PA.recommend(ID_100), "already", "the same place is not sent twice");
  assert.equal(requests.length, 1);
});

Deno.test("a 409 means it was already counted; a failure leaves it free to try again; a quick second one waits", async () => {
  const a = load();
  const first = a.PA.recommend(ID_100);
  await a.reply(0, 409);
  assert.equal(await first, "already");
  assert.equal(a.PA.hasRecommended(ID_100), true);

  const b = load();
  const failed = b.PA.recommend(ID_100);
  b.requests[0].reject(new Error("offline"));
  assert.equal(await failed, "error");
  assert.equal(b.PA.hasRecommended(ID_100), false);

  const c = load();
  const ok = c.PA.recommend(ID_100);
  await c.reply(0, 201);
  await ok;
  assert.equal(await c.PA.recommend(ID_OPT), "cooldown");
  assert.equal(c.requests.length, 1);
});

/* ------------------------------ Reportar un problema ------------------------------ */

Deno.test("«No es 100%» is offered only on a 100% place; the other four on every place", () => {
  const { PA } = load();
  assert.deepEqual(plain(PA.reasonsFor(DEDICATED).map((r) => r.value)),
    ["not_100", "no_gf_options", "closed_moved", "wrong_info", "other"]);
  assert.deepEqual(plain(PA.reasonsFor(OPTIONS).map((r) => r.value)), ["no_gf_options", "closed_moved", "wrong_info", "other"]);
  assert.deepEqual(plain(PA.reasonsFor(DEDICATED).map((r) => r.label)), [
    "No es 100% sin gluten (también usan gluten)", "Ya no tiene opciones sin gluten", "Cerró o se mudó",
    "Dirección, horario o teléfono incorrecto", "Otro"]);
});

Deno.test("a report posts exactly the place, the reason, the token and the note only when there is one", async () => {
  const store = { "celiacmap-reporter-token": "tok-report-1234" };
  const { PA, requests, reply } = load({ store });
  const sent = PA.sendReport(DEDICATED, "not_100", "   ");
  assert.equal(requests[0].url, "https://abc.supabase.co/rest/v1/place_reports");
  assert.deepEqual(JSON.parse(requests[0].init.body),
    { place_id: ID_100, report_type: "negative", reason: "not_100", reporter_token: "tok-report-1234" });
  await reply(0, 201);
  assert.equal(await sent, "ok");

  const b = load();
  b.PA.sendReport(OPTIONS, "other", "  Cambiaron de dueño.  ");
  assert.deepEqual(JSON.parse(b.requests[0].init.body), { place_id: ID_OPT, report_type: "negative", reason: "other",
    reporter_token: "11111111-2222-4333-8444-555555555555", description: "Cambiaron de dueño." });
  assert.equal(b.store["celiacmap-reporter-token"], "11111111-2222-4333-8444-555555555555");
});

Deno.test("a report is refused before sending: no reason, «No es 100%» on a non-100 place, a note under 5 characters", async () => {
  const { PA, requests } = load();
  assert.equal(await PA.sendReport(DEDICATED, "", ""), "no_reason");
  assert.equal(await PA.sendReport(DEDICATED, "bogus", ""), "no_reason");
  assert.equal(await PA.sendReport(OPTIONS, "not_100", ""), "no_reason");
  assert.equal(await PA.sendReport(DEDICATED, "other", "ok"), "short");
  assert.equal(requests.length, 0);
});

Deno.test("a long note is cut to 500 characters, and a second report within a minute waits", async () => {
  const { PA, requests, reply } = load();
  const sent = PA.sendReport(DEDICATED, "other", "x".repeat(600));
  assert.equal(JSON.parse(requests[0].init.body).description.length, 500);
  await reply(0, 201);
  await sent;
  assert.equal(await PA.sendReport(DEDICATED, "closed_moved", ""), "cooldown");
  assert.equal(requests.length, 1);
});

Deno.test("nothing is kept as a draft and nothing personal is stored", () => {
  assert.doesNotMatch(src.actions, /sessionStorage|draft|borrador/i);
  const keys = [...src.actions.matchAll(/"(celiacmap-[a-z-]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual([...new Set(keys)], ["celiacmap-report-last", "celiacmap-reporter-token", "celiacmap-vote-last",
    "celiacmap-voted", "celiacmap-voter-token"]);
});

/* ------------------------------------ App sheet ------------------------------------ */

function loadAppSheet(opts = {}) {
  const page = load({ app: true, ...opts, extra: [src.geo, src.store, src.shell, src.sheet] });
  const emit = (name, detail) => page.document.dispatchEvent(new page.window.CustomEvent(name, { detail }));
  const body = () => page.document.getElementById("app-place-body");
  const click = (el) => el.dispatchEvent(new page.window.Event("click", { bubbles: true }));
  return { ...page, emit, body, click };
}

Deno.test("app sheet: the count and the three actions, with the report form closed", () => {
  const { emit, body } = loadAppSheet();
  emit("celiacmap:app-open-place", { ...DEDICATED });
  const b = body();
  assert.equal(b.querySelector("[data-recommend-count]").textContent, "3 personas lo recomiendan");
  const buttons = [...b.querySelectorAll("[data-place-action]")].map((n) => [n.getAttribute("data-place-action"), n.textContent.trim()]);
  assert.deepEqual(buttons.slice(0, 3), [["recommend", "Lo recomiendo"], ["share", "Compartir"], ["report", "Reportar un problema"]]);
  const toggle = b.querySelector('[data-place-action="report"]');
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(b.querySelector("form.place-report").hidden, true);
});

Deno.test("app sheet: with no recommendations the count line is hidden", () => {
  const { emit, body } = loadAppSheet();
  emit("celiacmap:app-open-place", { ...OPTIONS });
  assert.equal(body().querySelector("[data-recommend-count]").hidden, true);
});

Deno.test("app sheet: «Lo recomiendo» sends, then reads «Lo recomendás», counts one more and says thanks", async () => {
  const { emit, body, click, requests, reply, document } = loadAppSheet();
  const heard = [];
  document.addEventListener("celiacmap:recommended", (e) => heard.push(e.detail));
  emit("celiacmap:app-open-place", { ...DEDICATED });
  click(body().querySelector('[data-place-action="recommend"]'));
  assert.equal(requests.length, 1);
  await reply(0, 201);
  const btn = body().querySelector('[data-place-action="recommend"]');
  assert.equal(btn.textContent.trim(), "Lo recomendás");
  assert.equal(btn.disabled, true);
  assert.equal(body().querySelector("[data-recommend-count]").textContent, "4 personas lo recomiendan");
  assert.equal(body().querySelector(".place-action-status").textContent, "Gracias por recomendarlo.");
  assert.deepEqual(heard, [ID_100]);
});

Deno.test("app sheet: a place already recommended opens with the button done", () => {
  const { emit, body } = loadAppSheet({ store: { "celiacmap-voted": JSON.stringify([ID_100]) } });
  emit("celiacmap:app-open-place", { ...DEDICATED });
  const btn = body().querySelector('[data-place-action="recommend"]');
  assert.equal(btn.textContent.trim(), "Lo recomendás");
  assert.equal(btn.disabled, true);
});

Deno.test("app sheet: Compartir goes to the Share plugin", async () => {
  const { emit, body, click, shared, settle } = loadAppSheet();
  emit("celiacmap:app-open-place", { ...OPTIONS });
  click(body().querySelector('[data-place-action="share"]'));
  await settle();
  assert.equal(shared.length, 1);
  assert.match(shared[0].text, /\?lugar=5d2c9e10-/);
});

Deno.test("app sheet: the report form lists the reasons, asks for one, and on success closes and thanks", async () => {
  const { emit, body, click, requests, reply, window, settle } = loadAppSheet();
  emit("celiacmap:app-open-place", { ...DEDICATED });
  const toggle = body().querySelector('[data-place-action="report"]');
  click(toggle);
  const form = body().querySelector("form.place-report");
  assert.equal(form.hidden, false);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(form.querySelectorAll('input[type="radio"][name="place-report-reason"]').length, 5);
  assert.match(form.textContent, /No escribas datos de salud ni datos personales/);
  const note = form.querySelector("textarea");
  assert.equal(note.getAttribute("maxlength"), "500");

  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await settle();
  assert.equal(body().querySelector(".place-action-status").textContent, "Elegí un motivo.");
  assert.equal(requests.length, 0);

  form.querySelector('input[value="closed_moved"]').checked = true;
  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(requests.length, 1);
  assert.equal(JSON.parse(requests[0].init.body).reason, "closed_moved");
  await reply(0, 201);
  assert.equal(form.hidden, true);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(body().querySelector(".place-action-status").textContent, "Gracias. Lo vamos a revisar. El reporte no se publica.");
});

Deno.test("the report form says that sending accepts the privacy policy, linking to the published page (outside the app)", () => {
  const { emit, body, click } = loadAppSheet();
  emit("celiacmap:app-open-place", { ...DEDICATED });
  click(body().querySelector('[data-place-action="report"]'));
  const line = body().querySelector("form.place-report .place-report-consent");
  assert.equal(line.textContent.replace(/\s+/g, " ").trim(), "Al enviar aceptás la política de privacidad.");
  assert.equal(line.querySelector("a").getAttribute("href"), "https://celiacmap.org/privacidad.html");
  const en = load({ lang: "en" }).PA.html(DEDICATED);
  assert.match(en, /By sending, you accept the <a [^>]*>privacy policy \(in Spanish\)<\/a>\./);
});

Deno.test("app sheet: on a place with options the form has four reasons, without «No es 100%»", () => {
  const { emit, body, click } = loadAppSheet();
  emit("celiacmap:app-open-place", { ...OPTIONS });
  click(body().querySelector('[data-place-action="report"]'));
  const values = [...body().querySelectorAll('input[name="place-report-reason"]')].map((n) => n.value);
  assert.deepEqual(values, ["no_gf_options", "closed_moved", "wrong_info", "other"]);
});

Deno.test("app sheet: without connection the action says so and nothing is kept", async () => {
  const { emit, body, click, requests, store } = loadAppSheet();
  emit("celiacmap:app-open-place", { ...DEDICATED });
  click(body().querySelector('[data-place-action="recommend"]'));
  requests[0].reject(new TypeError("Failed to fetch"));
  for (let k = 0; k < 3; k++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(body().querySelector(".place-action-status").textContent,
    "No se pudo enviar. Revisá tu conexión y probá de nuevo.");
  assert.equal(body().querySelector('[data-place-action="recommend"]').disabled, false);
  assert.equal(store["celiacmap-voted"], undefined);
});

/* --------------------------------------- Pages --------------------------------------- */

function scripts(html) {
  return [...parseHTML(html).document.querySelectorAll("script[src]")].map((n) => n.getAttribute("src"));
}

Deno.test("both pages load place-actions.js after map-core and before the code that mounts it", () => {
  const app = scripts(appHtml);
  assert.ok(app.indexOf("js/place-actions.js") > app.indexOf("js/map-core.js"));
  assert.ok(app.indexOf("js/place-actions.js") < app.indexOf("js/app-sheet.js"));
  const web = scripts(indexHtml);
  assert.ok(web.indexOf("js/place-actions.js") > web.indexOf("js/map-core.js"));
  assert.ok(web.indexOf("js/place-actions.js") < web.indexOf("js/map.js"));
  assert.ok(web.indexOf("js/place-actions.js") < web.indexOf("js/ranking.js"));
});

Deno.test("the vote request lives only in place-actions.js; ranking.js uses it", () => {
  assert.match(src.actions, /"place_votes"/);
  assert.doesNotMatch(src.ranking, /place_votes"|\/place_votes|voter_token/);
  assert.match(src.ranking, /CeliacMapPlaceActions/);
});

Deno.test("the app ships the Share plugin pinned, and no other new plugin", async () => {
  const pkg = JSON.parse(await read("apps/mobile/package.json"));
  assert.deepEqual(Object.keys(pkg.dependencies).sort(),
    ["@capacitor/android", "@capacitor/app", "@capacitor/core", "@capacitor/share"]);
  assert.equal(pkg.dependencies["@capacitor/share"], "8.0.3");
});

/* ---------------------------------------- Web ---------------------------------------- */

// index.html with Leaflet stubbed, map-core, place-actions and map.js; `search` is the page's query string.
async function loadWeb(search = "", now = IN_FORCE_AT) {
  const { window, document } = parseHTML(indexHtml);
  window.HTMLElement.prototype.focus = function () {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.HTMLElement.prototype.getBoundingClientRect = function () { return { top: 100, bottom: 600, height: 500 }; };
  window.HTMLElement.prototype.getClientRects = function () { return [1]; };
  const panel = document.getElementById("place-panel");
  Object.defineProperty(panel, "offsetWidth", { value: 360 });
  Object.defineProperty(panel, "offsetHeight", { value: 240 });
  const cities = document.getElementById("city-select");
  Object.defineProperty(cities, "value", { writable: true, value: "all" });
  const rows = [DEDICATED, OPTIONS].map((p) => ({ ...p }));
  const map = { setView() { return this; }, on() {}, invalidateSize() {}, fitBounds() {}, flyTo() {}, flyToBounds() {},
    getCenter() { return [0, 0]; }, getZoom() { return 12; }, scrollWheelZoom: { enable() {}, disable() {} } };
  const group = { addTo() { return this; }, hasLayer: () => true, addLayer() {}, removeLayer() {} };
  const L = {
    map: () => map, tileLayer: () => ({ addTo() {} }), latLngBounds: () => ({}), divIcon: (x) => x, layerGroup: () => group,
    featureGroup: () => ({ getBounds: () => ({ pad() { return {}; } }) }),
    marker(coords, options) { const el = document.createElement("div");
      return { options, on() {}, getElement: () => el, getLatLng: () => coords, setIcon(i) { this.options.icon = i; } }; },
  };
  const replaced = [];
  const browser = {
    innerHeight: 700, scrollX: 0, scrollY: 0, scrollTo() {},
    CELIACMAP_CONFIG: { SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "anon-key" },
    matchMedia: () => ({ matches: false }), addEventListener() {},
    visualViewport: { height: 500, offsetTop: 0, addEventListener() {} },
    location: { search, pathname: "/", hash: "" },
    history: { replaceState: (_s, _t, url) => replaced.push(url) },
  };
  const context = {
    window: browser, document, L, navigator: {}, CustomEvent: window.CustomEvent, Event: window.Event,
    Date: class extends Date { static now() { return now; } },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async () => ({ ok: true, json: async () => rows }),
    setTimeout, clearTimeout,
  };
  vm.runInNewContext(src.core, context);
  vm.runInNewContext(src.terms, context);
  vm.runInNewContext(src.actions, context);
  vm.runInNewContext(src.map, context);
  for (let k = 0; k < 5; k++) await new Promise((r) => setTimeout(r, 0));
  const open = () => panel.getAttribute("aria-hidden") === "false";
  return { document, window, panel, open, replaced, status: () => document.getElementById("map-status") };
}

Deno.test("web: the place panel has the three actions and no longer the old «Votar» / «Reportar un error»", async () => {
  const w = await loadWeb();
  w.document.dispatchEvent(new w.window.CustomEvent("celiacmap:open-place", { detail: { id: ID_100 } }));
  const actions = [...w.panel.querySelectorAll("[data-place-action]")].map((n) => n.getAttribute("data-place-action"));
  assert.deepEqual(actions.slice(0, 3), ["recommend", "share", "report"]);
  assert.equal(w.panel.querySelector(".pp-vote, .pp-report, [data-pp-report]"), null);
  assert.doesNotMatch(w.panel.textContent, /Votar|Reportar un error/);
});

/* ----------- Until 1.2.2 applies (2026-12-17 00:44 Uruguay, policy §11): the published notice ----------- */

const actionsOf = (root) => [...root.querySelectorAll("[data-place-action]")].map((n) => n.getAttribute("data-place-action"));

Deno.test("app, before 00:44 on the 17th: only «Compartir»; «Lo recomiendo», its count and «Reportar» are not there", () => {
  const { emit, body } = loadAppSheet({ now: IN_FORCE_AT - 1000 });
  emit("celiacmap:app-open-place", { ...DEDICATED });
  assert.deepEqual(actionsOf(body()), ["share"]);
  assert.equal(body().querySelector("[data-recommend-count]"), null);
  assert.equal(body().querySelector("form.place-report"), null);
  assert.doesNotMatch(body().textContent, /recomiend|Reportar/);
});

Deno.test("app, from 00:44 on the 17th: the count and the three actions show by themselves", () => {
  const { emit, body } = loadAppSheet({ now: IN_FORCE_AT });
  emit("celiacmap:app-open-place", { ...DEDICATED });
  assert.deepEqual(actionsOf(body()).slice(0, 3), ["recommend", "share", "report"]);
  assert.equal(body().querySelector("[data-recommend-count]").textContent, "3 personas lo recomiendan");
});

Deno.test("web, before 00:44 on the 17th: «Lo recomiendo» (policy 1.2.1 §3.3) and «Compartir», without «Reportar»", async () => {
  const w = await loadWeb("", IN_FORCE_AT - 1000);
  w.document.dispatchEvent(new w.window.CustomEvent("celiacmap:open-place", { detail: { id: ID_100 } }));
  assert.deepEqual(actionsOf(w.panel), ["recommend", "share"]);
  assert.equal(w.panel.querySelector("form.place-report"), null);
  assert.equal(w.panel.querySelector("[data-recommend-count]").textContent, "3 personas lo recomiendan");
});

Deno.test("web, from 00:44 on the 17th: «Reportar un problema» shows by itself", async () => {
  const w = await loadWeb("", IN_FORCE_AT);
  w.document.dispatchEvent(new w.window.CustomEvent("celiacmap:open-place", { detail: { id: ID_100 } }));
  assert.deepEqual(actionsOf(w.panel).slice(0, 3), ["recommend", "share", "report"]);
});

Deno.test("without terms-date.js nothing new is offered: the app shows only «Compartir», the web has no «Reportar»", () => {
  const app = loadAppSheet({ terms: false });
  app.emit("celiacmap:app-open-place", { ...DEDICATED });
  assert.deepEqual(actionsOf(app.body()), ["share"]);
  const { PA, document } = load({ html: indexHtml, terms: false });
  const host = document.createElement("div");
  host.innerHTML = "<div data-place-actions></div>";
  PA.mount(host, { ...DEDICATED });
  assert.deepEqual(actionsOf(host), ["recommend", "share"]);
});

Deno.test("both pages load terms-date.js before place-actions.js", () => {
  for (const page of [appHtml, indexHtml]) {
    const at = (s) => page.indexOf(`<script src="js/${s}"></script>`);
    assert.ok(at("terms-date.js") > -1 && at("terms-date.js") < at("place-actions.js"));
  }
});

Deno.test("web: ?lugar=<id> opens that place once the places load, and the parameter leaves the address bar", async () => {
  const w = await loadWeb("?lugar=" + ID_OPT);
  assert.equal(w.open(), true);
  assert.match(w.panel.textContent, /A la Pala/);
  assert.deepEqual(w.replaced, ["/"]);
});

Deno.test("web: a uuid that is not on the map says so; anything else in ?lugar= is ignored", async () => {
  const gone = await loadWeb("?lugar=9f9f9f9f-0000-4000-8000-000000000000");
  assert.equal(gone.open(), false);
  assert.equal(gone.status().textContent, "Este lugar ya no está en el mapa.");
  assert.deepEqual(gone.replaced, ["/"]);

  const junk = await loadWeb("?lugar=%3Cscript%3E");
  assert.equal(junk.open(), false);
  assert.notEqual(junk.status().textContent, "Este lugar ya no está en el mapa.");

  const none = await loadWeb("");
  assert.equal(none.open(), false);
  assert.deepEqual(none.replaced, []);
});

Deno.test("the app never reads ?lugar=", async () => {
  for (const f of ["js/app-shell.js", "js/app-sheet.js", "js/app-map.js", "js/app-location.js"]) {
    assert.doesNotMatch(await read(f), /lugar=|location\.search/, f);
  }
  assert.doesNotMatch(src.actions, /location\.search/, "place-actions.js only builds the link");
});
