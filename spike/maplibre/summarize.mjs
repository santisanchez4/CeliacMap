// Medians and worst values of a bench-runner results file: node spike/maplibre/summarize.mjs data/results-<date>.json
import { readFileSync } from "node:fs";

const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const med = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const groups = {};
for (const r of data.runs) (groups[`${r.page} cpu${r.cpu} ${r.net}`] ||= []).push(r);
console.log(`Chrome ${data.chrome}; failures: ${data.failures.length}`);
for (const [key, runs] of Object.entries(groups)) {
  const ok = runs.filter((r) => r.ok);
  const v = (f) => ok.map(f);
  const line = {
    n: ok.length,
    useful_ms: [med(v((r) => r.result.load_ms.useful)), Math.max(...v((r) => r.result.load_ms.useful))],
    tiles_idle_ms: med(v((r) => r.result.load_ms["tiles-idle"])),
    map_load_ms: med(v((r) => r.result.load_ms["map-load"])),
    load_long_tasks: [med(v((r) => r.result.long_tasks_load.count)), Math.max(...v((r) => r.result.long_tasks_load.max_ms))],
    kb_load_or_total: { js: med(v((r) => r.kb.js)), tiles: med(v((r) => r.kb.tiles)), fonts: med(v((r) => r.kb.fonts)) },
    heap_after_load: [med(v((r) => r.result.heap_mb_after_load)), Math.max(...v((r) => r.result.heap_mb_after_load))]
  };
  if (ok[0] && ok[0].result.fps_bench) {
    Object.assign(line, {
      fps_median: [med(v((r) => r.result.fps_bench.median)), Math.min(...v((r) => r.result.fps_bench.median))],
      fps_p5: [med(v((r) => r.result.fps_bench.p5)), Math.min(...v((r) => r.result.fps_bench.p5))],
      worst_frame_ms: [med(v((r) => r.result.fps_bench.worst_frame_ms)), Math.max(...v((r) => r.result.fps_bench.worst_frame_ms))],
      bench_long_tasks: [med(v((r) => r.result.long_tasks_bench.count)), Math.max(...v((r) => r.result.long_tasks_bench.max_ms))],
      heap_after_bench: [med(v((r) => r.result.heap_mb_after_bench)), Math.max(...v((r) => r.result.heap_mb_after_bench))],
      bench_s: med(v((r) => r.result.bench_s))
    });
  }
  console.log(key, JSON.stringify(line));
}
