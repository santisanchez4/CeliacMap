/* =====================================================================
   CeliacMap — native.js (Android app only; the website never loads it)
   In app.html the Back button closes what is open, in the order a person
   expects: the place card, the filters, the keyboard, then back to the
   Map tab, and only then sends the app to the background. app.html#more
   opens on Más: the way back from the legal pages.
   On privacidad.html / terminos.html, «Volver» and Back return to Más:
   nothing in the app leads to the website's landing. Location and map
   run the same code as the website.
   ===================================================================== */
(function () {
  "use strict";

  var app = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (!app) return;

  var BACK_FROM_LEGAL = "app.html#more";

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

  if (document.querySelector(".legal-back")) {
    app.addListener("backButton", function () { window.location.replace(BACK_FROM_LEGAL); });
    return;
  }

  // Opening Más from the hash is not a keyboard move, but Chrome draws its focus ring on a focus made right after the page
  // loads. The heading keeps the focus (TalkBack starts there) without the ring until a key is pressed or it is left.
  function quietFocus() {
    var el = document.activeElement;
    if (!el || !el.hasAttribute || !el.hasAttribute("data-app-focus")) return;
    el.setAttribute("data-quiet-focus", "");
    function ring() {
      el.removeAttribute("data-quiet-focus");
      el.removeEventListener("blur", ring);
      document.removeEventListener("keydown", ring, true);
    }
    el.addEventListener("blur", ring);
    document.addEventListener("keydown", ring, true);
  }

  if (window.location.hash === "#more" && clickIf("app-tab-more", function () { return true; })) {
    quietFocus();
    window.history.replaceState(null, "", window.location.pathname);
  }
  app.addListener("backButton", function () {
    if (!closeAppShell()) app.minimizeApp();
  });
})();
