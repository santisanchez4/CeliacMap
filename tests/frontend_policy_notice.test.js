// Privacy policy and terms 1.2.2 (ADR-014), in force from the merge of 1.0.2 (2026-12-10). The notice line published on
// 2026-12-10 (policy §11) is gone, so the 1.0.2 app does not ship a stale notice; the policy keeps the summary of what
// changed. No date control: «Reportar» and «Lo recomiendo» show from the release, and 1.2.1 lives only in git history.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_policy_notice.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import assert from "node:assert/strict";

const read = (p) => Deno.readTextFile(p);
const squash = (s) => s.replace(/\s+/g, " ").trim();

Deno.test("no page carries the prior notice line any more, nor its strings or styles", async () => {
  for (const f of ["index.html", "privacidad.html", "terminos.html", "app.html", "js/main.js", "css/styles.css", "css/app.css"]) {
    assert.doesNotMatch(await read(f), /aviso-1-2-2|"notice\.|footer-notice|app-notice/, f);
  }
});

Deno.test("no date control and no archived 1.2.1 pages: the new card actions show from the release", async () => {
  for (const f of ["index.html", "app.html", "privacidad.html", "terminos.html", "service-worker.js",
    "apps/mobile/scripts/web-bundle.mjs", ".github/workflows/deploy-pages.yml", "js/place-actions.js"]) {
    assert.doesNotMatch(await read(f), /terms-date|CeliacMapTerms|-1\.2\.1\.html/, f);
  }
  for (const f of ["js/terms-date.js", "privacidad-1.2.1.html", "terminos-1.2.1.html"]) {
    await assert.rejects(Deno.stat(f), Deno.errors.NotFound, f);
  }
});

Deno.test("the summary of 1.2.2 starts on the day it applies, not on a later date", async () => {
  const { document } = parseHTML(await read("privacidad.html"));
  const summary = squash(document.getElementById("cambios-1-2-2").nextElementSibling.textContent);
  assert.equal(summary, "Desde el 11 de diciembre de 2026:");
  for (const f of ["privacidad.html", "terminos.html", "docs/legal/politica-de-privacidad.md", "docs/legal/terminos-de-uso.md"]) {
    assert.doesNotMatch(await read(f), /17 de diciembre|Rige desde|Hasta el 16/, f);
  }
});

Deno.test("privacidad.html publishes 1.2.2 and keeps the summary of its changes at #cambios-1-2-2", async () => {
  const { document } = parseHTML(await read("privacidad.html"));
  assert.equal(squash(document.querySelector(".legal-version").textContent),
    "Versión 1.2.2 · Última actualización: 11 de diciembre de 2026");
  const heading = document.getElementById("cambios-1-2-2");
  assert.equal(squash(heading.textContent), "Qué cambió en la versión 1.2.2");
  const text = squash(document.querySelector("main article.legal").textContent);
  // Only the summary names the old button, in quotes: «El botón “Votar” de la web pasa a llamarse “Lo recomiendo”».
  assert.doesNotMatch(text.replace("“Votar”", ""), /Cambios anunciados|Vas a poder|\bvot(o|os|ar|aste|ás)\b/i);
});

Deno.test("the terms publish 1.2.2 and name «Lo recomiendo», not votes", async () => {
  const { document } = parseHTML(await read("terminos.html"));
  assert.equal(squash(document.querySelector(".legal-version").textContent),
    "Versión 1.2.2 · Última actualización: 11 de diciembre de 2026");
  assert.doesNotMatch(squash(document.querySelector("main article.legal").textContent), /\bvot(o|os|ar|arlos)\b/i);
});
