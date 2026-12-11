/* =====================================================================
   CeliacMap — app-map-session.js (app.html, 1.0.2)
   Two things the map keeps within one session, used by app-map.js:
   - after a failure (no signal) it keeps trying, places and tiles, until
     the connection is back, without restarting the app;
   - its view (centre and zoom) across a legal page, in the session's
     storage, which the system clears when the app closes. Never after
     «Mi ubicación»: the map may be centred on the person (ADR-013 D4).
   ===================================================================== */

export const RETRY_MS = [2000, 5000, 15000, 60000];
export const VIEW_KEY = "celiacmap:app-map-view";

// Tries attempt() after a moment, then after each failure with longer waits, ending at one try a minute, until it
// works (A03: after airplane mode the network took longer than three tries). «online», where it fires, tries at once.
// Returns a function that starts it again after a later failure.
export function keepTrying(win, attempt, delays = RETRY_MS) {
  let timer = null;
  let busy = false;
  let armed = false;
  let failures = 0;
  const schedule = () => { timer = win.setTimeout(run, delays[Math.min(failures, delays.length - 1)]); };
  function run() {
    timer = null;
    busy = true;
    Promise.resolve().then(attempt).then(() => {
      busy = false;
      armed = false;
      failures = 0;
    }, () => {
      busy = false;
      failures += 1;
      schedule();
    });
  }
  win.addEventListener("online", () => {
    if (!armed || busy) return;
    if (timer !== null) win.clearTimeout(timer);
    run();
  });
  const arm = () => {
    if (armed) return;
    armed = true;
    failures = 0;
    schedule();
  };
  arm();
  return arm;
}

// pmtiles keeps a failed header or directory for ever: drop its archive objects. Then, if the header failed, the source
// asks for it again; if only some tiles failed, those are asked for again by name (MapLibre's own reload never resends
// an errored tile, seen on the A03).
export function reloadTiles(map, protocol, sourceId, url, failed) {
  if (protocol && protocol.tiles) protocol.tiles.clear();
  if (failed.header) {
    const source = map.getSource(sourceId);
    if (source && typeof source.setUrl === "function") source.setUrl(url);
  } else if (failed.tiles.length) {
    map.refreshTiles(sourceId, failed.tiles);
  }
}

const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

export function saveView(view, usedLocation, storage = globalThis.sessionStorage) {
  try {
    if (usedLocation || !view) {
      storage.removeItem(VIEW_KEY);
      return;
    }
    storage.setItem(VIEW_KEY, JSON.stringify({ lng: round(view.lng, 5), lat: round(view.lat, 5), zoom: round(view.zoom, 2) }));
  } catch (e) {
    /* no storage: the map opens on Uruguay, as before */
  }
}

export function readView(bounds, storage = globalThis.sessionStorage) {
  try {
    const v = JSON.parse(storage.getItem(VIEW_KEY));
    if (!v || ![v.lng, v.lat, v.zoom].every(Number.isFinite)) return null;
    const [[w, s], [e, n]] = bounds;
    if (v.lng < w || v.lng > e || v.lat < s || v.lat > n || v.zoom < 0 || v.zoom > 18) return null;
    return { lng: v.lng, lat: v.lat, zoom: v.zoom };
  } catch (e) {
    return null;
  }
}
