// Builds apps/mobile/www from the site at the repo root: the same files GitHub Pages publishes, minus the PWA
// shell and the analytics beacon, plus native.js in index.html and in app.html (the page the app opens). www/ is
// generated and never committed.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_PAGE, NATIVE_SCRIPT, SITE_DIRS, SITE_FILES, appIndexHtml, appPageHtml } from "./web-bundle.mjs";

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(mobile, "..", "..");
const www = join(mobile, "www");

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });

for (const dir of SITE_DIRS) cpSync(join(root, dir), join(www, dir), { recursive: true });
for (const file of SITE_FILES) {
  if (file === "index.html" || file === APP_PAGE) continue;
  cpSync(join(root, file), join(www, file));
}
writeFileSync(join(www, "index.html"), appIndexHtml(readFileSync(join(root, "index.html"), "utf8")));
writeFileSync(join(www, APP_PAGE), appPageHtml(readFileSync(join(root, APP_PAGE), "utf8")));
cpSync(join(mobile, "native", NATIVE_SCRIPT), join(www, NATIVE_SCRIPT));

console.log(`www ready: ${[...SITE_FILES, ...SITE_DIRS, NATIVE_SCRIPT].join(", ")}`);
