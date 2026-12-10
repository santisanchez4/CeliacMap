// 1.0.2, web and app: the phone shows with «Llamar» and, for a Uruguayan mobile (09 + 7 digits), «WhatsApp»
// (https://wa.me/5989XXXXXXX, opened outside); the opening hours show their day names and words in English when the page
// is in English, without touching the stored data or the times. A line in a format the code does not know is shown
// as it is. Both cards show the phone only where they show it today (the app: D9, migrated countries only).
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_place_contact.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";

const read = (p) => Deno.readTextFile(p);
const src = {
  core: await read("js/map-core.js"),
  geo: await read("js/geo.js"),
  store: await read("js/places-store.js"),
  shell: await read("js/app-shell.js"),
  sheet: await read("js/app-sheet.js"),
};
const appHtml = await read("app.html");
const plain = (x) => JSON.parse(JSON.stringify(x));

function loadCore(lang = "es", html = "<html><body></body></html>", extra = []) {
  const { window, document } = parseHTML(html);
  document.documentElement.setAttribute("lang", lang);
  window.HTMLElement.prototype.focus = function () {};
  const requests = [];
  const context = {
    document, CustomEvent: window.CustomEvent, Event: window.Event,
    CELIACMAP_CONFIG: { SUPABASE_URL: "https://abc.supabase.co/", SUPABASE_ANON_KEY: "anon-key" },
    setTimeout: () => 0, clearTimeout: () => {},
    localStorage: { getItem: () => null, setItem() {} },
    fetch: (url) => { requests.push(String(url)); return new Promise(() => {}); },
  };
  context.window = context;
  vm.runInNewContext(src.core, context);
  for (const s of extra) vm.runInNewContext(s, context);
  return { core: context.CeliacMapCore, document, window, requests };
}

const UY = { id: "a1", name: "Bicoque", country: "Uruguay", city: "Montevideo", category: "restaurant",
  safety_level: "gluten_free_100", lat: -34.9, lng: -56.15, address: "Guayaquí 3270, Montevideo" };
const AR = { ...UY, id: "a2", country: "Argentina", city: "Buenos Aires" };

/* ------------------------------------------ WhatsApp ------------------------------------------ */

Deno.test("WhatsApp only for a Uruguayan mobile: 09 and 9 digits, or +598 9; the link drops the leading 0", () => {
  const { core } = loadCore();
  const wa = (phone, place = UY) => core.whatsappUrl({ ...place, phone });
  assert.equal(wa("098 670 662"), "https://wa.me/59898670662");
  assert.equal(wa("099123456"), "https://wa.me/59899123456");
  assert.equal(wa("+598 98 670 662"), "https://wa.me/59898670662");
  assert.equal(wa("598 98 670 662"), "https://wa.me/59898670662");
  for (const no of ["2711 7115", "4562 1234", "098 670 66", "098 670 6621", "092 410 428 int 2", "", null, "08 670 6622"]) {
    assert.equal(wa(no), "", String(no));
  }
  assert.equal(wa("098 670 662", AR), "", "only for places in Uruguay");
  assert.equal(wa("098 670 662", { ...UY, country: undefined }), "", "no country, no WhatsApp");
  assert.equal(wa("011 4567-8901", AR), "");
});

/* ----------------------------------------- Web panel ------------------------------------------ */

function webPhone(place, lang = "es") {
  const { core, document } = loadCore(lang);
  const host = document.createElement("div");
  host.innerHTML = core.panelHtml(place, "");
  return host;
}

Deno.test("web: a Uruguayan mobile shows the number, «Llamar» and «WhatsApp» opened outside", () => {
  const host = webPhone({ ...UY, phone: "098 670 662" });
  assert.ok(host.textContent.includes("098 670 662"));
  const call = host.querySelector('a[href^="tel:"]');
  assert.equal(call.getAttribute("href"), "tel:098670662");
  assert.equal(call.textContent.trim(), "Llamar");
  assert.equal(call.getAttribute("aria-label"), "Llamar al 098 670 662");
  const wa = host.querySelector('a[href^="https://wa.me/"]');
  assert.equal(wa.getAttribute("href"), "https://wa.me/59898670662");
  assert.equal(wa.textContent.trim(), "WhatsApp");
  assert.equal(wa.getAttribute("target"), "_blank");
  assert.equal(wa.getAttribute("rel"), "noopener noreferrer");
  assert.equal(wa.getAttribute("aria-label"), "Escribir por WhatsApp al 098 670 662");
});

Deno.test("web: a landline or a number in Argentina shows only «Llamar»; no phone, neither", () => {
  for (const place of [{ ...UY, phone: "2711 7115" }, { ...AR, phone: "011 4567-8901" }]) {
    const host = webPhone(place);
    assert.equal(host.querySelector('a[href^="tel:"]').textContent.trim(), "Llamar");
    assert.equal(host.querySelector('a[href*="wa.me"]'), null, place.phone);
  }
  const none = webPhone({ ...UY });
  assert.equal(none.querySelector('a[href^="tel:"], a[href*="wa.me"]'), null);
});

Deno.test("web, in English: «Call» and «WhatsApp»", () => {
  const host = webPhone({ ...UY, phone: "098 670 662" }, "en");
  assert.equal(host.querySelector('a[href^="tel:"]').textContent.trim(), "Call");
  assert.equal(host.querySelector('a[href^="tel:"]').getAttribute("aria-label"), "Call 098 670 662");
  assert.equal(host.querySelector('a[href*="wa.me"]').getAttribute("aria-label"), "Message 098 670 662 on WhatsApp");
});

/* ----------------------------------------- App sheet ------------------------------------------ */

function appSheet(place, lang = "es") {
  const page = loadCore(lang, appHtml, [src.geo, src.store, src.shell, src.sheet]);
  page.document.dispatchEvent(new page.window.CustomEvent("celiacmap:app-open-place", { detail: place }));
  return { body: page.document.getElementById("app-place-body"), requests: page.requests };
}

Deno.test("app: the same «Llamar» and «WhatsApp» in Uruguay, only «Llamar» on a landline, and nothing is sent", () => {
  const { body, requests } = appSheet({ ...UY, phone: "098 670 662" });
  assert.equal(body.querySelector('a[href^="tel:"]').textContent.trim(), "Llamar");
  const wa = body.querySelector('a[href^="https://wa.me/"]');
  assert.equal(wa.getAttribute("href"), "https://wa.me/59898670662");
  assert.equal(wa.getAttribute("target"), "_blank", "Capacitor hands it to WhatsApp or the browser, outside the app");
  assert.equal(requests.length, 0);
  const landline = appSheet({ ...UY, phone: "2711 7115" }).body;
  assert.ok(landline.querySelector('a[href^="tel:"]'));
  assert.equal(landline.querySelector('a[href*="wa.me"]'), null);
});

Deno.test("app: in Argentina (not migrated, D9) neither the phone nor its buttons show", () => {
  const { body } = appSheet({ ...AR, phone: "098 670 662" });
  assert.equal(body.querySelector('a[href^="tel:"], a[href*="wa.me"]'), null);
});

/* ------------------------------------------- Hours -------------------------------------------- */

const WEEK = ["lunes: 9:00–20:00", "martes: 9:00–13:00, 15:00–20:00", "miércoles: Abierto 24 horas",
  "jueves: Abierto las 24 horas", "viernes: 9:00–20:00", "sábado: 9:00–20:00", "domingo: Cerrado"];

const lines = (core, h) => {
  const { document } = parseHTML("<div></div>");
  const host = document.createElement("div");
  host.innerHTML = core.hoursHtml(h);
  return [...host.querySelectorAll("li, .pp-hours-line")].map((n) => n.textContent);
};

Deno.test("hours in English: day names and words translated, times kept; in Spanish exactly as stored", () => {
  assert.deepEqual(lines(loadCore("en").core, WEEK), ["Monday: 9:00–20:00", "Tuesday: 9:00–13:00, 15:00–20:00",
    "Wednesday: Open 24 hours", "Thursday: Open 24 hours", "Friday: 9:00–20:00", "Saturday: 9:00–20:00", "Sunday: Closed"]);
  assert.deepEqual(lines(loadCore("es").core, WEEK), WEEK);
  assert.deepEqual(lines(loadCore("en").core, { weekday_text: ["Lunes: 9–18", "domingo: cerrado"] }),
    ["Monday: 9–18", "Sunday: Closed"]);
});

Deno.test("hours: a format the code does not know is shown as it is, and the stored data is never changed", () => {
  const { core } = loadCore("en");
  const odd = ["lunes: Solo con reserva", "Monday: 9:00–18:00", "feriados: Cerrado", "lunes 9 a 18", "lunes: 9:00 a. m.–1:00 p. m."];
  assert.deepEqual(lines(core, odd), odd);
  assert.deepEqual(lines(core, "De lunes a viernes de 9 a 18"), ["De lunes a viernes de 9 a 18"]);
  const stored = { weekday_text: [...WEEK] };
  core.hoursHtml(stored);
  assert.deepEqual(plain(stored), { weekday_text: WEEK });
});

Deno.test("hours in English on both cards", () => {
  const { body } = appSheet({ ...UY, opening_hours: WEEK }, "en");
  assert.ok(body.textContent.includes("Sunday: Closed"));
  assert.ok(!/domingo|Cerrado/.test(body.textContent));
  const web = webPhone({ ...UY, opening_hours: WEEK }, "en");
  assert.ok(web.textContent.includes("Monday: 9:00–20:00"));
  assert.ok(!/lunes|Cerrado/.test(web.textContent));
});
