/* =====================================================================
   CeliacMap — js/map-core.js
   What the web map (js/map.js, Leaflet) and the app map share: labels and
   the safety rule, the scope and warning texts, name search, the filters
   and the place details, and the places query. No map library, no device position, no storage
   and no network; from the page it only reads the <html lang> attribute.
   ===================================================================== */
(function (root) {
  "use strict";

  function lang() {
    return document.documentElement.getAttribute("lang") === "en" ? "en" : "es";
  }

  function tr(es, en) { return lang() === "en" ? en : es; }

  // The one read both maps make: approved places, only public columns (PLACES-PUBLIC-COLUMNS grant).
  var PLACES_QUERY =
    "/rest/v1/places?select=id,name,lat,lng,category,country,city,safety_level,address,source," +
    "phone,website,opening_hours,social_url,community_warning_at,vote_count" +
    "&status=eq.approved&order=name.asc,id.asc";

  /* --------------------------- i18n labels -------------------------- */
  var LABELS = {
    category: {
      restaurant: { es: "Restaurante", en: "Restaurant" },
      cafe: { es: "Café", en: "Café" },
      shop: { es: "Comercio", en: "Shop" }
    },
    safety: {
      // 2 public levels. Only a dedicated venue (exclusive gluten-free
      // products/sales) is "100% gluten-free"; celiac_friendly and
      // options_available both read "Has gluten-free options". The DB keeps 3.
      gluten_free_100: { es: "Espacio 100% sin gluten", en: "100% gluten-free venue" },
      celiac_friendly: { es: "Tiene opciones sin gluten", en: "Has gluten-free options" },
      options_available: { es: "Tiene opciones sin gluten", en: "Has gluten-free options" }
    },
    status: {
      loading: { es: "Cargando lugares…", en: "Loading places…" },
      empty: { es: "Todavía no hay lugares para mostrar.", en: "No places to show yet." },
      error: { es: "No se pudieron cargar los lugares.", en: "Couldn't load places." },
      linkGone: { es: "Este lugar ya no está en el mapa.", en: "This place is no longer on the map." }
    },
    panel: {
      address: { es: "Dirección", en: "Address" },
      phone: { es: "Teléfono", en: "Phone" },
      hours: { es: "Horarios", en: "Opening hours" },
      website: { es: "Sitio web", en: "Website" },
      social: { es: "Redes sociales", en: "Social media" },
      visit: { es: "Visitar sitio", en: "Visit website" },
    },
    source: {
      social: { es: "Encontrado en redes sociales", en: "Found on social media" },
      manual: { es: "Lugar curado", en: "Curated place" },
      user: { es: "Sugerido por la comunidad", en: "Community suggested" }
    },
    controls: {
      results: { es: "resultados", en: "results" },
      result: { es: "resultado", en: "result" },
      noResults: {
        es: "No encontramos lugares con ese nombre.",
        en: "No places match that name."
      }
    }
  };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // Lower-case + strip accents, for accent-insensitive name matching.
  function normalize(s) {
    return String(s == null ? "" : s)
      .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }

  /* --------------------- Fuzzy name matching ----------------------- */
  // The place-search box tolerates typos: an exact substring still wins,
  // then a small edit (scaled to query length) against one distinctive word
  // of the name, then a multi-word typo matched over a sliding window. Runs
  // client-side on every keystroke over the ~400 loaded places — bounded
  // Damerau-Levenshtein with early exit keeps it sub-millisecond.

  // Generic words that would fuzzy-match almost every place. They still count
  // for an exact substring hit, just never as the sole reason for a fuzzy one.
  var NAME_STOPWORDS = {
    gluten: 1, free: 1, glutenfree: 1, sin: 1, tacc: 1, con: 1,
    celiaco: 1, celiacos: 1, celiaca: 1, celiacas: 1, apto: 1, libre: 1,
    cocina: 1, dietetica: 1, almacen: 1, bakery: 1, pasteleria: 1,
    panaderia: 1, mercado: 1, tienda: 1, market: 1
  };

  // Bounded Damerau-Levenshtein (optimal string alignment): the edit distance
  // between a and b, or max + 1 as soon as it is provably above max. An
  // adjacent transposition counts as a single edit.
  function editDistance(a, b, max) {
    var al = a.length, bl = b.length, j;
    if (Math.abs(al - bl) > max) return max + 1;
    if (al === 0) return bl;
    if (bl === 0) return al;
    var prev2 = [], prev = [], cur = [];
    for (j = 0; j <= bl; j++) prev[j] = j;
    for (var i = 1; i <= al; i++) {
      cur[0] = i;
      var best = i;
      for (j = 1; j <= bl; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 &&
            a.charAt(i - 1) === b.charAt(j - 2) &&
            a.charAt(i - 2) === b.charAt(j - 1)) {
          v = Math.min(v, prev2[j - 2] + 1);
        }
        cur[j] = v;
        if (v < best) best = v;
      }
      if (best > max) return max + 1;
      for (j = 0; j <= bl; j++) { prev2[j] = prev[j]; prev[j] = cur[j]; }
    }
    return prev[bl];
  }

  // Edits allowed for a string (query or word) of the given length.
  function maxEditsFor(len) {
    if (len <= 3) return 0;
    if (len <= 6) return 1;
    if (len <= 10) return 2;
    return 3;
  }

  // True when the whole query IS a generic word, or one typo from one
  // ("mercadoo"): fuzzing it would flood the map, so fall back to substring.
  function queryIsGeneric(q) {
    if (NAME_STOPWORDS[q] === 1) return true;
    for (var k in NAME_STOPWORDS) {
      if (NAME_STOPWORDS.hasOwnProperty(k) &&
          Math.abs(k.length - q.length) <= 1 &&
          editDistance(q, k, 1) <= 1) {
        return true;
      }
    }
    return false;
  }

  // Score a place name against the query. Higher = better; null = no match.
  // `normName` is already normalize()-d (as stored on each entry); the query
  // is normalized here so callers can pass raw or pre-normalized text.
  function nameScore(query, normName) {
    var q = normalize(query).replace(/^\s+|\s+$/g, "");
    if (q.length < 2) return null;

    // 1. Exact substring — the current behavior, always beats any fuzzy hit.
    var idx = normName.indexOf(q);
    if (idx !== -1) return 1000 - idx - (normName.length - q.length) * 0.1;

    if (q.length < 3) return null;            // 2-char queries: substring only
    var qMax = maxEditsFor(q.length);
    if (qMax < 1) return null;
    if (queryIsGeneric(q)) return null;

    // 2. Typo against one distinctive word of the name.
    var toks = normName.split(/[^a-z0-9]+/);
    var bestWord = Infinity;
    for (var t = 0; t < toks.length; t++) {
      var w = toks[t];
      if (w.length < 3 || NAME_STOPWORDS[w] === 1) continue;
      var cap = Math.min(
        qMax,
        maxEditsFor(w.length),
        Math.floor(Math.min(q.length, w.length) * 0.34)
      );
      if (cap < 1) continue;
      var dWord = editDistance(q, w, cap);
      // Also try the word's leading (q.length + 1) chars, so "selkis" reaches
      // "selkkis" even when the full word is longer than the query.
      var dPrefix = w.length > q.length
        ? editDistance(q, w.slice(0, q.length + 1), cap)
        : cap + 1;
      var d = Math.min(dWord, dPrefix);
      if (d <= cap && d < bestWord) bestWord = d;
    }
    if (bestWord !== Infinity) return 500 - bestWord * 60;

    // 3. Multi-word typo ("casa dispnsa") — slide the query over the name.
    if (q.length >= 5 && q.indexOf(" ") !== -1) {
      var wMax = Math.min(qMax, Math.floor(q.length * 0.25));
      if (wMax >= 1) {
        var best = Infinity;
        var win = q.length + wMax;
        for (var s = 0; s + q.length - wMax <= normName.length; s++) {
          var dd = editDistance(q, normName.slice(s, s + win), wMax);
          if (dd < best) best = dd;
          if (best === 0) break;
        }
        if (best <= wMax) return 300 - best * 60;
      }
    }
    return null;
  }

  /* ------------------------- Safety labels -------------------------- */
  // Only an explicit gluten_free_100 is "100% gluten-free"; anything else —
  // celiac_friendly, options_available, or an unknown value — is "options".
  function safetyGroup(level) {
    return level === "gluten_free_100" ? "gluten_free_100" : "options_available";
  }

  function safetyBadgeClass(level) {
    return safetyGroup(level) === "gluten_free_100" ? "pp-badge--dedicated" : "pp-badge--options";
  }

  function safetyText(level) {
    return (LABELS.safety[level] && LABELS.safety[level][lang()]) || level;
  }

  // A negative community report sets places.community_warning_at; the warning shows for 30 days
  // (audit plan step 7). The report text itself is never public.
  var WARNING_DAYS = 30;
  function hasWarning(p) {
    if (!p || !p.community_warning_at) return false;
    var t = Date.parse(p.community_warning_at);
    return !isNaN(t) && Date.now() - t < WARNING_DAYS * 864e5;
  }

  function warningHtml(p) {
    if (!hasWarning(p)) return "";
    return (
      '<p class="pp-warning" role="note"><strong>' +
      esc(tr("Reportado por la comunidad", "Reported by the community")) + "</strong> " +
      esc(tr(
        "Hace poco alguien reportó un problema en este lugar. Consultá en el lugar antes de ir.",
        "Someone recently reported a problem at this place. Check with the venue before you go."
      )) +
      "</p>"
    );
  }

  // The scope of a label goes next to every label: whose statement it is and what CeliacMap
  // does not do (no inspection, no certification). The short form is for the popup.
  var SCOPE = {
    gluten_free_100: {
      es: "Según lo que declara el local. CeliacMap no inspecciona ni certifica.",
      en: "As stated by the venue. CeliacMap does not inspect or certify."
    },
    options_available: {
      es: "Según el local o sus clientes. CeliacMap no inspecciona ni certifica.",
      en: "Per the venue or its customers. CeliacMap does not inspect or certify."
    }
  };
  function scopeText(level) {
    return SCOPE[safetyGroup(level)][lang()];
  }

  // Under the badge: what the label means, attributed to its source (never stated as a fact
  // CeliacMap checked), and the scope sentence.
  function levelNoteHtml(p) {
    var text = safetyGroup(p.safety_level) === "gluten_free_100"
      ? tr("Según lo que declara el propio local, acá se cocinan y venden solo productos sin gluten. CeliacMap no inspecciona ni certifica los lugares: confirmá siempre en el lugar.",
        "According to the venue itself, only gluten-free products are cooked and sold here. CeliacMap does not inspect or certify places: always confirm at the venue.")
      : tr("Según lo que publica el local o cuentan sus clientes, tiene opciones sin gluten, pero puede que también cocine con gluten: preguntá en el lugar cómo las preparan. CeliacMap no inspecciona ni certifica los lugares.",
        "According to the venue or its customers, it has gluten-free options, but it may also cook with gluten: ask the venue how they prepare them. CeliacMap does not inspect or certify places.");
    return '<p class="pp-level-note">' + esc(text) + "</p>";
  }

  /* ----------------------------- Filters ---------------------------- */
  // An entry ({ place, category, city, name }) passes when it satisfies every filter at once.
  // `filters` holds category, city, safety ("all" = no filter) and the normalized query.
  function matchesFilters(e, filters) {
    if (filters.category !== "all" && e.category !== filters.category) return false;
    if (filters.city !== "all" && e.city !== filters.city) return false;
    if (filters.safety !== "all" && safetyGroup(e.place.safety_level) !== filters.safety) return false;
    if (filters.query.length >= 2 && nameScore(filters.query, e.name) === null) return false;
    return true;
  }

  /* ------------------------- Place details -------------------------- */
  function popupHtml(p) {
    var l = lang();
    var cat = (LABELS.category[p.category] && LABELS.category[p.category][l]) || p.category;
    var saf = (LABELS.safety[p.safety_level] && LABELS.safety[p.safety_level][l]) || p.safety_level;
    var meta = esc(cat) + (p.city ? " · " + esc(p.city) : "");
    var addr = p.address ? '<div class="cm-popup-addr">' + esc(p.address) + "</div>" : "";
    return (
      '<div class="cm-popup">' +
      '<div class="cm-popup-title">' + esc(p.name) + "</div>" +
      '<div class="cm-popup-meta">' + meta + "</div>" +
      '<span class="pp-badge ' + safetyBadgeClass(p.safety_level) + '">' + esc(saf) + "</span>" +
      '<div class="cm-popup-scope">' + esc(scopeText(p.safety_level)) + "</div>" +
      warningHtml(p) +
      addr +
      "</div>"
    );
  }

  // Inline SVGs (themeable via currentColor) — no icon library.
  var ICONS = {
    phone:
      '<svg class="pp-ico" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">' +
      '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'd="M5 4h3l1.5 5-2 1.5a11 11 0 0 0 5 5l1.5-2 5 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    chat:
      '<svg class="pp-ico" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">' +
      '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'd="M4 20l1.4-4.2A8 8 0 1 1 8.2 18.6Z"/></svg>',
    external:
      '<svg class="pp-ico" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">' +
      '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'd="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>',
    instagram:
      '<svg class="pp-ico" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">' +
      '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<circle cx="17.5" cy="6.5" r="1.2" fill="currentColor"/></svg>',
    facebook:
      '<svg class="pp-ico" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">' +
      '<path fill="currentColor" d="M14 9h3V6h-3c-1.7 0-3 1.3-3 3v2H9v3h2v6h3v-6h2.5l.5-3H14V9.5c0-.3.2-.5.5-.5Z"/></svg>'
  };

  function socialIcon(url) {
    var u = String(url).toLowerCase();
    if (u.indexOf("instagram") !== -1) return ICONS.instagram;
    if (u.indexOf("facebook") !== -1 || u.indexOf("fb.com") !== -1) return ICONS.facebook;
    return ICONS.external;
  }

  // The stored hours are Google's weekday_text in Spanish («lunes: 9:00–20:00», «domingo: Cerrado»). In English only the
  // day and the words are shown translated (1.0.2); the times and the stored data stay as they are, and a line in any
  // other format is shown as it is.
  var DAYS_EN = { lunes: "Monday", martes: "Tuesday", "miércoles": "Wednesday", miercoles: "Wednesday", jueves: "Thursday",
    viernes: "Friday", "sábado": "Saturday", sabado: "Saturday", domingo: "Sunday" };
  var WORDS_EN = { cerrado: "Closed", "abierto 24 horas": "Open 24 hours", "abierto las 24 horas": "Open 24 hours" };
  var TIMES = /^\d{1,2}(:\d{2})?\s*[–-]\s*\d{1,2}(:\d{2})?(\s*,\s*\d{1,2}(:\d{2})?\s*[–-]\s*\d{1,2}(:\d{2})?)*$/;

  function hoursLine(line) {
    line = String(line);
    if (lang() !== "en") return line;
    var m = /^([^:]+):\s*(.+)$/.exec(line.trim());
    if (!m) return line;
    var day = DAYS_EN[m[1].trim().toLowerCase()];
    var rest = m[2].trim();
    if (!day) return line;
    if (WORDS_EN[rest.toLowerCase()]) return day + ": " + WORDS_EN[rest.toLowerCase()];
    return TIMES.test(rest) ? day + ": " + rest : line;
  }

  // Render Google's weekday_text (Monday-first) with today's line highlighted.
  function hoursHtml(h) {
    var weekday = Array.isArray(h) ? h : (h && h.weekday_text) || null;
    if (!weekday || !weekday.length) {
      return '<span class="pp-hours-line">' + esc(String(h)) + "</span>";
    }
    var todayIdx = (new Date().getDay() + 6) % 7; // JS Sun=0 -> Google Mon=0
    var items = weekday
      .map(function (line, i) {
        var cls = i === todayIdx ? ' class="pp-hours-today"' : "";
        return "<li" + cls + ">" + esc(hoursLine(line)) + "</li>";
      })
      .join("");
    return '<ul class="pp-hours">' + items + "</ul>";
  }

  // A Uruguayan mobile (09 + 7 digits, or +598 9 + 7 digits) on a place in Uruguay: its WhatsApp link, without the
  // leading 0 (1.0.2). Anything else (a landline, a number in Argentina, an odd length): "".
  function whatsappUrl(p) {
    if (!p || p.country !== "Uruguay" || !p.phone) return "";
    var digits = String(p.phone).replace(/\D/g, "");
    if (/^09\d{7}$/.test(digits)) return "https://wa.me/598" + digits.slice(1);
    if (/^5989\d{7}$/.test(digits)) return "https://wa.me/" + digits;
    return "";
  }

  // The number, «Llamar» and, for a Uruguayan mobile, «WhatsApp» (opened outside: Capacitor hands it to WhatsApp or the
  // browser). Nothing is sent to CeliacMap. `cls` is each card's link class.
  function phoneHtml(p, cls) {
    var number = String(p.phone);
    var call = '<a class="' + cls + ' pp-call" href="tel:' + esc(number.replace(/[^\d+]/g, "")) + '" aria-label="' +
      esc(tr("Llamar al ", "Call ") + number) + '">' + ICONS.phone + esc(tr("Llamar", "Call")) + "</a>";
    var wa = whatsappUrl(p);
    var chat = wa
      ? '<a class="' + cls + ' pp-whatsapp" href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer" aria-label="' +
        esc(tr("Escribir por WhatsApp al " + number, "Message " + number + " on WhatsApp")) + '">' + ICONS.chat +
        "WhatsApp</a>"
      : "";
    return '<span class="pp-phone">' + esc(number) + '</span><span class="pp-phone-actions">' + call + chat + "</span>";
  }

  function field(label, valueHtml) {
    return (
      '<div class="pp-field"><span class="pp-field-label">' + esc(label) +
      '</span><span class="pp-field-value">' + valueHtml + "</span></div>"
    );
  }

  // "Street and number, city": the first part of the stored address plus the city, without postcode, department,
  // province or country, and without the city twice. A Google plus code ("QJF7+G82") is not a street: it is dropped.
  var PLUS_CODE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{0,3}\s*/i;

  function shortAddress(p) {
    var city = String(p.city || "").trim();
    var street = String(p.address || "").split(",")[0].trim().replace(PLUS_CODE, "").trim();
    if (!street || normalize(street) === normalize(city)) return city;
    return city ? street + ", " + city : street;
  }

  // Directions to the place's own coordinates (Maps URLs, no key).
  function directionsUrl(p) {
    return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(p.lat + "," + p.lng);
  }

  // A Maps URLs search built only from our own fields (name, address, city): no key and no Google place id (ADR-012).
  function googleMapsSearchUrl(p) {
    var query = [p.name, p.address, p.city].filter(function (s) { return s; }).join(" ");
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
  }

  // Renders only the fields present on the row. No Google rating (ADR-012): the community signal is the vote.
  // `distance` is the already formatted straight-line distance, or "" when there is no position.
  function panelHtml(p, distance) {
    var l = lang();
    var cat = (LABELS.category[p.category] && LABELS.category[p.category][l]) || p.category;
    var saf = (LABELS.safety[p.safety_level] && LABELS.safety[p.safety_level][l]) || p.safety_level;
    var P = LABELS.panel;
    var html = '<h3 class="pp-title">' + esc(p.name) + "</h3>";
    if (p.city) html += '<p class="pp-meta">' + esc(p.city) + "</p>";
    if (p.address) html += '<p class="pp-address">' + esc(p.address) + '</p>';
    if (distance) html += '<p class="pp-distance">' + esc(distance) + '</p>';
    html += '<a class="pp-directions" href="https://www.google.com/maps/dir/?api=1&amp;destination=' +
      encodeURIComponent(p.lat + ',' + p.lng) + '" target="_blank" rel="noopener noreferrer">' +
      tr('Cómo llegar ↗', 'Get directions ↗') + '</a>';
    html += '<a class="pp-directions pp-gmaps" href="' + esc(googleMapsSearchUrl(p)) +
      '" target="_blank" rel="noopener noreferrer">' + tr('Ver en Google Maps ↗', 'View on Google Maps ↗') + '</a>';

    html += '<div class="pp-badges">' +
      '<span class="pp-badge pp-badge--cat">' + esc(cat) + "</span>" +
      '<span class="pp-badge ' + safetyBadgeClass(p.safety_level) + '">' + esc(saf) + "</span>" +
      "</div>" + levelNoteHtml(p) + warningHtml(p);

    html += '<div class="pp-fields">';
    if (p.phone) html += field(P.phone[l], phoneHtml(p, "pp-link"));
    if (p.opening_hours) html += field(P.hours[l], hoursHtml(p.opening_hours));
    if (p.website) {
      html += field(
        P.website[l],
        '<a class="pp-link" href="' + esc(p.website) + '" target="_blank" rel="noopener">' +
          esc(P.visit[l]) + ICONS.external + "</a>"
      );
    }
    if (p.social_url) {
      var socialText = p.social_url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
      html += field(
        P.social[l],
        '<a class="pp-link" href="' + esc(p.social_url) + '" target="_blank" rel="noopener">' +
          socialIcon(p.social_url) + esc(socialText) + "</a>"
      );
    }
    html += "</div>";

    var srcLabel = (LABELS.source[p.source] && LABELS.source[p.source][l]) || "";
    if (srcLabel) {
      html += '<div class="pp-badges"><span class="pp-badge pp-badge--source">' + esc(srcLabel) + "</span></div>";
    }

    // «Lo recomiendo», «Compartir» and «Reportar un problema»: js/place-actions.js fills it (ADR-014).
    html += '<div class="pp-footer" data-place-actions></div>';
    return html;
  }

  root.CeliacMapCore = {
    PLACES_QUERY: PLACES_QUERY,
    LABELS: LABELS,
    lang: lang,
    tr: tr,
    esc: esc,
    normalize: normalize,
    nameScore: nameScore,
    safetyGroup: safetyGroup,
    safetyBadgeClass: safetyBadgeClass,
    safetyText: safetyText,
    hasWarning: hasWarning,
    warningHtml: warningHtml,
    scopeText: scopeText,
    levelNoteHtml: levelNoteHtml,
    matchesFilters: matchesFilters,
    popupHtml: popupHtml,
    panelHtml: panelHtml,
    googleMapsSearchUrl: googleMapsSearchUrl,
    shortAddress: shortAddress,
    directionsUrl: directionsUrl,
    hoursHtml: hoursHtml,
    whatsappUrl: whatsappUrl,
    phoneHtml: phoneHtml,
    socialIcon: socialIcon,
    ICONS: ICONS
  };
})(typeof window !== "undefined" ? window : this);
