// The app's place sheet, the list «N lugares en este punto», the Lista tab and the legend (js/app-sheet.js, ADR-013
// §4.3, A5). Runs app.html on linkedom with map-core, geo, app-shell and app-sheet; fetch is a stub.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_sheet.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";

const html = await Deno.readTextFile("app.html");
const sources = {
  core: await Deno.readTextFile("js/map-core.js"),
  geo: await Deno.readTextFile("js/geo.js"),
  store: await Deno.readTextFile("js/places-store.js"),
  ranking: await Deno.readTextFile("js/ranking.js"),
  shell: await Deno.readTextFile("js/app-shell.js"),
  sheet: await Deno.readTextFile("js/app-sheet.js"),
};

function load({ ranking = false, voted = [] } = {}) {
  const { window, document } = parseHTML(html);
  window.HTMLElement.prototype.focus = function () { document.focused = this; };
  Object.defineProperty(document, "activeElement", { get: () => document.focused || document.body });
  const requests = [];
  const store = { "celiacmap-voted": JSON.stringify(voted) };
  const context = {
    document,
    CustomEvent: window.CustomEvent,
    CELIACMAP_CONFIG: { SUPABASE_URL: "https://abc.supabase.co/", SUPABASE_ANON_KEY: "anon-key" },
    setTimeout: () => 0,
    clearTimeout: () => {},
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    fetch: (url, init) => new Promise((resolve, reject) => requests.push({ url, init, resolve, reject })),
  };
  context.window = context;
  vm.runInNewContext(sources.core, context);
  vm.runInNewContext(sources.geo, context);
  if (ranking) vm.runInNewContext(sources.ranking, context);
  vm.runInNewContext(sources.store, context);
  vm.runInNewContext(sources.shell, context);
  vm.runInNewContext(sources.sheet, context);
  const $ = (id) => document.getElementById(id);
  const emit = (name, detail) => document.dispatchEvent(new window.CustomEvent(name, { detail }));
  const events = [];
  for (const name of ["celiacmap:app-show-place", "celiacmap:panel-open"]) {
    document.addEventListener(name, (e) => events.push([name, e.detail]));
  }
  const reply = async (i, body, ok = true) => {
    requests[i].resolve({ ok, status: ok ? 200 : 500, json: async () => body });
    await new Promise((r) => setTimeout(r, 0));
  };
  return { window, context, document, $, emit, requests, reply, events };
}

const PLACE = {
  id: "p1", name: "Panadería <Sol>", category: "cafe", country: "Uruguay", city: "Montevideo", safety_level: "gluten_free_100",
  address: "Guayaquí 3270, 11300 Montevideo, Departamento de Montevideo, Uruguay",
  lat: -34.9, lng: -56.15, vote_count: 3,
};
const OTHER = {
  id: "p2", name: "Café Norte", category: "restaurant", country: "Uruguay", city: "Montevideo", safety_level: "options_available",
  address: "Andes 1206, 11100 Montevideo, Uruguay", lat: -34.905, lng: -56.2,
};
const FAR = {
  id: "p3", name: "Almacén Sur", category: "shop", country: "Uruguay", city: "Salto", safety_level: "celiac_friendly",
  address: null, lat: -31.38, lng: -57.96,
};

Deno.test("the short address keeps street, number and city, without postcode, department, country or the city twice", () => {
  const core = load().context.CeliacMapCore;
  assert.equal(core.shortAddress(PLACE), "Guayaquí 3270, Montevideo");
  assert.equal(core.shortAddress({ address: "Montevideo 1601, C1021 Cdad. Autónoma de Buenos Aires, Argentina",
    city: "Buenos Aires" }), "Montevideo 1601, Buenos Aires", "a street called like a city stays");
  assert.equal(core.shortAddress({ address: "Montevideo, Uruguay", city: "Montevideo" }), "Montevideo");
  assert.equal(core.shortAddress({ address: null, city: "Salto" }), "Salto");
  assert.equal(core.shortAddress({ address: "QJF7+G82, 33000 Treinta y Tres, Uruguay", city: "Treinta y Tres" }),
    "Treinta y Tres", "a plus code is not a street (seen on the Galaxy A03)");
  assert.equal(core.shortAddress({ address: "8XJ4+2W Rivera, Uruguay", city: "Rivera" }), "Rivera");
  assert.equal(core.directionsUrl(PLACE), "https://www.google.com/maps/dir/?api=1&destination=-34.9%2C-56.15");
  assert.ok(core.PLACES_QUERY.includes(",vote_count"), "the sheet shows the community votes");
  assert.ok(core.PLACES_QUERY.includes(",country,"), "the sheet hides the contact of countries still migrating (D9)");
});

Deno.test("a tapped pin opens the full sheet at half height: name, label with its shape and scope, short address, links", () => {
  const { $, emit, document, events } = load();
  emit("celiacmap:app-open-place", PLACE);
  const sheet = $("app-place");
  assert.equal(sheet.hidden, false);
  assert.equal(sheet.getAttribute("data-height"), "half");
  assert.equal(sheet.getAttribute("data-mode"), "place");
  assert.equal($("app-place-name").textContent, "Panadería <Sol>");
  assert.ok(document.activeElement === $("app-place-name"));
  const body = $("app-place-body");
  const text = body.textContent;
  assert.ok(text.includes("Café"));
  assert.ok(text.includes("Espacio 100% sin gluten"));
  assert.ok(text.includes("Según lo que declara el local. CeliacMap no inspecciona ni certifica."));
  assert.ok(Boolean(body.querySelector(".app-pin--dedicated")));
  assert.equal(body.querySelector(".app-place-address").textContent, "Guayaquí 3270, Montevideo");
  assert.ok(!text.includes("Departamento") && !text.includes("Uruguay"));
  assert.equal(body.querySelector(".app-place-distance"), null, "no distance without «Cerca mío»");

  const links = [...body.querySelectorAll("a.app-action")];
  assert.deepEqual(links.map((a) => a.textContent.trim()), ["Cómo llegar", "Ver en Google Maps"]);
  assert.ok(links[0].getAttribute("href").startsWith("https://www.google.com/maps/dir/?api=1&destination="));
  assert.ok(links[1].getAttribute("href").startsWith("https://www.google.com/maps/search/?api=1&query="));
  assert.ok(!links[1].getAttribute("href").includes("place_id"));
  for (const a of body.querySelectorAll("a[target]")) assert.equal(a.getAttribute("rel"), "noopener noreferrer");

  assert.equal(body.querySelector(".pp-fields"), null, "no phone or hours when the row has none");
  assert.ok(body.querySelector(".app-votes-count").textContent.includes("3 votos de la comunidad"));
  assert.equal(body.querySelector(".pp-vote").getAttribute("data-place-id"), "p1");
  const report = body.querySelector(".app-report");
  assert.ok(report.textContent.includes("Reportar o recomendar"));
  assert.equal(report.getAttribute("href"), "https://celiacmap.org/#report-form");
  assert.deepEqual(events.filter((e) => e[0] === "celiacmap:panel-open"), [["celiacmap:panel-open", "p1"]],
    "ranking.js wires the vote button, as in the web panel");
});

Deno.test("phone, hours, website and social show only when the published row has them; text is escaped", () => {
  const { $, emit } = load();
  emit("celiacmap:app-open-place", {
    ...OTHER, name: "<img src=x>", city: "<b>x</b>", phone: "+598 99 123 456", opening_hours: ["Lunes: 9–18"],
    website: "https://norte.example", social_url: "https://instagram.com/cafenorte",
    community_warning_at: new Date().toISOString(),
  });
  const body = $("app-place-body");
  assert.equal($("app-place-name").textContent, "<img src=x>");
  assert.equal(body.querySelector("img"), null);
  assert.equal(body.querySelector("b"), null);
  assert.ok(Boolean(body.querySelector(".app-pin--options.app-pin--warning")));
  assert.ok(Boolean(body.querySelector(".pp-warning")));
  const links = [...body.querySelectorAll("a.app-action")].map((a) => a.textContent.trim());
  assert.deepEqual(links, ["Cómo llegar", "Ver en Google Maps", "Instagram", "Sitio web"]);
  assert.equal(body.querySelector('a[href^="tel:"]').getAttribute("href"), "tel:+59899123456");
  assert.ok(body.querySelector(".pp-hours").textContent.includes("Lunes: 9–18"));
  assert.ok(body.querySelector(".app-votes-count").textContent.includes("Todavía sin votos"));
});

Deno.test("D9: a place in Argentina, or with no country, shows no phone, hours or website until its ADR-012 migration", () => {
  const contact = {
    phone: "+54 11 4123 4567", opening_hours: ["Lunes: 9–18"], website: "https://sur.example",
    social_url: "https://instagram.com/cafesur",
  };
  const ar = {
    id: "a1", name: "Café Sur", category: "cafe", country: "Argentina", city: "Buenos Aires",
    safety_level: "options_available", address: "Defensa 900, C1065 Cdad. Autónoma de Buenos Aires, Argentina",
    lat: -34.62, lng: -58.37, ...contact,
  };
  for (const place of [ar, { ...ar, id: "a2", country: null }, { ...ar, id: "a3", country: undefined }]) {
    const { $, emit } = load();
    emit("celiacmap:app-open-place", place);
    const body = $("app-place-body");
    assert.equal(body.querySelector(".pp-fields"), null, `${place.id}: no phone or hours`);
    assert.equal(body.querySelector('a[href^="tel:"]'), null, `${place.id}: no phone link`);
    assert.equal(body.querySelector(".pp-hours"), null, `${place.id}: no hours`);
    assert.ok(!body.innerHTML.includes("sur.example"), `${place.id}: no website`);
    const links = [...body.querySelectorAll("a.app-action")].map((a) => a.textContent.trim());
    assert.deepEqual(links, ["Cómo llegar", "Ver en Google Maps", "Instagram"], place.id);
    assert.equal(body.querySelector(".app-place-address").textContent, "Defensa 900, Buenos Aires");
  }
  const { $, emit } = load();
  emit("celiacmap:app-open-place", { ...ar, id: "u1", country: "Uruguay" });
  const body = $("app-place-body");
  assert.equal(body.querySelector('a[href^="tel:"]').getAttribute("href"), "tel:+541141234567");
  assert.ok(body.querySelector(".pp-hours").textContent.includes("Lunes: 9–18"));
  const links = [...body.querySelectorAll("a.app-action")].map((a) => a.textContent.trim());
  assert.deepEqual(links, ["Cómo llegar", "Ver en Google Maps", "Instagram", "Sitio web"], "Uruguay as before");
});

Deno.test("the place's published opinions load from the public view, as text, and a late answer never lands on another place", async () => {
  const { $, emit, requests, reply } = load();
  emit("celiacmap:app-open-place", PLACE);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://abc.supabase.co/rest/v1/community_opinions?select=description,author_name," +
    "published_at&place_id=eq.p1&order=published_at.desc&limit=3");
  assert.equal(requests[0].init.headers.apikey, "anon-key");
  assert.ok($("app-place-opinions").textContent.includes("Cargando opiniones"));
  await reply(0, [{ description: "<b>Muy rico</b>", author_name: "" }, { description: "Volvería", author_name: "Ana" }]);
  const quotes = [...$("app-place-opinions").querySelectorAll(".app-opinion")];
  assert.equal(quotes.length, 2);
  assert.equal(quotes[0].querySelector("p").textContent, "<b>Muy rico</b>");
  assert.equal($("app-place-opinions").querySelector("b"), null, "people's text never becomes HTML");
  assert.equal(quotes[0].querySelector("footer").textContent, "Anónimo");
  assert.equal(quotes[1].querySelector("footer").textContent, "Ana");

  emit("celiacmap:app-open-place", OTHER);
  emit("celiacmap:app-open-place", PLACE);
  await reply(1, [{ description: "Sobre el otro lugar", author_name: "X" }]);
  assert.ok(!$("app-place-opinions").textContent.includes("Sobre el otro lugar"));
  await reply(2, []);
  assert.ok($("app-place-opinions").textContent.includes("Todavía no hay opiniones publicadas"));

  emit("celiacmap:app-open-place", OTHER);
  await reply(3, null, false);
  assert.ok($("app-place-opinions").textContent.includes("No se pudieron cargar las opiniones."));
});

Deno.test("the sheet has three heights: the handle switches half and full, a drag down goes to peek and then closes", () => {
  const { $, emit, window, document } = load();
  emit("celiacmap:app-open-place", PLACE);
  const sheet = $("app-place");
  const handle = $("app-place-handle");
  handle.click();
  assert.equal(sheet.getAttribute("data-height"), "full");
  assert.equal(handle.getAttribute("aria-expanded"), "true");
  handle.click();
  assert.equal(sheet.getAttribute("data-height"), "half");
  const drag = (dy) => {
    const down = new window.Event("pointerdown", { bubbles: true });
    down.clientY = 300;
    handle.dispatchEvent(down);
    const up = new window.Event("pointerup", { bubbles: true });
    up.clientY = 300 + dy;
    document.dispatchEvent(up);
  };
  drag(-120);
  assert.equal(sheet.getAttribute("data-height"), "full", "drag up");
  $("app-place-body").scrollTop = 400;
  drag(120);
  drag(120);
  assert.equal(sheet.getAttribute("data-height"), "peek");
  assert.equal($("app-place-body").scrollTop, 0, "peek shows the name and the label, not the middle of the card");
  drag(20);
  assert.equal(sheet.hidden, false, "a short drag does nothing");
  drag(120);
  assert.equal(sheet.hidden, true, "a drag down from peek closes it");
  emit("celiacmap:app-open-place", PLACE);
  assert.equal(sheet.getAttribute("data-height"), "half", "it opens again at half height");
});

Deno.test("the sheet closes with its button, Escape, a map tap outside, «Mi ubicación», Filtros and another tab", () => {
  const { $, emit, window } = load();
  const sheet = $("app-place");
  const open = () => { emit("celiacmap:app-open-place", PLACE); assert.equal(sheet.hidden, false); };
  open(); $("app-place-close").click(); assert.equal(sheet.hidden, true, "close button");
  open();
  const esc = new window.Event("keydown", { bubbles: true });
  esc.key = "Escape";
  $("app-place-name").dispatchEvent(esc);
  assert.equal(sheet.hidden, true, "Escape");
  open(); emit("celiacmap:app-close-place"); assert.equal(sheet.hidden, true, "map tap outside");
  open(); $("app-fab-locate").click(); assert.equal(sheet.hidden, true, "«Mi ubicación»");
  open(); $("app-fab-filters").click(); assert.equal(sheet.hidden, true, "Filtros");
  assert.equal($("app-filters").hidden, false);
  emit("celiacmap:app-open-place", PLACE);
  assert.equal($("app-filters").hidden, true, "opening a place closes the filters");
  $("app-tab-list").click(); assert.equal(sheet.hidden, true, "another tab");
});

Deno.test("places at one spot open the list «N lugares en este punto»; a tap on one opens its sheet", () => {
  const { $, emit } = load();
  emit("celiacmap:app-open-stack", [PLACE, OTHER]);
  const sheet = $("app-place");
  assert.equal(sheet.getAttribute("data-mode"), "stack");
  assert.equal($("app-place-name").textContent, "2 lugares en este punto");
  const items = [...$("app-place-body").querySelectorAll(".app-list-item")];
  assert.deepEqual(items.map((b) => b.getAttribute("data-place-id")), ["p1", "p2"]);
  assert.ok(Boolean(items[0].querySelector(".app-pin--dedicated")) && Boolean(items[1].querySelector(".app-pin--options")));
  assert.ok(items[1].textContent.includes("Tiene opciones sin gluten"));
  items[1].click();
  assert.equal(sheet.getAttribute("data-mode"), "place");
  assert.equal($("app-place-name").textContent, "Café Norte");

  emit("celiacmap:app-open-stack", [OTHER]);
  assert.equal(sheet.getAttribute("data-mode"), "place", "a stack of one is just the place");
});

Deno.test("Lista shows the places in the map's view with their shape and label; a tap opens it on the map", () => {
  const { $, emit, events } = load();
  assert.equal($("app-list-count").textContent, "Cargando lugares…");
  emit("celiacmap:app-places", [PLACE, OTHER, FAR]);
  assert.equal($("app-list-count").textContent, "3 lugares en esta zona del mapa");
  emit("celiacmap:app-visible", ["p1", "p2"]);
  assert.equal($("app-list-count").textContent, "2 lugares en esta zona del mapa");
  const items = [...$("app-list").querySelectorAll(".app-list-item")];
  assert.deepEqual(items.map((b) => b.getAttribute("data-place-id")), ["p1", "p2"], "same order as the places query");
  assert.ok(items[0].textContent.includes("Espacio 100% sin gluten") && items[0].textContent.includes("Café · Montevideo"));
  emit("celiacmap:app-visible", []);
  assert.ok($("app-list-count").textContent.startsWith("No hay lugares en esta zona del mapa"));

  emit("celiacmap:app-visible", ["p2"]);
  $("app-tab-list").click();
  $("app-list").querySelector(".app-list-item").click();
  assert.equal($("app-tab-map").getAttribute("aria-selected"), "true");
  assert.deepEqual(events.filter((e) => e[0] === "celiacmap:app-show-place"), [["celiacmap:app-show-place", "p2"]]);
});

Deno.test("with a position passed in memory (A6), the sheet and the list show straight-line distance; null removes it", () => {
  const { $, emit } = load();
  emit("celiacmap:app-places", [FAR, OTHER, PLACE]);
  emit("celiacmap:app-open-place", PLACE);
  emit("celiacmap:app-position", { lat: -34.9, lng: -56.16, accuracy: 20 });
  assert.equal($("app-place-body").querySelector(".app-place-distance").textContent, "A 900 m en línea recta");
  const order = [...$("app-list").querySelectorAll(".app-list-item")].map((b) => b.getAttribute("data-place-id"));
  assert.deepEqual(order, ["p1", "p2", "p3"], "nearest first");
  assert.ok($("app-list").textContent.includes("en línea recta"));
  emit("celiacmap:app-position", null);
  assert.equal($("app-place-body").querySelector(".app-place-distance"), null);
  assert.ok(!$("app-list").textContent.includes("en línea recta"));
});

Deno.test("the legend in Filtros and «Cómo leer las etiquetas» shows both shapes, the warning and the stack mark, in ES and EN", () => {
  const { document, $, emit } = load();
  const legends = [...document.querySelectorAll("[data-app-legend]")];
  assert.equal(legends.length, 2);
  assert.ok(Boolean($("app-filters").querySelector("[data-app-legend]")));
  assert.ok(Boolean($("app-panel-more").querySelector("[data-app-legend]")));
  for (const legend of legends) {
    const text = legend.textContent;
    const square = legend.querySelector(".app-pin--dedicated:not(.app-pin--stacked)");
    assert.ok(Boolean(square) && square.textContent === "100");
    assert.ok(Boolean(legend.querySelector(".app-pin--options:not(.app-pin--warning)")));
    assert.ok(text.includes("Espacio 100% sin gluten") && text.includes("Tiene opciones sin gluten"));
    assert.ok(text.includes("Según lo que declara el local. CeliacMap no inspecciona ni certifica."));
    assert.ok(text.includes("Según el local o sus clientes. CeliacMap no inspecciona ni certifica."));
    assert.ok(text.includes("Reportado por la comunidad"));
    assert.ok(Boolean(legend.querySelector(".app-pin--stacked")) && text.includes("Varios lugares en el mismo punto"));
  }
  emit("celiacmap:app-open-place", PLACE);
  document.documentElement.setAttribute("lang", "en");
  emit("celiacmap:lang", "en");
  assert.ok(legends[0].textContent.includes("100% gluten-free venue"));
  assert.ok(legends[1].textContent.includes("As stated by the venue. CeliacMap does not inspect or certify."));
  assert.ok($("app-place-body").textContent.includes("Get directions"));
});

Deno.test("the vote button in the sheet is the web's: ranking.js shows an earlier vote", () => {
  const { $, emit } = load({ ranking: true, voted: ["p1"] });
  emit("celiacmap:app-open-place", PLACE);
  const button = $("app-place-body").querySelector(".pp-vote");
  assert.ok(button.textContent.includes("Votado"));
  assert.equal(button.disabled, true);
});

Deno.test("the sheet never covers the attribution and its heights stay above it", () => {
  const css = Deno.readTextFileSync("css/app.css");
  const { document } = parseHTML(html);
  assert.ok(document.getElementById("app-place").classList.contains("app-sheet"));
  assert.ok(/\.app-sheet \{[^}]*bottom: var\(--app-attribution-clearance\);/.test(css));
  assert.ok(/\.app-place\[data-height="full"\] \{\s*height: calc\(100% - var\(--app-attribution-clearance\)/.test(css));
  assert.ok(!sources.sheet.includes("place_reports"), "the sheet reads only the public opinions view");
});
