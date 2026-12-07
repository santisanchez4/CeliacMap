/* =====================================================================
   CeliacMap — app-sheet.js (app.html only; ADR-013 §4.3)
   The place sheet (a bottom sheet with three heights), the list «N lugares
   en este punto» for places that share one spot, the Lista tab and the
   legend of the two pin shapes. Its one network read is the published
   community opinions of the open place (community_opinions, anon key).
   The distance shows only while app-map / A6 passes a position in memory
   (celiacmap:app-position); nothing here reads, keeps or sends it.
   ===================================================================== */
(function () {
  "use strict";

  var core = window.CeliacMapCore;
  var geo = window.CeliacGeo;
  var cfg = window.CELIACMAP_CONFIG || {};
  if (!core) return;

  var sheet = document.getElementById("app-place");
  var title = document.getElementById("app-place-name");
  var body = document.getElementById("app-place-body");
  var closeButton = document.getElementById("app-place-close");
  var handle = document.getElementById("app-place-handle");
  var listEl = document.getElementById("app-list");
  var listCount = document.getElementById("app-list-count");

  var REPORT_URL = "https://celiacmap.org/#report-form";
  var OPINIONS_LIMIT = 3;
  var HEIGHTS = ["peek", "half", "full"];
  var DRAG_PX = 60;

  var current = null;      // { mode: "place", place } or { mode: "stack", places }
  var origin = null;       // { lat, lng, accuracy } while A6 shares a position; memory only
  var rows = null;         // the approved places, from app-map.js
  var visible = null;      // ids inside the map's view, or null before the first report

  function emit(name, detail) {
    document.dispatchEvent(new CustomEvent(name, { detail: detail }));
  }

  /* --------------------------- Pin shapes ---------------------------- */
  // The same two shapes as the map pins (app-pins.js): square «100» and circle with a dot; «!» for a warning.
  function groupOf(p) {
    return core.safetyGroup(p.safety_level) === "gluten_free_100" ? "dedicated" : "options";
  }

  function pinMark(group, warning) {
    var cls = "app-pin app-pin--" + group + (warning ? " app-pin--warning" : "");
    var glyph = warning ? "!" : group === "dedicated" ? "100" : "";
    return '<span class="' + cls + '" aria-hidden="true">' + glyph + "</span>";
  }

  function placeMark(p) {
    return pinMark(groupOf(p), core.hasWarning(p));
  }

  /* ------------------------------ Legend ----------------------------- */
  function legendHtml() {
    var safety = core.LABELS.safety;
    var l = core.lang();
    function item(mark, label, text) {
      return '<li class="app-legend-item">' + mark + "<div><strong>" + core.esc(label) + "</strong>" +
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
      item('<span class="app-pin app-pin--dedicated app-pin--stacked" aria-hidden="true">100</span>',
        core.tr("Varios lugares en el mismo punto", "Several places at the same spot"),
        core.tr("El número chico sobre el pin dice cuántos son. Tocalo para ver la lista.",
          "The small number on the pin says how many. Tap it to see the list.")) +
      "</ul>";
  }

  function renderLegends() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-app-legend]"), function (node) {
      node.innerHTML = legendHtml();
    });
  }

  /* ----------------------------- Distance ---------------------------- */
  function distanceKm(p) {
    if (!origin || !geo) return null;
    return geo.distanceKm(origin, { lat: p.lat, lng: p.lng });
  }

  function distanceText(p) {
    var km = distanceKm(p);
    return km === null ? "" : geo.formatDistance(km, origin.accuracy, core.lang());
  }

  /* ---------------------------- Place sheet --------------------------- */
  function link(href, text, cls) {
    return '<a class="' + (cls || "app-action") + '" href="' + core.esc(href) +
      '" target="_blank" rel="noopener noreferrer">' + text + "</a>";
  }

  function socialLabel(url) {
    var u = String(url).toLowerCase();
    if (u.indexOf("instagram") !== -1) return "Instagram";
    if (u.indexOf("facebook") !== -1 || u.indexOf("fb.com") !== -1) return "Facebook";
    return core.tr("Redes", "Social");
  }

  // D9 (ADR-013 decision 9): phone, hours and website show only for the countries that finished ADR-012. The closed
  // list (MIGRATED_COUNTRIES) lives in places-store.js, which also keeps only their places in the copy (A7); without
  // it, nothing shows.
  var store = window.CeliacMapPlacesStore;

  function showsContact(p) {
    return !!store && store.isMigrated(p);
  }

  // Phone, hours, website and social only when the published row has them: ADR-012 publishes them only with an own
  // source (the business's site or official account, outreach, an official registry, the admin).
  function contactHtml(p) {
    var P = core.LABELS.panel;
    var l = core.lang();
    var html = "";
    if (!showsContact(p)) return "";
    if (p.phone) {
      var tel = String(p.phone).replace(/[^\d+]/g, "");
      html += '<div class="pp-field"><span class="pp-field-label">' + core.esc(P.phone[l]) + "</span>" +
        '<span class="pp-field-value"><a class="pp-link" href="tel:' + core.esc(tel) + '">' + core.ICONS.phone +
        core.esc(p.phone) + "</a></span></div>";
    }
    if (p.opening_hours) {
      html += '<div class="pp-field"><span class="pp-field-label">' + core.esc(P.hours[l]) + "</span>" +
        '<span class="pp-field-value">' + core.hoursHtml(p.opening_hours) + "</span></div>";
    }
    return html ? '<div class="pp-fields">' + html + "</div>" : "";
  }

  function votesText(n) {
    n = Number(n) || 0;
    if (n === 0) return core.tr("Todavía sin votos de la comunidad", "No community votes yet");
    if (n === 1) return core.tr("1 voto de la comunidad", "1 community vote");
    return core.tr(n + " votos de la comunidad", n + " community votes");
  }

  function placeHtml(p) {
    var l = core.lang();
    var category = (core.LABELS.category[p.category] && core.LABELS.category[p.category][l]) || p.category || "";
    var distance = distanceText(p);
    var address = core.shortAddress(p);
    var actions =
      link(core.directionsUrl(p), core.esc(core.tr("Cómo llegar", "Get directions")), "app-action app-action--primary") +
      link(core.googleMapsSearchUrl(p), core.esc(core.tr("Ver en Google Maps", "View on Google Maps")));
    if (p.social_url) actions += link(p.social_url, core.socialIcon(p.social_url) + core.esc(socialLabel(p.social_url)));
    if (p.website && showsContact(p)) actions += link(p.website, core.ICONS.external + core.esc(core.tr("Sitio web", "Website")));

    return (
      (category ? '<p class="app-place-meta">' + core.esc(category) + "</p>" : "") +
      '<p class="app-place-label">' + placeMark(p) + "<strong>" + core.esc(core.safetyText(p.safety_level)) +
        "</strong></p>" +
      '<p class="app-legend-scope">' + core.esc(core.scopeText(p.safety_level)) + "</p>" +
      core.warningHtml(p) +
      (distance ? '<p class="app-place-distance">' + core.esc(distance) + "</p>" : "") +
      (address ? '<p class="app-place-address">' + core.esc(address) + "</p>" : "") +
      '<div class="app-actions">' + actions + "</div>" +
      contactHtml(p) +
      '<section class="app-community" aria-labelledby="app-community-title">' +
        '<h3 id="app-community-title">' + core.esc(core.tr("La comunidad", "The community")) + "</h3>" +
        '<div class="app-votes"><span class="app-votes-count">' + core.esc(votesText(p.vote_count)) + "</span>" +
          '<button type="button" class="pp-vote" data-place-id="' + core.esc(p.id) + '">' +
          core.esc(core.LABELS.panel.vote[l]) + "</button></div>" +
        '<div class="app-opinions" id="app-place-opinions" aria-live="polite">' +
          '<p class="app-sheet-note">' + core.esc(core.tr("Cargando opiniones…", "Loading opinions…")) + "</p></div>" +
        link(REPORT_URL, core.esc(core.tr("Reportar o recomendar", "Report or recommend")) + core.ICONS.external,
          "app-report") +
      "</section>"
    );
  }

  /* ---------------------------- Opinions ----------------------------- */
  function renderOpinions(placeId, items, failed) {
    var box = document.getElementById("app-place-opinions");
    if (!box || !current || current.mode !== "place" || current.place.id !== placeId) return;
    box.innerHTML = "";
    if (failed || !items.length) {
      var note = document.createElement("p");
      note.className = "app-sheet-note";
      note.textContent = failed
        ? core.tr("No se pudieron cargar las opiniones.", "Couldn't load the opinions.")
        : core.tr("Todavía no hay opiniones publicadas sobre este lugar.", "No published opinions about this place yet.");
      box.appendChild(note);
      return;
    }
    items.forEach(function (o) {
      var quote = document.createElement("blockquote");
      quote.className = "app-opinion";
      var text = document.createElement("p");
      text.textContent = String(o.description || "");
      var who = document.createElement("footer");
      who.textContent = String(o.author_name || "").trim() || core.tr("Anónimo", "Anonymous");
      quote.appendChild(text);
      quote.appendChild(who);
      box.appendChild(quote);
    });
  }

  function loadOpinions(placeId) {
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || typeof fetch !== "function") {
      renderOpinions(placeId, [], true);
      return;
    }
    var url = cfg.SUPABASE_URL.replace(/\/+$/, "") +
      "/rest/v1/community_opinions?select=description,author_name,published_at" +
      "&place_id=eq." + encodeURIComponent(placeId) + "&order=published_at.desc&limit=" + OPINIONS_LIMIT;
    fetch(url, { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY } })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (items) { renderOpinions(placeId, Array.isArray(items) ? items : [], false); })
      .catch(function () { renderOpinions(placeId, [], true); });
  }

  /* ---------------------------- Stack list ---------------------------- */
  function stackHtml(places) {
    var l = core.lang();
    return '<ul class="app-stack-list">' + places.map(function (p) {
      var category = (core.LABELS.category[p.category] && core.LABELS.category[p.category][l]) || p.category || "";
      return '<li><button type="button" class="app-list-item" data-place-id="' + core.esc(p.id) + '">' +
        placeMark(p) + '<span class="app-list-text"><strong>' + core.esc(p.name || "") + "</strong>" +
        '<span class="app-list-label">' + core.esc(core.safetyText(p.safety_level)) + "</span>" +
        (category ? '<span class="app-list-meta">' + core.esc(category) + "</span>" : "") +
        "</span></button></li>";
    }).join("") + "</ul>";
  }

  function stackTitle(n) {
    return core.tr(n + " lugares en este punto", n + " places at this spot");
  }

  /* --------------------------- Open and close -------------------------- */
  function setHeight(height) {
    sheet.setAttribute("data-height", height);
    if (height === "peek") body.scrollTop = 0;
    if (handle) {
      handle.setAttribute("aria-expanded", height === "full" ? "true" : "false");
    }
  }

  function render() {
    if (!current) return;
    sheet.setAttribute("data-mode", current.mode);
    if (current.mode === "place") {
      title.textContent = current.place.name || "";
      body.innerHTML = placeHtml(current.place);
      emit("celiacmap:panel-open", current.place.id);
    } else {
      title.textContent = stackTitle(current.places.length);
      body.innerHTML = stackHtml(current.places);
    }
  }

  function open(next) {
    if (!sheet || !title || !body) return;
    current = next;
    render();
    if (next.mode === "place") loadOpinions(next.place.id);
    if (sheet.hidden) setHeight("half");
    sheet.hidden = false;
    body.scrollTop = 0;
    title.focus();
  }

  function close() {
    if (!sheet || sheet.hidden) return;
    sheet.hidden = true;
    current = null;
    emit("celiacmap:app-sheet-closed");
  }

  if (sheet && title && body) {
    if (closeButton) closeButton.addEventListener("click", close);
    sheet.addEventListener("keydown", function (event) {
      if (event.key === "Escape") close();
    });
    body.addEventListener("click", function (event) {
      var item = event.target && event.target.closest ? event.target.closest("[data-place-id].app-list-item") : null;
      if (!item || !current || current.mode !== "stack") return;
      var id = item.getAttribute("data-place-id");
      var place = current.places.filter(function (p) { return p.id === id; })[0];
      if (place) open({ mode: "place", place: place });
    });
    document.addEventListener("celiacmap:app-open-place", function (event) {
      if (event.detail) open({ mode: "place", place: event.detail });
    });
    document.addEventListener("celiacmap:app-open-stack", function (event) {
      var places = Array.isArray(event.detail) ? event.detail : [];
      if (places.length === 1) open({ mode: "place", place: places[0] });
      else if (places.length > 1) open({ mode: "stack", places: places });
    });
    document.addEventListener("celiacmap:app-close-place", close);
  }

  /* ----------------------------- Heights ------------------------------ */
  // The handle cycles peek → half → full → half; dragging it (or the title bar) moves one height up or down, and a drag
  // down from «peek» closes the sheet.
  function step(direction) {
    var at = HEIGHTS.indexOf(sheet.getAttribute("data-height"));
    var next = at + direction;
    if (next < 0) { close(); return; }
    setHeight(HEIGHTS[Math.min(next, HEIGHTS.length - 1)]);
  }

  if (sheet && handle) {
    var startY = null;
    var dragged = false;
    handle.addEventListener("click", function () {
      if (dragged) { dragged = false; return; }
      var height = sheet.getAttribute("data-height");
      setHeight(height === "full" ? "half" : height === "half" ? "full" : "half");
    });
    var head = sheet.querySelector(".app-sheet-grab");
    (head ? [handle, head] : [handle]).forEach(function (node) {
      node.addEventListener("pointerdown", function (event) {
        startY = event.clientY;
        dragged = false;
      });
    });
    document.addEventListener("pointerup", function (event) {
      if (startY === null) return;
      var dy = event.clientY - startY;
      startY = null;
      if (Math.abs(dy) < DRAG_PX) return;
      dragged = true;
      step(dy > 0 ? -1 : 1);
    });
    document.addEventListener("pointercancel", function () { startY = null; });
  }

  /* ------------------------------- Lista ------------------------------ */
  function listedPlaces() {
    if (!rows) return null;
    var inView = visible ? rows.filter(function (p) { return visible.has(p.id); }) : rows.slice();
    if (origin) {
      inView.sort(function (a, b) {
        return distanceKm(a) - distanceKm(b) || String(a.name).localeCompare(String(b.name));
      });
    }
    return inView;
  }

  function countText(n) {
    if (n === 0) {
      return core.tr("No hay lugares en esta zona del mapa. Alejá el mapa o movelo para ver otros.",
        "No places in this part of the map. Zoom out or move the map to see others.");
    }
    if (n === 1) return core.tr("1 lugar en esta zona del mapa", "1 place in this part of the map");
    return core.tr(n + " lugares en esta zona del mapa", n + " places in this part of the map");
  }

  function renderList() {
    if (!listEl || !listCount) return;
    var places = listedPlaces();
    if (!places) {
      listCount.textContent = core.tr("Cargando lugares…", "Loading places…");
      listEl.innerHTML = "";
      return;
    }
    var l = core.lang();
    listCount.textContent = countText(places.length);
    listEl.innerHTML = places.map(function (p) {
      var category = (core.LABELS.category[p.category] && core.LABELS.category[p.category][l]) || p.category || "";
      var meta = [category, p.city].filter(Boolean).map(core.esc).join(" · ");
      var distance = distanceText(p);
      return '<li><button type="button" class="app-list-item" data-place-id="' + core.esc(p.id) + '">' +
        placeMark(p) + '<span class="app-list-text"><strong>' + core.esc(p.name || "") + "</strong>" +
        '<span class="app-list-label">' + core.esc(core.safetyText(p.safety_level)) + "</span>" +
        (meta ? '<span class="app-list-meta">' + meta + "</span>" : "") +
        (distance ? '<span class="app-list-distance">' + core.esc(distance) + "</span>" : "") +
        "</span></button></li>";
    }).join("");
  }

  if (listEl) {
    listEl.addEventListener("click", function (event) {
      var item = event.target && event.target.closest ? event.target.closest("[data-place-id]") : null;
      if (!item) return;
      var mapTab = document.getElementById("app-tab-map");
      if (mapTab) mapTab.click();
      emit("celiacmap:app-show-place", item.getAttribute("data-place-id"));
    });
  }

  document.addEventListener("celiacmap:app-places", function (event) {
    rows = Array.isArray(event.detail) ? event.detail : [];
    renderList();
  });

  document.addEventListener("celiacmap:app-visible", function (event) {
    visible = new Set(Array.isArray(event.detail) ? event.detail : []);
    renderList();
  });

  // A6 passes the position here while «Cerca mío» is on, and null when it stops; it lives only in this variable.
  document.addEventListener("celiacmap:app-position", function (event) {
    var d = event.detail;
    origin = d && typeof d.lat === "number" && typeof d.lng === "number"
      ? { lat: d.lat, lng: d.lng, accuracy: d.accuracy }
      : null;
    renderList();
    if (current && sheet && !sheet.hidden) render();
  });

  document.addEventListener("celiacmap:lang", function () {
    renderLegends();
    renderList();
    if (current && sheet && !sheet.hidden) {
      render();
      if (current.mode === "place") loadOpinions(current.place.id);
    }
  });

  renderLegends();
  renderList();
})();
