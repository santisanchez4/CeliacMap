/* =====================================================================
   CeliacMap — app-shell.js (app.html only; ADR-013)
   The bottom tab bar (Mapa · Lista · Sugerir · Más), the floating
   buttons over the map, the Filters panel and the status notices. The
   place sheet, the list and the legend are app-sheet.js; «Mi ubicación»
   is app-location.js, which learns the visible tab from
   celiacmap:app-tab. Without a connection it says whether the places on
   screen are the saved copy (with its date) or the copy expired
   (places-store.js). No location, storage or network here; Más in A8.
   ===================================================================== */
(function () {
  "use strict";

  var tabs = Array.prototype.slice.call(document.querySelectorAll(".app-tablist [role='tab']"));
  if (!tabs.length) return;

  var filters = document.getElementById("app-filters");
  var filtersButton = document.getElementById("app-fab-filters");
  var filtersClose = document.getElementById("app-filters-close");
  var listButton = document.getElementById("app-fab-list");
  var locateButton = document.getElementById("app-fab-locate");
  var status = document.getElementById("app-status");
  var statusTimer = null;
  var savedAt = null;

  function panelOf(tab) {
    return document.getElementById(tab.getAttribute("aria-controls"));
  }

  function tabNamed(name) {
    return tabs.filter(function (tab) { return tab.getAttribute("data-tab") === name; })[0];
  }

  function focusPanel(tab) {
    var target = panelOf(tab).querySelector("[data-app-focus]");
    if (target) target.focus();
  }

  function select(tab, focus) {
    if (tab.getAttribute("data-tab") !== "map") {
      closeFilters(false);
      closePlace();
    }
    tabs.forEach(function (each) {
      var on = each === tab;
      each.setAttribute("aria-selected", on ? "true" : "false");
      each.setAttribute("tabindex", on ? "0" : "-1");
      panelOf(each).hidden = !on;
    });
    if (focus === "tab") tab.focus();
    if (focus === "panel") focusPanel(tab);
    document.dispatchEvent(new CustomEvent("celiacmap:app-tab", { detail: tab.getAttribute("data-tab") }));
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener("click", function () {
      select(tab, tab.getAttribute("data-tab") === "map" ? null : "panel");
    });
    tab.addEventListener("keydown", function (event) {
      var next = null;
      if (event.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
      else if (event.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      select(next, "tab");
    });
  });

  // The place sheet lives in app-sheet.js; the shell only asks it to close.
  function closePlace() {
    document.dispatchEvent(new CustomEvent("celiacmap:app-close-place"));
  }

  /* ------------------------------ Filters ----------------------------- */
  function openFilters() {
    closePlace();
    filters.hidden = false;
    filtersButton.setAttribute("aria-expanded", "true");
    var title = filters.querySelector("[data-app-focus]");
    if (title) title.focus();
  }

  function closeFilters(returnFocus) {
    if (!filters || filters.hidden) return;
    filters.hidden = true;
    filtersButton.setAttribute("aria-expanded", "false");
    if (returnFocus) filtersButton.focus();
  }

  if (filters && filtersButton && filtersClose) {
    filtersButton.addEventListener("click", function () {
      if (filters.hidden) openFilters();
      else closeFilters(true);
    });
    filtersClose.addEventListener("click", function () { closeFilters(true); });
    filters.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeFilters(true);
    });
  }

  if (listButton) {
    listButton.addEventListener("click", function () { select(tabNamed("list"), "panel"); });
  }

  /* ------------------------------ Status ------------------------------ */
  function showStatus(name, ms) {
    if (!status) return;
    Array.prototype.forEach.call(status.querySelectorAll("[data-app-msg]"), function (msg) {
      msg.hidden = msg.getAttribute("data-app-msg") !== name;
    });
    status.hidden = false;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = null;
    if (ms) statusTimer = setTimeout(function () { status.hidden = true; statusTimer = null; }, ms);
  }

  // «Mi ubicación» closes the place sheet; the location itself is app-location.js.
  if (locateButton) locateButton.addEventListener("click", closePlace);

  function renderSavedDate() {
    var time = status && status.querySelector("[data-app-saved]");
    var core = window.CeliacMapCore;
    if (!time || savedAt === null) return;
    var date = new Date(savedAt);
    var en = core && core.lang() === "en";
    time.setAttribute("datetime", date.toISOString().slice(0, 10));
    time.textContent = date.toLocaleDateString(en ? "en-GB" : "es-UY", { day: "numeric", month: "long", year: "numeric" });
  }

  // No detail: nothing to show. «saved»: the copy is on screen, with its date. «expired»: the copy is past 30 days.
  var PLACES_NOTICE = { saved: "places-saved", expired: "places-expired" };
  document.addEventListener("celiacmap:app-places-error", function (event) {
    var reason = event.detail && event.detail.reason;
    savedAt = reason === "saved" ? event.detail.savedAt : null;
    renderSavedDate();
    showStatus(PLACES_NOTICE[reason] || "places-error", 0);
  });
  document.addEventListener("celiacmap:lang", renderSavedDate);
  // The connection came back and the places are current again (app-map.js, 1.0.2).
  document.addEventListener("celiacmap:app-places-online", function () {
    savedAt = null;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = null;
    if (status) status.hidden = true;
  });

  document.addEventListener("celiacmap:app-open-place", function () { closeFilters(false); });
  document.addEventListener("celiacmap:app-open-stack", function () { closeFilters(false); });
})();
