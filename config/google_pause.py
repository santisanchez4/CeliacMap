"""Temporary pause of every pipeline step that calls Google Maps Platform (decided 2026-11-29).

Why: the Maps Platform terms, §3.2.3 (d)(iii), forbid using the Core Services «in a listings or directory service», and
CeliacMap is a directory (docs/legal/licencias-geocodificacion.md §5; docs/DECISIONS.md, «Pausa temporal de los pasos que
usan Google»). Until the owner decides on docs/plans/EVAL-descubrimiento-y-mapa-app.md:

- paused: Search (Text Search + Details), Social (Find Place), Web (Find Place), the suggestion promoter's Find Place and
  the Updater (Place Details) -- in the monthly pipeline and in the weekly suggestions run;
- still running: the Validator, outreach, the community-report sweep and the weekly retention purge. Since 2026-12-18 the
  suggestion promoter places suggestions without Google, on OpenStreetMap (agents/suggestion_agent.py,
  promote_suggestion_own_location).

Only a PR with the owner's decision turns this off. Nothing reads an environment variable here on purpose: the pause
cannot be lifted by a secret or a manual input.
"""

GOOGLE_PAUSED = True
GOOGLE_PAUSE_REASON = "pausa temporal: términos de Google Maps Platform §3.2.3 (d)(iii), decidida el 2026-11-29"
