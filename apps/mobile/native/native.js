/* =====================================================================
   CeliacMap — native.js (Android app only; the website never loads it)
   The Back button closes what is open, in the order a person expects,
   before sending the app to the background. In app.html: the place card, the filters,
   then the keyboard, then back to the Map tab. Nothing else is native:
   location, map and chat run the same code as the website.
   ===================================================================== */
(function () {
  "use strict";

  var app = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (!app) return;

  function clickIf(id, isOpen) {
    var el = document.getElementById(id);
    if (!el || !isOpen(el)) return false;
    el.click();
    return true;
  }

  function closeKeyboard() {
    var el = document.activeElement;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return false;
    el.blur();
    return true;
  }

  function closeAppShell() {
    var place = document.getElementById("app-place");
    if (place && !place.hidden && clickIf("app-place-close", function () { return true; })) return true;
    var filters = document.getElementById("app-filters");
    if (filters && !filters.hidden && clickIf("app-filters-close", function () { return true; })) return true;
    if (closeKeyboard()) return true;
    return clickIf("app-tab-map", function (el) { return el.getAttribute("aria-selected") !== "true"; });
  }

  function closeSitePanels() {
    var chat = document.getElementById("chat-panel");
    if (chat && !chat.hidden && clickIf("chat-panel-close", function () { return true; })) return true;

    var place = document.getElementById("place-panel");
    if (place && place.classList.contains("is-open") && clickIf("place-panel-close", function () { return true; })) return true;

    return clickIf("map-expand", function (el) { return el.getAttribute("aria-expanded") === "true"; });
  }

  app.addListener("backButton", function () {
    if (!closeAppShell() && !closeSitePanels()) app.minimizeApp();
  });
})();
