# Ficha de Google Play y formulario «Seguridad de los datos»

> Textos aprobados por el responsable el 2026-12-07 (A9, `docs/plans/PLAN-app-tiendas.md`). **No están publicados**: se
> cargan a mano en Play Console en A11, con el OK del responsable. `tests/frontend_play_listing.test.js` controla los
> límites de Play (80 y 4.000 caracteres) y que no digan «seguro», «verificado», «validado» ni «sin TACC».

## URL de la política de privacidad

https://celiacmap.org/privacidad.html

Pública, HTML (no PDF), sin inicio de sesión. Cubre el sitio y la app (§1 de la política, v1.2).

## Descripción corta

```text
Lugares sin gluten en Uruguay y Argentina, en un mapa. Gratis y sin cuenta.
```

## Descripción larga

```text
CeliacMap es un mapa de lugares sin gluten en Uruguay y Argentina, pensado para la comunidad celíaca. Es gratis, no tiene publicidad y no necesita una cuenta.

Qué podés hacer
• Ver en el mapa restaurantes, cafés, panaderías y tiendas con opciones sin gluten.
• Distinguir dos etiquetas: «Espacio 100% sin gluten», según lo que declara el propio local, y «Tiene opciones sin gluten», según lo que publica el local o cuentan sus clientes.
• Ver el aviso «Reportado por la comunidad» cuando alguien informó hace poco un problema en un lugar.
• Abrir la ficha de cada lugar con su dirección y, en Uruguay, su teléfono, horario y sitio web. Desde la ficha podés llamar y, si es un celular, escribirle por WhatsApp.
• Compartir un lugar con un enlace que abre su ficha.
• Recomendar los lugares que te gustan y ver cuántas personas los recomiendan.
• Reportar un problema en un lugar: si cerró, si sus datos están mal o si ya no es como dice su etiqueta.
• Ver la distancia a cada lugar con «Mi ubicación» en el mapa u ordenar la lista con «Ver lugares cerca tuyo», si lo permitís.
• Sugerir un lugar que todavía no está en el mapa.
• Ver los lugares de Uruguay sin conexión, con una copia guardada en el teléfono por hasta 30 días. Los de Argentina necesitan conexión.

Tu ubicación queda en tu teléfono
La app usa tu ubicación solo cuando la pedís y lo aceptás: con «Mi ubicación», mientras el mapa está en pantalla, o con «Ver lugares cerca tuyo» en la lista, que la lee una sola vez. Nunca en segundo plano. La distancia se calcula en el teléfono: tu ubicación no se envía a CeliacMap ni se guarda.

Importante
Las etiquetas son una estimación que sale de fuentes públicas, de aportes de la comunidad y de un sistema de revisión con inteligencia artificial. CeliacMap no inspecciona ni certifica los lugares, y las etiquetas no son una garantía médica. Antes de comer, confirmá siempre en el lugar cómo preparan la comida.

El mapa usa datos de © OpenStreetMap y mosaicos de Protomaps.

Contacto: hola@celiacmap.org
```

«No tiene publicidad» vale mientras la app no muestre aliados; si algún día los muestra, esa frase cambia.

**1.0.2 (ADR-014):** «Recomendar» y «Reportar» aparecen en la app desde el 2026-12-17 a las 00:44 (hora de Uruguay), cuando
rigen la política y los términos 1.2.2; hasta entonces la app no los muestra. Las dos viñetas se pueden cargar en Play
recién ese día; las demás (llamar, WhatsApp, compartir) valen desde que se publica la 1.0.2.

## Formulario «Seguridad de los datos» (borrador de respuestas)

Definiciones de Play ([ayuda de Play Console](https://support.google.com/googleplay/android-developer/answer/10787469)):
«recopilar» es que el dato sale del teléfono (lo que se procesa solo en el teléfono no se declara); «compartir» es pasarlo a
un tercero (un proveedor que lo procesa por cuenta nuestra no es un tercero).

| Tipo de dato | ¿Se recopila? | ¿Se comparte? | Por qué |
|---|---|---|---|
| Ubicación precisa y aproximada | No | No | Se usa solo en el teléfono para calcular distancias; nunca se envía ni se guarda. No deducimos la ubicación por la IP. |
| Información personal (nombre, email, dirección, teléfono, etc.) | No | No | La app no pide datos de la persona. La dirección del formulario es la del negocio. El contacto abre la app de correo de la persona, fuera de CeliacMap. |
| Actividad en la app > Otro contenido generado por el usuario | Sí, opcional, para la funcionalidad de la app | No | La sugerencia: datos del lugar, link, notas y respuestas sobre la cocina. Desde la 1.0.2, también el reporte de un problema (motivo y nota opcional). Se guardan 2 años. Supabase, Anthropic y Resend los procesan como proveedores. |
| Actividad en la app > Interacciones e historial de búsqueda | No | No | El idioma y la hora del último envío quedan en el teléfono; la búsqueda de la lista es local. |
| Identificadores del dispositivo u otros | **Sí (1.0.2)**, opcional, funcionalidad de la app y prevención de fraudes | No | Desde la 1.0.2 (ADR-014): un identificador al azar que la app genera para «Lo recomiendo» y otro para los reportes, para no contarlos dos veces. No es el ID de Android ni el de publicidad. Antes de la 1.0.2: No. |
| Actividad en la app > Otras acciones | **Sí (1.0.2)**, opcional, funcionalidad de la app | No | Desde la 1.0.2: las recomendaciones («Lo recomiendo»). Se publica solo el total por lugar. |
| Información y rendimiento de la app (fallos, diagnósticos) | No | No | La app no tiene ningún SDK; lo que muestre Play Console lo recoge Google, no la app. |
| Salud, finanzas, mensajes, fotos, audio, archivos, calendario, contactos, navegación web, apps instaladas | No | No | No se piden. Las preguntas de cocina son sobre el negocio; el formulario pide no escribir datos de salud. |

- **Cifrado en tránsito:** sí. Todo va por HTTPS (Supabase y `mapa.celiacmap.org`).
- **Forma de pedir el borrado:** sí, escribiendo a hola@celiacmap.org. No hay cuentas, así que no hace falta una URL para
  borrar cuentas.
- **La IP:** Supabase y Cloudflare la reciben con cada pedido, como cualquier servidor. Play la pide declarar solo cuando
  se usa para deducir la ubicación, y no la usamos así.
- **Destinos de red medidos** en el Galaxy A03 el 2026-12-07, al abrir el mapa, moverlo y acercarlo: solo los archivos de
  la app (`https://localhost`, incluidos glyphs, sprites y tipografías), `mapa.celiacmap.org` y el proyecto de Supabase.
- **Sin cambios por «Compartir», «Llamar» ni «WhatsApp» (1.0.2):** abren el selector de Android, el marcador o WhatsApp
  (o el navegador) con un enlace `https://wa.me/…`, fuera de la app y por decisión de la persona. A CeliacMap no le llega
  nada y la app no hace ningún pedido de red por eso.
- **Copias de seguridad:** `android:allowBackup="false"` y `data_extraction_rules.xml` excluyen todo de la copia en la
  nube y del traspaso a un teléfono nuevo (`tests/frontend_mobile.test.js`).

## Gráficos (A11)

En `docs/legal/play/`, generados con `python scripts/gen_play_assets.py` a partir de archivos del repo:

- `icono-512.png`: el ícono de la app (el mismo del teléfono), 512 × 512, PNG de 32 bits.
- `grafico-funciones-1024x500.png`: nombre y frase sobre el verde del sitio, sin «gratis», precios ni rankings (reglas de
  Play); la fuente es `grafico-funciones.html`.
- `capturas/`: cinco capturas reales del Galaxy A03, sin la barra de estado ni la de navegación de Android y ninguna con
  la ubicación de una persona: mapa de Uruguay, lista y «Sugerir» (de A10), y las dos fichas, un espacio 100% y un
  lugar con «Tiene opciones sin gluten», los dos de Uruguay, del release 1.0.0 sin «La comunidad» (`db/checks/app-play/`).

`tests/frontend_play_listing.test.js` controla las medidas que pide Play. Qué se carga y dónde:
`docs/runbooks/play-console.md`.
