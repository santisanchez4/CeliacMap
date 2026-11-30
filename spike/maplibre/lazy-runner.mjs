// Measures the deferred-load mitigation (decision of 2026-11-29): lazy.html with the landing's geometry, Slow 4G, CPU 4x
// and 6x, Pixel 7 profile, cache disabled. For each variant and scroll delay it records how long the person waits for a
// useful map after the map enters the screen (useful - visible), plus what the landing downloaded before the scroll.
//   node spike/maplibre/lazy-runner.mjs [--runs 5] [--delays 0,5000] [--net slow-4g]
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const RUNS = Number(opt("--runs", 5));
const DELAYS = opt("--delays", "0,5000").split(",").map(Number);
const NET = opt("--net", "slow-4g");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9337;
const ORIGIN = "http://localhost:8765/spike/maplibre/lazy.html";
const NETWORKS = {
  "fast-4g": { latency: 165, downloadThroughput: (9e6 / 8) * 0.9, uploadThroughput: (1.5e6 / 8) * 0.9 },
  "slow-4g": { latency: 562.5, downloadThroughput: (1.6e6 / 8) * 0.9, uploadThroughput: (750e3 / 8) * 0.9 }
};
const VARIANTS = {
  "leaflet-eager": "map=leaflet&trigger=eager",
  "maplibre-appear": "map=maplibre&trigger=appear",
  "maplibre-ahead": "map=maplibre&trigger=ahead",
  "maplibre-idle": "map=maplibre&trigger=idle"
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = (url, method = "GET") => fetch(url, { method }).then((r) => r.json());

function session(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method) listeners.forEach((fn) => fn(m));
  };
  const opened = new Promise((r) => { ws.onopen = r; });
  return {
    opened, on: (fn) => listeners.push(fn), close: () => ws.close(),
    send: (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); })
  };
}

async function launch() {
  const proc = spawn(CHROME, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "spike-lazy-"))}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--window-size=520,1040", "about:blank"], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    const v = await getJson(`http://127.0.0.1:${PORT}/json/version`).catch(() => null);
    if (v) return { proc, version: v.Browser };
  }
  throw new Error("Chrome did not start");
}

async function runOnce(variant, cpu, delay) {
  const target = await getJson(`http://127.0.0.1:${PORT}/json/new?about:blank`, "PUT");
  const s = session(target.webSocketDebuggerUrl);
  await s.opened;
  const reqs = new Map();
  const finished = [];
  let result = null;
  s.on((m) => {
    if (m.method === "Network.requestWillBeSent") reqs.set(m.params.requestId, { url: m.params.request.url, offset: m.params.wallTime * 1000 - m.params.timestamp * 1000 });
    if (m.method === "Network.loadingFinished") {
      const r = reqs.get(m.params.requestId);
      if (r) finished.push({ url: r.url, at: r.offset + m.params.timestamp * 1000, bytes: m.params.encodedDataLength });
    }
    if (m.method === "Runtime.consoleAPICalled") {
      const text = (m.params.args[0] && m.params.args[0].value) || "";
      if (typeof text === "string" && text.startsWith("SPIKE_RESULT ")) result = JSON.parse(text.slice(13));
    }
    if (m.method === "Runtime.exceptionThrown") console.error("  page exception:", m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await s.send("Network.enable");
  await s.send("Runtime.enable");
  await s.send("Page.enable");
  await s.send("Network.clearBrowserCache");
  await s.send("Network.setCacheDisabled", { cacheDisabled: true });
  await s.send("Network.emulateNetworkConditions", { offline: false, ...NETWORKS[NET] });
  await s.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await s.send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
  await s.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const startedAt = new Date().toISOString();
  await s.send("Page.navigate", { url: `${ORIGIN}?${VARIANTS[variant]}&delay=${delay}&bench=0` });
  const deadline = Date.now() + 120000;
  while (!result && Date.now() < deadline) await sleep(250);
  await sleep(300);
  s.close();
  await getJson(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
  if (!result) return { variant, cpu, delay, startedAt, ok: false };
  const m = result.load_ms;
  const scrollAt = result.time_origin + m["scroll-start"];
  const before = finished.filter((f) => f.at <= scrollAt).reduce((a, f) => a + f.bytes, 0);
  return {
    variant, cpu, delay, startedAt, ok: true, marks: m,
    wait_after_visible_ms: Math.max(0, m.useful - m.visible),
    kb_before_scroll: Math.round(before / 1024),
    kb_total: Math.round(finished.reduce((a, f) => a + f.bytes, 0) / 1024)
  };
}

const { proc, version } = await launch();
console.log("Chrome", version);
const out = { started: new Date().toISOString(), chrome: version, net: NET, runs: [] };
const file = join(here, "data", `lazy-${out.started.slice(0, 16).replace(/[:T]/g, "-")}.json`);
for (let run = 1; run <= RUNS; run++) {
  for (const variant of Object.keys(VARIANTS)) for (const cpu of [4, 6]) for (const delay of DELAYS) {
    let r = await runOnce(variant, cpu, delay);
    if (!r.ok) r = await runOnce(variant, cpu, delay);
    r.run = run;
    out.runs.push(r);
    console.log(`run ${run} ${variant} cpu${cpu} delay ${delay}: ` + (r.ok
      ? `visible ${r.marks.visible} useful ${r.marks.useful} wait ${r.wait_after_visible_ms} ms, page-load ${r.marks["page-load"]} ms, kb before scroll ${r.kb_before_scroll} / total ${r.kb_total}`
      : "NO RESULT"));
    writeFileSync(file, JSON.stringify(out, null, 1));
  }
}
proc.kill();
