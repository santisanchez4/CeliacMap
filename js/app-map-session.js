/* =====================================================================
   CeliacMap — app-map-session.js (app.html, 1.0.2)
   Two things the map keeps within one session, used by app-map.js:
   - when the connection comes back, it tries again (places and tiles)
     without restarting the app;
   - its view (centre and zoom) across a legal page, in the session's
     storage, which the system clears when the app closes. Never after
     «Mi ubicación»: the map may be centred on the person (ADR-013 D4).
   ===================================================================== */

export const RETRY_MS = [1000, 4000, 10000];
export const VIEW_KEY = "celiacmap:app-map-view";

// Calls attempt() a moment after «online», and again after each failure, up to RETRY_MS.length times.
export function onReconnect(win, attempt, delays = RETRY_MS) {
  let busy = false;
  win.addEventListener("online", () => {
    if (busy) return;
    busy = true;
    let i = 0;
    const tryOnce = () => Promise.resolve().then(attempt).then(() => { busy = false; }, () => {
      i += 1;
      if (i < delays.length) win.setTimeout(tryOnce, delays[i]);
      else busy = false;
    });
    win.setTimeout(tryOnce, delays[0]);
  });
}

// pmtiles keeps a failed archive header for ever: drop the archive objects and ask the source for its tiles again.
export function reloadTiles(map, protocol, sourceId, url) {
  if (protocol && protocol.tiles) protocol.tiles.clear();
  const source = map.getSource(sourceId);
  if (source && typeof source.setUrl === "function") source.setUrl(url);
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
