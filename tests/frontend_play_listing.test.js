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

// A11: the listing graphics in docs/legal/play/ meet Play's preview-asset rules (Play Console help, answer 9866151).
async function png(path) {
  const bytes = await Deno.readFile(path);
  assert.deepEqual([...bytes.slice(1, 4)], [80, 78, 71], `${path} is a PNG`);
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  return { width: view.getUint32(16), height: view.getUint32(20), colorType: bytes[25], size: bytes.length };
}

Deno.test("Play graphics: a 512 px icon, a 1024 x 500 feature graphic without alpha and 2 to 8 phone screenshots", async () => {
  const icon = await png("docs/legal/play/icono-512.png");
  assert.deepEqual([icon.width, icon.height], [512, 512]);
  assert.equal(icon.colorType, 6, "32-bit PNG");
  assert.ok(icon.size <= 1024 * 1024);

  const feature = await png("docs/legal/play/grafico-funciones-1024x500.png");
  assert.deepEqual([feature.width, feature.height], [1024, 500]);
  assert.equal(feature.colorType, 2, "24-bit PNG, no alpha");
  const source = await Deno.readTextFile("docs/legal/play/grafico-funciones.html");
  const shown = source.slice(source.indexOf("<body>")).replace(/<[^>]*>/g, " ");
  assert.match(shown, /CeliacMap/);
  for (const [word, re] of [...BANNED, ["gratis / free / #1 / mejor", /gratis|free|#1|mejor/i]]) {
    assert.ok(!re.test(shown), `the feature graphic says ${word}`);
  }

  const shots = [...Deno.readDirSync("docs/legal/play/capturas")].map((e) => e.name).filter((n) => n.endsWith(".png"));
  assert.ok(shots.length >= 2 && shots.length <= 8, `${shots.length} screenshots`);
  for (const name of shots) {
    const shot = await png(`docs/legal/play/capturas/${name}`);
    const [short, long] = [Math.min(shot.width, shot.height), Math.max(shot.width, shot.height)];
    assert.ok(short >= 320 && long <= 3840, name);
    assert.ok(long <= short * 2.3, `${name}: the long side is more than 2.3 times the short one`);
    assert.ok(shot.size <= 8 * 1024 * 1024, name);
  }
});
