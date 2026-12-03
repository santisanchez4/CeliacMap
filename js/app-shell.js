/* =====================================================================
   CeliacMap — app-shell.js (app.html only; ADR-013)
   The bottom tab bar (Mapa · Lista · Sugerir · Más) and the floating
   buttons over the map. No location, storage or network: «Mi ubicación»
   arrives in A6, the list and the place sheet in A5, Más in A8.
   ===================================================================== */
(function () {
  "use strict";

  var tabs = Array.prototype.slice.call(document.querySelectorAll(".app-tablist [role='tab']"));
  if (!tabs.length) return;

  var STATUS_MS = 4000;
  var filters = document.getElementById("app-filters");
  var filtersButton = document.getElementById("app-fab-filters");
  var filtersClose = document.getElementById("app-filters-close");
  var listButton = document.getElementById("app-fab-list");
  var locateButton = document.getElementById("app-fab-locate");
  var status = document.getElementById("app-status");
  var statusTimer = null;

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
    if (tab.getAttribute("data-tab") !== "map") closeFilters(false);
    tabs.forEach(function (each) {
      var on = each === tab;
      each.setAttribute("aria-selected", on ? "true" : "false");
      each.setAttribute("tabindex", on ? "0" : "-1");
      panelOf(each).hidden = !on;
    });
    if (focus === "tab") tab.focus();
    if (focus === "panel") focusPanel(tab);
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

  function openFilters() {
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

  if (locateButton && status) {
    locateButton.addEventListener("click", function () {
      status.hidden = false;
      if (statusTimer) clearTimeout(statusTimer);
      statusTimer = setTimeout(function () { status.hidden = true; statusTimer = null; }, STATUS_MS);
    });
  }
})();
