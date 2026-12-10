// Prior notice (policy §11, terms §8) for privacy policy and terms 1.2.2 (ADR-014): one line on every page of the site
// and in the app's «Más», at least 7 days before 1.2.2 applies, linking to a short summary in privacidad.html.
// The line is removed in the branch that publishes 1.2.2.
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_policy_notice.test.js
import { parseHTML } from "npm:linkedom@0.18.12";
import assert from "node:assert/strict";

const read = (p) => Deno.readTextFile(p);
const squash = (s) => s.replace(/\s+/g, " ").trim();
const ES = "Aviso: desde el 17 de diciembre de 2026 rigen la política de privacidad y los términos 1.2.2. Se suman " +
  "reportar un problema desde la ficha de un lugar, eligiendo un motivo, y recomendar lugares también desde la app. " +
  "Los dos se envían con un identificador al azar, sin tu nombre ni tu email. Ver los cambios";

for (const page of ["index.html", "privacidad.html", "terminos.html", "app.html"]) {
  Deno.test(`${page} carries the 1.2.2 notice, with links to both texts and to the summary`, async () => {
    const { document } = parseHTML(await read(page));
    const line = document.getElementById("aviso-1-2-2");
    assert.ok(line, "notice line");
    assert.equal(squash(line.textContent), ES);
    assert.deepEqual([...line.querySelectorAll("a")].map((a) => a.getAttribute("href")),
      ["privacidad.html", "terminos.html", "privacidad.html#cambios-1-2-2"]);
  });
}

Deno.test("the English notice says the same, with the same date", async () => {
  const main = await read("js/main.js");
  const en = ["notice.lead", "notice.policy", "notice.and", "notice.terms", "notice.rest", "notice.more"]
    .map((k) => new RegExp(`"${k.replace(".", "\\.")}": "([^"]+)"`).exec(main)[1]).join(" ");
  assert.equal(en, "Notice: from 17 December 2026, the privacy policy and terms 1.2.2 apply. They add reporting a problem " +
    "from a place's card, by choosing a reason, and recommending places in the app too. Both are sent with a random " +
    "identifier, without your name or email. See the changes");
});

Deno.test("privacidad.html has the summary the notice links to, and still publishes 1.2.1", async () => {
  const { document } = parseHTML(await read("privacidad.html"));
  const heading = document.getElementById("cambios-1-2-2");
  assert.equal(squash(heading.textContent), "Cambios anunciados para la versión 1.2.2");
  assert.match(squash(document.querySelector(".legal-version").textContent), /^Versión 1\.2\.1 /);
  const summary = squash(heading.nextElementSibling.textContent + " " + heading.nextElementSibling.nextElementSibling.textContent);
  assert.match(summary, /Desde el 17 de diciembre de 2026 rige la versión 1\.2\.2/);
  assert.match(summary, /identificador al azar/);
});
