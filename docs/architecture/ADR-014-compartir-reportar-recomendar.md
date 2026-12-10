# ADR-014: Compartir, reportar y recomendar desde la ficha del lugar (app 1.0.2 y web)

**Estado:** Aceptado (2026-12-09), con las decisiones del responsable del mismo día incorporadas abajo.

## Contexto

Comentarios de quienes prueban la app 1.0.1 (prueba cerrada de Google Play): desde la ficha de un lugar no se puede
compartirlo, ni avisar que algo está mal, ni recomendarlo. Lo que hay hoy (leído en el código el 2026-12-09):

- **No hay URL por lugar.** `index.html` no lee ningún parámetro y `js/map.js` abre una ficha solo con un clic o con el
  evento `celiacmap:open-place`. GitHub Pages no reescribe rutas, así que `/lugar/<id>` daría 404.
- **La web ya tiene dos botones en la ficha** (`placeHtml` en `js/map-core.js`, `.pp-footer`):
  - «Votar» funciona: lo maneja `js/ranking.js`.
  - «Reportar un error» no hace nada: `js/map.js` solo cancela el clic.
- **La app no tiene ninguno de los dos.** La ficha (`js/app-sheet.js`) tiene «Cómo llegar», Google Maps, redes y sitio
  web. `vote_count` y `community_warning_at` ya llegan a la app: están en `PLACES_QUERY` y en la copia guardada de
  Uruguay.
- **Reportes (ADR-004 y su enmienda de 2026-09-24):**
  - El único camino es el formulario «Contanos» de la landing, que no está en la app. Es Recomendar/Reportar, con un
    buscador de lugar y un texto obligatorio de 5 a 2.000 caracteres (`place_reports.description`, `CHECK` y política
    RLS).
  - **No hay motivos:** todo es texto libre.
  - Un reporte negativo sobre un lugar aprobado pasa por `place-report-created` y luego por `review_handler.py`, que
    re-evalúa el lugar con el `RUBRIC` (una llamada a `claude-sonnet-4-6` por reporte).
  - Con 1 o 2 reportes distintos en 30 días, el lugar muestra «Reportado por la comunidad».
  - Con 3 reportes, o con 1 que el modelo juzga «contaminación creíble», el lugar pasa a `needs_review`. En ese paso
    **el código baja `safety_level`** si el modelo propone uno menor (`_lower_level`), salvo que haya un override manual.
- **Votos (ADR-005):**
  - `place_votes(place_id, voter_token)`, con `unique (place_id, voter_token)`. Solo admite INSERT, y solo sobre
    lugares `approved`.
  - Un trigger mantiene `places.vote_count`.
  - El token es un UUID al azar en `localStorage` (`celiacmap-voter-token`). No hay IP, cuenta ni identificador del
    aparato.
- **La regla «Android app = the site's files»** (CLAUDE.md) pide registrar la decisión antes de sumar un plugin. Hoy la
  app tiene `@capacitor/app` y nada más. El WebView de Android no implementa `navigator.share`.

## Decisión

### 1. Compartir

- **URL por lugar en la web: `https://celiacmap.org/?lugar=<id>`** (el `uuid` de `places`).
  - Es estable: el nombre puede cambiar y repetirse en dos ciudades.
  - No necesita servidor.
  - Usa un parámetro de búsqueda y no un `#hash`, porque el hash ya se usa para las secciones de la landing y para
    `app.html#more`.
- **Al abrir esa URL**, `js/map.js` espera a que carguen los lugares, baja al mapa y abre la ficha de ese lugar.
  - Si el lugar no está aprobado (salió del mapa, o el id es inventado), muestra «Este lugar ya no está en el mapa» y
    el mapa normal.
  - El id se valida como uuid antes de usarlo.
  - El parámetro se quita de la barra de direcciones después de abrir la ficha (`history.replaceState`), para que
    recargar no la reabra.
- **Texto compartido:** nombre, etiqueta pública y su alcance, el aviso de la comunidad si lo tiene, y el enlace. Por
  ejemplo:

  ```text
  A la Pala — Tiene opciones sin gluten, según el local o sus clientes. En CeliacMap: https://celiacmap.org/?lugar=…
  ```

  - Lleva el alcance porque la regla de texto público pide que cada etiqueta lo tenga (`frontend_public_copy.test.js`).
  - Si el lugar tiene el aviso de la comunidad, se agrega « · Reportado por la comunidad».
  - **Nunca lleva distancia, ubicación ni nada de la persona.**
  - El responsable aprobó este formato el 2026-12-09.
- **En la app: `@capacitor/share` 8.0.3** (oficial de Capacitor y fijado):
  - abre el selector de Android (`ACTION_SEND`);
  - no pide permisos;
  - no hace pedidos de red;
  - no trae SDK de terceros.
  - Esta es la decisión que pide la regla del shell: es el **segundo plugin** de la app.
- **En la web:** `navigator.share` donde existe (Chrome y Safari en el teléfono). Si no existe, copia el enlace con
  `navigator.clipboard` y muestra «Enlace copiado».
- **El enlace abre la web, también en un teléfono con la app instalada.** Abrirlo en la app (Android App Links, con
  `assetlinks.json` en `celiacmap.org`) queda para más adelante.
- **La vista previa en WhatsApp y similares sigue siendo la genérica del sitio.** Una por lugar necesita un servidor.

### 2. Reportar un problema desde la ficha

- **Botón «Reportar un problema» en la ficha**, en la app y en la web. En la web reemplaza el «Reportar un error» que no
  funcionaba.
- **Abre un panel con los motivos** (un `fieldset` de radios) y una nota opcional:

  | Motivo (texto) | `reason` | Se ofrece en | Qué pasa |
  |---|---|---|---|
  | No es 100% sin gluten (también usan gluten) | `not_100` | solo lugares con «Espacio 100% sin gluten» | Aviso público + revisión del admin. **Nunca saca el lugar del mapa** (sigue teniendo opciones) |
  | Ya no tiene opciones sin gluten | `no_gf_options` | todos | Aviso público + revisión del admin. Cuenta para la salida automática |
  | Cerró o se mudó | `closed_moved` | todos | Aviso público + revisión del admin. Cuenta para la salida automática |
  | Dirección, horario o teléfono incorrecto | `wrong_info` | todos | **Sin aviso público.** Solo revisión del admin |
  | Otro | `other` | todos | **Sin aviso público.** Solo revisión del admin |

  - **Ningún motivo llama al modelo:** la re-evaluación ya no cambia la etiqueta, y la salida la decide el umbral.
  - **Salida automática** (`needs_review`): con 3 identificadores distintos en 30 días. Cuentan los reportes
    `closed_moved`, `no_gf_options` y los que no traen motivo. Solo la dispara un reporte de esos tipos.
  - **Los reportes sin motivo** (formulario «Contanos» y chat) siguen exactamente como hoy: re-evaluación, aviso, umbral
    de 3 y contaminación creíble.

  - La nota opcional va en `description`, de 0 a 500 caracteres. Debajo dice: «No escribas datos de salud ni datos
    personales».
- **Reglas que pide el responsable:**
  - **Un reporte nunca cambia la etiqueta solo.** `review_handler.py` deja de bajar `safety_level`: hoy lo hace al
    sacar un lugar del mapa.
  - Sacar un lugar del mapa (`needs_review`) con 3 reportes distintos en 30 días, o con un reporte de contaminación
    creíble, **se mantiene**. Ocultar no cambia la etiqueta, y el admin decide al revisarlo.
  - Decisión del responsable (2026-12-09): la salida automática vale solo para «Cerró o se mudó» y «Ya no tiene opciones
    sin gluten».
  - **«No es 100%» va siempre al admin:**
    - aviso inmediato por email (`admin_notify`);
    - aparece en el resumen;
    - el lugar sigue en el mapa con «Reportado por la comunidad».
    - El 100% solo lo pone o lo saca el admin, como hoy.
  - **Nunca se publica el motivo ni la nota.** El aviso público es el mismo de siempre, sin detalle.
  - **No se piden datos de salud ni datos personales.** Los motivos son sobre el negocio. No se pregunta si la persona
    se enfermó: un reporte de síntomas, si llega en la nota de «Otro», sigue la regla de hoy.
- **Esquema** (migración, con el comando literal y el «dale» antes de aplicarla en producción):
  - `place_reports.reason text null`, con `CHECK` sobre los cinco valores, y solo con `report_type = 'negative'`.
  - `description` pasa a admitir `NULL` **solo si hay `reason`**: `description is not null or reason is not null`.
    Si viene, sigue siendo de 5 a 2.000 caracteres.
  - La política RLS de INSERT se ajusta igual.
  - El formulario «Contanos» de la landing y el chat no mandan `reason`, y siguen exactamente como hoy.
- **Abuso:** igual que hoy:
  - una espera de 60 s en el teléfono;
  - un identificador al azar para contar reportes «distintos»;
  - sin tope en el servidor.
  - Con un solo toque, reportar es más fácil que con el formulario. Se acepta porque ni el aviso ni la revisión cambian
    la etiqueta, y la salida del mapa ya exige 3 identificadores. Ver «Consecuencias».

### 3. «Lo recomiendo»

- **El voto de ADR-005 cambia de nombre en la web y llega a la app:**
  - El botón dice «Lo recomiendo» y, ya tocado, «Lo recomendás».
  - En la ficha se muestra «N personas lo recomiendan» (o «1 persona lo recomienda»). Con 0 no se muestra nada.
  - El ranking de la landing usa las mismas palabras.
- **Misma tabla, mismo trigger, mismas reglas.** Una recomendación ordena el ranking y nunca toca `status` ni
  `safety_level`. No se puede deshacer, como hoy (no hay política de DELETE).
- **En la app,** la lógica de voto sale de `js/ranking.js` a un módulo chico compartido, que usan el ranking de la web y
  la ficha de las dos (`js/recommend.js`). La app guarda su propio identificador y su lista de lugares recomendados en
  el `localStorage` del WebView. No hay copia de seguridad: `allowBackup="false"`.
- **«Personas» es una aproximación:** cuenta navegadores o instalaciones, no personas. Se acepta como texto de producto
  porque no se presenta como dato de seguridad.
- **Sin estrellas por ahora.** Ver «Opciones futuras».

### 4. Qué sale del teléfono

| Acción | Qué se manda (HTTPS) | Qué se guarda | Qué no |
|---|---|---|---|
| Lo recomiendo | `POST /rest/v1/place_votes` a Supabase: `{place_id, voter_token}` y la clave pública anon | Una fila (`id`, `place_id`, `voter_token`, `source='community'`, `created_at`) y `vote_count + 1` | Sin IP, aparato, ubicación ni nombre en la base |
| Reportar un problema | `POST /rest/v1/place_reports`: `{place_id, report_type:'negative', reason, description?, reporter_token}` | La fila con `status` y `created_at`, 2 años | Lo mismo |
| Compartir | Nada a CeliacMap. El texto va a la app que elige la persona (Android) o al portapapeles | Nada | Nada |

- **Lo que ve cualquier servidor:** como en todo pedido, Supabase ve la IP y el `User-Agent` del WebView (versión de
  Android y modelo). Quedan en sus registros técnicos 1 día (§7 de la política), no en nuestras tablas.
- **Después, en el servidor, solo para un reporte:**
  - el webhook y GitHub Actions reciben solo los ids (`report_id`, `place_id`);
  - si el motivo pasa por el modelo, Anthropic recibe los datos públicos del lugar y la nota;
  - Resend lleva al admin la copia del reporte, que se guarda 90 días.
  - Todos son proveedores que procesan por cuenta nuestra. No se comparte con terceros en el sentido de Play.
- **Voto doble:**
  - en el teléfono: la lista de lugares recomendados y la espera de 60 s;
  - en la base: `unique (place_id, voter_token)`, que devuelve 409.
  - El token es un UUID al azar, uno por navegador o por instalación de la app.
  - No hay IP, huella del aparato ni ID de Android o de publicidad.
  - Borrar los datos de la app o usar otro navegador permite votar de nuevo. Se acepta porque el voto solo ordena
    (ADR-005).

## Consecuencias

**Positivas**

- Lo que pidieron los testers, con las mismas reglas de siempre: la comunidad aporta evidencia y orden, nunca autoridad
  sobre la etiqueta.
- La web gana una URL por lugar y pierde un botón que no funcionaba.
- Menos gasto de API: ningún reporte con motivo llama al modelo.
- Un dato incorrecto u «Otro» deja de poner un aviso rojo sobre un lugar.

**Negativas / aceptadas**

- **La app recopila dos datos nuevos:** un identificador al azar y las recomendaciones. Cambian el formulario de Seguridad
  de los datos de Play y la política de privacidad (ver «Play y privacidad»).
- **Un segundo plugin nativo** (`@capacitor/share`). Más superficie que mantener al actualizar Capacitor.
- **Reportar con un toque facilita el abuso.** Con 3 identificadores nuevos, un lugar sale del mapa hasta que el admin lo
  revisa. Mitigación posible más adelante: contar como «distintos» solo reportes con identificadores de más de N horas,
  o un tope por IP con HMAC, como el chat. Esto último sumaría un dato a declarar.
- **El cambio de `review_handler`** (no bajar más el nivel) modifica la enmienda de 2026-09-24 de ADR-004. Va como
  enmienda nueva en ese ADR.

## Play y privacidad

- **Seguridad de los datos:**
  - *Identificadores del dispositivo u otros*: pasa a **Sí**. Recopilado, no compartido, opcional. Finalidades:
    funcionalidad de la app y prevención de fraudes.
  - *Actividad en la app → Otras acciones*: **Sí**, por las recomendaciones (Play da «me gusta» como ejemplo).
    Recopilado, no compartido, opcional, funcionalidad de la app.
  - *Otro contenido generado por el usuario*: sigue **Sí**, ahora también con los reportes.
  - Ubicación, información personal y salud: siguen en **No**.
- **IARC:** sin cambios.
  - No hay contenido de usuarios visible para otros usuarios en la app: «N personas lo recomiendan» es un total, y
    «Reportado por la comunidad» es un aviso del sistema.
  - Compartir usa el selector de Android, fuera de la app.
  - No se comparte la ubicación.
- **Política 1.2.2 y términos 1.2.2:** hacen falta, porque §3.7 enumera lo que la app guarda en el teléfono y hoy no
  incluye identificadores ni recomendaciones. El texto propuesto está en el plan
  (`docs/plans/PLAN-app-102-compartir-reportar-recomendar.md`). Por la §11, una línea en el pie del sitio la anuncia
  durante 7 días antes de publicar la 1.0.2. El borrador v1.3 recibe los mismos cambios ahora, para que no se separen.

## Alternativas descartadas

- **Estrellas de 1 a 5 ahora.** Sin cuentas, un promedio es fácil de inflar y ambiguo: ¿la comida o la seguridad para
  celíacos?
- **URL con nombre (`/lugar/a-la-pala`).** Necesita reescritura en el servidor y se rompe al renombrar. Un `#lugar=` choca
  con los anclas de la landing y con `app.html#more`.
- **Compartir sin plugin en la app** (`intent:` a mano). Capacitor abre los enlaces externos con `ACTION_VIEW`, así que
  no hay forma limpia de armar un `ACTION_SEND`. Sería frágil.
- **Motivo dentro del texto** («Motivo: … Nota: …») para no migrar. La regla de «No es 100% → admin» dependería de
  interpretar un texto.
- **Evitar el voto doble por IP o por un ID del aparato.** Sería más invasivo, otro dato que declarar, y no hace falta
  para algo que solo ordena.

## Opciones futuras (no en 1.0.2)

- **Estrellas, comentarios y cuentas, juntos.** Separar «comida» de «confianza para celíacos», con moderación y con una
  cuenta que limite un voto por persona. Requiere su propio ADR, política y formulario de Play.
- **Android App Links**, para que el enlace compartido abra la app si está instalada.
- **Vista previa por lugar** (Open Graph) con una página generada o una función en el servidor.

## Enmienda (2026-12-10): todo en la 1.0.2, con fecha de entrada

Decisión del responsable del 2026-12-10. El detalle está en `docs/DECISIONS.md`, en la entrada «App 1.0.2 y web».

- **Fecha de entrada.** La política y los términos 1.2.2 rigen desde el 2026-12-17 a las 00:44 de Uruguay, siete días
  después del aviso (§11). Esa fecha está en una sola constante, en `js/terms-date.js`.
  - Hasta entonces, «Reportar un problema» no aparece ni en la web ni en la app.
  - «Lo recomiendo» no aparece en la app. En la web sigue, porque ya lo cubre la §3.3 de la 1.2.1.
  - La línea de aviso se ve hasta esa fecha y después se oculta sola.
  - Desde esa fecha, las dos funciones aparecen sin otra publicación.
- **La 1.2.2 se publica antes de regir.** Su encabezado dice «Rige desde el 17 de diciembre de 2026» y enlaza a la 1.2.1,
  que sigue publicada en `privacidad-1.2.1.html` y `terminos-1.2.1.html`.
- **Ficha.** Suma «Llamar» y, para un celular uruguayo, «WhatsApp» (`https://wa.me/598…`), con el mismo criterio que el
  teléfono. No manda nada a CeliacMap.
- **Inglés.** El horario se muestra traducido en inglés sin cambiar los datos.
- **Play.** Las dos viñetas de «Recomendar» y «Reportar» de la ficha de Play se cargan desde el 17.
