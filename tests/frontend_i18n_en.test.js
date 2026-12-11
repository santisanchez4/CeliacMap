// 1.0.2: with the page in English nothing of the interface stays in Spanish. Names, addresses, cities and what people
// wrote are data and are not translated. Found by going through the web and the app in EN (2026-12-10): screen-reader
// labels and the logo's alt text of the landing, the tab title, and the app map's compass and map labels.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_i18n_en.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";

const read = (p) => Deno.readTextFile(p);
const indexHtml = await read("index.html");
const mainJs = await read("js/main.js");

// Runs main.js on index.html and switches it to English with the language button.
function landingIn(lang) {
  const { window, document } = parseHTML(indexHtml);
  const store = { "celiacmap-lang": lang };
  const context = {
    document, window, CustomEvent: window.CustomEvent, Event: window.Event, navigator: {},
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    setTimeout: () => 0, clearTimeout: () => {}, requestAnimationFrame: () => 0,
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  window.IntersectionObserver = context.IntersectionObserver;
  window.matchMedia = context.matchMedia;
  vm.runInNewContext(mainJs, context);
  return document;
}

// A label written for both languages at once, on purpose.
const BILINGUAL = /\/ Change language$/;
// Set by js/map.js with tr() whenever the language changes.
const SET_BY_MAP_JS = ["#place-panel", "#place-panel-close", ".map-safety-chips"];

Deno.test("landing in English: every screen-reader label and alt text of the markup is in English", () => {
  const es = parseHTML(indexHtml).document;
  const en = landingIn("en");
  const left = [];
  for (const attr of ["aria-label", "alt"]) {
    const before = [...es.querySelectorAll(`[${attr}]`)];
    const after = [...en.querySelectorAll(`[${attr}]`)];
    before.forEach((node, i) => {
      const value = node.getAttribute(attr);
      if (BILINGUAL.test(value) || SET_BY_MAP_JS.some((s) => node.matches(s))) return;
      if (after[i].getAttribute(attr) === value) left.push(`${attr}="${value}"`);
    });
  }
  assert.deepEqual(left, []);
});

Deno.test("landing: the labels go back to Spanish exactly as written", () => {
  const es = parseHTML(indexHtml).document;
  const back = landingIn("es");
  for (const attr of ["aria-label", "alt"]) {
    const a = [...es.querySelectorAll(`[${attr}]`)].map((n) => n.getAttribute(attr));
    const b = [...back.querySelectorAll(`[${attr}]`)].map((n) => n.getAttribute(attr));
    assert.deepEqual(b, a);
  }
});

Deno.test("the tab title follows the language", () => {
  assert.equal(landingIn("en").title, "CeliacMap — Map of gluten-free places");
  assert.equal(landingIn("es").title, "CeliacMap — Mapa de lugares sin gluten");
});

Deno.test("app map: the compass and the map's labels are in the page's language, and change with it", async () => {
  const src = await read("js/app-map.js");
  assert.doesNotMatch(src, /locale: \{\s*"NavigationControl\.ResetBearing": "Volver al norte"/, "not fixed in Spanish");
  const block = src.match(/const MAP_LOCALE = \{[\s\S]*?\n\};/);
  assert.ok(block, "one table with both languages");
  const MAP_LOCALE = vm.runInNewContext(block[0].replace("const MAP_LOCALE =", "(") .replace(/;\s*$/, ")"));
  assert.deepEqual(Object.keys(MAP_LOCALE).sort(), ["en", "es"]);
  assert.equal(MAP_LOCALE.en["NavigationControl.ResetBearing"], "Reset bearing to north");
  assert.equal(MAP_LOCALE.es["NavigationControl.ResetBearing"], "Volver al norte");
  assert.equal(MAP_LOCALE.en["Map.Title"], "Map");
  assert.match(src, /function relabelMap\(\) \{[\s\S]*?maplibregl-ctrl-compass[\s\S]*?\n\}/);
  assert.match(src, /document\.addEventListener\("celiacmap:lang", relabelMap\)/, "the labels follow a language change");
  assert.match(src, /locale: mapLocale\(\)/);
});
