# Consultas a locales — diciembre de 2026

Registro de lo que se les preguntó a los locales sobre su cocina y de lo que respondieron. Una respuesta es evidencia: el nivel
lo decide el administrador, con `APROBACIÓN MANUAL` en la fila y una fila `admin` en `place_evidence` con la cita textual. Las
capturas las guarda el administrador y no se suben al repo. Sin datos de salud ni nombres de personas.

**Qué va en el repo y qué va solo en la base (desde el 2026-12-13).** Este repo es público, así que una cita escrita acá es pública
aunque el mapa no la muestre. En el repo (este registro, los scripts de `db/fixes/`, los mensajes de commit y los PR) va solo un resumen
de la respuesta, por ejemplo «confirmó que todo es sin gluten», con el canal y la fecha. La cita textual va solo en la base:
`place_evidence` y `validation_notes`, que no son de lectura pública. El script del repo lleva un marcador en el lugar de la cita y la
versión completa se arma y se corre desde fuera del repo. No es retroactiva: Crisálida y Rotiseria SIN Gluten quedan como están.

## Consulta enviada (2026-12-12)

El mismo texto a todos los locales:

> ¡Hola! Soy Santiago, de CeliacMap (celiacmap.org), un mapa gratuito de lugares sin gluten para la comunidad celíaca. Su local
> está en el mapa y queremos mostrarlo bien. ¿Todo lo que elaboran y venden es sin gluten, o también trabajan con productos con
> gluten? Si todo es sin gluten, ¿nos autorizan a citar su respuesta en el mapa? Así lo marcamos como «Espacio 100% sin
> gluten». ¡Muchas gracias! 💚

Cómo leer una respuesta: tiene dos preguntas, así que un «sí» solo no dice a cuál contesta. Para el 100% la respuesta tiene que
decir que todo lo que elaboran y venden, o el espacio entero, es sin gluten; «tenemos productos sin gluten» no alcanza. Si no
queda claro, se repregunta. La autorización para citar se anota aparte: sin un permiso claro, la cita no se muestra en público.

## Estado de las consultas

Todos los pendientes siguen en su nivel actual hasta que respondan. Los usuarios de Instagram son a donde se escribió: no son una
cuenta oficial confirmada hasta que el administrador lo anote en la ficha.

| Lugar | Id | Canal | Fecha de envío | Respuesta | Decisión |
|---|---|---|---|---|---|
| Crisálida Alimentos sin gluten (La Pedrera, Rocha) | `977642b3-e7fc-4f02-910a-b7369e764a5b` | WhatsApp, 099 985 229 | 2026-12-12 | 2026-12-12: «Si, somos un espacio libre de gluten.» | **100% sin gluten**, aplicado el 2026-12-12 (`db/fixes/2026-12-12-crisalida-100.sql`) |
| La Casona del Celiaco (Salto) | `d64cf81d-2d96-4ffd-b273-c1f24a73aa19` | WhatsApp, 097 077 943 | 2026-12-12 | Pendiente | Pendiente. Sigue en «Tiene opciones sin gluten» (`celiac_friendly`) |
| La Alacena Salto (Salto) | `671e5846-8c82-47b9-8bb5-be28589e1c96` | WhatsApp, 092 563 920 | 2026-12-12 | Pendiente | Pendiente. Sigue en «Tiene opciones sin gluten» (`celiac_friendly`) |
| Hoy Café (La Barra, Maldonado) | `23a3eb38-752d-41c9-9afb-a8c4405132fb` | Instagram, [@hoy___________](https://www.instagram.com/hoy___________/) (cuenta oficial confirmada por el administrador el 2026-12-14) | 2026-12-12 | 2026-12-14, por Instagram: confirmó que todo es 100% sin gluten | **100% sin gluten**, aplicado el 2026-12-14 (`db/fixes/2026-12-14-hoy-cafe-100.sql`) |
| Treat - Minas Shopping (Minas) | `3067f321-3e35-4803-9d1f-3c851da46fbc` | Instagram, @treat.uy | 2026-12-12 | Pendiente | Pendiente. Sigue en revisión (`needs_review`, `celiac_friendly`): **no está publicado en el mapa** |
| SinTacc / Libre De Gluten (Gualeguaychú) | `e5b20b64-b5bd-44e2-b2d7-9c049c81c0fe` | Instagram, @libredegluten_sintacc | 2026-12-12 | Pendiente | Pendiente. Sigue en «Tiene opciones sin gluten» (`options_available`) |
| La Cocina Sin Gluten (Gualeguaychú) | `4d9e7129-9091-4577-9729-51248b5aadec` | Instagram, @lacocina_singluten | 2026-12-12 | Pendiente | Pendiente. Sigue en «Tiene opciones sin gluten» (`options_available`) |
| Zero Gluten (Gualeguaychú) | `930c328a-d1f6-42b1-81fa-6fdb2bc03c99` | Instagram, [@zerogluten.gchu](https://www.instagram.com/zerogluten.gchu/) (cuenta oficial confirmada por el administrador el 2026-12-13) | 2026-12-12 | 2026-12-13, por Instagram: confirmó que solo venden productos sin gluten | **100% sin gluten**, aplicado el 2026-12-13 (`db/fixes/2026-12-13-zero-gluten-gualeguaychu-100.sql`) |
| Rotiseria SIN Gluten, antes «El Maestro» (Gualeguaychú) | `95028e87-1725-417d-bd45-4ede4131f182` | WhatsApp, +54 9 3446 53-4113 (por Facebook no se pudo mandar el mensaje) | 2026-12-13 | 2026-12-13: «Estamos en ROCAMORA 257, "si, si".» | **100% sin gluten** por la descripción de su [página oficial](https://www.facebook.com/p/Rotiseria-SIN-Gluten-100063812932275): aplicado el 2026-12-12 (`db/fixes/2026-12-12-rotiseria-sin-gluten-100.sql`). La respuesta del local y la visita del administrador lo confirman (`db/fixes/2026-12-13-rotiseria-confirmacion-local.sql`) |
| Sin tacc (Roca 422, Gualeguaychú) | `7065836c-8aff-4c7e-b0e3-4f4a4a5c250f` | No enviada: sin contacto | — | — | Sin consulta. Sigue en «Tiene opciones sin gluten» (`options_available`) |

**Crisálida, punto de venta:** su Instagram oficial, [@somos.crisalida.uy](https://www.instagram.com/somos.crisalida.uy/), la
presenta como «Tienda de alimentos naturales» con dirección (Calle Rocha 3780, La Pedrera), así que sigue en el mapa. El
administrador ubicó el local sobre Avenida Rocha, frente a donde termina la Calle 9.

**Rotiseria SIN Gluten, qué se le preguntó:** si todo lo que elaboran y venden es sin gluten y si el nombre actual es «Rotiseria SIN
Gluten»; el «si, si» se lee como un sí a cada una. También confirmó la dirección, Rocamora 257. No consta un permiso para citar, así
que la cita no se muestra en público.
