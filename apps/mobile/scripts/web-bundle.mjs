// What goes into the app's www/ folder and how index.html differs from the site's. Pure: no file system, no network.
// The lists mirror the "Stage static site" step of .github/workflows/deploy-pages.yml (tests/frontend_mobile.test.js).

// privacidad-1.2.1.html / terminos-1.2.1.html: the versions in force until 1.2.2 applies (2026-12-17), linked from it.
export const SITE_FILES = ["index.html", "app.html", "privacidad.html", "terminos.html", "privacidad-1.2.1.html", "terminos-1.2.1.html"];
// The page the app opens (capacitor.config.json server.appStartPath, ADR-013 D2); also published on the web, noindex.
export const APP_PAGE = "app.html";
export const SITE_DIRS = ["css", "js", "assets"];
// Published on the web, left out of the app: the files are already local, so there is no shell to cache or install.
export const WEB_ONLY_FILES = ["manifest.webmanifest", "service-worker.js"];
export const NATIVE_SCRIPT = "native.js";
// Copied with js/ but removed from www/: the app has no chat (Play listing, ADR-006 stays web only).
export const APP_EXCLUDED_FILES = ["js/chat.js"];

const ANALYTICS = [
  ["the Cloudflare beacon", /[ \t]*<!-- Cloudflare Web Analytics[^>]*-->\s*<script\b[^>]*cloudflareinsights\.com[^>]*><\/script>[ \t]*\r?\n/],
  ["the Cloudflare preconnect", /[ \t]*<link rel="preconnect" href="https:\/\/static\.cloudflareinsights\.com"[^>]*>[ \t]*\r?\n/],
];

function removeEach(html, removals) {
  let out = html;
  for (const [label, pattern] of removals) {
    const global = new RegExp(pattern.source, "g");
    const found = (out.match(global) || []).length;
    if (found !== 1) throw new Error(`index.html: expected ${label} exactly once, found ${found}`);
    out = out.replace(pattern, "");
  }
  if (/cloudflareinsights/i.test(out)) throw new Error("index.html: a Cloudflare analytics reference survived");
  return out;
}

// The site's page without the analytics beacon: scripts/stage_site.mjs, so a local staging copy is never counted.
export function withoutAnalytics(html) {
  return removeEach(html, ANALYTICS);
}

function withNativeScript(html, page) {
  if ((html.match(/<\/body>/g) || []).length !== 1) throw new Error(`${page}: expected one </body>`);
  return html.replace("</body>", `  <script src="${NATIVE_SCRIPT}"></script>\n</body>`);
}

// Replaces each [label, from, to, times = 1] exactly that many times, or stops the build.
function replaceEach(html, page, swaps) {
  let out = html;
  for (const [label, from, to, times = 1] of swaps) {
    const found = out.split(from).length - 1;
    if (found !== times) throw new Error(`${page}: expected ${label} ${times} time(s), found ${found}`);
    out = out.split(from).join(to);
  }
  return out;
}

// The app has no landing: its index.html (Capacitor wants one in www/) only sends to app.html, with no script.
export function appIndexHtml() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="0; url=${APP_PAGE}" />
  <title>CeliacMap</title>
</head>
<body>
  <p><a href="${APP_PAGE}">Abrir CeliacMap</a></p>
</body>
</html>
`;
}

// The published policy. In the app the Sugerir form links here: Capacitor hands an outside https link to the phone's
// browser, so the form is never unloaded and what was typed stays on screen without being stored.
export const PUBLIC_PRIVACY_URL = "https://celiacmap.org/privacidad.html";

// app.html carries no beacon and no manifest to remove; the build stops if one ever appears.
export function appPageHtml(html) {
  if (/cloudflareinsights|rel="manifest"/i.test(html)) throw new Error(`${APP_PAGE}: analytics or a web manifest found`);
  const out = replaceEach(html, APP_PAGE, [
    ["the sg-privacy link", '<p class="suggest-disclaimer" id="sg-privacy"><span data-i18n="privacy.notice.send">Al enviar aceptás la</span> <a href="privacidad.html"',
      `<p class="suggest-disclaimer" id="sg-privacy"><span data-i18n="privacy.notice.send">Al enviar aceptás la</span> <a href="${PUBLIC_PRIVACY_URL}"`],
  ]);
  return withNativeScript(out, APP_PAGE);
}

// privacidad.html / terminos.html inside the app: «← Volver» to Más instead of «Volver al sitio», the brand and «Inicio»
// to app.html, and native.js for Back. Any other link to the landing stops the build.
export function appLegalHtml(html, page) {
  const out = replaceEach(html, page, [
    ["the legal-back link", '<a class="legal-back" href="index.html">Volver al sitio</a>',
      `<a class="legal-back" href="${APP_PAGE}#more"><span aria-hidden="true">←</span> Volver</a>`],
    ["the brand links (header and footer)", '<a class="brand" href="index.html" aria-label="CeliacMap inicio">',
      `<a class="brand" href="${APP_PAGE}" aria-label="CeliacMap inicio">`, 2],
    ["the footer Inicio link", '<a href="index.html">Inicio</a>', `<a href="${APP_PAGE}">Inicio</a>`],
  ]);
  if (/href="index\.html"/.test(out)) throw new Error(`${page}: a link to index.html is left; the app has no landing`);
  return withNativeScript(out, page);
}
