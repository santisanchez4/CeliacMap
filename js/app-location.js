/* =====================================================================
   CeliacMap — app-location.js (app.html only; ADR-013 D4, plan §5)
   «Mi ubicación» on the map and «Ver lugares cerca tuyo» in Lista.
   Nothing is asked or read when the app opens: only after a tap and the
   explanation. The map button is the only switch (1.0.1): a tap turns on
   one watchPosition that moves the blue dot and the distances, a second
   tap turns it off. Once on, a brief notice and nothing fixed on the map.
   Leaving a tab, the background and pagehide forget the position, and
   only a new tap starts it again. In Lista one reading sorts the list,
   with its own «Quitar mi ubicación». The position lives in
   this closure and is passed in memory to the map and the sheet
   (celiacmap:app-position); it is never stored, sent or written to the
   page. The system may answer with a reading of its own up to a minute
   old (maximumAge): the app keeps none.
   ===================================================================== */
(function () {
  "use strict";

  var core = window.CeliacMapCore;
  var button = document.getElementById("app-fab-locate");
  var box = document.getElementById("app-locate");
  var near = document.getElementById("app-list-near");
  if (!core || !button || !box) return;

  var geolocation = window.navigator && window.navigator.geolocation;
  var OPTIONS = { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 };

  var position = null;     // { lat, lng, accuracy } — memory only
  var watchId = null;
  var request = 0;         // a reading that arrives for an older request is ignored
  var explained = false;   // the explanation is shown once per app session
  var state = "off";       // off · explain · locating · on · sorted (Lista) · denied · failed · timeout
  var from = "map";        // which control asked: "map" (the button) or "list" (Lista)
  var tab = "map";
  var NOTICE_MS = 3500;
  var notice = false;      // the brief «solo en tu teléfono» notice after the map turns it on
  var noticeTimer = null;

  var TEXT = {
    explain: [
      "Para mostrarte qué lugares tenés cerca, la app usa tu ubicación solo en este teléfono: para el punto azul mientras " +
        "mirás el mapa y para ordenar la lista por distancia. No la guardamos ni la enviamos a CeliacMap. El servidor del " +
        "mapa puede deducir la zona que estás viendo.",
      "To show which places are near you, the app uses your location only on this phone: for the blue dot while you look " +
        "at the map and to sort the list by distance. We don't store it or send it to CeliacMap. The map server can infer " +
        "the area you are viewing."
    ],
    use: ["Usar mi ubicación", "Use my location"],
    notNow: ["Ahora no", "Not now"],
    locating: ["Buscando tu ubicación…", "Finding your location…"],
    notice: ["Tu ubicación se usa solo en tu teléfono.", "Your location is only used on your phone."],
    show: ["Mostrar mi ubicación", "Show my location"],
    denied: [
      "La app no tiene permiso para usar tu ubicación. Podés darlo en los ajustes del teléfono (Aplicaciones → CeliacMap → " +
        "Permisos). El mapa y la lista funcionan igual.",
      "The app doesn't have permission to use your location. You can allow it in your phone's settings (Apps → CeliacMap " +
        "→ Permissions). The map and the list work the same."
    ],
    failed: ["No pudimos obtener tu ubicación. Revisá que la ubicación del teléfono esté activada y probá de nuevo.",
      "We couldn't get your location. Check that your phone's location is on and try again."],
    timeout: ["Tu ubicación está tardando demasiado. Probá de nuevo, mejor al aire libre o con más señal.",
      "Your location is taking too long. Try again, ideally outdoors or with better signal."],
    retry: ["Probar de nuevo", "Try again"],
    close: ["Cerrar", "Close"],
    clear: ["Quitar mi ubicación", "Remove my location"],
    near: ["Ver lugares cerca tuyo", "See places near you"],
    sorted: ["Ordenados por distancia en línea recta desde tu ubicación.",
      "Sorted by straight-line distance from your location."]
  };

  function t(key) {
    return TEXT[key][core.lang() === "en" ? 1 : 0];
  }

  function action(name, key, primary) {
    return '<button type="button" class="app-locate-action' + (primary ? " app-locate-action--primary" : "") +
      '" data-locate-action="' + name + '">' + core.esc(t(key)) + "</button>";
  }

  function message(key, actions) {
    return '<p class="app-locate-text">' + core.esc(t(key)) + "</p>" +
      (actions ? '<div class="app-locate-actions">' + actions + "</div>" : "");
  }

  /* ----------------------------- Sharing ----------------------------- */
  // The only way the position leaves this closure: an in-page event read by app-map.js (the dot, only when live) and
  // app-sheet.js (distances and the list order). null removes both.
  function share(live, center) {
    document.dispatchEvent(new CustomEvent("celiacmap:app-position", {
      detail: position ? { lat: position.lat, lng: position.lng, accuracy: position.accuracy, live: live, center: center } : null
    }));
  }

  function keep(pos) {
    position = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
  }

  function errorState(error) {
    if (error && error.code === 1) return "denied";
    if (error && error.code === 3) return "timeout";
    return "failed";
  }

  /* ----------------------------- Notice ------------------------------ */
  function endNotice() {
    if (noticeTimer !== null) clearTimeout(noticeTimer);
    noticeTimer = null;
    notice = false;
  }

  function startNotice() {
    endNotice();
    notice = true;
    noticeTimer = setTimeout(function () {
      noticeTimer = null;
      notice = false;
      render();
    }, NOTICE_MS);
  }

  /* ----------------------------- Reading ----------------------------- */
  function stopWatch() {
    request++;
    if (watchId !== null && geolocation) geolocation.clearWatch(watchId);
    watchId = null;
  }

  function startWatch() {
    if (tab !== "map") return;
    if (!geolocation) { set("failed"); return; }
    stopWatch();
    endNotice();
    var id = request;
    var first = true;
    set("locating");
    try {
      watchId = geolocation.watchPosition(function (pos) {
        if (id !== request) return;
        if (document.visibilityState === "hidden") { stopAll(); return; }
        keep(pos);
        share(true, first);
        if (first) startNotice();
        first = false;
        set("on");
      }, function (error) {
        if (id !== request) return;
        var next = errorState(error);
        if (next !== "denied" && !first) return;
        stopWatch();
        if (next === "denied") { position = null; share(false, false); }
        set(next);
      }, OPTIONS);
    } catch (e) {
      stopWatch();
      set("failed");
    }
  }

  function readOnce() {
    if (!geolocation) { set("failed"); return; }
    var id = ++request;
    set("locating");
    try {
      geolocation.getCurrentPosition(function (pos) {
        if (id !== request) return;
        if (document.visibilityState === "hidden") { stopAll(); return; }
        keep(pos);
        share(false, false);
        set("sorted");
      }, function (error) {
        if (id !== request) return;
        var next = errorState(error);
        if (next === "denied") { position = null; share(false, false); }
        set(next);
      }, OPTIONS);
    } catch (e) {
      set("failed");
    }
  }

  // A second tap, leaving a tab, the background, pagehide or Lista's «Quitar mi ubicación»: nothing is left.
  function stopAll() {
    stopWatch();
    endNotice();
    var had = position !== null;
    position = null;
    if (had) share(false, false);
    set("off");
  }

  // The map button is on from the tap that asks until it is turned off: explaining, searching or following.
  function mapOn() {
    return from === "map" && (state === "explain" || state === "locating" || state === "on");
  }

  /* ----------------------------- Controls ---------------------------- */
  function ask(control) {
    from = control;
    if (state === "locating") { render(); return; }
    if (!explained) {
      set("explain");
      focusAction("use");
      return;
    }
    go();
  }

  function go() {
    if (from === "map") startWatch();
    else readOnce();
  }

  function focusAction(name) {
    var root = from === "list" && near ? near : box;
    var el = root.querySelector('[data-locate-action="' + name + '"]');
    if (el) el.focus();
  }

  function returnFocus() {
    if (near && tab !== "map") {
      var el = near.querySelector('[data-locate-action="near"]');
      if (el) el.focus();
      return;
    }
    button.focus();
  }

  function onAction(name) {
    if (name === "use") { explained = true; go(); return; }
    if (name === "retry") { go(); return; }
    if (name === "near") { ask("list"); return; }
    if (name === "clear") { stopAll(); returnFocus(); return; }
    if (name === "not-now" || name === "close") {
      set(position ? "sorted" : "off");
      returnFocus();
    }
  }

  button.addEventListener("click", function () {
    if (mapOn()) { stopAll(); button.focus(); return; }
    ask("map");
  });

  [box, near].forEach(function (root) {
    if (!root) return;
    root.addEventListener("click", function (event) {
      var el = event.target && event.target.closest ? event.target.closest("[data-locate-action]") : null;
      if (el) onAction(el.getAttribute("data-locate-action"));
    });
  });

  /* ------------------------------ Render ----------------------------- */
  function set(next) {
    state = next;
    render();
  }

  function mapHtml() {
    if (from === "list") return "";
    switch (state) {
      case "explain": return message("explain", action("use", "use", true) + action("not-now", "notNow"));
      case "locating": return message("locating");
      case "on": return notice ? message("notice") : "";
      case "denied": return message("denied", action("close", "close"));
      case "failed": return message("failed", action("retry", "retry", true) + action("close", "close"));
      case "timeout": return message("timeout", action("retry", "retry", true) + action("close", "close"));
      default: return "";
    }
  }

  function listHtml() {
    if (position && state === "sorted") return message("sorted", action("clear", "clear"));
    if (from === "list") {
      switch (state) {
        case "explain": return message("explain", action("use", "use", true) + action("not-now", "notNow"));
        case "locating": return message("locating");
        case "denied": return message("denied", action("near", "near"));
        case "failed": return message("failed", action("retry", "retry", true));
        case "timeout": return message("timeout", action("retry", "retry", true));
      }
    }
    return action("near", "near", true);
  }

  function render() {
    var html = mapHtml();
    box.innerHTML = html;
    box.hidden = !html;
    button.setAttribute("aria-label", t(mapOn() ? "clear" : "show"));
    button.classList.toggle("is-active", mapOn());
    if (near) near.innerHTML = listHtml();
  }

  /* ------------------------------ Events ----------------------------- */
  // Any change of tab forgets everything: back on Map the button is off until it is tapped.
  document.addEventListener("celiacmap:app-tab", function (event) {
    if (event.detail === tab) return;
    tab = event.detail;
    stopAll();
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") stopAll();
  });
  window.addEventListener("pagehide", stopAll);
  // Not Capacitor's «pause»: Android also pauses the app while its own permission dialog is up, with the page still
  // visible, and that would cancel the reading the person just asked for (Galaxy A03). Going to the background and
  // locking the screen turn the page hidden, which visibilitychange covers.
  document.addEventListener("celiacmap:lang", render);

  render();
})();
