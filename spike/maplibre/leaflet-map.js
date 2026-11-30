// The current map as js/map.js draws it (Leaflet + CARTO Positron, 378 divIcon pins, no clustering), for the spike
// baseline. Needs leaflet.js, config.js, bench.js and route.js loaded first and a #map element.
(function () {
  "use strict";
  // The current map as js/map.js draws it: CARTO Positron raster, 378 divIcon pins, no clustering.
  var B = window.SpikeBench, cfg = window.CELIACMAP_CONFIG;
  var b = window.SPIKE_START.bounds;
  var map = L.map("map", { zoomControl: true }).fitBounds([[b[0][1], b[0][0]], [b[1][1], b[1][0]]], { padding: [24, 24] });
  window.__map = map;
  var tiles = L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=" + cfg.CARTO_BASEMAP_KEY, {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
      '&copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 19
  }).addTo(map);
  var tilesDone = false, pinsDone = false, places = 0;
  function maybeReady() {
    if (!tilesDone || !pinsDone) return;
    requestAnimationFrame(function () {
      var move = function (lng, lat, zoom, pitch, bearing, ms) {
        // Leaflet counts zoom on 256 px tiles, MapLibre on 512 px: the same scale is one level higher here.
        map.flyTo([lat, lng], Math.round(zoom + 1), { duration: ms / 1000 });
      };
      B.ready("leaflet", window.SpikeRoute(move), { places: places, leaflet: L.version });
    });
  }
  tiles.once("load", function () { B.mark("tiles-idle"); tilesDone = true; maybeReady(); });
  B.mark("map-load");
  fetch("data/places.json").then(function (r) { return r.json(); }).then(function (list) {
    list.forEach(function (p) {
      if (p.lat == null || p.lng == null) return;
      var cls = p.community_warning_at ? "warning" : p.safety_level === "gluten_free_100" ? "dedicated" : "options";
      L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: "cm-pin", html: '<span class="leaflet-pin leaflet-pin--' + cls + '" style="display:block"></span>',
          iconSize: [18, 18], iconAnchor: [9, 9] }),
        title: p.name
      }).addTo(map);
    });
    places = list.length;
    B.mark("pins-ready");
    pinsDone = true;
    maybeReady();
  });
})();
