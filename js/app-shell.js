/* =====================================================================
   CeliacMap — app-shell.js (app.html only; ADR-013)
   The bottom tab bar (Mapa · Lista · Sugerir · Más), the floating
   buttons over the map, the legend of the two pin shapes and the short
   card of a tapped pin (its full sheet is A5). No location, storage or
   network: «Mi ubicación» arrives in A6, the list in A5, Más in A8.
   ===================================================================== */
(function () {
  "use strict";

  var tabs = Array.prototype.slice.call(document.querySelectorAll(".app-tablist [role='tab']"));
  if (!tabs.length) return;

  var core = window.CeliacMapCore;
  var STATUS_MS = 4000;
  var filters = document.getElementById("app-filters");
  var filtersButton = document.getElementById("app-fab-filters");
  var filtersClose = document.getElementById("app-filters-close");
  var listButton = document.getElementById("app-fab-list");
  var locateButton = document.getElementById("app-fab-locate");
  var status = document.getElementById("app-status");
  var place = document.getElementById("app-place");
  var placeName = document.getElementById("app-place-name");
  var placeBody = document.getElementById("app-place-body");
  var placeClose = document.getElementById("app-place-close");
  var statusTimer = null;
  var currentPlace = null;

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

  /* ------------------------ Pin shapes and legend --------------------- */
  // The same two shapes as the map pins (app-pins.js): square «100» and circle with a dot; «!» for a warning.
  function pinMark(group, warning) {
    var cls = "app-pin app-pin--" + group + (warning ? " app-pin--warning" : "");
    var glyph = warning ? "!" : group === "dedicated" ? "100" : "";
    return '<span class="' + cls + '" aria-hidden="true">' + glyph + "</span>";
  }

  function legendHtml() {
    var safety = core.LABELS.safety;
    var l = core.lang();
    function item(mark, title, text) {
      return '<li class="app-legend-item">' + mark + '<div><strong>' + core.esc(title) + "</strong>" +
        '<p class="app-legend-scope">' + core.esc(text) + "</p></div></li>";
    }
    return '<ul class="app-legend-list">' +
      item(pinMark("dedicated", false), safety.gluten_free_100[l], core.scopeText("gluten_free_100")) +
      item(pinMark("options", false), safety.options_available[l], core.scopeText("options_available")) +
      item(pinMark("options", true), core.tr("Reportado por la comunidad", "Reported by the community"),
        core.tr("Hace poco alguien reportó un problema en este lugar. Consultá en el lugar antes de ir. " +
          "El «!» rojo va en la forma de su etiqueta.",
          "Someone recently reported a problem at this place. Check with the venue before you go. " +
          "The red «!» keeps the shape of its label.")) +
      "</ul>";
  }

  function renderLegends() {
    if (!core) return;
    Array.prototype.forEach.call(document.querySelectorAll("[data-app-legend]"), function (node) {
      node.innerHTML = legendHtml();
    });
  }

  /* ---------------------------- Tapped pin ---------------------------- */
  function renderPlace() {
    var p = currentPlace;
    var l = core.lang();
    var group = core.safetyGroup(p.safety_level) === "gluten_free_100" ? "dedicated" : "options";
    var category = (core.LABELS.category[p.category] && core.LABELS.category[p.category][l]) || p.category || "";
    var meta = [category, p.city].filter(Boolean).map(core.esc).join(" · ");
    placeName.textContent = p.name || "";
    placeBody.innerHTML =
      (meta ? '<p class="app-place-meta">' + meta + "</p>" : "") +
      '<p class="app-place-label">' + pinMark(group, core.hasWarning(p)) +
        "<strong>" + core.esc(core.safetyText(p.safety_level)) + "</strong></p>" +
      '<p class="app-legend-scope">' + core.esc(core.scopeText(p.safety_level)) + "</p>" +
      core.warningHtml(p);
  }

  function openPlace(p) {
    if (!core || !place || !p) return;
    closeFilters(false);
    currentPlace = p;
    renderPlace();
    place.hidden = false;
    placeName.focus();
  }

  function closePlace() {
    if (!place || place.hidden) return;
    place.hidden = true;
    currentPlace = null;
  }

  if (place && placeClose) {
    placeClose.addEventListener("click", closePlace);
    place.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closePlace();
    });
    document.addEventListener("celiacmap:app-open-place", function (event) { openPlace(event.detail); });
    document.addEventListener("celiacmap:app-close-place", closePlace);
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

  if (locateButton) {
    locateButton.addEventListener("click", function () {
      closePlace();
      showStatus("locate", STATUS_MS);
    });
  }

  document.addEventListener("celiacmap:app-places-error", function () { showStatus("places-error", 0); });

  document.addEventListener("celiacmap:lang", function () {
    renderLegends();
    if (currentPlace && place && !place.hidden) renderPlace();
  });

  renderLegends();
})();
