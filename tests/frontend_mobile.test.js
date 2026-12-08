// Android app (apps/mobile): what the APK packages, what it leaves out, the permissions it may ask for,
// and the Back button. No network, no browser, no Android toolchain.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_mobile.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";
import {
  APP_PAGE, NATIVE_SCRIPT, SITE_DIRS, SITE_FILES, WEB_ONLY_FILES, appIndexHtml, appPageHtml,
} from "../apps/mobile/scripts/web-bundle.mjs";

const MOBILE = "apps/mobile";
const html = await Deno.readTextFile("index.html");
const appHtml = appIndexHtml(html);
const manifestXml = await Deno.readTextFile(`${MOBILE}/android/app/src/main/AndroidManifest.xml`);
const config = JSON.parse(await Deno.readTextFile(`${MOBILE}/capacitor.config.json`));
const pkg = JSON.parse(await Deno.readTextFile(`${MOBILE}/package.json`));
const nativeSource = await Deno.readTextFile(`${MOBILE}/native/${NATIVE_SCRIPT}`);

const scriptSrcs = (source) =>
  [...parseHTML(source).document.querySelectorAll("script[src]")].map((s) => s.getAttribute("src"));

Deno.test("the app packages the same files GitHub Pages publishes, minus the PWA shell", async () => {
  const workflow = await Deno.readTextFile(".github/workflows/deploy-pages.yml");
  const files = workflow.match(/^\s*cp ([^\n]+?) _site\/\s*$/m)[1].trim().split(/\s+/);
  const dirs = workflow.match(/^\s*cp -r ([^\n]+?) _site\/\s*$/m)[1].trim().split(/\s+/);
  assert.deepEqual([...SITE_FILES, ...WEB_ONLY_FILES].sort(), files.sort());
  assert.deepEqual([...SITE_DIRS].sort(), dirs.sort());
  assert.deepEqual(WEB_ONLY_FILES.sort(), ["manifest.webmanifest", "service-worker.js"]);
});

Deno.test("the app's index.html has no analytics beacon and no web manifest, and is otherwise the site's page", () => {
  assert.ok(!/cloudflareinsights|cf-beacon/i.test(appHtml));
  assert.ok(!/rel="manifest"/.test(appHtml));
  const site = scriptSrcs(html).filter((src) => !src.includes("cloudflareinsights"));
  assert.deepEqual(scriptSrcs(appHtml), [...site, NATIVE_SCRIPT]);
  const kept = new Set(appHtml.split(/\r?\n/));
  const removed = html.split(/\r?\n/).filter((line) => line.trim() && !kept.has(line));
  assert.equal(removed.length, 5, "the beacon (comment + 2 lines), its preconnect and the manifest link");
  assert.ok(removed.every((line) => /cloudflare|data-cf-beacon|rel="manifest"/i.test(line)), removed.join("\n"));
});

Deno.test("the build stops if the beacon or the manifest link are no longer where it expects them", () => {
  assert.throws(() => appIndexHtml(appHtml), /expected the Cloudflare beacon exactly once, found 0/);
  assert.throws(() => appIndexHtml(html.replace('rel="manifest"', 'rel="x-manifest"')), /web manifest link/);
});

Deno.test("the app ships js/config.js as the site does: the partner program stays off in the APK", async () => {
  const browser = {};
  vm.runInNewContext(await Deno.readTextFile("js/config.js"), { window: browser });
  assert.equal(browser.CELIACMAP_CONFIG.PARTNER_PROGRAM, false);
  assert.ok(SITE_DIRS.includes("js"), "js/ is copied verbatim");
  const sync = await Deno.readTextFile(`${MOBILE}/scripts/sync-web.mjs`);
  assert.ok(!/config\.js|PARTNER_PROGRAM|staging/i.test(sync), "sync-web.mjs never rewrites the config");
});

Deno.test("Capacitor serves the local copy: fixed app id, no remote URL, no bridge logging", () => {
  assert.equal(config.appId, "org.celiacmap.app");
  assert.equal(config.webDir, "www");
  assert.deepEqual(config.server, { appStartPath: "/" + APP_PAGE },
    "only the start page: no server.url / allowNavigation, the WebView only loads the packaged files");
  assert.equal(config.loggingBehavior, "none");
  assert.equal(config.android.allowMixedContent, false);
});

Deno.test("Android permissions are exactly internet + foreground location; no backup, no services", () => {
  const permissions = [...manifestXml.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(permissions, [
    "android.permission.ACCESS_COARSE_LOCATION",
    "android.permission.ACCESS_FINE_LOCATION",
    "android.permission.INTERNET",
  ]);
  assert.ok(!/BACKGROUND_LOCATION|FOREGROUND_SERVICE|<service\b|<receiver\b/.test(manifestXml));
  assert.ok(manifestXml.includes('android:allowBackup="false"'));
  assert.equal((manifestXml.match(/<activity\b/g) || []).length, 1);
});

Deno.test("no backup and no transfer to a new phone: the places copy and the preferences stay on this phone (A9, policy §3.7)", async () => {
  assert.ok(manifestXml.includes('android:dataExtractionRules="@xml/data_extraction_rules"'));
  const rules = await Deno.readTextFile("apps/mobile/android/app/src/main/res/xml/data_extraction_rules.xml");
  assert.ok(!/<include\b/.test(rules), "nothing is included");
  for (const section of ["cloud-backup", "device-transfer"]) {
    const body = rules.match(new RegExp("<" + section + ">([\\s\\S]*?)</" + section + ">"))[1];
    const excluded = [...body.matchAll(/<exclude domain="(\w+)" path="\." \/>/g)].map((m) => m[1]).sort();
    assert.deepEqual(excluded, ["database", "external", "file", "root", "sharedpref"], section + " excludes every domain");
  }
});

Deno.test("dependencies are pinned and limited to Capacitor core, Android and the App plugin", () => {
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ["@capacitor/android", "@capacitor/app", "@capacitor/core"]);
  assert.deepEqual(Object.keys(pkg.devDependencies), ["@capacitor/cli"]);
  for (const version of [...Object.values(pkg.dependencies), ...Object.values(pkg.devDependencies)]) {
    assert.ok(/^\d+\.\d+\.\d+$/.test(version), `${version} is not an exact version`);
  }
  assert.equal(pkg.private, true);
});

Deno.test("the signing key stays outside the repo", async () => {
  const gradle = await Deno.readTextFile(`${MOBILE}/android/app/build.gradle`);
  assert.ok(gradle.includes('applicationId "org.celiacmap.app"'));
  assert.ok(gradle.includes("CELIACMAP_KEYSTORE_PROPERTIES"));
  assert.ok(gradle.includes("CELIACMAP_UPLOAD_PROPERTIES"));
  assert.match(gradle, /if \(uploadBuild && !keystorePropsFile\.exists\(\)\) \{\s+throw new GradleException/,
    "the Play bundle stops without the upload key instead of falling back to the demo key");
  assert.equal(pkg.scripts["build:bundle"], "npm run sync && node scripts/gradle.mjs bundleRelease -PceliacmapUpload");
  assert.ok(!/storePassword\s+['"]|keyPassword\s+['"]/.test(gradle), "no password literal in build.gradle");
  const ignore = await Deno.readTextFile(".gitignore");
  for (const rule of ["apps/mobile/www/", "*.jks", "*.keystore", "keystore.properties", "upload.properties"]) {
    assert.ok(ignore.split(/\r?\n/).includes(rule), `.gitignore lacks ${rule}`);
  }
});

Deno.test("inside the app pwa.js keeps the offline notice and registers no service worker", async () => {
  const { document } = parseHTML(html);
  const listeners = {};
  let registered = 0;
  const navigator = { onLine: false, serviceWorker: { register: async () => { registered += 1; } } };
  const window = { Capacitor: {}, addEventListener: (type, fn) => { listeners[type] = fn; } };
  vm.runInNewContext(await Deno.readTextFile("js/pwa.js"), { window, document, navigator });
  assert.equal(document.getElementById("offline-notice").hidden, false);
  assert.equal(listeners.load, undefined);
  assert.equal(registered, 0);
});

function loadNative({ withApp = true } = {}) {
  const { document } = parseHTML(html);
  const calls = { minimize: 0, clicks: [] };
  let back = null;
  const app = {
    addListener: (name, fn) => { if (name === "backButton") back = fn; },
    minimizeApp: () => { calls.minimize += 1; },
  };
  for (const id of ["chat-panel-close", "place-panel-close", "map-expand"]) {
    document.getElementById(id).click = () => {
      calls.clicks.push(id);
      if (id === "chat-panel-close") document.getElementById("chat-panel").hidden = true;
      if (id === "place-panel-close") document.getElementById("place-panel").classList.remove("is-open");
      if (id === "map-expand") document.getElementById("map-expand").setAttribute("aria-expanded", "false");
    };
  }
  const window = withApp ? { Capacitor: { Plugins: { App: app } } } : {};
  vm.runInNewContext(nativeSource, { window, document });
  return { document, calls, back: () => back() , registered: () => back !== null };
}

Deno.test("Back closes the chat, then the place panel, then the expanded map, and only then leaves the app", () => {
  const { document, calls, back } = loadNative();
  document.getElementById("chat-panel").hidden = false;
  document.getElementById("place-panel").classList.add("is-open");
  document.getElementById("map-expand").setAttribute("aria-expanded", "true");

  back(); back(); back();
  assert.deepEqual(calls.clicks, ["chat-panel-close", "place-panel-close", "map-expand"]);
  assert.equal(calls.minimize, 0);
  back();
  assert.equal(calls.minimize, 1);
  assert.equal(calls.clicks.length, 3);
});

Deno.test("native.js does nothing on the website and never touches location, storage or the network", () => {
  assert.equal(loadNative({ withApp: false }).registered(), false);
  assert.ok(!/geolocation|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|sendBeacon/.test(nativeSource));
  assert.ok(!scriptSrcs(html).includes(NATIVE_SCRIPT), "the website does not load native.js");
});

const appPage = await Deno.readTextFile(APP_PAGE);

Deno.test("the app opens app.html: same scripts as the web page plus native.js, no beacon and no manifest", () => {
  const packaged = appPageHtml(appPage);
  assert.deepEqual(scriptSrcs(packaged), [...scriptSrcs(appPage), NATIVE_SCRIPT]);
  assert.ok(!scriptSrcs(appPage).includes(NATIVE_SCRIPT), "the published app.html does not load native.js");
  assert.ok(SITE_FILES.includes(APP_PAGE));
  assert.throws(() => appPageHtml(appPage.replace("</head>", '<link rel="manifest" href="manifest.webmanifest" />\n</head>')),
    /analytics or a web manifest/);
});

function loadNativeOnApp() {
  const { window: page, document } = parseHTML(appPage);
  page.HTMLElement.prototype.focus = function () { document.focused = this; };
  page.HTMLElement.prototype.blur = function () { if (document.focused === this) document.focused = null; };
  Object.defineProperty(document, "activeElement", { get: () => document.focused || document.body });
  const calls = { minimize: 0, listened: [] };
  let back = null;
  const app = {
    addListener: (name, fn) => { if (name === "backButton") back = fn; calls.listened.push(name); },
    minimizeApp: () => { calls.minimize += 1; },
  };
  const timers = { setTimeout: () => 0, clearTimeout: () => {} };
  const shell = { document, CustomEvent: page.CustomEvent, ...timers };
  shell.window = shell;
  vm.runInNewContext(coreSource, shell);
  vm.runInNewContext(appShellSource, shell);
  vm.runInNewContext(appSheetSource, shell);
  vm.runInNewContext(nativeSource, { window: { Capacitor: { Plugins: { App: app } } }, document, CustomEvent: page.CustomEvent });
  const openPlace = () => document.dispatchEvent(new page.CustomEvent("celiacmap:app-open-place",
    { detail: { id: "p1", name: "Lugar", safety_level: "gluten_free_100", city: "Montevideo" } }));
  return { document, calls, back: () => back(), openPlace };
}

Deno.test("native.js listens only to Back: Capacitor «pause» also fires under Android's permission dialog (A6, A03)", () => {
  const { calls } = loadNativeOnApp();
  assert.deepEqual(calls.listened, ["backButton"]);
});

const appShellSource = await Deno.readTextFile("js/app-shell.js");
const coreSource = await Deno.readTextFile("js/map-core.js");
const appSheetSource = await Deno.readTextFile("js/app-sheet.js");

Deno.test("Back in app.html closes the place card, the filters, then the keyboard, returns to Map, then leaves", () => {
  const { document, calls, back, openPlace } = loadNativeOnApp();
  document.getElementById("app-tab-suggest").click();
  document.getElementById("app-tab-map").click();
  openPlace();
  assert.equal(document.getElementById("app-place").hidden, false);
  back();
  assert.equal(document.getElementById("app-place").hidden, true, "the place card closes first");
  assert.equal(calls.minimize, 0);

  document.getElementById("app-fab-filters").click();
  assert.equal(document.getElementById("app-filters").hidden, false);

  back();
  assert.equal(document.getElementById("app-filters").hidden, true, "the filters close first");
  assert.equal(calls.minimize, 0);

  document.getElementById("app-tab-more").click();
  const input = document.createElement("input");
  document.getElementById("app-panel-more").appendChild(input);
  input.focus();
  assert.ok(document.activeElement === input);
  back();
  assert.ok(document.activeElement !== input, "then the keyboard");
  assert.equal(document.getElementById("app-tab-more").getAttribute("aria-selected"), "true");

  back();
  assert.equal(document.getElementById("app-tab-map").getAttribute("aria-selected"), "true", "then back to Map");
  assert.equal(document.getElementById("app-panel-more").hidden, true);
  assert.equal(calls.minimize, 0);

  back();
  assert.equal(calls.minimize, 1, "on Map with nothing open, Back leaves the app");
});
