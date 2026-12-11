// The app's «Sugerir» and «Más» tabs (app.html, A8): the same suggestion form as the web, run by the same
// suggest.js / kitchen.js, with no location and nothing kept offline; and the links, language, licences and version of Más.
import assert from "node:assert/strict";
import vm from "node:vm";
import { parseHTML } from "npm:linkedom@0.18.12";

const appHtml = await Deno.readTextFile("app.html");
const webHtml = await Deno.readTextFile("index.html");
const sources = {
  main: await Deno.readTextFile("js/main.js"),
  kitchen: await Deno.readTextFile("js/kitchen.js"),
  suggest: await Deno.readTextFile("js/suggest.js"),
};
const text = (node) => node.textContent.replace(/\s+/g, " ").trim();

// A form's shape: every control with what the database and the person see of it.
function shape(html) {
  const { document } = parseHTML(html);
  const form = document.getElementById("suggest-form");
  return [...form.querySelectorAll("input, select, textarea")].map((el) => ({
    tag: el.tagName, id: el.id, name: el.getAttribute("name"), type: el.getAttribute("type"), value: el.getAttribute("value"),
    required: el.hasAttribute("required"), maxlength: el.getAttribute("maxlength"),
    options: [...el.querySelectorAll("option")].map((o) => o.getAttribute("value")),
    label: el.id ? text(document.querySelector(`label[for="${el.id}"]`) || { textContent: "" }) : "",
  }));
}

function loadApp({ online = true, reply = async () => ({ ok: true }) } = {}) {
  const { window, document } = parseHTML(appHtml);
  const stored = [];
  const bodies = [];
  const geo = [];
  let now = 1_700_000_000_000;
  const navigator = {
    onLine: online,
    geolocation: new Proxy({}, { get: (_, key) => { geo.push(key); return () => {}; } }),
  };
  const context = {
    window: null, document, navigator, setTimeout, clearTimeout, CustomEvent: window.CustomEvent,
    CELIACMAP_CONFIG: { SUPABASE_URL: "https://fixture.invalid", SUPABASE_ANON_KEY: "anon-key" },
    Date: { now: () => (now += 5000) },
    localStorage: { getItem: () => null, setItem: (k, v) => stored.push([k, v]), removeItem: () => {} },
    fetch: async (url, init) => { bodies.push({ url: String(url), init, body: JSON.parse(init.body) }); return reply(); },
    addEventListener: window.addEventListener.bind(window),
    dispatchEvent: window.dispatchEvent.bind(window),
  };
  context.window = context;
  for (const key of ["main", "kitchen", "suggest"]) vm.runInNewContext(sources[key], context);
  const $ = (id) => document.getElementById(id);
  const fill = () => {
    $("sg-name").value = "Panadería Sol";
    $("sg-address").value = "Guayaquí 3270";
    $("sg-city").value = "Montevideo";
    // linkedom's <select> has no value setter (a browser sets it by choosing the option).
    Object.defineProperty($("sg-country"), "value", { writable: true, value: "Uruguay" });
  };
  const submit = async () => {
    $("suggest-form").dispatchEvent(new window.Event("submit", { cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
  };
  return { window, document, navigator, $, fill, submit, stored, bodies, geo, context };
}

Deno.test("Sugerir is the web's form: same fields, names, options, limits and labels (one form, two pages)", () => {
  assert.deepEqual(shape(appHtml), shape(webHtml));
  const { document } = parseHTML(appHtml);
  const form = document.getElementById("suggest-form");
  assert.ok(form.closest("#app-panel-suggest"));
  assert.ok(form.querySelector(".suggest-hp #sg-website"), "the honeypot stays off-screen");
  assert.equal(form.querySelector("#sg-privacy a").getAttribute("href"), "privacidad.html");
});

Deno.test("app.html runs the web's kitchen.js and suggest.js, not a copy of them", () => {
  const { document } = parseHTML(appHtml);
  const scripts = [...document.querySelectorAll("script[src]")].map((n) => n.getAttribute("src"));
  assert.ok(scripts.includes("js/kitchen.js") && scripts.includes("js/suggest.js"));
  assert.ok(scripts.indexOf("js/kitchen.js") < scripts.indexOf("js/suggest.js"));
  assert.ok(!scripts.some((src) => /suggest|kitchen/.test(src) && !["js/kitchen.js", "js/suggest.js"].includes(src)));
});

Deno.test("a suggestion from the app is the web's anonymous insert into suggestions, with no location", async () => {
  const f = loadApp();
  f.fill();
  await f.submit();
  assert.equal(f.bodies.length, 1);
  const [{ url, init, body }] = f.bodies;
  assert.equal(url, "https://fixture.invalid/rest/v1/suggestions");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.apikey, "anon-key");
  assert.deepEqual(Object.keys(body).sort(),
    ["address", "category", "city", "country", "evidence_url", "name", "notes", "origin"]);
  assert.equal(body.origin, "community");
  assert.deepEqual(f.geo, [], "the phone's location is never read");
  assert.ok(!f.$("app-panel-suggest").querySelector("[data-nearby], .nearby, #app-fab-locate"));
  const buttons = [...f.$("app-panel-suggest").querySelectorAll("button")].map((b) => b.id);
  assert.deepEqual(buttons, ["sg-submit"], "no location button in the form");
});

Deno.test("offline: a clear notice, nothing sent, queued or stored, and what was typed stays only on screen", async () => {
  const f = loadApp({ online: false });
  assert.equal(f.$("sg-offline").hidden, false, "the notice shows before writing");
  assert.match(text(f.$("sg-offline")), /Hace falta conexión para enviar la sugerencia/);
  f.fill();
  await f.submit();
  assert.equal(f.bodies.length, 0, "nothing is sent");
  assert.deepEqual(f.stored, [], "nothing goes to localStorage");
  assert.match(text(f.$("sg-status")), /^Sin conexión\. Hace falta conexión/);
  assert.equal(f.$("sg-name").value, "Panadería Sol", "the form is not cleared, so it can be sent once online");
  const code = sources.suggest.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.ok(!/indexedDB|sessionStorage|queue|retry/i.test(code), "no IndexedDB and no retry queue");
  assert.deepEqual([...code.matchAll(/localStorage\.setItem\(([^,]+),/g)].map((m) => m[1]), ["COOLDOWN_KEY"],
    "the only thing written is the time of the last send (the web's 60 s anti-spam)");

  f.navigator.onLine = true;
  f.window.dispatchEvent(new f.window.Event("online"));
  assert.equal(f.$("sg-offline").hidden, true);
  await f.submit();
  assert.equal(f.bodies.length, 1, "sent only by a new tap once online");
});

Deno.test("a send with no answer at all (airplane mode with onLine true on the A03, or a cut connection) never claims it was not sent", async () => {
  const f = loadApp({ reply: () => Promise.reject(new Error("Failed to fetch")) });
  const scrolled = [];
  f.$("sg-status").scrollIntoView = (options) => scrolled.push(options.block);
  f.fill();
  await f.submit();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(text(f.$("sg-status")), "No pudimos confirmar el envío: puede que no haya conexión o que se haya cortado. " +
    "La sugerencia pudo haber llegado o no. Lo que escribiste sigue en pantalla y no se guarda.");
  assert.doesNotMatch(text(f.$("sg-status")), /no se envió|no se mandó|no se envía|Sin conexión/, "the request may have arrived");
  assert.equal(f.$("sg-name").value, "Panadería Sol", "kept on screen to send again");
  assert.deepEqual(f.stored, [], "nothing stored");
  assert.equal(scrolled.at(-1), "nearest", "the message is brought on screen, above the tab bar (seen on the A03)");

  const g = loadApp({ reply: async () => ({ ok: false, status: 500 }) });
  g.fill();
  await g.submit();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(text(g.$("sg-status")), "No se pudo enviar. Probá de nuevo en unos minutos.", "a server error is not «offline»");
});

Deno.test("Más: privacy, terms, contact, map licences with the OSM line and the app version", () => {
  const { document } = parseHTML(appHtml);
  const more = document.getElementById("app-panel-more");
  const hrefs = [...more.querySelectorAll(".app-links a")].map((a) => a.getAttribute("href"));
  assert.deepEqual(hrefs, ["privacidad.html", "terminos.html", "mailto:hola@celiacmap.org"]);
  const licences = more.querySelector(".app-licenses");
  assert.equal(licences.querySelector("a").getAttribute("href"), "https://www.openstreetmap.org/copyright");
  assert.match(text(licences), /Algunas ubicaciones de los lugares se obtuvieron de © OpenStreetMap/);
  for (const name of ["MapLibre GL JS", "PMTiles", "@protomaps/basemaps", "fflate", "DM Sans", "Playfair Display", "Noto Sans"]) {
    assert.ok(text(licences).includes(name), name);
  }
  const gradle = Deno.readTextFileSync("apps/mobile/android/app/build.gradle");
  assert.equal(document.getElementById("app-version").textContent, gradle.match(/versionName "([^"]+)"/)[1]);
  assert.ok(!/metodolog/i.test(more.textContent), "the methodology waits for a public version");
});

Deno.test("Más switches the whole app between Spanish and English, Sugerir included", () => {
  const f = loadApp();
  f.$("lang-toggle").dispatchEvent(new f.window.Event("click"));
  assert.equal(f.document.documentElement.getAttribute("lang"), "en");
  assert.equal(text(f.document.querySelector('[data-i18n="app.more.title"]')), "More");
  assert.equal(text(f.document.querySelector('[data-i18n="app.licenses.title"]')), "Map licences and data");
  assert.equal(text(f.$("sg-offline")), "You're offline. Sending the suggestion needs a connection; what you type is not saved or sent later.");
  assert.equal(text(f.$("app-version").closest("p")), "App version 1.0.2");
  for (const node of f.document.querySelectorAll("#app-panel-more [data-i18n], #app-panel-suggest [data-i18n]")) {
    assert.notEqual(text(node), "", node.getAttribute("data-i18n"));
  }
  f.$("lang-toggle").dispatchEvent(new f.window.Event("click"));
  assert.equal(text(f.document.querySelector('[data-i18n="app.more.title"]')), "Más");
});
