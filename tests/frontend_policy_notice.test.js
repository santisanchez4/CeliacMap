// Privacy policy and terms 1.2.2 (ADR-014), in force from 2026-12-17 00:44 in Uruguay: seven days after the prior
// notice went live (2026-12-10 00:44, policy §11, terms §8). 1.2.2 is published before that date with «Rige desde»
// and a link to 1.2.1, kept as privacidad-1.2.1.html / terminos-1.2.1.html; the notice line stays on the site, the
// legal pages and the app's Más until the date, and js/terms-date.js hides it after, on the device's clock.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_policy_notice.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import vm from "node:vm";
import assert from "node:assert/strict";
import { SITE_FILES } from "../apps/mobile/scripts/web-bundle.mjs";

const read = (p) => Deno.readTextFile(p);
const squash = (s) => s.replace(/\s+/g, " ").trim();
const IN_FORCE_AT = Date.UTC(2026, 11, 17, 3, 44);
const TERMS_JS = await read("js/terms-date.js");

// Runs js/terms-date.js on a page with the clock at `now`.
function runAt(html, now) {
  const { window, document } = parseHTML(html);
  const context = { document, Date: class extends Date { static now() { return now; } } };
  context.window = context;
  vm.runInNewContext(TERMS_JS, context);
  return { document, terms: context.CeliacMapTerms };
}

const NOTICE_PAGES = ["index.html", "app.html", "privacidad.html", "terminos.html"];

Deno.test("1.2.2 applies from 2026-12-17 00:44 in Uruguay (03:44 UTC), on the device's clock", () => {
  const { terms } = runAt("<html><body></body></html>", IN_FORCE_AT);
  assert.equal(terms.IN_FORCE_AT, IN_FORCE_AT);
  assert.equal(terms.inForce(IN_FORCE_AT - 1000), false);
  assert.equal(terms.inForce(IN_FORCE_AT - 1), false);
  assert.equal(terms.inForce(IN_FORCE_AT), true);
  assert.equal(terms.inForce(IN_FORCE_AT + 864e5), true);
  assert.equal(runAt("<html><body></body></html>", IN_FORCE_AT - 1).terms.inForce(), false, "reads Date.now()");
  assert.equal(runAt("<html><body></body></html>", IN_FORCE_AT).terms.inForce(), true);
});

Deno.test("terms-date.js only reads the clock: no request, no storage", () => {
  assert.doesNotMatch(TERMS_JS, /fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|cookie|navigator/);
});

for (const page of NOTICE_PAGES) {
  Deno.test(`${page}: the notice line shows before 00:44 on the 17th and hides itself from then on`, async () => {
    const html = await read(page);
    assert.ok(html.includes('<script src="js/terms-date.js"></script>'), "loads terms-date.js");
    const before = runAt(html, IN_FORCE_AT - 1000).document.getElementById("aviso-1-2-2");
    assert.ok(before, "the notice line is there");
    assert.equal(before.hasAttribute("data-until-terms"), true);
    assert.equal(before.hidden, false);
    assert.match(squash(before.textContent), /^Aviso: desde el 17 de diciembre de 2026 rigen la política de privacidad y los términos 1\.2\.2\./);
    assert.equal(before.querySelector('a[href="privacidad.html#cambios-1-2-2"]').textContent, "Ver los cambios");
    assert.equal(runAt(html, IN_FORCE_AT).document.getElementById("aviso-1-2-2").hidden, true);
  });
}

Deno.test("the notice line has its English strings and its styles", async () => {
  const main = await read("js/main.js");
  for (const key of ["notice.lead", "notice.policy", "notice.and", "notice.terms", "notice.rest", "notice.more"]) {
    assert.ok(main.includes(`"${key}":`), key);
  }
  assert.match(await read("css/styles.css"), /\.footer-notice \{/);
  assert.match(await read("css/app.css"), /\.app-notice \{/);
});

for (const [page, archive, title] of [
  ["privacidad.html", "privacidad-1.2.1.html", "Política de privacidad"],
  ["terminos.html", "terminos-1.2.1.html", "Términos de uso"],
]) {
  Deno.test(`${page} publishes 1.2.2 «Rige desde el 17 de diciembre de 2026» and links to 1.2.1 until then`, async () => {
    const { document } = parseHTML(await read(page));
    assert.equal(squash(document.querySelector(".legal-version").textContent),
      "Versión 1.2.2 · Rige desde el 17 de diciembre de 2026");
    const until = document.querySelector(".legal-previous");
    assert.equal(squash(until.textContent), "Hasta el 16 de diciembre rige la versión 1.2.1.");
    assert.equal(until.querySelector("a").getAttribute("href"), archive);
  });

  Deno.test(`${archive} is the published 1.2.1, kept out of search engines`, async () => {
    const html = await read(archive);
    const { document } = parseHTML(html);
    assert.equal(document.querySelector('meta[name="robots"]').getAttribute("content"), "noindex");
    assert.ok(squash(document.querySelector("h1").textContent).startsWith(title));
    assert.match(squash(document.querySelector(".legal-version").textContent), /^Versión 1\.2\.1 · Última actualización: /);
  });

  Deno.test(`${archive} is deployed to Pages and packaged in the app`, async () => {
    const workflow = await read(".github/workflows/deploy-pages.yml");
    const staged = workflow.match(/^\s*cp ([^\n]+?) _site\/\s*$/m)[1].trim().split(/\s+/);
    assert.ok(staged.includes(archive));
    assert.ok(SITE_FILES.includes(archive));
  });
}

Deno.test("the 1.2.2 policy keeps the summary of its changes at #cambios-1-2-2, and names «Lo recomiendo», not votes", async () => {
  const { document } = parseHTML(await read("privacidad.html"));
  assert.equal(squash(document.getElementById("cambios-1-2-2").textContent), "Qué cambió en la versión 1.2.2");
  const text = squash(document.querySelector("main article.legal").textContent);
  // Only the summary names the old button, in quotes: «El botón “Votar” de la web pasa a llamarse “Lo recomiendo”».
  assert.doesNotMatch(text.replace("“Votar”", ""), /Cambios anunciados|Vas a poder|\bvot(o|os|ar|aste|ás)\b/i);
  const terms = parseHTML(await read("terminos.html")).document;
  assert.doesNotMatch(squash(terms.querySelector("main article.legal").textContent), /\bvot(o|os|ar|arlos)\b/i);
});
