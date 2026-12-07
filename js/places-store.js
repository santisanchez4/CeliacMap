/* =====================================================================
   CeliacMap — places-store.js (app.html only; ADR-013 D5, A7)
   The app's copy of the approved places, in IndexedDB, so the map opens
   at once and still shows places when the connection drops. It keeps
   only the places of the countries already migrated to own data
   (MIGRATED_COUNTRIES, today Uruguay), with only the public columns the
   app reads (PLACES_QUERY): the other countries' names, addresses and
   coordinates may come from Google, so they are shown only online. The
   copy is used for 30 days at most, then deleted and never shown.
   Nothing about the person is kept: no location, form input or chat.
   The web never loads this file, and the service worker never touches
   the places.
   ===================================================================== */
(function () {
  "use strict";

  var core = window.CeliacMapCore;
  if (!core) return;

  var DB_NAME = "celiacmap-app";
  var STORE = "places";
  var KEY = "approved";
  var FORMAT = 1;
  var MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  // Countries whose places already come from own data (ADR-012), a closed list: only their places enter the copy,
  // and only they show phone, hours and website in the sheet (D9). Another country, or none, is online only.
  var MIGRATED_COUNTRIES = ["Uruguay"];
  var FIELDS = core.PLACES_QUERY.match(/select=([^&]+)/)[1].split(",");

  function isMigrated(p) {
    return !!p && MIGRATED_COUNTRIES.indexOf(p.country) !== -1;
  }

  function keep(p) {
    var out = {};
    FIELDS.forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(p, field)) out[field] = p[field];
    });
    return out;
  }

  function isFresh(savedAt, now) {
    var age = now - savedAt;
    return typeof savedAt === "number" && age >= 0 && age <= MAX_AGE_MS;
  }

  function open() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error("no IndexedDB")); return; }
      var req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function run(mode, action) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, mode);
        var req = action(tx.objectStore(STORE));
        tx.oncomplete = function () { db.close(); resolve(req.result); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
      });
    });
  }

  // A failure to write leaves the app as it was without a copy; it never blocks the map.
  function save(rows, now) {
    var record = { format: FORMAT, savedAt: now, rows: rows.filter(isMigrated).map(keep) };
    return run("readwrite", function (store) { return store.put(record, KEY); }).catch(function () {});
  }

  function remove() {
    return run("readwrite", function (store) { return store.delete(KEY); }).catch(function () {});
  }

  // { state: "none" } · { state: "fresh", rows, savedAt } · { state: "expired" } (the copy is deleted).
  function load(now) {
    return run("readonly", function (store) { return store.get(KEY); }).then(function (record) {
      if (!record || record.format !== FORMAT || !Array.isArray(record.rows)) return { state: "none" };
      if (!isFresh(record.savedAt, now)) return remove().then(function () { return { state: "expired" }; });
      return { state: "fresh", rows: record.rows, savedAt: record.savedAt };
    }, function () { return { state: "none" }; });
  }

  // Draws the copy first (if it is fresh and the network has not answered yet), then the list from Supabase, and
  // keeps that list as the new copy. Without the network: the copy with its date, or a notice when it expired.
  function boot(fetchFresh, draw, now) {
    var answered = false;
    var chain = Promise.resolve();
    function queue(rows) {
      chain = chain.then(function () { return draw(rows); });
      return chain;
    }
    var saved = load(now);
    var fromCopy = saved.then(function (copy) {
      if (copy.state === "fresh" && !answered) return queue(copy.rows);
    });
    return Promise.resolve().then(fetchFresh).then(function (rows) {
      answered = true;
      return Promise.all([queue(rows), save(rows, now)]);
    }, function () {
      return saved.then(function (copy) {
        var detail = copy.state === "fresh" ? { reason: "saved", savedAt: copy.savedAt } : { reason: copy.state };
        document.dispatchEvent(new CustomEvent("celiacmap:app-places-error", { detail: detail }));
        return fromCopy;
      });
    });
  }

  window.CeliacMapPlacesStore = {
    MAX_AGE_MS: MAX_AGE_MS,
    MIGRATED_COUNTRIES: MIGRATED_COUNTRIES,
    FIELDS: FIELDS,
    isMigrated: isMigrated,
    keep: keep,
    isFresh: isFresh,
    save: save,
    load: load,
    boot: boot
  };
})();
