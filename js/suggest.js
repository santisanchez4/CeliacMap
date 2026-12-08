/* =====================================================================
   CeliacMap — js/suggest.js
   Public "Suggest a Place" form. Submits raw user input (no coordinates)
   to the `suggestions` table via the Supabase REST API using the public
   ANON key. RLS allows anon INSERT only (status forced to 'new'); the daily
   pipeline's Suggestion promoter geocodes + dedups + promotes each row into
   `places` (status 'pending') for the Validator to judge before it reaches
   the map. The service_role and Google keys never touch the browser.
   Offline it says so and sends nothing: no copy of the form is kept or
   queued (the app shows it before writing too, in #sg-offline).
   ===================================================================== */
(function () {
  "use strict";

  var cfg = window.CELIACMAP_CONFIG || {};
  var form = document.getElementById("suggest-form");
  if (!form) return;

  var statusEl = document.getElementById("sg-status");
  var submitBtn = document.getElementById("sg-submit");
  var honeypot = document.getElementById("sg-website");
  var nameEl = document.getElementById("sg-name");
  var addressEl = document.getElementById("sg-address");
  var cityEl = document.getElementById("sg-city");
  var countryEl = document.getElementById("sg-country");
  var categoryEl = document.getElementById("sg-category");
  var urlEl = document.getElementById("sg-url");
  var notesEl = document.getElementById("sg-notes");
  var kitchenRoot = document.getElementById("sg-kitchen");
  var kitchen = window.CeliacKitchen && kitchenRoot ? window.CeliacKitchen.attach(kitchenRoot) : null;

  // Spam guards: a too-fast submit and a per-browser cooldown are bot signals.
  var MIN_FILL_MS = 3000;
  var COOLDOWN_MS = 60000;
  var COOLDOWN_KEY = "celiacmap-suggest-last";
  var renderedAt = Date.now();

  var MSG = {
    es: {
      missing: "Completá nombre, dirección, ciudad y país.",
      cooldown: "Esperá un momento antes de enviar otra sugerencia.",
      sending: "Enviando…",
      success: "¡Gracias! Revisamos las sugerencias cada semana; si se confirma, el lugar aparecerá en el mapa.",
      error: "No se pudo enviar. Probá de nuevo en unos minutos.",
      offline: "Sin conexión. Hace falta conexión para enviar la sugerencia; lo que escribas no se guarda ni se envía después.",
      unconfirmed: "No pudimos confirmar el envío: puede que no haya conexión o que se haya cortado. La sugerencia pudo haber llegado o no. Lo que escribiste sigue en pantalla y no se guarda.",
      config: "El formulario no está disponible en este momento."
    },
    en: {
      missing: "Please fill in name, address, city and country.",
      cooldown: "Please wait a moment before sending another suggestion.",
      sending: "Sending…",
      success: "Thanks! We review suggestions every week; if it is confirmed, the place will appear on the map.",
      error: "Could not send. Please try again in a few minutes.",
      offline: "You're offline. Sending the suggestion needs a connection; what you type is not saved or sent later.",
      unconfirmed: "We couldn't confirm the send: you may be offline, or the connection dropped. The suggestion may or may not have arrived. What you typed is still on screen and is not saved.",
      config: "The form is not available right now."
    }
  };

  function lang() {
    return document.documentElement.getAttribute("lang") === "en" ? "en" : "es";
  }

  var offlineEl = document.getElementById("sg-offline");

  function isOffline() {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  }

  function syncOffline() {
    if (offlineEl) offlineEl.hidden = !isOffline();
  }

  syncOffline();
  window.addEventListener("online", syncOffline);
  window.addEventListener("offline", syncOffline);

  function show(key, kind) {
    statusEl.textContent = MSG[lang()][key];
    statusEl.classList.remove("is-success", "is-error");
    if (kind === "ok") statusEl.classList.add("is-success");
    else if (kind === "err") statusEl.classList.add("is-error");
    statusEl.hidden = false;
    // The message sits under the button: bring it fully on screen (in the app, above the tab bar).
    if (kind && statusEl.scrollIntoView) statusEl.scrollIntoView({ block: "nearest" });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();

    // Honeypot filled, or submitted implausibly fast => silently accept so a bot
    // gets no signal, but never send the junk to the database.
    if ((honeypot && honeypot.value) || Date.now() - renderedAt < MIN_FILL_MS) {
      form.reset();
      show("success", "ok");
      return;
    }

    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
      show("config", "err");
      return;
    }

    if (isOffline()) {
      show("offline", "err");
      return;
    }

    var data = {
      name: (nameEl.value || "").trim(),
      address: (addressEl.value || "").trim(),
      city: (cityEl.value || "").trim(),
      country: countryEl.value || "",
      category: categoryEl.value || null,
      evidence_url: (urlEl.value || "").trim() || null,
      notes: (notesEl.value || "").trim() || null,
      origin: "community"
    };

    if (kitchen) {
      var facts = kitchen.read();
      for (var key in facts) {
        if (Object.prototype.hasOwnProperty.call(facts, key)) data[key] = facts[key];
      }
    }

    if (!data.name || !data.address || !data.city || !data.country) {
      show("missing", "err");
      return;
    }

    var last = 0;
    try { last = parseInt(localStorage.getItem(COOLDOWN_KEY), 10) || 0; } catch (e1) {}
    if (Date.now() - last < COOLDOWN_MS) {
      show("cooldown", "err");
      return;
    }

    submitBtn.disabled = true;
    form.setAttribute("aria-busy", "true");
    show("sending");
    var answered = false;

    fetch(cfg.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/suggestions", {
      method: "POST",
      headers: {
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      },
      body: JSON.stringify(data)
    })
      .then(function (res) {
        if (!res.ok) {
          answered = true;
          throw new Error("HTTP " + res.status);
        }
        try { localStorage.setItem(COOLDOWN_KEY, String(Date.now())); } catch (e2) {}
        form.reset();
        renderedAt = Date.now();
        show("success", "ok");
      })
      // No answer at all: no network (the Android WebView keeps navigator.onLine true in airplane mode) or a connection
      // cut after the request left, so the row may exist. Never say it was not sent.
      .catch(function () {
        show(answered ? "error" : "unconfirmed", "err");
      })
      .then(function () {
        submitBtn.disabled = false;
        form.removeAttribute("aria-busy");
      });
  });
})();
