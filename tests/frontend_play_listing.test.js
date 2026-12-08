// Google Play listing (A9): the short and long descriptions in docs/legal/ficha-google-play.md fit Play's limits and use
// none of the words the public site never uses (see frontend_public_copy.test.js).
// deno test --allow-read --no-lock --node-modules-dir=none tests/frontend_play_listing.test.js
import assert from "node:assert/strict";

const BANNED = [
  ["sin TACC", /sin\s+t\.?\s?a\.?\s?c\.?\s?c/i],
  ["seguro/a", /(?<![\wáéíóúñ-])segur[oa]s?(?![\wáéíóúñ-])/i],
  ["verificado/a", /(?<![\wáéíóúñ-])verificad[oa]s?(?![\wáéíóúñ-])/i],
  ["validado/a", /(?<![\wáéíóúñ-])validad[oa]s?(?![\wáéíóúñ-])/i],
];

const doc = await Deno.readTextFile("docs/legal/ficha-google-play.md");

function block(title) {
  const match = doc.replace(/\r\n/g, "\n").match(new RegExp("## " + title + "\\n\\n```text\\n([\\s\\S]*?)\\n```"));
  assert.ok(match, title);
  return match[1];
}

Deno.test("the short and long descriptions fit Play's limits", () => {
  const short = block("Descripción corta");
  assert.ok(!short.includes("\n"));
  assert.ok([...short].length <= 80, `${[...short].length} characters`);
  assert.ok([...block("Descripción larga")].length <= 4000);
});

Deno.test("no «seguro», «verificado», «validado» or «sin TACC», and the scope of each label is said", () => {
  for (const title of ["Descripción corta", "Descripción larga"]) {
    const text = block(title);
    assert.deepEqual(BANNED.filter(([, re]) => re.test(text)).map(([w]) => w), [], title);
  }
  const long = block("Descripción larga");
  assert.match(long, /«Espacio 100% sin gluten», según lo que declara el propio local/);
  assert.match(long, /no son una garantía médica/);
  assert.match(long, /tu ubicación no se envía a CeliacMap ni se guarda/);
  assert.match(long, /© OpenStreetMap/);
});

Deno.test("the policy URL for Play is the published page", () => {
  assert.match(doc, /^https:\/\/celiacmap\.org\/privacidad\.html$/m);
});
