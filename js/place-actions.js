/* =====================================================================
   CeliacMap — js/place-actions.js
   «Lo recomiendo», «Compartir» and «Reportar un problema» on a place's card,
   the same on the web's panel (js/map.js) and the app's sheet
   (js/app-sheet.js), which only call mount() (ADR-014).
   - A recommendation is the ADR-005 vote: one POST to place_votes with a
     random token kept in this browser or app install; it orders the ranking
     and never touches a place's status or label.
   - A report goes to place_reports with a reason and an optional note; the
     server decides what it does (agents/review_handler.py) and never changes
     the label. Nothing of it is published.
   - Sharing sends nothing to CeliacMap: the text and the link go to the app
     the person picks (Android's chooser in the app, navigator.share or the
     clipboard on the web). It never carries a distance or a position.
   - Until policy and terms 1.2.2 apply (js/terms-date.js, 2026-12-17 00:44
     in Uruguay), the card leaves out «Reportar un problema» everywhere and
     «Lo recomiendo» with its count in the app; the web keeps «Lo
     recomiendo», which policy 1.2.1 §3.3 already covers.
   ===================================================================== */
(function () {
  "use strict";

  var core = window.CeliacMapCore;
  if (!core) return;
  var cfg = window.CELIACMAP_CONFIG || {};
  var REST = (cfg.SUPABASE_URL || "").replace(/\/+$/, "") + "/rest/v1";

  var SITE = "https://celiacmap.org/";
  // The published page, also from the app: the app opens it outside, so the card and its form stay as they were.
  var PRIVACY_URL = SITE + "privacidad.html";
  var PLACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // The same keys js/ranking.js and js/report.js used, so votes and tokens already in a browser are kept.
  var VOTER_KEY = "celiacmap-voter-token";
  var VOTED_KEY = "celiacmap-voted";
  var VOTE_LAST_KEY = "celiacmap-vote-last";
  var VOTE_COOLDOWN_MS = 10000;
  var REPORTER_KEY = "celiacmap-reporter-token";
  var REPORT_LAST_KEY = "celiacmap-report-last";
  var REPORT_COOLDOWN_MS = 60000;
  var NOTE_MIN = 5;
  var NOTE_MAX = 500;

  var REASONS = [
    { value: "not_100", es: "No es 100% sin gluten (también usan gluten)", en: "It isn't 100% gluten-free (they also use gluten)" },
    { value: "no_gf_options", es: "Ya no tiene opciones sin gluten", en: "It no longer has gluten-free options" },
    { value: "closed_moved", es: "Cerró o se mudó", en: "It closed or moved" },
    { value: "wrong_info", es: "Dirección, horario o teléfono incorrecto", en: "Wrong address, hours or phone" },
    { value: "other", es: "Otro", en: "Other" }
  ];

  var T = {
    recommend: ["Lo recomiendo", "I recommend it"],
    recommended: ["Lo recomendás", "You recommend it"],
    share: ["Compartir", "Share"],
    report: ["Reportar un problema", "Report a problem"],
    reportTitle: ["¿Qué problema encontraste?", "What problem did you find?"],
    note: ["Nota (opcional)", "Note (optional)"],
    noteHint: ["No escribas datos de salud ni datos personales. El reporte no se publica.",
      "Don't write health or personal details. The report is not published."],
    consentLead: ["Al enviar aceptás la", "By sending, you accept the"],
    consentLink: ["política de privacidad", "privacy policy (in Spanish)"],
    send: ["Enviar reporte", "Send report"],
    cancel: ["Cancelar", "Cancel"],
    thanksVote: ["Gracias por recomendarlo.", "Thanks for recommending it."],
    already: ["Ya lo recomendaste.", "You already recommended it."],
    voteWait: ["Esperá un momento antes de recomendar otro lugar.", "Wait a moment before recommending another place."],
    copied: ["Enlace copiado.", "Link copied."],
    shareError: ["No se pudo compartir.", "Couldn't share."],
    noReason: ["Elegí un motivo.", "Choose a reason."],
    short: ["La nota tiene que tener al menos 5 caracteres, o dejala vacía.",
      "The note needs at least 5 characters, or leave it empty."],
    reportWait: ["Esperá un minuto antes de mandar otro reporte.", "Wait a minute before sending another report."],
    thanksReport: ["Gracias. Lo vamos a revisar. El reporte no se publica.",
      "Thanks. We'll review it. The report is not published."],
    sendError: ["No se pudo enviar. Revisá tu conexión y probá de nuevo.",
      "Couldn't send it. Check your connection and try again."]
  };
  function t(key) { return T[key][core.lang() === "en" ? 1 : 0]; }

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }

  function randomToken(prefix) {
    var c = window.crypto;
    return c && c.randomUUID ? c.randomUUID() : prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function token(key, prefix) {
    var tok = lsGet(key);
    if (tok && tok.length >= 8 && tok.length <= 64) return tok;
    tok = randomToken(prefix);
    lsSet(key, tok);
    return tok;
  }

  function post(table, body) {
    return window.fetch(REST + "/" + table, {
      method: "POST",
      headers: {
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      },
      body: JSON.stringify(body)
    });
  }

  /* ------------------------------ Link and share ------------------------------ */
  function isPlaceId(id) { return typeof id === "string" && PLACE_ID_RE.test(id); }

  function placeUrl(p) {
    return SITE + "?lugar=" + encodeURIComponent(p && p.id ? p.id : p);
  }

  // The label with its scope (frontend_public_copy: no label without it) and the community notice; nothing else.
  function shareText(p) {
    var dedicated = core.safetyGroup(p.safety_level) === "gluten_free_100";
    var scope = dedicated
      ? core.tr("según lo que declara el local", "as stated by the venue")
      : core.tr("según el local o sus clientes", "per the venue or its customers");
    var warning = core.hasWarning(p) ? " · " + core.tr("Reportado por la comunidad", "Reported by the community") : "";
    return (p.name || "") + " — " + core.safetyText(p.safety_level) + ", " + scope + warning + ". " +
      core.tr("En CeliacMap: ", "On CeliacMap: ") + placeUrl(p);
  }

  // Resolves to "shared" | "copied" | "cancelled" | "error".
  function share(p) {
    var text = shareText(p);
    var plugins = window.Capacitor && window.Capacitor.Plugins;
    if (plugins && plugins.Share && plugins.Share.share) {
      return Promise.resolve()
        .then(function () { return plugins.Share.share({ title: p.name || "", text: text, dialogTitle: t("share") }); })
        .then(function () { return "shared"; }, function () { return "cancelled"; });
    }
    var nav = window.navigator || {};
    if (nav.share) {
      return Promise.resolve()
        .then(function () { return nav.share({ title: p.name || "", text: text }); })
        .then(function () { return "shared"; }, function (err) {
          return err && err.name === "AbortError" ? "cancelled" : copy(p);
        });
    }
    return copy(p);
  }
  function copy(p) {
    var nav = window.navigator || {};
    if (!nav.clipboard || !nav.clipboard.writeText) return Promise.resolve("error");
    return Promise.resolve()
      .then(function () { return nav.clipboard.writeText(placeUrl(p)); })
      .then(function () { return "copied"; }, function () { return "error"; });
  }

  /* ------------------------------- Lo recomiendo ------------------------------- */
  function votedList() {
    try { var list = JSON.parse(lsGet(VOTED_KEY) || "[]"); return Array.isArray(list) ? list : []; } catch (e) { return []; }
  }
  function hasRecommended(id) { return votedList().indexOf(id) !== -1; }
  function markRecommended(id) {
    var list = votedList();
    if (list.indexOf(id) === -1) { list.push(id); lsSet(VOTED_KEY, JSON.stringify(list)); }
  }

  function countText(n) {
    n = n || 0;
    if (n <= 0) return "";
    if (n === 1) return core.tr("1 persona lo recomienda", "1 person recommends it");
    return core.tr(n + " personas lo recomiendan", n + " people recommend it");
  }

  // Resolves to "ok" (a new recommendation) | "already" | "cooldown" | "error".
  function recommend(id) {
    if (hasRecommended(id)) return Promise.resolve("already");
    if (Date.now() - (parseInt(lsGet(VOTE_LAST_KEY), 10) || 0) < VOTE_COOLDOWN_MS) return Promise.resolve("cooldown");
    return post("place_votes", { place_id: id, voter_token: token(VOTER_KEY, "v") }).then(function (res) {
      // 409 = this token already voted for this place (unique constraint): it is counted.
      if (res.ok) { markRecommended(id); lsSet(VOTE_LAST_KEY, String(Date.now())); return "ok"; }
      if (res.status === 409) { markRecommended(id); return "already"; }
      return "error";
    }, function () { return "error"; });
  }

  /* ---------------------------- Reportar un problema ---------------------------- */
  function reasonsFor(p) {
    var dedicated = core.safetyGroup(p.safety_level) === "gluten_free_100";
    var l = core.lang() === "en" ? "en" : "es";
    return REASONS.filter(function (r) { return dedicated || r.value !== "not_100"; })
      .map(function (r) { return { value: r.value, label: r[l] }; });
  }

  // Resolves to "ok" | "no_reason" | "short" | "cooldown" | "error".
  function sendReport(p, reason, note) {
    var allowed = reasonsFor(p).map(function (r) { return r.value; });
    if (allowed.indexOf(reason) === -1) return Promise.resolve("no_reason");
    note = String(note || "").trim().slice(0, NOTE_MAX);
    if (note && note.length < NOTE_MIN) return Promise.resolve("short");
    if (Date.now() - (parseInt(lsGet(REPORT_LAST_KEY), 10) || 0) < REPORT_COOLDOWN_MS) return Promise.resolve("cooldown");
    var body = { place_id: p.id, report_type: "negative", reason: reason, reporter_token: token(REPORTER_KEY, "r") };
    if (note) body.description = note;
    return post("place_reports", body).then(function (res) {
      if (!res.ok) return "error";
      lsSet(REPORT_LAST_KEY, String(Date.now()));
      return "ok";
    }, function () { return "error"; });
  }

  /* ------------------------------------ Card ------------------------------------ */
  // Without terms-date.js nothing new is offered.
  function newTermsInForce() {
    var terms = window.CeliacMapTerms;
    return !!(terms && terms.inForce());
  }
  function inApp() {
    return !!(document.body && document.body.classList.contains("app"));
  }

  function html(p) {
    var esc = core.esc;
    var inForce = newTermsInForce();
    var withRecommend = inForce || !inApp();
    var done = hasRecommended(p.id);
    var count = countText(p.vote_count);
    var reasons = reasonsFor(p).map(function (r) {
      return '<label class="place-report-reason"><input type="radio" name="place-report-reason" value="' + esc(r.value) +
        '"> ' + esc(r.label) + "</label>";
    }).join("");
    var report = !inForce ? "" :
        '<button type="button" class="place-report-toggle" data-place-action="report" aria-expanded="false" ' +
          'aria-controls="place-report-form">' + esc(t("report")) + "</button>" +
        '<form class="place-report" id="place-report-form" novalidate hidden>' +
          '<fieldset class="place-report-reasons"><legend>' + esc(t("reportTitle")) + "</legend>" + reasons + "</fieldset>" +
          '<label class="place-report-note-label" for="place-report-note">' + esc(t("note")) + "</label>" +
          '<textarea id="place-report-note" class="place-report-note" rows="3" maxlength="' + NOTE_MAX + '" ' +
            'aria-describedby="place-report-hint"></textarea>' +
          '<p class="place-report-hint" id="place-report-hint">' + esc(t("noteHint")) + "</p>" +
          '<p class="place-report-consent">' + esc(t("consentLead")) + ' <a href="' + PRIVACY_URL + '">' +
            esc(t("consentLink")) + "</a>.</p>" +
          '<div class="place-report-buttons">' +
            '<button type="submit" class="place-action place-action--primary">' + esc(t("send")) + "</button>" +
            '<button type="button" class="place-action" data-place-action="report-cancel">' + esc(t("cancel")) + "</button>" +
          "</div>" +
        "</form>";
    return (
      '<div class="place-actions">' +
        (withRecommend
          ? '<p class="place-recommend-count" data-recommend-count' + (count ? "" : " hidden") + ">" + esc(count) + "</p>"
          : "") +
        '<div class="place-actions-row">' +
          (withRecommend
            ? '<button type="button" class="place-action' + (done ? " is-done" : "") + '" data-place-action="recommend"' +
              (done ? " disabled" : "") + ">" + esc(t(done ? "recommended" : "recommend")) + "</button>"
            : "") +
          '<button type="button" class="place-action" data-place-action="share">' + esc(t("share")) + "</button>" +
        "</div>" +
        report +
        '<p class="place-action-status" role="status"></p>' +
      "</div>"
    );
  }

  // Fills the card's [data-place-actions] slot inside `container` for place `p`.
  function mount(container, p) {
    var slot = container && container.querySelector("[data-place-actions]");
    if (!slot || !p || !p.id) return;
    slot.innerHTML = html(p);
    var status = slot.querySelector(".place-action-status");
    var form = slot.querySelector("form.place-report");
    var toggle = slot.querySelector('[data-place-action="report"]');
    var countEl = slot.querySelector("[data-recommend-count]");

    function say(key) { status.textContent = key ? t(key) : ""; }
    function clearForm() {
      Array.prototype.forEach.call(form.querySelectorAll('input[name="place-report-reason"]'), function (r) { r.checked = false; });
      form.querySelector("textarea").value = "";
    }
    function openForm(open) {
      form.hidden = !open;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) say("");
    }
    function paintDone(btn) {
      btn.textContent = t("recommended");
      btn.classList.add("is-done");
      btn.disabled = true;
    }

    slot.addEventListener("click", function (event) {
      var btn = event.target && event.target.closest ? event.target.closest("[data-place-action]") : null;
      if (!btn || !slot.contains(btn)) return;
      var action = btn.getAttribute("data-place-action");
      if (action === "recommend" && !btn.disabled) {
        btn.disabled = true;
        recommend(p.id).then(function (r) {
          if (r === "ok") {
            p.vote_count = (p.vote_count || 0) + 1;
            countEl.textContent = countText(p.vote_count);
            countEl.hidden = false;
            paintDone(btn);
            say("thanksVote");
            document.dispatchEvent(new CustomEvent("celiacmap:recommended", { detail: p.id }));
          } else if (r === "already") {
            paintDone(btn);
            say("already");
          } else {
            btn.disabled = false;
            say(r === "cooldown" ? "voteWait" : "sendError");
          }
        });
      } else if (action === "share") {
        share(p).then(function (r) {
          if (r === "copied") say("copied");
          else if (r === "error") say("shareError");
        });
      } else if (action === "report") {
        openForm(form.hidden);
      } else if (action === "report-cancel") {
        clearForm();
        openForm(false);
        toggle.focus();
      }
    });

    if (!form) return;
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var checked = Array.prototype.filter.call(form.querySelectorAll('input[name="place-report-reason"]'),
        function (r) { return r.checked; })[0];
      var note = form.querySelector("textarea").value;
      var submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      sendReport(p, checked ? checked.value : "", note).then(function (r) {
        submit.disabled = false;
        if (r === "ok") {
          clearForm();
          openForm(false);
          say("thanksReport");
          toggle.focus();
          return;
        }
        say({ no_reason: "noReason", short: "short", cooldown: "reportWait" }[r] || "sendError");
      });
    });
  }

  window.CeliacMapPlaceActions = {
    isPlaceId: isPlaceId,
    placeUrl: placeUrl,
    shareText: shareText,
    share: share,
    countText: countText,
    hasRecommended: hasRecommended,
    recommend: recommend,
    reasonsFor: reasonsFor,
    sendReport: sendReport,
    html: html,
    mount: mount
  };
})();
