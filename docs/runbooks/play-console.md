# Google Play Console — qué cargar y en qué orden (A11)

Lista para el responsable, que es quien carga todo en Play Console. **Desde el repo no se sube nada.** Las respuestas
salen de `docs/legal/ficha-google-play.md` (textos aprobados en A9), la política v1.2 y los términos v1.2. Los nombres de
los menús son los de la consola en español a diciembre de 2026; si alguno cambió, vale la respuesta, no el nombre.
**[confirmar]** marca una pregunta cuyo texto exacto no figura en la ayuda pública de Play: leela en pantalla antes de
contestar y, si no coincide con lo que dice acá, consultá antes de seguir.

**Decisión D9 (2026-12-08):** A11 deja lista la **prueba cerrada** (12 personas, 14 días). La publicación en producción
espera a que ADR-012 esté terminado para Uruguay ([DECISIONS](../DECISIONS.md#a11-todo-listo-para-la-prueba-cerrada-de-google-play-y-producción-después-de-adr-012-uruguay-2026-12-08)).

## 0. Antes de empezar

1. Cuenta de desarrollador **personal** creada y verificada (identidad y USD 25), con el teléfono Android vinculado si la
   consola lo pide. Las cuentas personales creadas después del 13 de noviembre de 2023 tienen que hacer una prueba
   cerrada con al menos 12 personas durante 14 días seguidos antes de pedir acceso a producción.
2. El AAB firmado con la clave de subida: `app-release.aab`, versión 1.0.0 (10000). Cómo se genera:
   [apk-demo.md §7](apk-demo.md#7-aab-para-google-play-clave-de-subida).
3. Los gráficos, en `docs/legal/play/` (los genera `python scripts/gen_play_assets.py`).
4. Una lista de al menos 12 cuentas de Google de testers (mejor 15, por si alguien sale). Cada persona necesita un
   teléfono Android.

## 1. Crear la app

*Inicio → Crear app.*

| Campo | Respuesta |
|---|---|
| Nombre de la app | `CeliacMap` |
| Idioma predeterminado | Español (Latinoamérica) – es-419 |
| App o juego | App |
| Gratis o pagada | Gratis (después no se puede pasar a pagada) |
| Declaraciones | Marcar las dos: Políticas del Programa para Desarrolladores y leyes de exportación de EE. UU. |

## 2. Ficha principal de Play Store

*Crecer usuarios → Presencia en Play Store → Fichas de Play Store → Ficha principal.*

| Campo | Respuesta |
|---|---|
| Nombre de la app | `CeliacMap` |
| Descripción breve | El bloque «Descripción corta» de `ficha-google-play.md`, tal cual (75 caracteres) |
| Descripción completa | El bloque «Descripción larga», tal cual |
| Ícono de la app | `docs/legal/play/icono-512.png` |
| Gráfico de funciones | `docs/legal/play/grafico-funciones-1024x500.png` |
| Capturas de pantalla del teléfono | Las cinco de `docs/legal/play/capturas/`, en el orden del nombre (01 a 05) |
| Video, tablet, Chromebook, etc. | Vacío |

## 3. Configuración de Play Store

*Crecer usuarios → Presencia en Play Store → Configuración de Play Store.*

| Campo | Respuesta |
|---|---|
| App o juego / Categoría | App · **Comida y bebida** (la guía de Play pone ahí «restaurantes, guías de comida»; no Salud y bienestar ni Medicina, para no presentarla como app de salud) |
| Etiquetas | Hasta cinco; elegir las de restaurantes, guías de comida y mapas que ofrezca la lista |
| Correo electrónico | `hola@celiacmap.org` |
| Sitio web | `https://celiacmap.org` |
| Teléfono | Vacío |

## 4. Contenido de la app

*Supervisar y mejorar → Política y programas → Contenido de la app.* Una declaración por vez:

1. **Política de privacidad:** `https://celiacmap.org/privacidad.html`. La app también la enlaza desde «Más».
2. **Anuncios:** «No, mi app no contiene anuncios». Sin aliados en la app (`PARTNER_PROGRAM: false`).
3. **Acceso a la app:** «Todas las funciones están disponibles sin acceso especial» **[confirmar]**: no hay cuentas ni
   inicio de sesión.
4. **Clasificación del contenido:** correo `hola@celiacmap.org`. Categoría: «Utilidad, productividad, comunicación u otro»
   **[confirmar]** (no es un juego, una red social ni una tienda). Preguntas:
   - Violencia, miedo, sexualidad, lenguaje soez, sustancias controladas, apuestas: **No** en todas.
   - ¿Los usuarios pueden interactuar o intercambiar contenido entre sí? **No**: «Sugerir» le llega solo al equipo y
     nada de lo que se escribe en la app se publica.
   - Si pregunta si la app **muestra** contenido creado por usuarios: **Sí**, las opiniones de la comunidad de cada
     ficha, que se envían desde la web y se revisan antes de publicarse.
   - ¿Comparte la ubicación actual del usuario con otros usuarios? **No**.
   - ¿Permite comprar productos digitales? **No**.
   - ¿Ofrece acceso sin restricciones a internet (un navegador)? **No**: los enlaces se abren fuera de la app.
5. **Público objetivo y contenido:** grupo de edad **solo «18 años o más»**. Los términos (§1) dejan que cualquiera mire
   el mapa y piden a los menores de 18 usar los formularios con una persona adulta, pero la app no está diseñada para
   menores. Marcar grupos de menos de 13 años la sometería a la política de Familias. Si pregunta si la ficha puede
   atraer a niños sin querer: **No** (no tiene personajes ni dibujos infantiles).
6. **Apps de noticias:** No.
7. **ID de publicidad:** No (la app no tiene ningún SDK ni usa el ID de publicidad).
8. **Apps gubernamentales:** No.
9. **Funciones financieras:** «Mi app no ofrece funciones financieras».
10. **Apps de salud** (si aparece): «Mi app no tiene funciones de salud» **[confirmar]**. La app no registra comidas,
    síntomas ni datos de la persona; muestra lugares. Si la lista de opciones incluye una que describa a la app, consultá
    antes de marcarla.
11. **Seguridad de los datos**, según la tabla de `ficha-google-play.md`:
    - ¿Recopila o comparte alguno de los tipos de datos obligatorios? **Sí**.
    - ¿Todos los datos están cifrados en tránsito? **Sí**.
    - Cuentas: «Mi app no permite crear cuentas».
    - Pedido de borrado: escribir a `hola@celiacmap.org`.
    - Tipos de datos: solo **Actividad en la app → Otro contenido generado por el usuario**: *recopilado*, *no
      compartido*, *no se procesa de forma efímera* (se guarda 2 años), *opcional* (la persona elige mandar una
      sugerencia), finalidad **Funcionalidad de la app**. Todo lo demás, sin marcar (ubicación incluida: se usa solo en el
      teléfono).
12. **Permisos:** la ubicación es solo en primer plano y no lleva declaración. Si la consola pide alguna, consultá antes.

## 5. Antes de subir el AAB: el informe previo al lanzamiento

Play prueba cada AAB con un robot que toca botones y llena formularios en teléfonos de Google. En esta app el robot
podría **mandar una sugerencia o un voto a la base de producción**. Desactivarlo antes de subir el AAB: *Probar y
publicar → Pruebas → Informe previo al lanzamiento → Configuración* **[confirmar]**. Si no se puede desactivar, avisame
antes de subir el AAB.

## 6. Prueba cerrada

*Probar y publicar → Pruebas → Prueba cerrada.*

1. **Países y regiones:** Uruguay y Argentina.
2. **Testers:** crear una lista de correos («CeliacMap testers») con las cuentas de Google de las personas, al menos 12.
   Correo para comentarios: `hola@celiacmap.org`.
3. **Crear versión:**
   - **Firma de la app:** cuando lo pregunte, «Usar la clave de firma generada por Google» (Play App Signing). La firma
     del AAB queda registrada como clave de subida.
   - **AAB:** `app-release.aab` (1.0.0, código 10000).
   - **Nombre de la versión:** `1.0.0 (10000)`.
   - **Notas de la versión** (es-419): `Primera versión de prueba de CeliacMap para Android: mapa, lista y fichas de los
     lugares, «Mi ubicación» y «Sugerir».`
4. *Revisar versión → Iniciar lanzamiento en Prueba cerrada.* Después, en *Descripción general de la publicación*,
   **Enviar cambios a revisión**.
5. Cuando Google la apruebe: copiar el **vínculo para unirse** y mandárselo a los testers. Cada persona acepta con la
   misma cuenta de Google de la lista e instala CeliacMap desde Play.
6. Contar 14 días desde que haya **12 personas unidas**. Nadie debería salir de la prueba en ese tiempo.

## 7. Después de los 14 días

*Panel → Solicitar acceso a producción.* El formulario pregunta por la prueba (cómo se consiguieron los testers, cuánto
usaron la app, qué comentaron), por la app y por si está lista para producción. Se puede pedir el acceso al cumplir los
14 días, pero **la versión de producción no se publica** hasta que ADR-012 esté terminado para Uruguay (D9).
