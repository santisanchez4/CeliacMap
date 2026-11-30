// Shared instrumentation for the spike pages (index.html = MapLibre, leaflet.html = the current map).
// Marks: map-load, tiles-idle, pins-ready, useful. ?bench=1 then runs a fixed 20 s route `loops` times (default 3, 60 s)
// and prints one line "SPIKE_RESULT {json}" to the console (read by bench-runner.mjs or copied by hand).
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var longTasks = [];
  var frames = [];
  var recording = false;
  var marks = {};

  try {
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (e) { longTasks.push({ start: e.startTime, ms: e.duration }); });
    }).observe({ type: "longtask", buffered: true });
  } catch (e) { /* not supported */ }

  function mark(name) {
    if (marks[name] != null) return;
    marks[name] = Math.round(performance.now());
    try { performance.mark(name); } catch (e) { /* ignore */ }
  }

  function heapMb() {
    return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 : null;
  }

  function tick(t) {
    if (!recording) return;
    frames.push(t);
    requestAnimationFrame(tick);
  }

  function quantile(sorted, q) {
    if (!sorted.length) return null;
    var i = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
    return sorted[i];
  }

  function fpsStats(start, end) {
    var buckets = [];
    for (var s = start; s + 1000 <= end; s += 1000) {
      var n = 0;
      for (var i = 0; i < frames.length; i++) if (frames[i] >= s && frames[i] < s + 1000) n++;
      buckets.push(n);
    }
    var sorted = buckets.slice().sort(function (a, b) { return a - b; });
    var gaps = [];
    for (var j = 1; j < frames.length; j++) gaps.push(frames[j] - frames[j - 1]);
    gaps.sort(function (a, b) { return a - b; });
    return {
      median: quantile(sorted, 0.5), p5: quantile(sorted, 0.05), min: sorted[0],
      frames: frames.length, worst_frame_ms: gaps.length ? Math.round(gaps[gaps.length - 1]) : null,
      p95_frame_ms: gaps.length ? Math.round(quantile(gaps, 0.95)) : null
    };
  }

  function tasksBetween(start, end) {
    var sel = longTasks.filter(function (t) { return t.start >= start && t.start < end; });
    return { count: sel.length, max_ms: sel.length ? Math.round(Math.max.apply(null, sel.map(function (t) { return t.ms; }))) : 0 };
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function runRoute(steps, loops) {
    var start = performance.now();
    recording = true;
    frames = [];
    requestAnimationFrame(tick);
    for (var l = 0; l < loops; l++) {
      for (var i = 0; i < steps.length; i++) {
        steps[i].run();
        await wait(steps[i].ms);
      }
    }
    recording = false;
    return { start: start, end: performance.now() };
  }

  function report(page, extra, route) {
    var result = {
      page: page,
      params: location.search,
      load_ms: marks,
      long_tasks_load: tasksBetween(0, (marks.useful || 0) + 1),
      heap_mb_after_load: window.__heapAfterLoad,
      ua: navigator.userAgent,
      dpr: window.devicePixelRatio,
      viewport: [innerWidth, innerHeight],
      time_origin: performance.timeOrigin
    };
    if (route) {
      result.fps_bench = fpsStats(route.start, route.end);
      result.long_tasks_bench = tasksBetween(route.start, route.end);
      result.bench_s = Math.round((route.end - route.start) / 100) / 10;
      result.heap_mb_after_bench = heapMb();
    }
    Object.assign(result, extra || {});
    window.__spikeResult = result;
    console.log("SPIKE_RESULT " + JSON.stringify(result));
  }

  // Called by each page once the map is useful (tiles + pins drawn).
  async function ready(page, steps, extra) {
    mark("useful");
    await wait(1000);
    if (window.SPIKE_WAIT_FOR) await window.SPIKE_WAIT_FOR;
    window.__heapAfterLoad = heapMb();
    var bench = params.get("bench") === "1";
    if (!bench) { report(page, extra, null); return; }
    var loops = Math.max(1, Number(params.get("loops") || 3));
    var route = await runRoute(steps, loops);
    report(page, extra, route);
  }

  window.SpikeBench = { mark: mark, ready: ready, params: params };
})();
