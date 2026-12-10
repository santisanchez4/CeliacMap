/* =====================================================================
   CeliacMap — main.js
   Lightweight progressive enhancement: mobile nav, smooth-scroll active
   links, ES/EN language toggle, and scroll reveal. No dependencies.
   The page is fully usable with JavaScript disabled (Spanish default).
   ===================================================================== */
(function () {
  "use strict";

  /* --------------------------- Current year ------------------------- */
  var yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ----------------------------- Mobile nav ------------------------- */
  var navToggle = document.getElementById("nav-toggle");
  var mainNav = document.getElementById("main-nav");

  function closeNav() {
    if (!mainNav) return;
    mainNav.classList.remove("open");
    if (navToggle) navToggle.setAttribute("aria-expanded", "false");
  }

  if (navToggle && mainNav) {
    navToggle.addEventListener("click", function () {
      var open = mainNav.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    // Close the menu after tapping a link (mobile).
    mainNav.addEventListener("click", function (e) {
      if (e.target.closest("a")) closeNav();
    });
  }

  /* --------------------- Active nav link on scroll ------------------ */
  var navLinks = Array.prototype.slice.call(
    document.querySelectorAll(".main-nav a[href^='#']")
  );
  var sections = navLinks
    .map(function (link) {
      return document.querySelector(link.getAttribute("href"));
    })
    .filter(Boolean);

  if ("IntersectionObserver" in window && sections.length) {
    var navObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var id = entry.target.id;
          navLinks.forEach(function (link) {
            link.classList.toggle(
              "active",
              link.getAttribute("href") === "#" + id
            );
          });
        });
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    sections.forEach(function (s) { navObserver.observe(s); });
  }

  /* ---------------------------- Scroll reveal ----------------------- */
  var reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    var revealObserver = new IntersectionObserver(
      function (entries, obs) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    reveals.forEach(function (el) { revealObserver.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("is-visible"); });
  }

  /* ---------------------- Language toggle (ES/EN) ------------------- */
  // Spanish lives in the HTML and is the default. We snapshot it on load,
  // so the dictionary below only needs to hold the English strings.
  var EN = {
    "skip": "Skip to main content",
    "offline.notice": "You're offline. The map, the assistant and the forms need an internet connection: try again once it's back.",

    "nav.problem": "Problem",
    "nav.solution": "Solution",
    "nav.features": "Features",
    "nav.map": "Map",
    "nav.about": "About",

    "lang.current": "EN",
    "lang.other": "ES",

    "hero.eyebrow": "Gluten-free community",
    "hero.title": "Eating out, without fear.",
    "hero.subtitle": "The map of gluten-free places the celiac community looks after and grows.",
    "hero.ctaPrimary": "Explore the map",
    "hero.ctaSecondary": "How it works",
    "hero.stat1": "places in the vision",
    "hero.stat2": "countries: Argentina and Uruguay",
    "hero.stat3": "always-updated info",
    "hero.badge": "100% gluten-free",

    "problem.eyebrow": "The problem",
    "problem.title": "Eating out shouldn't be a risk",
    "problem.lead": "Every outing brings the same question: can I eat here without risk?",
    "problem.c1.title": "Constant uncertainty",
    "problem.c1.text": "Not knowing if a place is suitable creates stress at every meal away from home.",
    "problem.c2.title": "Cross-contamination risk",
    "problem.c2.text": "A single cross-contamination can harm the health of a person with celiac disease.",
    "problem.c3.title": "Scattered information",
    "problem.c3.text": "Data is spread across groups, social media and loose recommendations.",

    "solution.eyebrow": "The solution",
    "solution.title": "One place to find it all",
    "solution.lead": "Everything gluten-free, gathered on one clear map and looked after by the community.",
    "solution.s1.title": "Search",
    "solution.s1.text": "Find gluten-free restaurants, cafés and shops near you in seconds.",
    "solution.s2.title": "Get informed",
    "solution.s2.text": "Each place shows its label, what it is based on and opinions from the community.",
    "solution.s3.title": "Share",
    "solution.s3.text": "Add new places and help the network grow for everyone.",

    "features.eyebrow": "Features",
    "features.title": "Everything you need, in one platform",
    "features.lead": "Simple, clear and made for everyday life.",
    "features.f1.title": "Smart search",
    "features.f1.text": "Filter by location, type of place and label.",
    "features.f2.title": "Interactive map",
    "features.f2.text": "See all the gluten-free places near you at a glance.",
    "features.f3.title": "Clear labels",
    "features.f3.text": "Two labels, and next to each one what it is based on and what it does not guarantee.",
    "features.f4.title": "Real reviews",
    "features.f4.text": "Experiences from other celiac people who have been there.",
    "features.previewTag": "This is how a place looks on the map",
    "features.preview.category": "Restaurant",
    "features.preview.addressLabel": "Address",
    "features.preview.report": "Report an error",

    "map.eyebrow": "Interactive map",
    "map.title": "The heart of CeliacMap",
    "map.lead": "Gluten-free places, two clear labels and quick filters. All at a glance.",
    "map.chip1": "All",
    "map.chip2": "Restaurants",
    "map.chip3": "Cafés",
    "map.chip4": "Shops",
    "map.popupBadge": "100% gluten-free",
    "map.legend1": "100% gluten-free venue",
    "map.legend2": "Has gluten-free options",
    "map.disclaimer": "“100% gluten-free venue”: as stated by the venue itself. “Has gluten-free options”: as published by the venue or reported by its customers. CeliacMap does not inspect or certify places and labels are not a medical guarantee: always confirm at the venue.",
    "map.allCities": "All cities",
    "map.searchPlaceholder": "Search a gluten-free place…",

    "ranking.eyebrow": "Ranking",
    "ranking.title": "Community favorites",
    "ranking.lead": "The places the community recommends most. Recommend yours.",
    "ranking.note": "Only places published on the map. Votes order the ranking: they don't approve places or change their label. CeliacMap does not inspect or certify places: always confirm at the venue.",
    "ranking.top3.title": "Community top 3",
    "ranking.top3.link": "See the full ranking →",

    "suggest.eyebrow": "Add a place",
    "suggest.title": "The community grows the map",
    "suggest.lead": "Know a gluten-free place that isn't on the map yet? Adding it will be this simple.",
    "suggest.s1.title": "Fill in the place details",
    "suggest.s1.text": "Give the name, the address and the type of business.",
    "suggest.s2.title": "Share your experience",
    "suggest.s2.text": "Tell us what they offer gluten-free, how they prepare it and how it went.",
    "suggest.s3.title": "Help the community",
    "suggest.s3.text": "Your contribution is reviewed and, if confirmed, made available to everyone.",
    "suggest.form.title": "Know a place? Add it",
    "suggest.form.intro": "Tell us about a gluten-free place that isn't on the map yet. We review it and, if confirmed, it appears for the whole community.",
    "suggest.form.name": "Place name *",
    "suggest.form.namePh": "e.g. Gluten-Free Café",
    "suggest.form.address": "Address *",
    "suggest.form.addressPh": "e.g. Av. 18 de Julio 1234",
    "suggest.form.city": "City *",
    "suggest.form.cityPh": "e.g. Montevideo",
    "suggest.form.country": "Country *",
    "suggest.form.countryPh": "Choose a country",
    "suggest.form.category": "Type (optional)",
    "suggest.form.categoryAny": "Unspecified",
    "suggest.form.catRestaurant": "Restaurant",
    "suggest.form.catCafe": "Café / Bakery",
    "suggest.form.catShop": "Shop / Health-food store",
    "suggest.form.url": "Reference link (optional)",
    "suggest.form.urlPh": "Instagram, Google Maps or website",
    "suggest.form.notes": "Notes (optional)",
    "suggest.form.notesPh": "Why is it suitable? Gluten-free menu, certification, protocol?",
    "suggest.form.submit": "Send suggestion",
    "suggest.form.disclaimer": "Your suggestion is reviewed before publishing. Each place's label is an estimate, not a medical guarantee.",

    "kitchen.legend": "About the kitchen (optional, but it helps a lot)",
    "kitchen.intro": "Having gluten-free options and being a 100% gluten-free space are not the same thing. Tell us how they work; we review it before deciding which label it gets.",
    "kitchen.q1": "Is the kitchen exclusively gluten-free?",
    "kitchen.q1.yes": "Yes: only products for celiacs are cooked and sold",
    "kitchen.q1.no": "No: they also cook with gluten",
    "kitchen.unknown": "I don't know",
    "kitchen.q2": "How do they prepare what is suitable for celiacs?",
    "kitchen.q2.separateKitchen": "Separate kitchen",
    "kitchen.q2.separatePrep": "Same kitchen, with separate preparation (utensils, surfaces, schedules)",
    "kitchen.q2.sharedKitchen": "Same kitchen, no separation",

    "report.form.title": "Been to a place on the map? Tell us how it went",
    "report.form.intro": "Recommend it if it went well, or report a problem. We add it as evidence for review; it never changes the map on its own.",
    "report.form.typeLegend": "What do you want to do? *",
    "report.form.typePositive": "Recommend",
    "report.form.typeNegative": "Report",
    "report.form.searchLabel": "Place *",
    "report.form.searchPh": "Search the place by name…",
    "report.form.clear": "Change place",
    "report.noMatch.positive.text": "We couldn't find it on the map. If it's a new place, suggest it instead.",
    "report.noMatch.positive.cta": "Suggest it as a new place",
    "report.noMatch.negative.text": "We couldn't find that place on the map. Check that the name matches, or if it's really not published yet, there's nothing to report.",
    "report.noMatch.negative.hint": "Looking for a different place? Try searching again.",
    "report.form.descriptionLabel": "Tell us what happened *",
    "report.form.descriptionPh": "Describe your experience: what you found, when, and any relevant detail.",
    "report.author.label": "Your name (optional)",
    "report.author.ph": "How you want your name to appear",
    "report.author.noticePositive": "Optional. If you enter it, you agree to it being published with your comment after review. We suggest a first name and initial (like \"Ana P.\") or a nickname. If left blank, it shows as \"Anonymous\". You can ask us to remove it:",
    "report.author.noticeNegative": "Reports are not published: we review them internally.",
    "report.form.submit": "Send",
    "report.form.disclaimer": "Your contribution is added as evidence and reviewed together with the place's existing information; it doesn't change its status automatically.",

    "reviews.eyebrow": "Reviews",
    "reviews.title": "The voice of the community",
    "reviews.lead": "What people say who have already been to these places.",

    "ai.eyebrow": "Future vision",
    "ai.title": "Artificial intelligence at the service of the community",
    "ai.lead": "Agents that discover places, review the evidence and keep the data up to date. With human review when needed.",
    "ai.li1": "Automatically discover new gluten-free places.",
    "ai.li2": "Review and cross-check reviews to detect inconsistencies.",
    "ai.li3": "Keep menus and data always up to date.",

    "about.eyebrow": "About the project",
    "about.title": "An idea with purpose",
    "about.lead": "CeliacMap exists so the celiac community in Argentina and Uruguay can eat out better informed: gluten-free places on one map, and the voice of the people who know them.",
    "about.note": "CeliacMap is an independent personal project. No place is on the map because it paid, and labels cannot be bought. To reach us:",

    "cta.title": "Join a better-informed way to eat out",
    "cta.text": "Explore the map and join the community that makes eating gluten-free simple.",
    "cta.primary": "Explore the map",

    "nav.partners": "Partners",
    "partners.eyebrow": "Partners",
    "partners.title": "Who supports CeliacMap",
    "partners.label": "Partner",
    "partners.disclaimer": "Partners support the project. They have no influence on which places appear on the map or on their label.",
    "partners.bienestar.text": "Handmade gluten-free, vegan, lactose-free and sugar-free products, in Fray Bentos (Uruguay).",
    "partners.invite.text": "Run a gluten-free business and want to become a partner? Write to",
    "partners.invite.href": "mailto:hola@celiacmap.org?subject=Partnership%20with%20CeliacMap",

    "footer.tagline": "Gluten-free places, mapped by the community.",
    "footer.contact": "Let's stay in touch",
    "footer.privacy": "Privacy",
    "footer.terms": "Terms",
    "privacy.notice.send": "By sending, you accept the",
    "privacy.notice.link": "privacy policy (in Spanish)",
    "footer.sources": "Neighbourhood boundaries the assistant uses (simplified):",
    "notice.lead": "Notice: from 17 December 2026, the",
    "notice.policy": "privacy policy",
    "notice.and": "and",
    "notice.terms": "terms",
    "notice.rest": "1.2.2 apply. They add reporting a problem from a place's card, by choosing a reason, and recommending places in the app too. Both are sent with a random identifier, without your name or email.",
    "notice.more": "See the changes",
    "footer.sources.mvd": "Montevideo: Intendencia de Montevideo, from INE (free use, Res. 640/10)",
    "footer.sources.caba": "Buenos Aires: Government of the City of Buenos Aires (GCBA)",

    "app.map.title": "Map of gluten-free places",
    "app.fabs.label": "Map actions",
    "app.fab.locate": "My location",
    "app.fab.filters": "Filters",
    "app.fab.list": "List",
    "app.filters.title": "Filters",
    "app.filters.soon": "Filters by label and type of place arrive in an upcoming version.",
    "app.places.error": "Couldn't load the places. Check your connection and open the app again.",
    "app.places.saved": "Offline. Places saved on",
    "app.places.stale": "; they may be out of date. Places in Argentina need a connection.",
    "app.places.expired": "Offline. The saved places are more than 30 days old and are no longer shown. Connect to see the places up to date.",
    "app.legend.title": "How to read the labels",
    "app.close": "Close",
    "app.nowebgl": "Your device can't show the interactive map.",
    "app.list.title": "Places",
    "app.sheet.size": "Make the place card bigger or smaller",
    "app.suggest.title": "Suggest a place",
    "app.more.title": "More",
    "app.more.lang": "Language:",
    "app.more.contact": "Contact",
    "app.more.version": "App version",
    "app.licenses.title": "Map licences and data",
    "app.licenses.map": "Map: Protomaps tiles with data from",
    "app.licenses.mapEnd": ", available under the ODbL licence.",
    "app.licenses.places": "Some place locations were obtained from © OpenStreetMap.",
    "app.licenses.code": "Software: MapLibre GL JS, PMTiles and @protomaps/basemaps (BSD-3-Clause); fflate and the map icons (MIT).",
    "app.licenses.fonts": "Typefaces: DM Sans, Playfair Display and Noto Sans (SIL Open Font License 1.1).",
    "suggest.offline": "You're offline. Sending the suggestion needs a connection; what you type is not saved or sent later.",
    "app.tabs.label": "App sections",
    "app.tab.map": "Map",
    "app.tab.list": "List",
    "app.tab.suggest": "Suggest",
    "app.tab.more": "More",
    "meta.title": "CeliacMap — Map of gluten-free places",
    "a11y.home": "CeliacMap home",
    "a11y.mainNav": "Main navigation",
    "a11y.openMenu": "Open menu",
    "a11y.search": "Search a place by name",
    "a11y.clearSearch": "Clear search",
    "a11y.suggestions": "Place suggestions",
    "a11y.mapFilters": "Map filters",
    "a11y.city": "Choose a city",
    "a11y.map": "Map of gluten-free places",
    "a11y.nearby": "Near me",
    "a11y.rankingCountry": "Ranking country",
    "a11y.footerNav": "Footer links",
    "a11y.partnerLogo": "Bienestar Gluten Free logo"
  };

  var i18nNodes = Array.prototype.slice.call(
    document.querySelectorAll("[data-i18n]")
  );

  // Snapshot the Spanish defaults straight from the markup.
  var ES = {};
  i18nNodes.forEach(function (node) {
    ES[node.getAttribute("data-i18n")] = node.textContent;
  });

  // Same pattern for placeholder-translated inputs (e.g. the map search box).
  var i18nPhNodes = Array.prototype.slice.call(
    document.querySelectorAll("[data-i18n-placeholder]")
  );
  var ESph = {};
  i18nPhNodes.forEach(function (node) {
    ESph[node.getAttribute("data-i18n-placeholder")] = node.getAttribute("placeholder") || "";
  });

  // And for links whose href changes with the language (the partners mailto subject).
  var i18nHrefNodes = Array.prototype.slice.call(
    document.querySelectorAll("[data-i18n-href]")
  );
  var ESHref = {};
  i18nHrefNodes.forEach(function (node) {
    ESHref[node.getAttribute("data-i18n-href")] = node.getAttribute("href") || "";
  });

  // Screen-reader labels and alt texts (1.0.2): the Spanish default is the markup's own value.
  var i18nAttrNodes = [];
  [["data-i18n-aria", "aria-label"], ["data-i18n-alt", "alt"]].forEach(function (pair) {
    Array.prototype.forEach.call(document.querySelectorAll("[" + pair[0] + "]"), function (node) {
      i18nAttrNodes.push({ node: node, key: node.getAttribute(pair[0]), attr: pair[1], es: node.getAttribute(pair[1]) || "" });
    });
  });

  function applyLang(lang) {
    var dict = lang === "en" ? EN : ES;
    i18nNodes.forEach(function (node) {
      var key = node.getAttribute("data-i18n");
      if (dict[key] != null) node.textContent = dict[key];
    });
    i18nPhNodes.forEach(function (node) {
      var key = node.getAttribute("data-i18n-placeholder");
      var val = lang === "en" ? EN[key] : ESph[key];
      if (val != null) node.setAttribute("placeholder", val);
    });
    i18nHrefNodes.forEach(function (node) {
      var key = node.getAttribute("data-i18n-href");
      var val = lang === "en" ? EN[key] : ESHref[key];
      if (val) node.setAttribute("href", val);
    });
    i18nAttrNodes.forEach(function (item) {
      var val = lang === "en" ? EN[item.key] : item.es;
      if (val) item.node.setAttribute(item.attr, val);
    });
    document.documentElement.setAttribute("lang", lang);
    try { localStorage.setItem("celiacmap-lang", lang); } catch (e) {}
    // Let other modules (map.js) re-render their dynamic, non-data-i18n text.
    try { document.dispatchEvent(new CustomEvent("celiacmap:lang", { detail: lang })); } catch (e) {}
  }

  var langToggle = document.getElementById("lang-toggle");
  var stored;
  try { stored = localStorage.getItem("celiacmap-lang"); } catch (e) {}
  if (stored === "en") applyLang("en");

  if (langToggle) {
    langToggle.addEventListener("click", function () {
      var next = document.documentElement.getAttribute("lang") === "en" ? "es" : "en";
      applyLang(next);
    });
  }
})();
