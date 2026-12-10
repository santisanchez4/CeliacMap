// Android app 1.0.1: nothing inside the app leads out of the shell (app.html). The legal pages opened from Más go
// back to Más, the Sugerir form's privacy link opens the published policy in the phone's browser (the form is never
// unloaded, nothing is stored), the app's index.html only sends to app.html, and the chat is not packaged. The
// website's files are not touched: the differences are made when apps/mobile/www is built and in native.js.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_app_navigation.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";
import * as bundle from "../apps/mobile/scripts/web-bundle.mjs";

// 1.2.2 and the 1.2.1 copies linked from it until 2026-12-17; only 1.2.2 loads js/terms-date.js (its notice line).
const LEGAL = ["privacidad.html", "terminos.html", "privacidad-1.2.1.html", "terminos-1.2.1.html"];
const legalScripts = (page) => (page.includes("-1.2.1") ? [] : ["js/terms-date.js"]);
const squash = (s) => s.replace(/\s+/g, " ").trim();
const read = (path) => Deno.readTextFile(path);
const nativeSource = await read("apps/mobile/native/native.js");
const appPage = await read("app.html");

const scriptSrcs = (source) =>
  [...parseHTML(source).document.querySelectorAll("script[src]")].map((s) => s.getAttribute("src"));

async function packagedPages() {
  const pages = { "app.html": bundle.appPageHtml(appPage), "index.html": bundle.appIndexHtml() };
  for (const page of LEGAL) pages[page] = bundle.appLegalHtml(await read(page), page);
  return pages;
}

// Links that keep a person inside the app: its own pages, anchors, the contact address, and outside https pages,
// which Capacitor hands to the phone's browser.
const INSIDE = /^(app\.html(#more)?|privacidad\.html(#cambios-1-2-2)?|terminos\.html|(privacidad|terminos)-1\.2\.1\.html|#[\w-]+|mailto:hola@celiacmap\.org|https:\/\/\S+)$/;

for (const page of LEGAL) {
  Deno.test(`inside the app ${page} says «Volver» and goes back to Más, not to the site`, async () => {
    const { document } = parseHTML(bundle.appLegalHtml(await read(page), page));
    const back = document.querySelector(".legal-back");
    assert.equal(back.getAttribute("href"), "app.html#more");
    assert.equal(squash(back.textContent), "← Volver");
    assert.equal(back.querySelector("[aria-hidden='true']").textContent, "←", "the arrow is not read aloud");
    assert.equal(document.querySelector(".brand").getAttribute("href"), "app.html");
    assert.ok(!document.querySelector('a[href="index.html"]'), "no link to the landing");
    assert.deepEqual(scriptSrcs(document.documentElement.outerHTML), [...legalScripts(page), bundle.NATIVE_SCRIPT]);
  });

  Deno.test(`the build stops if ${page} no longer has its «Volver al sitio» link`, async () => {
    const source = await read(page);
    assert.throws(() => bundle.appLegalHtml(source.replace('class="legal-back"', 'class="x"'), page), /legal-back/);
    assert.throws(() => bundle.appLegalHtml(source.replace("</body>", '<a href="index.html">x</a></body>'), page),
      /index\.html/);
  });

  Deno.test(`on the website ${page} is unchanged: «Volver al sitio» to index.html, no script but terms-date.js`, async () => {
    const { document } = parseHTML(await read(page));
    const back = document.querySelector(".legal-back");
    assert.equal(back.getAttribute("href"), "index.html");
    assert.equal(squash(back.textContent), "Volver al sitio");
    assert.deepEqual([...document.querySelectorAll("script")].map((s) => s.getAttribute("src")), legalScripts(page));
  });
}

Deno.test("no page the app packages links out of the shell: no index.html, no other page of the site", async () => {
  const pages = await packagedPages();
  assert.deepEqual(Object.keys(pages).sort(), [...bundle.SITE_FILES].sort());
  for (const [page, html] of Object.entries(pages)) {
    const { document } = parseHTML(html);
    for (const a of document.querySelectorAll("a[href]")) {
      assert.ok(INSIDE.test(a.getAttribute("href")), `${page}: ${a.getAttribute("href")}`);
    }
  }
});

Deno.test("the scripts app.html runs never send to index.html", async () => {
  const sources = [...scriptSrcs(appPage).filter((src) => src.startsWith("js/")), "js/app-map.js"];
  for (const dir of await Array.fromAsync(Deno.readDir("js"))) {
    if (/^app-.*\.js$/.test(dir.name)) sources.push(`js/${dir.name}`);
  }
  for (const src of new Set(sources)) assert.ok(!/index\.html/.test(await read(src)), src);
});

Deno.test("the app's index.html only sends to app.html: no script, no landing, no chat", () => {
  const html = bundle.appIndexHtml();
  const { document } = parseHTML(html);
  assert.equal(document.querySelectorAll("script").length, 0);
  assert.equal(document.querySelector('meta[http-equiv="refresh"]').getAttribute("content"), "0; url=app.html");
  assert.equal(document.querySelector("a").getAttribute("href"), "app.html");
  assert.equal(document.documentElement.getAttribute("lang"), "es");
  assert.ok(!/chat|hero|Comer afuera/i.test(html));
});

Deno.test("the chat is not packaged: js/chat.js is left out and nothing in the app names it", async () => {
  assert.deepEqual(bundle.APP_EXCLUDED_FILES, ["js/chat.js"]);
  const sync = await read("apps/mobile/scripts/sync-web.mjs");
  assert.ok(/APP_EXCLUDED_FILES/.test(sync), "sync-web.mjs removes the excluded files from www/");
  for (const [page, html] of Object.entries(await packagedPages())) {
    assert.ok(!/chat\.js|chat-panel|chat-launcher/.test(html), page);
  }
  assert.ok(!/chat/i.test(nativeSource), "native.js has nothing to close in a chat the app does not have");
});

Deno.test("the app opens app.html, never index.html, even on a cold start", async () => {
  const config = JSON.parse(await read("apps/mobile/capacitor.config.json"));
  assert.equal(config.server.appStartPath, "/app.html");
});

Deno.test("in the app the Sugerir privacy link opens the published policy outside; the Más links stay inside", () => {
  assert.equal(bundle.PUBLIC_PRIVACY_URL, "https://celiacmap.org/privacidad.html");
  const packaged = parseHTML(bundle.appPageHtml(appPage)).document;
  assert.equal(packaged.querySelector("#sg-privacy a").getAttribute("href"), "https://celiacmap.org/privacidad.html");
  const more = [...packaged.querySelectorAll("#app-panel-more .app-links a[href$='.html']")].map((a) => a.getAttribute("href"));
  assert.deepEqual(more, ["privacidad.html", "terminos.html"]);
  const published = parseHTML(appPage).document;
  assert.equal(published.querySelector("#sg-privacy a").getAttribute("href"), "privacidad.html", "the web page is unchanged");
  assert.throws(() => bundle.appPageHtml(appPage.replace('id="sg-privacy"', 'id="x"')), /sg-privacy/);
});

Deno.test("no draft of the form is kept: the app stores nothing of what is typed (policy 1.2.1 §3.7)", async () => {
  const sources = { "native.js": nativeSource };
  for (const src of scriptSrcs(appPage).filter((s) => s.startsWith("js/"))) sources[src] = await read(src);
  for (const [name, source] of Object.entries(sources)) {
    assert.ok(!/sessionStorage|draft|borrador/i.test(source), `${name} keeps a draft`);
  }
  const suggest = await read("js/suggest.js");
  assert.deepEqual(suggest.match(/localStorage\.\w+\(\w+/g), [
    "localStorage.getItem(COOLDOWN_KEY", "localStorage.setItem(COOLDOWN_KEY",
  ], "the form stores only the time of the last send");
});

// native.js on a packaged legal page.
async function loadNativeOnLegal(page) {
  const { document } = parseHTML(bundle.appLegalHtml(await read(page), page));
  const calls = { minimize: 0, replaced: [] };
  let back = null;
  const app = {
    addListener: (name, fn) => { if (name === "backButton") back = fn; },
    minimizeApp: () => { calls.minimize += 1; },
  };
  const location = { search: "", hash: "", replace: (url) => calls.replaced.push(url) };
  const window = { Capacitor: { Plugins: { App: app } }, location, history: { replaceState: () => {} } };
  vm.runInNewContext(nativeSource, { window, document, location });
  return { document, calls, back: () => back() };
}

for (const page of LEGAL) {
  Deno.test(`Back on ${page} inside the app returns to Más and never leaves the app`, async () => {
    const { document, calls, back } = await loadNativeOnLegal(page);
    assert.equal(document.querySelector(".legal-back").getAttribute("href"), "app.html#more");
    back();
    assert.deepEqual(calls.replaced, ["app.html#more"]);
    assert.equal(calls.minimize, 0);
  });
}

const appShellSource = await read("js/app-shell.js");
const coreSource = await read("js/map-core.js");
const appSheetSource = await read("js/app-sheet.js");

// native.js on the packaged app.html, opened with the given hash.
function loadNativeOnApp(hash) {
  const { window: page, document } = parseHTML(bundle.appPageHtml(appPage));
  page.HTMLElement.prototype.focus = function () { document.focused = this; };
  Object.defineProperty(document, "activeElement", { get: () => document.focused || document.body });
  const calls = { minimize: 0, cleared: [] };
  let back = null;
  const app = {
    addListener: (name, fn) => { if (name === "backButton") back = fn; },
    minimizeApp: () => { calls.minimize += 1; },
  };
  const shell = { document, CustomEvent: page.CustomEvent, setTimeout: () => 0, clearTimeout: () => {} };
  shell.window = shell;
  vm.runInNewContext(coreSource, shell);
  vm.runInNewContext(appShellSource, shell);
  vm.runInNewContext(appSheetSource, shell);
  const location = { search: "", hash, pathname: "/app.html", replace: () => assert.fail("app.html never redirects") };
  const history = { replaceState: (_state, _title, url) => calls.cleared.push(url) };
  const window = { Capacitor: { Plugins: { App: app } }, location, history };
  vm.runInNewContext(nativeSource, { window, document, location, history, CustomEvent: page.CustomEvent });
  const selected = () => document.querySelector(".app-tablist [aria-selected='true']").getAttribute("data-tab");
  const event = (type) => new page.Event(type);
  return { document, calls, selected, event, back: () => back() };
}

Deno.test("app.html#more opens on Más; Back then goes to Map and only then leaves the app", () => {
  const { calls, selected, back } = loadNativeOnApp("#more");
  assert.equal(selected(), "more");
  assert.deepEqual(calls.cleared, ["/app.html"], "the hash is cleared so a reload starts on Map");
  back();
  assert.equal(selected(), "map");
  assert.equal(calls.minimize, 0);
  back();
  assert.equal(calls.minimize, 1);
});

Deno.test("app.html with no hash or an unknown one opens on Map", () => {
  for (const hash of ["", "#chat", "#app-tab-more", "#map", "#suggest", "#more?x"]) {
    const { selected, calls } = loadNativeOnApp(hash);
    assert.equal(selected(), "map", hash);
    assert.equal(calls.minimize, 0);
  }
});

// Galaxy A03: back from Privacidad / Términos, the «Más» heading had Chrome's focus ring (a focus made right after the page
// loads counts as a keyboard one). The heading keeps the focus, for TalkBack, without the ring until a key is pressed.
Deno.test("back on Más the heading has the focus but no ring; a key press or leaving it brings the ring back", () => {
  for (const end of ["keydown", "blur"]) {
    const { document, event } = loadNativeOnApp("#more");
    const heading = document.querySelector("#app-panel-more [data-app-focus]");
    assert.equal(document.activeElement, heading, "TalkBack starts on the «Más» heading");
    assert.equal(heading.hasAttribute("data-quiet-focus"), true);
    if (end === "keydown") document.dispatchEvent(event("keydown"));
    else heading.dispatchEvent(event("blur"));
    assert.equal(heading.hasAttribute("data-quiet-focus"), false, end);
  }
});

Deno.test("only the opening from the hash is quiet: no other heading is marked", () => {
  for (const hash of ["", "#chat"]) {
    const { document } = loadNativeOnApp(hash);
    assert.equal(document.querySelector("[data-quiet-focus]"), null, hash);
  }
  const { document } = loadNativeOnApp("#more");
  document.getElementById("app-tab-suggest").click();
  assert.equal(document.querySelector("#app-panel-suggest [data-quiet-focus]"), null, "a tapped tab keeps the usual focus");
});

Deno.test("the ring is hidden only on the quiet heading, and only for :focus-visible", async () => {
  const css = await read("css/app.css");
  const rule = css.match(/\[data-quiet-focus\]:focus-visible \{([^}]*)\}/);
  assert.ok(rule, "app.css hides the ring for [data-quiet-focus]:focus-visible");
  assert.match(rule[1], /outline: none;/);
  const site = await read("css/styles.css");
  assert.match(site, /:focus-visible \{/, "the site's ring for keyboard navigation is still there");
  assert.ok(!/data-quiet-focus/.test(site), "the website's stylesheet is unchanged");
});
