# Plan: app 1.0.2 (10002) y web, compartir, reportar y recomendar (ADR-014)

> Aprobado por el responsable el 2026-12-09, con sus cuatro decisiones (ADR-014). Rama por tarea, PR y CI completo antes de
> `main`. TDD: cada paso empieza con tests que fallan. El AAB se firma localmente con la clave de subida y no se sube
> nada a Play.

> **Cambio de plan del 2026-12-10:** todo sale ya en la 1.0.2. «Reportar» y «Lo recomiendo» se ven desde que sale la
> versión, en la web y en la app; la política y los términos 1.2.2 rigen desde el merge, sin línea de aviso. Además: «Llamar» / «WhatsApp», horario en inglés, la etiqueta tapada y los textos en inglés. Ver la enmienda de ADR-014 y
> `docs/DECISIONS.md`.

## Orden y por qué

1. **Migración.** Sin la columna `reason`, la web y la app no pueden mandar el motivo: PostgREST rechaza una columna
   desconocida.
2. **Backend:** `review_handler.py`.
3. **Front compartido** (web y app).
4. **Política y términos 1.2.2.** Se publican antes de que la app 1.0.2 llegue a testers.
5. **Versión, AAB y APK, y prueba en el A03.**
6. **Cambios en Play Console**, que hace el responsable.

## Pasos

### 1. Esquema (`db/migrations/2026-12-XX-place-reports-reason.sql` + `db/schema.sql`)

- **Tests primero:**
  - `tests/test_place_reports_reason_schema.py`:
    - el bloque existe en `schema.sql` y en la migración, igual;
    - `CHECK` sobre los cinco valores;
    - `reason` solo con `negative`;
    - `description is not null or reason is not null`;
    - la política de INSERT acepta `description` nula solo con `reason`.
  - La migración **no** toca ningún grant de lectura: `place_reports` sigue sin SELECT para anon.
- **Staging primero** con `scripts/staging_db.py --project-ref egqclfomloqmddvlpepx`. Después, producción con el SQL
  literal y un «dale».
- **Prueba en vivo después:**
  - con la clave anon, un INSERT válido y otro inválido;
  - verificación de solo lectura;
  - limpieza de la fila de prueba, con el SQL mostrado antes y un `DELETE` con guarda.

### 2. `agents/review_handler.py` (+ `agents/admin_notify.py` si hace falta un asunto nuevo)

- **Tests primero** (`tests/test_review_handler.py`):
  - **ningún motivo llama al LLM** (el fake falla si se lo llama);
  - `not_100`, `no_gf_options` y `closed_moved` ponen `community_warning_at` y avisan al admin;
  - `wrong_info` y `other` no ponen aviso, avisan al admin y dejan el lugar como está;
  - **`not_100` nunca saca el lugar del mapa**, aunque haya 3 reportes o más;
  - la salida automática (3 identificadores distintos en 30 días) la dispara solo `closed_moved` o `no_gf_options`,
    contando esos dos motivos y los reportes sin motivo;
  - `reason` nulo (el formulario «Contanos» y el chat) sigue el flujo de hoy;
  - **el camino que saca un lugar del mapa ya no cambia `safety_level`** (pasa `None`);
  - el reporte queda `processed` en todos los casos.
- La Edge Function `place-report-created` no cambia: sigue despachando todo reporte `negative` con `place_id`. Lo
  confirma su test de Deno.
- `docs/architecture/ADR-004…`: una enmienda con fecha.
- **Orden de despliegue:** el código lee `place_reports.reason` (el conteo, el resumen diario, `review_queue`). La
  migración tiene que estar en producción **antes** de mergear a `main`; si no, el resumen y `review_handler` fallan.

### 3. Front: un módulo por cosa, compartido entre la web y la app

| Archivo | Qué |
|---|---|
| `js/place-link.js` (nuevo) | Arma `https://celiacmap.org/?lugar=<id>` y el texto para compartir; en la web, lee `?lugar=` al cargar |
| `js/share.js` (nuevo) | `Capacitor.Plugins.Share` en la app; si no, `navigator.share`; si no, el portapapeles con «Enlace copiado» |
| `js/recommend.js` (nuevo) | La lógica de voto que hoy está en `js/ranking.js`, con «Lo recomiendo» / «N personas lo recomiendan» |
| `js/place-report.js` (nuevo) | El panel de motivos y el envío a `place_reports` |
| `js/map-core.js`, `js/map.js` | La ficha de la web: «Compartir», «Lo recomiendo», «Reportar un problema». Se quita el marcador sin uso |
| `js/app-sheet.js`, `app.html`, `css/app.css` | Los tres botones en la ficha de la app |
| `js/ranking.js`, `index.html`, `js/main.js` | Usa `recommend.js`; «votos» pasa a «recomendaciones» |
| `service-worker.js` | Los js nuevos van al `SHELL` |
| `apps/mobile/package.json`, `android/` | `@capacitor/share` fijado en `8.0.3`; `cap sync` |

**Tests primero:**

- `tests/frontend_place_link.test.js`:
  - `?lugar=<uuid aprobado>` abre esa ficha;
  - un id que no es uuid se ignora;
  - un uuid desconocido muestra «Este lugar ya no está en el mapa»;
  - el parámetro se quita;
  - la app no lee `?lugar=`.
- `tests/frontend_share.test.js`:
  - el texto, en ES y EN, con el alcance y con el aviso si corresponde;
  - **nunca lleva distancia ni ubicación**;
  - en la app usa el plugin; en la web, `navigator.share`, y si no, el portapapeles.
- `tests/frontend_place_report.test.js`:
  - los cinco motivos, y `not_100` solo en lugares 100%;
  - la nota opcional, de hasta 500 caracteres, con el aviso de no escribir datos de salud ni personales;
  - el cuerpo del POST tiene **exactamente** `place_id`, `report_type`, `reason`, `description` (si hay nota) y
    `reporter_token`;
  - la espera de 60 s;
  - nada en `sessionStorage` ni borradores.
- `tests/frontend_recommend.test.js`:
  - los textos, con 0 sin mostrar y 1 en singular;
  - el cuerpo es exactamente `{place_id, voter_token}`;
  - un 409 cuenta como «ya recomendado»;
  - las claves de `localStorage` son las mismas de hoy, así no se pierden los votos ya hechos en la web.
- `tests/frontend_mobile.test.js`:
  - `@capacitor/share` fijado en `8.0.3`, y ningún otro plugin;
  - **el manifiesto no suma permisos**.
- Además, que sigan en verde: `frontend_public_copy`, `frontend_pwa`, `frontend_app_navigation`, `frontend_explorer` y
  `frontend_partners`. Los botones nuevos de la web se eximen del cierre por clic afuera si despachan `open-place`.
- **Verificación en un navegador real**, con clics reales: la ficha de la web, `?lugar=`, «Enlace copiado» en el
  escritorio, y el panel de motivos con teclado.

### 4. Política y términos 1.2.2 (primero el `.md`, después `privacidad.html` / `terminos.html`)

El texto propuesto está abajo. `tests/frontend_legal.test.js` controla las copias. El borrador v1.3 (aliados) recibe los
mismos cambios ahora (decisión del 2026-12-09), para que no se separen.

### 5. Versión, AAB y prueba

- **Versión:** `build.gradle` pasa a `versionCode 10002` / `versionName "1.0.2"`, y `app.html` a `#app-version 1.0.2`
  (lo controla `frontend_app_qa`).
- **Armado:** `npm run build:bundle`, la firma de subida y el APK universal con bundletool. Se verifican la firma y el
  contenido: el plugin está, `chat.js` no.
- **En el A03:**
  - compartir abre el selector de Android, y el texto llega a WhatsApp y a Gmail;
  - el enlace abre la ficha en Chrome;
  - reportar con cada motivo, **en un lugar de prueba acordado**, porque escribe en producción. Antes se muestran el
    SQL de limpieza y el «dale»;
  - recomendar: el número sube y no se puede repetir;
  - sin conexión, la ficha no rompe y los botones avisan que hace falta conexión.

### 6. Play Console (lo hace el responsable, con la 1.0.2)

- **Seguridad de los datos:**
  - *Identificadores del dispositivo u otros*: **Sí**. Recopilado, no compartido, no efímero, opcional. Funcionalidad de
    la app y prevención de fraudes.
  - *Actividad en la app → Otras acciones*: **Sí**. Recopilado, no compartido, no efímero, opcional. Funcionalidad de la
    app.
  - *Otro contenido generado por el usuario*: sin cambios en las respuestas. La descripción interna suma los reportes.
- **IARC:** sin cambios.
- **Descripción larga:** se suman tres viñetas (abajo).
- Se actualizan `docs/legal/ficha-google-play.md` y `docs/runbooks/play-console.md`.

## Texto propuesto: política 1.2.2

- **Encabezado:** «Versión 1.2.2 · Última actualización: <fecha de publicación>».
- **§3.2, título:**
  > ### 3.2 Cuando dejás un comentario o reportás un problema (formulario “Contanos”, «Reportar un problema» en la ficha de un lugar, o el chat)
- **§3.2, «Qué»:** se agrega al final:
  > Desde la ficha de un lugar, en la web o en la app, mandás el motivo que elegiste y, si querés, una nota.
- **§3.2, última viñeta:**
  > Tu navegador o la app generan un identificador al azar para contar cuántos reportes distintos recibe un lugar. Ese identificador no dice quién sos.
- **§3.3:**
  > ### 3.3 Cuando recomendás un lugar («Lo recomiendo»)
  >
  > Guardamos la recomendación y un identificador al azar que genera tu navegador o la app, para que el mismo navegador o la misma instalación de la app no recomiende dos veces el mismo lugar. Solo se publica cuántas recomendaciones tiene cada lugar.
- **§3.7, web:**
  - «qué lugares votaste» pasa a «qué lugares recomendaste»;
  - «de los votos» pasa a «de las recomendaciones».
- **§3.7, app:** la lista pasa a ser:
  > - una copia de los lugares aprobados de Uruguay … (sin cambios);
  > - el idioma, si lo cambiaste;
  > - la hora de tu último envío (sugerencia, reporte o recomendación), para frenar el spam;
  > - qué lugares recomendaste y los identificadores al azar de las recomendaciones y de los reportes.
- **§3.7:** se agrega al final:
  > Cuando compartís un lugar, el texto y el enlace van a la app que elijas en tu teléfono; a CeliacMap no le llega nada.
- **§4:** «un voto» pasa a «una recomendación».
- **§5:** «el total de votos» pasa a «cuántas recomendaciones tiene».
- **§5, «Nunca se publican»:** se suma «el motivo y la nota de un reporte».
- **§6:**
  - «Votos» pasa a «Recomendaciones»;
  - la última fila pasa a «Otros datos en tu navegador o en la app (idioma, hora del último envío, lugares recomendados e
    identificadores)».
- **§9:** «los votos» pasa a «las recomendaciones».

**Aviso previo (§11):** para la app son datos nuevos. Propuesta:

- una línea en el pie del sitio antes de publicar la 1.0.2: «Actualizamos la política de privacidad
  (versión 1.2.2): la app suma recomendar y reportar»;
- un resumen de los cambios arriba de la política.

Aprobado el 2026-12-09: la línea en el pie. Publicada el 2026-12-10; ese mismo día el responsable decidió que la 1.2.2
rige desde el merge y la línea se saca (ver la enmienda de ADR-014).

## Texto propuesto: términos 1.2.2

- **§1:** «Podés buscar lugares, votarlos, …» pasa a «Podés buscar lugares, recomendarlos, compartirlos, …».
- **§1 (dos veces):** «los votos» pasa a «las recomendaciones».
- **§4, título:** «Comentarios, sugerencias y recomendaciones».
- **§4:** «Un voto por lugar desde cada navegador.» pasa a «Una recomendación por lugar desde cada navegador o instalación
  de la app.».
- **§4:** «Un comentario, un voto o un reporte no cambia por sí solo la etiqueta…» pasa a «Un comentario, una
  recomendación o un reporte no cambia la etiqueta de un lugar…». El resto del párrafo sigue igual.

## Ficha de Play: viñetas nuevas (dentro de «Qué podés hacer»)

```text
• Compartir un lugar con un enlace que abre su ficha.
• Recomendar los lugares que te gustan y ver cuántas personas los recomiendan.
• Reportar un problema en un lugar: si cerró, si sus datos están mal o si ya no es como dice su etiqueta.
```

## Para la 1.0.3 (de la revisión en el A03, 2026-12-10)

- Páginas legales en inglés: hoy la política, los términos y «← Volver» están solo en español aunque la app esté en EN.
  Necesita la revisión del texto por el responsable.
- Mapa base (OSM / Protomaps): algunos nombres quedan tapados por los botones o por la atribución, y en EN se lee
  «Río de la Plata» porque es un dato de OSM.
- Botón «Idioma» (`.lang-toggle`): después de tocarlo queda con el borde verde hasta que se toca en otra parte (el
  `:hover` pegado de un teléfono, el mismo del arreglo 3 de la ficha; la regla está desde el primer commit). Va dentro de
  `@media (hover: hover)`, con su test. Visto en la regresión del 2026-12-10.
- Email de reporte al admin (`ReviewHandler._alert_admin_reason`): «Qué podés hacer» depende del motivo. Para
  `not_100`, `no_gf_options` y `closed_moved` (ponen el aviso) sigue sugiriendo `--warnings` y `--clear-warning`; para
  `wrong_info` y `other` (no ponen aviso) no sugiere `--clear-warning`. Con su test. Visto en la prueba de Bicoque del
  2026-12-11.

- Botón «WhatsApp» para celulares de Argentina (anotado el 2026-12-12, sin implementar; web y 1.0.3): `whatsappUrl`
  (`js/map-core.js`) solo lo arma para celulares de Uruguay. Con `+54 9` + área + número (10 dígitos), el enlace es
  `wa.me/549…`. Caso: Rotiseria SIN Gluten (Gualeguaychú), `+54 9 3446 53-4113`, que hoy muestra solo «Llamar». Dos cosas a
  decidir: los celulares guardados como `011 15-…` (hay que sacar el 15 y el 0, y no confundirlos con un fijo) y que en la app
  el contacto de Argentina sigue oculto (D9), así que primero se vería en la web. Con su test en
  `tests/frontend_place_contact.test.js`.

## Fuera de esta versión

- Estrellas, comentarios y cuentas.
- Android App Links.
- Vista previa por lugar.
- Un tope de reportes en el servidor.
