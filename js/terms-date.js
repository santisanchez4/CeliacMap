/* =====================================================================
   CeliacMap — js/terms-date.js
   The privacy policy and terms 1.2.2 apply from 2026-12-17 00:44 in
   Uruguay (UTC-3, no daylight time): seven days after the prior notice
   went live on 2026-12-10 at 00:44 (policy §11, terms §8, ADR-014).
   Until then the notice line ([data-until-terms]) shows, and the place
   card (js/place-actions.js) leaves out «Reportar un problema» on the web
   and in the app and «Lo recomiendo» in the app. From then on the line
   hides itself and the card offers them. It reads the device's clock
   only, and sends or keeps nothing.
   ===================================================================== */
(function () {
  "use strict";

  var IN_FORCE_AT = Date.UTC(2026, 11, 17, 3, 44);

  function inForce(now) {
    return (typeof now === "number" ? now : Date.now()) >= IN_FORCE_AT;
  }

  function hideNotices(root) {
    if (!inForce()) return;
    var nodes = (root || document).querySelectorAll("[data-until-terms]");
    for (var i = 0; i < nodes.length; i++) nodes[i].hidden = true;
  }

  window.CeliacMapTerms = { IN_FORCE_AT: IN_FORCE_AT, inForce: inForce, hideNotices: hideNotices };
  hideNotices(document);
})();
