// Drives desktop Chrome through the DevTools protocol for Test B (docs/plans/SPIKE-maplibre-pmtiles.md §4): a Pixel 7
// profile (412 x 915, DPR 2.625, touch), CPU throttling, network emulation with the DevTools presets, cache disabled.
// Needs the spike server (python spike/maplibre/serve.py) and Chrome. Writes data/results-<date>.json.
//   node spike/maplibre/bench-runner.mjs [--runs 5] [--only maplibre|leaflet] [--quick]
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const RUNS = Number(opt("--runs", 5));
const ONLY = opt("--only", null);
const QUICK = args.includes("--quick");
const CHROME = opt("--chrome", "C:/Program Files/Google/Chrome/Application/chrome.exe");
const PORT = 9333;
const ORIGIN = "http://localhost:8765/spike/maplibre/";

// Chrome DevTools presets (front_end/core/sdk/NetworkManager.ts), bytes per second.
const NETWORKS = {
  "fast-4g": { latency: 165, downloadThroughput: (9e6 / 8) * 0.9, uploadThroughput: (1.5e6 / 8) * 0.9 },
  "slow-4g": { latency: 562.5, downloadThroughput: (1.6e6 / 8) * 0.9, uploadThroughput: (750e3 / 8) * 0.9 }
};
const PAGES = { maplibre: "index.html", leaflet: "leaflet.html" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url, method = "GET") {
  const res = await fetch(url, { method });
  return res.json();
}

function session(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method) listeners.forEach((fn) => fn(msg));
  };
  const opened = new Promise((r) => { ws.onopen = r; });
  return {
    opened,
    send: (method, params = {}) => new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
    }),
    on: (fn) => listeners.push(fn),
    close: () => ws.close()
  };
}

function kind(url) {
  if (/\.pmtiles(\?|$)/.test(url) || /basemaps\.cartocdn\.com/.test(url)) return "tiles";
  if (/\.(m?js)(\?|$)/.test(url)) return "js";
  if (/\.pbf(\?|$)/.test(url)) return "fonts";
  if (/places\.json/.test(url)) return "places";
  return "other";
}

async function runOnce(page, cpu, net, bench) {
  const target = await json(`http://127.0.0.1:${PORT}/json/new?about:blank`, "PUT");
  const s = session(target.webSocketDebuggerUrl);
  await s.opened;
  const requests = new Map();
  const bytes = { tiles: 0, js: 0, fonts: 0, places: 0, other: 0 };
  let result = null;
  s.on((msg) => {
    if (msg.method === "Network.responseReceived") requests.set(msg.params.requestId, msg.params.response.url);
    if (msg.method === "Network.loadingFinished") {
      const url = requests.get(msg.params.requestId) || "";
      bytes[kind(url)] += msg.params.encodedDataLength;
    }
    if (msg.method === "Runtime.consoleAPICalled") {
      const text = (msg.params.args[0] && msg.params.args[0].value) || "";
      if (typeof text === "string" && text.startsWith("SPIKE_RESULT ")) result = JSON.parse(text.slice(13));
      else if (msg.params.type === "error" || msg.params.type === "warning" || process.env.SPIKE_VERBOSE) console.log("  console." + msg.params.type + ":", String(text).slice(0, 300));
    }
    if (msg.method === "Network.loadingFailed" && process.env.SPIKE_VERBOSE) console.log("  failed:", requests.get(msg.params.requestId) || msg.params.requestId, msg.params.errorText);
    if (msg.method === "Runtime.exceptionThrown") console.error("  page exception:", msg.params.exceptionDetails.text,
      msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description);
  });
  await s.send("Network.enable");
  await s.send("Runtime.enable");
  await s.send("Page.enable");
  await s.send("Network.clearBrowserCache");
  await s.send("Network.setCacheDisabled", { cacheDisabled: true });
  await s.send("Network.emulateNetworkConditions", { offline: false, ...NETWORKS[net] });
  await s.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await s.send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
  await s.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const url = `${ORIGIN}${PAGES[page]}?bench=${bench ? 1 : 0}${QUICK ? "&loops=1" : ""}`;
  await s.send("Page.navigate", { url });
  const deadline = Date.now() + (bench ? 240000 : 120000);
  while (!result && Date.now() < deadline) await sleep(250);
  await sleep(300);
  s.close();
  await json(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
  return { page, cpu, net, bench, url, ok: !!result, result, kb: Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, Math.round(v / 1024)])) };
}

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), "spike-chrome-"));
  const chrome = spawn(CHROME, [
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--enable-precise-memory-info", "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--window-size=520,1040", "about:blank"
  ], { stdio: "ignore" });
  let version = null;
  for (let i = 0; i < 60 && !version; i++) { await sleep(250); version = await json(`http://127.0.0.1:${PORT}/json/version`).catch(() => null); }
  if (!version) throw new Error("Chrome did not open the debugging port");
  return { chrome, version };
}

async function main() {
  let { chrome, version } = await launch();
  console.log("Chrome", version.Browser);
  const out = { started: new Date().toISOString(), chrome: version.Browser, quick: QUICK, runs: [], failures: [] };
  const pages = ONLY ? [ONLY] : Object.keys(PAGES);
  for (let run = 1; run <= RUNS; run++) {
    for (const page of pages) for (const cpu of [4, 6]) for (const net of ["fast-4g", "slow-4g"]) {
      const bench = net === "fast-4g";
      let r = null;
      for (let attempt = 1; attempt <= 2 && !(r && r.ok); attempt++) {
        if (!(await json(`http://127.0.0.1:${PORT}/json/version`).catch(() => null))) ({ chrome } = await launch());
        r = await runOnce(page, cpu, net, bench).catch((e) => ({ page, cpu, net, bench, ok: false, error: String(e) }));
        if (!r.ok) out.failures.push({ run, page, cpu, net, attempt, error: r.error || "no result" });
      }
      r.run = run;
      out.runs.push(r);
      const lm = r.result && r.result.load_ms;
      console.log(`run ${run} ${page} cpu${cpu} ${net}: ${r.ok ? `useful ${lm.useful} ms` : "NO RESULT"}` +
        (r.result && r.result.fps_bench ? `, fps ${r.result.fps_bench.median}/${r.result.fps_bench.p5}, heap ${r.result.heap_mb_after_bench} MB` : "") +
        `, kb ${JSON.stringify(r.kb)}`);
      writeFileSync(join(here, "data", `results-${out.started.slice(0, 16).replace(/[:T]/g, "-")}${ONLY ? "-" + ONLY : ""}${QUICK ? "-quick" : ""}.json`), JSON.stringify(out, null, 1));
    }
  }
  chrome.kill();
}

main().catch((e) => { console.error(e); process.exit(1); });
