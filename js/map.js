/* =====================================================================
   CeliacMap — js/map.js
   Real interactive map (Leaflet) backed by Supabase.
   - Fetches APPROVED places via the Supabase REST API (anon key).
   - Renders brand-colored markers with bilingual popups.
   - Wires the category chips (Todos / Restaurantes / Cafés / Comercios).
   Degrades gracefully: if Leaflet/config/data are unavailable, the map
   container simply shows a status message and the rest of the page works.
   ===================================================================== */
(function () {
  "use strict";

  var cfg = window.CELIACMAP_CONFIG || {};
  // Labels, the safety rule, search, filters and the place details live in js/map-core.js,
  // shared with the app map.
  var core = window.CeliacMapCore;
  // #cm-map, not #map: the <section id="map"> is the nav anchor; using #map here
  // returned the section (first match) and made Leaflet size/click the whole section.
  var mapEl = document.getElementById("cm-map");
  if (!mapEl || typeof L === "undefined" || !core) return;
  var statusEl = document.getElementById("map-status");
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  function motion(seconds) { return reducedMotion.matches ? { animate: false, duration: 0 } : { duration: seconds }; }
  var returnFocusEl = null;
  var previousView = null;
  var panelExpanded = false;
  var LABELS = core.LABELS, lang = core.lang, tr = core.tr, esc = core.esc, normalize = core.normalize;
  var nameScore = core.nameScore, safetyGroup = core.safetyGroup, safetyBadgeClass = core.safetyBadgeClass;
  var safetyText = core.safetyText, hasWarning = core.hasWarning;

  function setStatus(key) {
    if (!statusEl) return;
    if (!key) {
      statusEl.classList.remove("is-visible");
      statusEl.textContent = "";
      return;
    }
    statusEl.textContent = LABELS.status[key][lang()];
    statusEl.classList.add("is-visible");
  }

  /* ------------------------------ Map ------------------------------- */
  // Centered on the Río de la Plata to frame both Montevideo and Buenos Aires.
  var map = L.map(mapEl, { scrollWheelZoom: false, zoomAnimation: !reducedMotion.matches, fadeAnimation: !reducedMotion.matches }).setView([-34.75, -57.4], 6);

  // The Río de la Plata core (Montevideo + the Buenos Aires metro, Tigre to
  // Pilar). frameVisible() uses this as the default view, so outlier cities
  // (Córdoba, Mendoza, Mar del Plata, Patagonia, …) don't blow out the zoom
  // and collapse the city clusters into unclickable blobs.
  var CITY_BOUNDS = L.latLngBounds([
    [-34.9011, -56.1645], // Montevideo
    [-34.6037, -58.3816], // Buenos Aires (CABA)
    [-34.4167, -58.5833], // Tigre (extremo norte GBA)
    [-34.4670, -58.9170]  // Pilar (extremo oeste GBA)
  ]);

  // CartoDB Positron ("light_all"). The ?key= (domain-restricted, see config.js)
  // clears the "API KEY REQUIRED" watermark CARTO now stamps on unkeyed tiles.
  // Attribution for OpenStreetMap + CARTO is required by the free tier — keep it.
  L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=" +
      cfg.CARTO_BASEMAP_KEY,
    {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
        '&copy; <a href="https://carto.com/attributions">CARTO</a>',
      maxZoom: 19
    }
  ).addTo(map);

  // Don't hijack page scroll until the user interacts with the map.
  map.on("focus", function () { map.scrollWheelZoom.enable(); });
  map.on("blur", function () { map.scrollWheelZoom.disable(); });

  function safetyClass(level) {
    return safetyGroup(level) === "gluten_free_100" ? "cm-marker--dedicated" : "cm-marker--options";
  }

  function icon(place, selected) {
    var level = place && place.safety_level;
    return L.divIcon({
      className: "cm-pin",
      html: '<span class="cm-marker ' + safetyClass(level) + (hasWarning(place) ? " cm-marker--warning" : "") +
        (selected ? " is-selected" : "") + '"></span>',
      iconSize: [selected ? 28 : 18, selected ? 28 : 18],
      iconAnchor: [selected ? 14 : 9, selected ? 14 : 9],
      popupAnchor: [0, -10]
    });
  }

  /* --------------------------- Side panel --------------------------- */
  var panelEl = document.getElementById("place-panel");
  var panelBody = document.getElementById("place-panel-body");
  var panelClose = document.getElementById("place-panel-close");
  var panelAvailable = !!(panelEl && panelBody);

  function openPanel(p) {
    panelBody.innerHTML = core.panelHtml(p, nearbyDistance(p));
    var expand = document.createElement("button");
    expand.type = "button";
    expand.className = "detail-expand";
    expand.textContent = tr("Ver información completa", "View full details");
    expand.setAttribute("aria-expanded", String(panelExpanded));
    expand.hidden = panelExpanded;
    expand.addEventListener("click", function () {
      panelExpanded = true;
      panelEl.classList.add("is-expanded");
      expand.hidden = true;
      if (selectedEntry) frameSelectedEntry(selectedEntry);
      panelEl.focus({ preventScroll: true });
    });
    panelBody.appendChild(expand);
    panelEl.classList.toggle("is-expanded", panelExpanded);
    panelEl.classList.add("is-open");
    panelEl.inert = false;
    panelEl.setAttribute("aria-hidden", "false");
    if (window.CeliacMapPlaceActions) window.CeliacMapPlaceActions.mount(panelBody, p);
    try {
      document.dispatchEvent(new CustomEvent("celiacmap:panel-open", { detail: p.id }));
    } catch (e) {}
  }

  function closePanel() {
    if (!panelAvailable) return;
    var wasOpen = panelEl.classList.contains("is-open");
    panelEl.classList.remove("is-open");
    panelEl.inert = true;
    panelEl.setAttribute("aria-hidden", "true");
    // Counterpart of celiacmap:panel-open, so js/chat.js can bring its FAB back.
    // Only when it actually closed: closePanel also runs on every map click / Escape.
    if (wasOpen) {
      if (selectedEntry) {
        var previousEntry = selectedEntry;
        selectedEntry = null;
        paintMarker(previousEntry, false);
      }
      syncTop3();
      try { document.dispatchEvent(new CustomEvent("celiacmap:panel-close")); } catch (e) {}
      if (panelEl.contains(document.activeElement)) {
        (returnFocusEl && returnFocusEl.isConnected && returnFocusEl.getClientRects().length ? returnFocusEl : mapEl).focus({ preventScroll: true });
      }
    }
  }

  // Open the side panel; fall back to the Leaflet popup if anything fails.
  function showDetails(p, marker) {
    if (panelAvailable) {
      try {
        openPanel(p);
        return;
      } catch (e) {
        /* fall through to popup */
      }
    }
    if (!marker.getPopup()) marker.bindPopup(core.popupHtml(p));
    marker.openPopup();
  }

  if (panelAvailable) {
    panelClose.addEventListener("click", function () {
      closePanel();
      if (previousView) map.setView(previousView.center, previousView.zoom, { animate: false });
    });
    // Close on background map click (Leaflet does not fire this for markers).
    map.on("click", closePanel);
    // Close on click anywhere outside the panel and outside the map.
    document.addEventListener("click", function (e) {
      if (!panelEl.classList.contains("is-open")) return;
      // Selecting a marker swaps its icon (setIcon), replacing the node that was
      // clicked: its target is already detached by the time the click gets here.
      if (!e.target.isConnected) return;
      if (panelEl.contains(e.target) || mapEl.contains(e.target) || e.target.closest(".map-explore-tools")) return;
      // Links that open a place from elsewhere on the page (chat replies, "La voz de la comunidad" cards)
      // dispatch celiacmap:open-place; their own click must not be read as an outside click.
      if (e.target.closest && e.target.closest(".chat-place-link, .review-place, .mt3-name, .nearby-place")) return;
      closePanel();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && panelEl.classList.contains("is-open")) {
        closePanel();
        if (previousView) map.setView(previousView.center, previousView.zoom, { animate: false });
      }
    });
  }

  /* --------------------------- Markers ------------------------------ */
  var entries = [];                       // { marker, category, name, city }
  var visible = L.layerGroup();
  visible.addTo(map);
  var currentCategory = "all";
  var currentCity = "all";
  var currentSafety = "all";
  var currentQuery = "";
  var selectedEntry = null;
  var workspace = document.querySelector(".map-demo");
  workspace.id = "map-workspace";
  var expandButton = document.getElementById("map-expand");
  var expanded = false;
  var expandedScroll = null;
  var isolatedNodes = [];
  panelEl.inert = true;

  function syncExpandButton() {
    expandButton.textContent = expanded ? tr("Reducir mapa", "Exit expanded map") : tr("Expandir mapa", "Expand map");
    expandButton.setAttribute("aria-expanded", String(expanded));

  }

  function setExpanded(open) {
    if (expanded === open) return;
    expanded = open;
    workspace.classList.toggle("is-map-expanded", open);
    if (open) {
      document.dispatchEvent(new CustomEvent("celiacmap:map-expand"));
      expandedScroll = { x: window.scrollX || 0, y: window.scrollY || 0 };
      document.body.style.setProperty("--map-scroll-top", -expandedScroll.y + "px");
      workspace.setAttribute("role", "dialog");
      workspace.setAttribute("aria-modal", "true");
      workspace.setAttribute("aria-label", tr("Explorar el mapa", "Explore the map"));
      // Isolate siblings at every ancestor without making the map itself inert.
      for (var node = workspace; node && node !== document.body; node = node.parentElement) {
        Array.prototype.forEach.call(node.parentElement.children, function (sibling) {
          if (sibling !== node && !sibling.hasAttribute("inert")) {
            sibling.setAttribute("inert", "");
            isolatedNodes.push(sibling);
          }
        });
      }
    } else {
      isolatedNodes.forEach(function (node) { node.removeAttribute("inert"); });
      isolatedNodes = [];
      workspace.removeAttribute("role");
      workspace.removeAttribute("aria-modal");
      workspace.removeAttribute("aria-label");
    }
    document.body.classList.toggle("map-expanded-open", open);
    if (!open && expandedScroll) {
      var behavior = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = "auto";
      window.scrollTo(expandedScroll.x, expandedScroll.y);
      document.documentElement.style.scrollBehavior = behavior;
      document.body.style.removeProperty("--map-scroll-top");
      expandedScroll = null;
    }
    syncExpandButton();
    map.invalidateSize({ pan: false });
    if (selectedEntry && panelEl.classList.contains("is-open")) frameSelectedEntry(selectedEntry);
    expandButton.focus({ preventScroll: true });
  }
  expandButton.addEventListener("click", function () { setExpanded(!expanded); });
  workspace.addEventListener("keydown", function (event) {
    if (!expanded) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      if (panelEl.classList.contains("is-open")) closePanel();
      else setExpanded(false);
    }
    if (event.key === "Tab") {
      var nodes = Array.prototype.filter.call(workspace.querySelectorAll("button, a[href], input, select, summary, [tabindex='0']"), function (node) {
        return !node.disabled && !node.closest("[inert]") && node.getClientRects().length;
      });
      var first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  document.querySelector(".map-explore-tools").hidden = false;

  var searchInput = document.getElementById("place-search");
  var searchClear = document.getElementById("search-clear");
  var citySelect = document.getElementById("city-select");
  var countEl = document.getElementById("map-result-count");
  var suggestEl = document.getElementById("search-suggest");

  document.addEventListener("celiacmap:chat-open", function () { closePanel(); });

  function resetFilters() {
    currentCategory = currentCity = currentSafety = "all";
    currentQuery = "";
    citySelect.value = "all";
    searchInput.value = "";
    searchClear.hidden = true;
    closeSuggest();
    Array.prototype.forEach.call(document.querySelectorAll("[data-category], [data-safety]"), function (button) {
      var on = (button.getAttribute("data-category") || button.getAttribute("data-safety")) === "all";
      button.classList.toggle(button.hasAttribute("data-safety") ? "is-active" : "chip-active", on);
      button.setAttribute("aria-pressed", String(on));
    });
    refresh();
  }
  document.getElementById("reset-filters").addEventListener("click", function () { resetFilters(); frameVisible(); });
  document.getElementById("apply-filters").addEventListener("click", function () {
    document.getElementById("explorer-filters").open = false;
    frameVisible();
    document.querySelector("#explorer-filters summary").focus();
  });
  function translateExplorer() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-explorer-es]"), function (node) {
      node.textContent = node.getAttribute("data-explorer-" + lang());
    });
    var texts = [
      [".map-legend li:first-child span:last-child", "Espacio 100% sin gluten", "100% gluten-free venue"],
      [".map-legend li:nth-child(2) span:last-child", "Tiene opciones sin gluten", "Has gluten-free options"],
      [".map-legend li:nth-child(3) span:last-child", "Reportado por la comunidad: consultá antes de ir", "Reported by the community: check before you go"]
    ];
    texts.forEach(function (item) { var node = document.querySelector(item[0]); if (node) node.textContent = tr(item[1], item[2]); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-safety]"), function (button) {
      var level = button.getAttribute("data-safety");
      button.textContent = level === "all" ? tr("Todos los niveles", "All levels") : safetyText(level);
    });
    document.querySelector(".map-safety-chips").setAttribute("aria-label", tr("Información sin gluten", "Gluten-free information"));
    panelClose.setAttribute("aria-label", tr("Volver al mapa", "Back to map"));
    panelEl.setAttribute("aria-label", tr("Detalle del lugar", "Place details"));
    syncExpandButton();
  }
  translateExplorer();

  // A marker passes when it satisfies all the filters at once.
  function matches(e) {
    return core.matchesFilters(e, { category: currentCategory, city: currentCity, safety: currentSafety, query: currentQuery });
  }

  function shownMarkers() {
    var out = [];
    entries.forEach(function (e) { if (matches(e)) out.push(e.marker); });
    return out;
  }

  // The result count only surfaces while actively searching (>= 2 chars).
  function updateCount(n) {
    if (!countEl) return;
    if (currentQuery.length < 2) {
      countEl.hidden = true;
      countEl.textContent = "";
      countEl.classList.remove("is-empty");
      return;
    }
    var l = lang();
    countEl.hidden = false;
    if (n === 0) {
      countEl.textContent = LABELS.controls.noResults[l];
      countEl.classList.add("is-empty");
    } else {
      var word = n === 1 ? LABELS.controls.result[l] : LABELS.controls.results[l];
      countEl.textContent = n + " " + word;
      countEl.classList.remove("is-empty");
    }
  }

  function markerLabel(p) {
    return p.name + " · " + (LABELS.category[p.category] ? LABELS.category[p.category][lang()] : "") +
      " · " + safetyText(p.safety_level) + (hasWarning(p) ? tr(" · Reportado por la comunidad", " · Community report") : "");
  }

  function labelMarker(entry) {
    var element = entry.marker.getElement && entry.marker.getElement();
    if (!element) return;
    element.setAttribute("aria-label", markerLabel(entry.place));
    element.setAttribute("title", markerLabel(entry.place));
    element.setAttribute("aria-pressed", String(selectedEntry === entry));
    if (entry.marker.setZIndexOffset) entry.marker.setZIndexOffset(selectedEntry === entry ? 1000 : 0);
  }

  function paintMarker(entry, selected) {
    entry.marker.setIcon(icon(entry.place, selected));
    labelMarker(entry);
  }

  function frameSelectedEntry(entry) {
    var right = 0;
    var bottom = 0;
    var top = 0;
    if (panelAvailable && panelEl.classList.contains("is-open")) {
      // Use layout dimensions: the drawer's bounding rect is still moving
      // during its opening transition, but its final width/height is known.
      if (window.matchMedia("(max-width: 767px)").matches) {
        var rect = mapEl.getBoundingClientRect();
        var sheetTop = window.innerHeight - panelEl.offsetHeight;
        top = Math.max(0, -rect.top);
        bottom = Math.max(0, rect.bottom - sheetTop);
        bottom = Math.min(bottom, Math.max(0, rect.height - top - 80));
      } else {
        right = panelEl.offsetWidth;
      }
    }
    var point = entry.marker.getLatLng();
    map.flyToBounds([point, point], Object.assign(motion(0.45), {
      maxZoom: Math.max(map.getZoom(), 16),
      paddingTopLeft: [32, top + 32],
      paddingBottomRight: [right + 32, bottom + 32]
    }));
  }

  function selectEntry(entry, focusPanel) {
    if (!entry) return;
    clearTimeout(searchTimer);
    if (!panelEl.classList.contains("is-open")) previousView = { center: map.getCenter(), zoom: map.getZoom() };
    returnFocusEl = document.activeElement;
    panelExpanded = false;
    var previousEntry = selectedEntry;
    selectedEntry = entry;
    if (previousEntry && previousEntry !== entry) paintMarker(previousEntry, false);
    paintMarker(entry, true);
    map.invalidateSize();
    showDetails(entry.place, entry.marker);
    frameSelectedEntry(entry);
    try { document.dispatchEvent(new CustomEvent("celiacmap:place-selected", { detail: entry.place })); } catch (e) {}
    if (focusPanel && panelEl) panelEl.focus({ preventScroll: true });
    syncTop3();
  }

  function syncTop3() {
    Array.prototype.forEach.call(document.querySelectorAll(".mt3-name[data-map-place]"), function (button) {
      button.setAttribute("aria-pressed", String(!!selectedEntry && button.getAttribute("data-map-place") === selectedEntry.place.id));
    });
  }
  document.addEventListener("celiacmap:ranking-render", syncTop3);
  ["mouseover", "mouseout", "focusin", "focusout"].forEach(function (type) {
    document.addEventListener(type, function (event) {
      var button = event.target.closest && event.target.closest("[data-map-place]");
      if (!button) return;
      entries.forEach(function (entry) {
        if (entry.place.id === button.getAttribute("data-map-place")) highlightMarker(entry, type === "mouseover" || type === "focusin");
      });
    });
  });

  // Re-apply category + city + search to the marker layer.
  function refresh() {
    closeSuggest();
    var shown = [];
    entries.forEach(function (e) {
      var include = matches(e);
      if (include) { if (!visible.hasLayer(e.marker)) visible.addLayer(e.marker); shown.push(e); }
      else if (visible.hasLayer(e.marker)) visible.removeLayer(e.marker);
    });
    if (selectedEntry && !matches(selectedEntry)) {
      closePanel();
      selectedEntry = null;
    }
    updateCount(shown.length);
    if (nearbyState === "results") renderNearby();
    return shown.length;
  }

  function frameVisible() {
    map.invalidateSize();
    var shown = shownMarkers();
    var isDefaultView =
      currentCategory === "all" && currentCity === "all" && currentSafety === "all" && currentQuery.length < 2;
    if (isDefaultView) {
      // Coverage now spans Tucumán to Patagonia; fitting every marker zooms out
      // past the region (most of South America on a phone) and collapses the
      // city clusters into unclickable blobs. The default view frames the Río
      // de la Plata core — picking a city or searching reframes to the rest.
      map.fitBounds(CITY_BOUNDS, { padding: [30, 30] });
    } else if (shown.length) {
      map.fitBounds(L.featureGroup(shown).getBounds().pad(0.2), { maxZoom: 14 });
    } else if (currentCity === "all") {
      map.fitBounds(CITY_BOUNDS, { padding: [40, 40] });
    }
  }

  // Reframe once when the map first scrolls into view (handles init-below-fold),
  // and keep the size correct on window resize.
  if ("IntersectionObserver" in window) {
    var framedOnce = false;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (en) {
        if (en.isIntersecting && !framedOnce) {
          framedOnce = true;
          frameVisible();
          io.disconnect();
        }
      });
    }, { threshold: 0.15 });
    io.observe(mapEl);
  }
  var resizeTimer;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      map.invalidateSize();
      if (selectedEntry && panelAvailable && panelEl.classList.contains("is-open")) frameSelectedEntry(selectedEntry);
    }, 200);
  });

  // Re-render the dynamic count text when the page language toggles.
  document.addEventListener("celiacmap:lang", function () {
    updateCount(shownMarkers().length);
    translateExplorer();
    entries.forEach(labelMarker);
    if (selectedEntry && panelEl && panelEl.classList.contains("is-open")) openPanel(selectedEntry.place);
  });

  /* ----------------------------- Chips ------------------------------ */
  var chips = Array.prototype.slice.call(document.querySelectorAll(".map-chips .chip"));
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      chips.forEach(function (c) {
        c.classList.remove("chip-active");
        c.setAttribute("aria-pressed", "false");
      });
      chip.classList.add("chip-active");
      chip.setAttribute("aria-pressed", "true");
      currentCategory = chip.getAttribute("data-category") || "all";
      refresh();
      frameVisible();
    });
  });

  var safetyChips = Array.prototype.slice.call(document.querySelectorAll(".map-safety-chips .safety-chip"));
  safetyChips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      safetyChips.forEach(function (c) {
        c.classList.remove("is-active");
        c.setAttribute("aria-pressed", "false");
      });
      chip.classList.add("is-active");
      chip.setAttribute("aria-pressed", "true");
      currentSafety = chip.getAttribute("data-safety") || "all";
      refresh();
      frameVisible();
    });
  });

  document.addEventListener("celiacmap:open-place", function (event) {
    var id = event.detail && event.detail.id;
    if (!id) return;
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].place.id === id) {
        if (!matches(entries[i])) resetFilters();
        // The map itself, centered: the section heading would leave the map and its detail card half below the fold.
        (document.querySelector("#map .map-wrap") || document.getElementById("map"))
          .scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "center" });
        selectEntry(entries[i], true);
        return;
      }
    }
  });

  document.addEventListener("celiacmap:explore", function (event) {
    workspace.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "start" });
    mapEl.focus({ preventScroll: true });
    if (event.detail.action === "nearby") {
      startNearby();
      return;
    }
    if (event.detail.action === "dedicated") {
      resetFilters();
      document.querySelector('[data-safety="gluten_free_100"]').click();
      document.getElementById("explorer-filters").open = true;
    }
  });

  /* ------------------------- City selector -------------------------- */
  if (citySelect) {
    citySelect.addEventListener("change", function () {
      currentCity = citySelect.value || "all";
      refresh();
      var opt = citySelect.options[citySelect.selectedIndex];
      var lat = opt ? parseFloat(opt.getAttribute("data-lat")) : NaN;
      var lng = opt ? parseFloat(opt.getAttribute("data-lng")) : NaN;
      var zoom = opt ? parseInt(opt.getAttribute("data-zoom"), 10) : NaN;
      map.invalidateSize();
      if (currentCity !== "all" && isFinite(lat) && isFinite(lng)) {
        map.flyTo([lat, lng], isFinite(zoom) ? zoom : 13, motion(0.8));
      } else {
        frameVisible();
      }
    });
  }

  /* ----------------------- Search + autocomplete -------------------- */
  // Filter the markers instantly on every keystroke, then (debounced) fit the
  // map to the matches so the results are actually visible — otherwise, at the
  // zoomed-out overview, filtered markers stay tiny dots and search looks inert.
  var searchTimer;
  var suggItems = [];   // [{ entry, el }]
  var activeIdx = -1;

  function closeSuggest() {
    suggItems.forEach(function (item) { highlightMarker(item.entry, false); });
    if (!suggestEl) return;
    suggestEl.hidden = true;
    suggestEl.innerHTML = "";
    suggItems = [];
    activeIdx = -1;
    if (searchInput) {
      searchInput.setAttribute("aria-expanded", "false");
      searchInput.removeAttribute("aria-activedescendant");
    }
  }

  function selectSuggestion(entry) {
    clearTimeout(searchTimer);          // don't let the debounced fit override us
    closeSuggest();
    selectEntry(entry, true);
  }

  function setActive(idx) {
    if (!suggItems.length) return;
    if (idx < 0) idx = suggItems.length - 1;
    if (idx >= suggItems.length) idx = 0;
    suggItems.forEach(function (it, i) {
      var on = i === idx;
      it.el.classList.toggle("is-active", on);
      highlightMarker(it.entry, on);
      if (on) it.el.setAttribute("aria-selected", "true");
      else it.el.removeAttribute("aria-selected");
    });
    activeIdx = idx;
    searchInput.setAttribute("aria-activedescendant", suggItems[idx].el.id);
    if (suggItems[idx].el.scrollIntoView) {
      suggItems[idx].el.scrollIntoView({ block: "nearest" });
    }
  }

  function highlightMarker(entry, active) {
    var element = entry.marker.getElement && entry.marker.getElement();
    if (element) element.classList.toggle("is-highlighted", active);
    if (entry.marker.setZIndexOffset) entry.marker.setZIndexOffset(active || selectedEntry === entry ? 1000 : 0);
  }

  // Build the dropdown from the already-loaded markers (no extra API calls),
  // ranked by fuzzy score so the closest name comes first.
  function renderSuggest() {
    if (!suggestEl) return;
    if (currentQuery.length < 2) { closeSuggest(); return; }
    var l = lang();
    var scored = [];
    for (var i = 0; i < entries.length; i++) {
      if (!matches(entries[i])) continue;
      var sc = nameScore(currentQuery, entries[i].name);
      if (sc !== null) scored.push({ entry: entries[i], score: sc });
    }
    if (!scored.length) { closeSuggest(); return; }
    scored.sort(function (a, b) { return b.score - a.score; });
    var found = scored.slice(0, 8).map(function (x) { return x.entry; });

    suggestEl.innerHTML = "";
    suggItems = found.map(function (entry, idx) {
      var cat = (LABELS.category[entry.category] && LABELS.category[entry.category][l]) || entry.category;
      var meta = [entry.city, cat].filter(Boolean).join(" · ");
      var li = document.createElement("li");
      li.className = "map-suggest-item";
      li.id = "suggest-" + idx;
      li.setAttribute("role", "option");
      li.innerHTML =
        '<span class="map-suggest-name">' + esc(entry.place.name) + "</span>" +
        '<span class="map-suggest-meta">' + esc(meta) + "</span>";
      li.addEventListener("click", function (e) {
        // Stop the panel's outside-click handler from closing what we open.
        e.stopPropagation();
        selectSuggestion(entry);
      });
      li.addEventListener("mouseenter", function () { setActive(idx); });
      suggestEl.appendChild(li);
      return { entry: entry, el: li };
    });
    activeIdx = -1;
    suggestEl.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
  }

  function onSearch() {
    currentQuery = normalize(searchInput.value);
    if (searchClear) searchClear.hidden = searchInput.value.length === 0;
    refresh();
    renderSuggest();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(frameVisible, 280);
  }

  if (searchInput) {
    searchInput.addEventListener("input", onSearch);
    searchInput.addEventListener("keydown", function (e) {
      if (suggestEl && !suggestEl.hidden) {
        if (e.key === "ArrowDown") { e.preventDefault(); setActive(activeIdx + 1); return; }
        if (e.key === "ArrowUp") { e.preventDefault(); setActive(activeIdx - 1); return; }
        if (e.key === "Enter" && activeIdx >= 0 && suggItems[activeIdx]) {
          e.preventDefault();
          selectSuggestion(suggItems[activeIdx].entry);
          return;
        }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSuggest(); return; }
      }
    });
  }
  if (searchClear) {
    searchClear.addEventListener("click", function () {
      searchInput.value = "";
      currentQuery = "";
      searchClear.hidden = true;
      closeSuggest();
      refresh();
      frameVisible();
      searchInput.focus();
    });
  }
  // Close the dropdown when clicking outside the search field.
  document.addEventListener("click", function (e) {
    if (!suggestEl || suggestEl.hidden) return;
    if (e.target === searchInput || suggestEl.contains(e.target)) return;
    closeSuggest();
  });

  /* --------------------------- Cerca mío ----------------------------- */
  // One reading per tap, kept only in this closure: never stored, never sent
  // (not to Supabase, not to the chat, not in events or the DOM). It is
  // reused for 60 s and dropped as soon as the page is hidden.
  var NEARBY_REUSE_MS = 60000;
  var NEARBY_LIMIT = 10;
  var geo = window.CeliacGeo;
  var nearbyButton = document.getElementById("nearby-button");
  var nearbyEl = document.getElementById("nearby");
  var nearbyPosition = null;
  var nearbyRequest = 0;
  var nearbyRadius = 5;
  var nearbyExplained = false;
  var nearbyState = null;
  var placesLoaded = false;

  // A shared link, https://celiacmap.org/?lugar=<id> (ADR-014): once the places load, open that one. The parameter
  // leaves the address bar so a reload does not open it again; only a uuid is read.
  function linkedPlaceId() {
    var loc = window.location;
    var m = loc && /[?&]lugar=([^&#]*)/.exec(loc.search || "");
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return ""; }
  }
  function openLinkedPlace() {
    var id = linkedPlaceId();
    if (id === null) return;
    var loc = window.location;
    if (window.history && window.history.replaceState) {
      try { window.history.replaceState(null, "", loc.pathname + (loc.hash || "")); } catch (e) {}
    }
    var actions = window.CeliacMapPlaceActions;
    if (!actions || !actions.isPlaceId(id)) return;
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].place.id === id) {
        document.dispatchEvent(new CustomEvent("celiacmap:open-place", { detail: { id: id } }));
        return;
      }
    }
    setStatus("linkGone");
  }
  var userLayer = L.layerGroup().addTo(map);
  var geoSupported = !!(geo && navigator.geolocation && window.isSecureContext !== false);

  function nearbyFiltersActive() { return currentCategory !== "all" || currentSafety !== "all"; }

  function nearbyCandidates() {
    return entries.filter(function (e) {
      if (currentCategory !== "all" && e.category !== currentCategory) return false;
      if (currentSafety !== "all" && safetyGroup(e.place.safety_level) !== currentSafety) return false;
      return true;
    });
  }

  function nearbyAction(name, es, en, primary) {
    return '<button type="button" class="nearby-action' + (primary ? " nearby-action--primary" : "") +
      '" data-nearby-action="' + name + '">' + esc(tr(es, en)) + "</button>";
  }

  function nearbyDistance(p) {
    if (!nearbyPosition || !geo) return "";
    return geo.formatDistance(geo.distanceKm(nearbyPosition, { lat: p.lat, lng: p.lng }), nearbyPosition.accuracy, lang());
  }

  function nearbyResultsHtml() {
    if (!placesLoaded) return '<p class="nearby-status" role="status">' + esc(LABELS.status.loading[lang()]) + "</p>";
    var found = geo.nearest(nearbyCandidates(), nearbyPosition, nearbyRadius, NEARBY_LIMIT);
    var filters = nearbyFiltersActive() ? tr(" (con los filtros activos)", " (with the active filters)") : "";
    var html = "";
    if (found.length) {
      html += '<p class="nearby-status" role="status">' + esc(found.length === 1
        ? tr("1 lugar a menos de " + nearbyRadius + " km", "1 place within " + nearbyRadius + " km")
        : tr("Los " + found.length + " lugares más cercanos, a menos de " + nearbyRadius + " km",
          "The " + found.length + " nearest places, within " + nearbyRadius + " km")) +
        esc(filters) + "</p>";
    } else {
      html += '<p class="nearby-status" role="status">' + esc(tr("No encontramos lugares a menos de " + nearbyRadius + " km",
        "We found no places within " + nearbyRadius + " km")) + esc(filters) + ".</p>";
    }
    if (geo.isApproximate(nearbyPosition.accuracy)) {
      var kmOff = Math.max(1, Math.round(nearbyPosition.accuracy / 1000));
      html += '<p class="nearby-note">' + esc(tr(
        "Tu ubicación es aproximada (unos " + kmOff + " km): las distancias son estimadas.",
        "Your location is approximate (about " + kmOff + " km): distances are estimates.")) + "</p>";
    }
    if (found.length) {
      html += '<ol class="nearby-list">' + found.map(function (r) {
        var p = r.item.place;
        var level = safetyGroup(p.safety_level);
        return '<li><button type="button" class="nearby-place" data-nearby-id="' + esc(p.id) + '">' +
          '<span class="nearby-name">' + esc(p.name) + "</span>" +
          '<span class="pp-badge ' + safetyBadgeClass(p.safety_level) + '">' + esc(LABELS.safety[level][lang()]) + "</span>" +
          '<span class="nearby-distance">' + esc(geo.formatDistance(r.km, nearbyPosition.accuracy, lang())) + "</span>" +
          (hasWarning(p) ? '<span class="nearby-warning">' + esc(tr("Reportado por la comunidad: consultá antes de ir",
            "Reported by the community: check before you go")) + "</span>" : "") +
          "</button></li>";
      }).join("") + "</ol>";
    }
    html += '<div class="nearby-actions">';
    if (nearbyRadius < 20) html += nearbyAction("widen", "Ampliar a 20 km", "Widen to 20 km", !found.length);
    if (!found.length) html += nearbyAction("city", "Elegir una ciudad", "Choose a city");
    html += nearbyAction("clear", "Quitar mi ubicación", "Remove my location") + "</div>";
    return html;
  }

  function renderNearby() {
    if (!nearbyEl) return;
    var html = "";
    if (nearbyState === "explain") {
      html = '<p class="nearby-status">' + esc(tr(
        "Usamos tu ubicación una sola vez para calcular, en este dispositivo, qué lugares tenés cerca. No la guardamos ni la enviamos a CeliacMap. El proveedor del mapa puede deducir la zona que estás viendo.",
        "We use your location once to work out, on this device, which places are near you. We don't store it or send it to CeliacMap. The map provider can infer the area you are viewing.")) + "</p>" +
        '<div class="nearby-actions">' + nearbyAction("locate", "Usar mi ubicación", "Use my location", true) +
        nearbyAction("city", "Elegir una ciudad", "Choose a city") + "</div>";
    } else if (nearbyState === "locating") {
      html = '<p class="nearby-status" role="status">' + esc(tr("Buscando tu ubicación…", "Finding your location…")) + "</p>";
    } else if (nearbyState === "denied") {
      html = '<p class="nearby-status" role="status">' + esc(tr(
        "No tenemos permiso para usar tu ubicación. Podés elegir una ciudad, o habilitar la ubicación para este sitio en la configuración del navegador.",
        "We don't have permission to use your location. You can choose a city, or allow location for this site in your browser settings.")) + "</p>" +
        '<div class="nearby-actions">' + nearbyAction("city", "Elegir una ciudad", "Choose a city", true) + "</div>";
    } else if (nearbyState === "failed") {
      html = '<p class="nearby-status" role="status">' + esc(tr(
        "No pudimos obtener tu ubicación. Probá de nuevo o elegí una ciudad.",
        "We couldn't get your location. Try again or choose a city.")) + "</p>" +
        '<div class="nearby-actions">' + nearbyAction("locate", "Probar de nuevo", "Try again", true) +
        nearbyAction("city", "Elegir una ciudad", "Choose a city") + "</div>";
    } else if (nearbyState === "unsupported") {
      html = '<p class="nearby-status" role="status">' + esc(tr(
        "Este navegador no puede darnos tu ubicación. Elegí una ciudad para ver sus lugares.",
        "This browser can't share your location. Choose a city to see its places.")) + "</p>" +
        '<div class="nearby-actions">' + nearbyAction("city", "Elegir una ciudad", "Choose a city", true) + "</div>";
    } else if (nearbyState === "results") {
      html = nearbyResultsHtml();
    }
    nearbyEl.innerHTML = html ? '<h3 class="nearby-title">' + esc(tr("Cerca mío", "Near me")) + "</h3>" + html : "";
    nearbyEl.hidden = !html;
  }

  function setNearby(state) {
    nearbyState = state;
    renderNearby();
    if (state && nearbyEl && nearbyEl.scrollIntoView) {
      nearbyEl.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "nearest" });
    }
  }

  function drawUser() {
    userLayer.clearLayers();
    var point = [nearbyPosition.lat, nearbyPosition.lng];
    if (typeof nearbyPosition.accuracy === "number" && nearbyPosition.accuracy > 0) {
      userLayer.addLayer(L.circle(point, { radius: nearbyPosition.accuracy, className: "user-accuracy", interactive: false }));
    }
    userLayer.addLayer(L.marker(point, {
      icon: L.divIcon({ className: "user-location", html: '<span class="user-location-dot"></span>', iconSize: [20, 20], iconAnchor: [10, 10] }),
      title: tr("Tu ubicación", "Your location"), alt: tr("Tu ubicación", "Your location"),
      keyboard: false, interactive: false
    }));
  }

  function frameNearby() {
    if (!nearbyPosition) return;
    map.invalidateSize();
    var found = placesLoaded ? geo.nearest(nearbyCandidates(), nearbyPosition, nearbyRadius, NEARBY_LIMIT) : [];
    var points = [[nearbyPosition.lat, nearbyPosition.lng]].concat(found.map(function (r) { return [r.item.place.lat, r.item.place.lng]; }));
    if (points.length > 1) map.fitBounds(L.latLngBounds(points).pad(0.15), { maxZoom: 15 });
    else map.setView(points[0], 13);
  }

  function showNearbyResults(reframe) {
    setNearby("results");
    if (reframe) frameNearby();
  }

  function discardNearby() {
    nearbyRequest++;
    nearbyPosition = null;
    nearbyRadius = 5;
    userLayer.clearLayers();
    setNearby(null);
    if (panelBody) Array.prototype.forEach.call(panelBody.querySelectorAll(".pp-distance"), function (node) { node.remove(); });
  }

  function locate() {
    var id = ++nearbyRequest;
    setNearby("locating");
    try {
      navigator.geolocation.getCurrentPosition(function (pos) {
        if (id !== nearbyRequest) return;
        if (document.visibilityState === "hidden") { discardNearby(); return; }
        nearbyPosition = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, at: Date.now() };
        nearbyRadius = 5;
        drawUser();
        showNearbyResults(true);
      }, function (error) {
        if (id !== nearbyRequest) return;
        setNearby(error && error.code === 1 ? "denied" : "failed");
      }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 });
    } catch (e) {
      setNearby("failed");
    }
  }

  function permissionGranted() {
    try {
      return navigator.permissions.query({ name: "geolocation" })
        .then(function (status) { return status.state === "granted"; }, function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function startNearby() {
    if (!geoSupported) { setNearby("unsupported"); return; }
    if (nearbyPosition && Date.now() - nearbyPosition.at < NEARBY_REUSE_MS) { showNearbyResults(true); return; }
    nearbyPosition = null;
    userLayer.clearLayers();
    if (nearbyExplained) { locate(); return; }
    permissionGranted().then(function (granted) {
      if (granted) { nearbyExplained = true; locate(); } else setNearby("explain");
    });
  }

  function chooseCity() {
    nearbyState = nearbyPosition ? "results" : null;
    renderNearby();
    var filters = document.getElementById("explorer-filters");
    if (filters) filters.open = true;
    if (citySelect) citySelect.focus();
  }

  if (nearbyButton) {
    nearbyButton.hidden = false;
    nearbyButton.addEventListener("click", startNearby);
  }
  if (nearbyEl) {
    nearbyEl.addEventListener("click", function (e) {
      var action = e.target.closest && e.target.closest("[data-nearby-action]");
      if (action) {
        var name = action.getAttribute("data-nearby-action");
        if (name === "locate") { nearbyExplained = true; locate(); }
        else if (name === "city") chooseCity();
        else if (name === "widen") { nearbyRadius = 20; showNearbyResults(true); }
        else if (name === "clear") { discardNearby(); if (nearbyButton) nearbyButton.focus(); }
        return;
      }
      var placeButton = e.target.closest && e.target.closest(".nearby-place");
      if (!placeButton) return;
      var id = placeButton.getAttribute("data-nearby-id");
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].place.id !== id) continue;
        if (!matches(entries[i])) {
          currentCity = "all";
          currentQuery = "";
          citySelect.value = "all";
          searchInput.value = "";
          searchClear.hidden = true;
          refresh();
        }
        (document.querySelector("#map .map-wrap") || mapEl)
          .scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "center" });
        selectEntry(entries[i], true);
        return;
      }
    });
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && (nearbyPosition || nearbyState)) discardNearby();
  });
  window.addEventListener("pagehide", function () { if (nearbyPosition || nearbyState) discardNearby(); });
  document.addEventListener("celiacmap:lang", function () {
    renderNearby();
    if (nearbyPosition) drawUser();
  });

  /* ----------------------------- Data ------------------------------- */
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    setStatus("error");
    return;
  }

  setStatus("loading");

  var url =
    cfg.SUPABASE_URL.replace(/\/+$/, "") + core.PLACES_QUERY;

  function fetchAllPlaces(start, collected) {
    return fetch(url + "&limit=500&offset=" + start, {
      headers: {
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY
      }
    }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error("Invalid places response");
      var next = collected.concat(rows);
      return rows.length === 500 ? fetchAllPlaces(start + 500, next) : next;
    });
  }

  fetchAllPlaces(0, [])
    .then(function (rows) {
      if (!Array.isArray(rows) || rows.length === 0) {
        setStatus("empty");
        return;
      }
      rows.forEach(function (p) {
        if (typeof p.lat !== "number" || typeof p.lng !== "number") return;
        var marker = L.marker([p.lat, p.lng], { icon: icon(p), title: markerLabel(p), alt: markerLabel(p) });
        if (panelAvailable) {
          marker.on("click", (function (place, mk) {
            return function () {
              for (var i = 0; i < entries.length; i++) {
                if (entries[i].place.id === place.id) { selectEntry(entries[i], true); return; }
              }
              showDetails(place, mk);
            };
          })(p, marker));
        } else {
          marker.bindPopup(function () { return core.popupHtml(p); });
        }
        entries.push({
          marker: marker,
          category: p.category,
          city: p.city || "",
          place: p,
          name: normalize(p.name)        // accent-insensitive match key
        });
        var entry = entries[entries.length - 1];
        marker.on("add", function () { labelMarker(entry); });
        ["mouseover", "mouseout"].forEach(function (type) {
          marker.on(type, function () {
            Array.prototype.forEach.call(document.querySelectorAll("[data-map-place]"), function (button) {
              if (button.getAttribute("data-map-place") === entry.place.id) button.classList.toggle("is-map-hover", type === "mouseover");
            });
          });
        });
      });
      setStatus(null);
      placesLoaded = true;
      refresh();
      if (nearbyPosition) frameNearby();
      else frameVisible();
      openLinkedPlace();
    })
    .catch(function () {
      setStatus("error");
    });
})();
