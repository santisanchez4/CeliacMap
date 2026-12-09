// Builds apps/mobile/www from the site at the repo root: the same files GitHub Pages publishes, minus the PWA
// shell, the analytics beacon, the landing and the chat. index.html only sends to app.html (the page the app opens);
// app.html and the legal pages get native.js and links that stay inside the app. www/ is generated and never committed.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APP_EXCLUDED_FILES, APP_PAGE, NATIVE_SCRIPT, SITE_DIRS, SITE_FILES, appIndexHtml, appLegalHtml, appPageHtml,
} from "./web-bundle.mjs";

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(mobile, "..", "..");
const www = join(mobile, "www");
const site = (file) => readFileSync(join(root, file), "utf8");

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });

for (const dir of SITE_DIRS) cpSync(join(root, dir), join(www, dir), { recursive: true });
for (const file of APP_EXCLUDED_FILES) rmSync(join(www, file));
for (const file of SITE_FILES) {
  let html;
  if (file === "index.html") html = appIndexHtml();
  else if (file === APP_PAGE) html = appPageHtml(site(file));
  else html = appLegalHtml(site(file), file);
  writeFileSync(join(www, file), html);
}
cpSync(join(mobile, "native", NATIVE_SCRIPT), join(www, NATIVE_SCRIPT));

console.log(`www ready: ${[...SITE_FILES, ...SITE_DIRS, NATIVE_SCRIPT].join(", ")} (without ${APP_EXCLUDED_FILES.join(", ")})`);
