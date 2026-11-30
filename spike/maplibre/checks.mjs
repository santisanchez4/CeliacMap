// Desktop-Chrome checks for Test A (docs/plans/SPIKE-maplibre-pmtiles.md §3), same Pixel 7 profile as the bench:
// F1/F2 side-by-side captures (MapLibre vs the current Leaflet + CARTO map, same framing), F7 «Cerca mío» with a
// simulated position and a real tap, F9 with WebGL disabled. Needs the spike server. Captures go to --out.
//   node spike/maplibre/checks.mjs --out db/checks/spike-maplibre
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const OUT = args.includes("--out") ? args[args.indexOf("--out") + 1] : "spike/maplibre/data/checks";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ORIGIN = "http://localhost:8765/spike/maplibre/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

async function launch(port, extra = []) {
  const profile = mkdtempSync(join(tmpdir(), "spike-checks-"));
  const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--window-size=520,1040", ...extra, "about:blank"], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    const v = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => null);
    if (v) return { proc, port, browserWs: v.webSocketDebuggerUrl };
  }
  throw new Error("Chrome did not start");
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const opened = new Promise((r) => { ws.onopen = r; });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
  return { opened, send, logs, close: () => ws.close() };
}

async function openPage(chrome, url) {
  const t = await fetch(`http://127.0.0.1:${chrome.port}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
  const s = connect(t.webSocketDebuggerUrl);
  await s.opened;
  await s.send("Runtime.enable");
  await s.send("Page.enable");
  await s.send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
  await s.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await s.send("Page.navigate", { url });
  for (let i = 0; i < 240 && !s.logs.some((l) => String(l).startsWith("SPIKE_RESULT")); i++) await sleep(250);
  return s;
}

const evaluate = async (s, expression) => (await s.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;

async function shot(s, name) {
  const { data } = await s.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
}

async function tap(s, x, y) {
  for (const type of ["touchStart", "touchEnd"]) {
    await s.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await sleep(60);
  }
}

const VIEWS = { montevideo: [-56.17, -34.905, 13], ciudadvieja: [-56.205, -34.906, 15], buenosaires: [-58.43, -34.585, 13] };
const report = {};

const chrome = await launch(9334);
try {
  // F1 / F2: the same framing on both maps (Leaflet zoom = MapLibre zoom + 1, 256 vs 512 px tiles).
  for (const page of ["index.html", "leaflet.html"]) {
    const s = await openPage(chrome, ORIGIN + page);
    const tag = page.startsWith("index") ? "maplibre" : "leaflet";
    await sleep(1500);
    await shot(s, `${tag}-inicio`);
    for (const [name, [lng, lat, z]] of Object.entries(VIEWS)) {
      const expr = tag === "maplibre"
        ? `new Promise(r=>{window.__map.jumpTo({center:[${lng},${lat}],zoom:${z}});window.__map.once('idle',()=>r(1))})`
        : `new Promise(r=>{window.__map.setView([${lat},${lng}],${z + 1},{animate:false});setTimeout(()=>r(1),3500)})`;
      await evaluate(s, expr);
      await sleep(800);
      await shot(s, `${tag}-${name}`);
    }
    s.close();
  }

  // F7: «Cerca mío» with a simulated position in Pocitos and a real tap on the button.
  const browser = connect(chrome.browserWs);
  await browser.opened;
  await browser.send("Browser.grantPermissions", { origin: "http://localhost:8765", permissions: ["geolocation"] });
  const s = await openPage(chrome, ORIGIN + "index.html");
  await s.send("Emulation.setGeolocationOverride", { latitude: -34.9115, longitude: -56.1525, accuracy: 30 });
  const box = await evaluate(s, "JSON.stringify(document.getElementById('nearby').getBoundingClientRect())");
  const b = JSON.parse(box);
  await tap(s, b.x + b.width / 2, b.y + b.height / 2);
  await sleep(4000);
  report.f7 = await evaluate(s, "JSON.stringify({center: window.__map.getCenter(), zoom: window.__map.getZoom(), dot: !!document.querySelector('.user-dot'), stored: Object.keys(localStorage).concat(Object.keys(sessionStorage))})");
  await shot(s, "maplibre-cerca-mio");
  await evaluate(s, "document.dispatchEvent(new Event('visibilitychange')), 1");
  s.close();
  browser.close();
} finally {
  chrome.proc.kill();
}

// F9: Chrome without WebGL.
const noGl = await launch(9335, ["--disable-webgl", "--disable-3d-apis"]);
try {
  const s = await openPage(noGl, ORIGIN + "index.html");
  await sleep(2500);
  report.f9 = await evaluate(s, "JSON.stringify({fallbackVisible: !document.getElementById('fallback').hidden, items: document.querySelectorAll('#fallback-list li').length, notice: document.querySelector('.spike-notice').innerText})");
  await shot(s, "maplibre-sin-webgl");
  s.close();
} finally {
  noGl.proc.kill();
}
console.log(JSON.stringify(report, null, 1));
