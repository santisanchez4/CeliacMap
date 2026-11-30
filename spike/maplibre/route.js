// The fixed 20 s bench route, the same for both maps. `move(lng, lat, zoom, pitch, bearing, ms)` is the page's adapter;
// Leaflet ignores pitch and bearing (it has neither), so its tilt steps are plain moves of the same length.
(function () {
  "use strict";
  // The site's default view: Montevideo + the Buenos Aires metro (js/map.js CITY_BOUNDS).
  window.SPIKE_START = { bounds: [[-58.917, -34.9011], [-56.1645, -34.4167]] };
  window.SpikeRoute = function (move) {
    var legs = [
      [-56.17, -34.90, 13, 0, 0, 2000],     // to Montevideo
      [-56.10, -34.91, 13, 0, 0, 2000],     // pan east
      [-56.19, -34.87, 13, 0, 0, 2000],     // pan back, north
      [-56.00, -33.00, 7.5, 0, 0, 3000],    // out to the whole country
      [-56.155, -34.912, 15, 0, 0, 4000],   // in to Pocitos
      [-56.155, -34.912, 15, 60, 30, 2000], // tilt and rotate
      [-56.205, -34.906, 15, 60, 30, 2000], // Ciudad Vieja, tilted
      [-56.17, -34.90, 13, 0, 0, 3000]      // back to the start
    ];
    return legs.map(function (l) {
      return { ms: l[5], run: function () { move(l[0], l[1], l[2], l[3], l[4], l[5]); } };
    });
  };
})();
