# Prompt para Claude Code (Plan Mode) — ADR-012 y ADR-013

Uso: en VS Code, terminal en la raíz del repo, `claude`, activar Plan Mode y pegar el bloque de abajo. Antes, mergeá el PR que
trae este archivo y los dos ADRs y hacé `git pull` en `main` (o `git checkout docs/adr-012-013-propuestos`).

---

```text
Vamos a planificar dos decisiones propuestas. Todavía no escribas código ni toques la base: solo leer y planificar.

1. Leé completos, en este orden:
   - docs/architecture/ADR-012-datos-propios-sin-google.md
   - docs/architecture/ADR-013-app-tiendas-mapa-google.md
   - docs/architecture/ADR-010-mobile-strategy.md
   - docs/legal/auditoria-datos-google.md
   - docs/plans/PLAN-mobile-app.md y docs/plans/HANDOFF-mobile-pilot.md (estado vigente = última «Actualización»)
   - docs/runbooks/apk-demo.md
   - docs/legal/inventario-datos.md y docs/legal/politica-de-privacidad.md
   Después mirá el código que esas decisiones tocan: agents/clients/google_places.py, agents/search_agent.py,
   agents/social_agent.py, agents/updater_agent.py, agents/base.py (insert_place_candidate, resolve_location),
   js/map.js, js/ranking.js, supabase/functions/chat/index.ts, db/schema.sql (PLACES-PUBLIC-COLUMNS) y apps/mobile/.

2. Si algo de los ADRs contradice una regla vigente de CLAUDE.md o el estado real del código, decímelo antes de planificar.
   Las reglas vigentes ganan hasta que yo decida otra cosa.

3. Primero ADR-012 (es requisito de ADR-013). Escribí docs/plans/PLAN-datos-propios.md con:
   - Fase 1 (solo lectura): la consulta o script de medición que clasifica los lugares aprobados (fuente propia de
     dirección / re-geocodificable automáticamente / revisión manual). Mostrame el comando literal; no lo corras sin mi «dale».
   - Diseño de la procedencia por campo (columnas o tabla), con migración, grants por columna y tests.
   - Cambios en Search, Social, Updater y Validator para no persistir contenido de Google (solo external_id).
   - Cambios en ficha, ranking y chat para dejar de usar rating / user_ratings_total.
   - Estrategia de geocodificación con licencia compatible (catastro AGESIC/OSM en Uruguay, Nominatim con su política de
     uso), umbral de distancia para revisión manual y atribuciones.
   - Backfill por lotes, staging primero, y la verificación final de que no queda contenido de Places guardado.
   - Tareas en pasos chicos, cada una con su rama, PR, tests y criterio de aceptación.

4. Después ADR-013. Escribí docs/plans/PLAN-app-tiendas.md con:
   - Spike de @capacitor/google-maps en apps/mobile/ (estilo propio, inclinación, edificios 3D, marcadores, clustering,
     convivencia con la WebView): qué se prueba y cómo se registra el resultado.
   - Adaptador de mapa en js/ (Leaflet en web, Google nativo en la app) con tests; la web no debe cambiar visualmente.
   - Lista de países de la app en configuración (Uruguay primero).
   - Consulta sin señal de lugares y fichas sin romper la regla del service worker.
   - Publicación: prueba cerrada y producción en Play, firma fuera del repo, después iOS (proponé cómo compilar en macOS).
   - Política de privacidad y fichas de privacidad de las tiendas.

5. Reglas:
   - Ninguna llamada paga (Google, Anthropic, Tavily) sin estimación y mi OK.
   - Nada contra producción sin mostrar el SQL o comando literal y esperar «dale».
   - Rama por tarea y PR; nunca trabajar en main.
   - Texto público sin «seguro», «verificado», «validado» ni «sin TACC».
   - Al terminar cada plan, registrá este prompt en prompts.md y una entrada en docs/DECISIONS.md según las Documentation
     Rules de CLAUDE.md.

Mostrame el plan de ADR-012 y esperá mi aprobación antes de pasar al de ADR-013.
```
