// Builds docs/metodologia/metodologia-celiacmap.pdf from the .md and checks it.
//
//   deno run --node-modules-dir=none --allow-read --allow-write --allow-run --allow-env scripts/build_metodologia_pdf.ts
//
// 1. The .md goes to HTML with marked (GitHub-flavoured: tables, quotes) and the print styles below, with the site's
//    fonts from assets/vendor/fonts/ (DM Sans for text, Playfair Display for headings).
// 2. Chrome or Edge, headless, prints it to PDF (A4, no browser header or footer).
// 3. The PDF's text must hold every word of the .md, and never the personal mailbox or «Fray Bentos» as the
//    responsible person's domicile (2026-12-08). The build fails otherwise.
import { marked } from "npm:marked@15";
import { extractText, getDocumentProxy } from "npm:unpdf@1";
import { fromFileUrl, join, toFileUrl } from "jsr:@std/path@1";

const ROOT = fromFileUrl(new URL("..", import.meta.url));
const SOURCE = join(ROOT, "docs/metodologia/metodologia-celiacmap.md");
const OUTPUT = join(ROOT, "docs/metodologia/metodologia-celiacmap.pdf");
const FONTS = toFileUrl(join(ROOT, "assets/vendor/fonts/")).href;
const BROWSERS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

const CSS = `
@font-face { font-family: "DM Sans"; font-weight: 400; src: url("${FONTS}dm-sans-latin-400-normal.woff2") format("woff2"); }
@font-face { font-family: "DM Sans"; font-weight: 600; src: url("${FONTS}dm-sans-latin-600-normal.woff2") format("woff2"); }
@font-face { font-family: "Playfair Display"; font-weight: 600; src: url("${FONTS}playfair-display-latin-600-normal.woff2") format("woff2"); }
@page { size: A4; margin: 20mm 18mm 22mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 400 10.5pt/1.5 "DM Sans", sans-serif; color: #26352b; }
h1, h2, h3 { font-family: "Playfair Display", serif; font-weight: 600; color: #1a3a2a; line-height: 1.25; break-after: avoid; }
h1 { font-size: 22pt; margin: 0 0 6pt; }
h2 { font-size: 15pt; margin: 18pt 0 6pt; padding-top: 6pt; border-top: 1px solid #e7ded0; }
h3 { font-size: 12pt; margin: 12pt 0 4pt; }
p, li { orphans: 3; widows: 3; }
strong { font-weight: 600; }
a { color: #2d6a4f; text-decoration: none; }
hr { border: 0; border-top: 1px solid #e7ded0; margin: 12pt 0; }
blockquote { margin: 8pt 0; padding: 6pt 10pt; border-left: 3px solid #52b788; background: #f8f4ee; }
table { width: 100%; border-collapse: collapse; margin: 8pt 0; font-size: 9.5pt; break-inside: auto; }
tr { break-inside: avoid; }
th, td { border: 1px solid #e7ded0; padding: 4pt 6pt; text-align: left; vertical-align: top; }
th { background: #f8f4ee; font-weight: 600; }
code { font-family: Consolas, monospace; font-size: 9pt; }
`;

function words(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function plain(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

const markdown = await Deno.readTextFile(SOURCE);
const body = await marked.parse(markdown, { gfm: true });
const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>CeliacMap — Metodología</title>` +
  `<style>${CSS}</style></head><body>${body}</body></html>`;

const browser = BROWSERS.find((path) => {
  try { return Deno.statSync(path).isFile; } catch { return false; }
});
if (!browser) throw new Error("No Chrome or Edge found");

const tmp = await Deno.makeTempDir({ prefix: "metodologia-" });
try {
  const page = join(tmp, "metodologia.html");
  await Deno.writeTextFile(page, html);
  const run = await new Deno.Command(browser, {
    args: ["--headless=new", "--disable-gpu", "--allow-file-access-from-files", "--no-pdf-header-footer",
      "--virtual-time-budget=5000", `--print-to-pdf=${OUTPUT}`, toFileUrl(page).href],
    stdout: "null", stderr: "null",
  }).output();
  if (!run.success) throw new Error(`The browser failed (${run.code})`);
} finally {
  await Deno.remove(tmp, { recursive: true });
}

const pdf = await getDocumentProxy(new Uint8Array(await Deno.readFile(OUTPUT)));
const { totalPages, text } = await extractText(pdf, { mergePages: true });
const inPdf = new Set(words(text));
const missing = [...new Set(words(plain(body)))].filter((w) => !inPdf.has(w));
const banned = [/santiagosanchez@/i, /domicilio en fray bentos/i, /fray\s+bentos,\s+(departamento de\s+)?r[ií]o negro/i]
  .filter((re) => re.test(text.replace(/\s+/g, " ")));
if (missing.length || banned.length) {
  console.error(`Missing words: ${missing.slice(0, 40).join(", ")}${missing.length > 40 ? " …" : ""}`);
  if (banned.length) console.error(`Personal data found: ${banned.map(String).join(", ")}`);
  Deno.exit(1);
}
console.log(`${OUTPUT}: ${totalPages} pages, every word of the .md is in the PDF, no personal mailbox or city.`);
