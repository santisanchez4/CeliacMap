# Borrador del anuncio de venta — estado del descubrimiento

**Estado:** borrador del responsable, **no publicado**. Aprobado el 2026-12-18 tal como está. Las cifras son de la lectura de
producción de ese día (solo `SELECT`): 391 lugares aprobados, 333 de ellos con origen en Google Places.

> **Estado del descubrimiento (diciembre de 2026).** El 29 de noviembre de 2026 pausamos el descubrimiento automático de lugares nuevos. Fue una decisión legal propia: los términos de Google Maps Platform (§3.2.3 (d)(iii)) no permiten usar sus servicios principales en un directorio, y la mayor parte del catálogo (333 de los 391 lugares publicados) había entrado por Google Places. La pausa es un interruptor en el código que solo se levanta con un cambio revisado, y no borró datos. Siguen funcionando el Validator (la compuerta con IA que evalúa cada candidato y lo manda a revisión humana ante la duda), los reportes de la comunidad, el contacto con los comercios y las purgas de retención de datos. Mientras dure la pausa, los lugares nuevos se cargan a mano con evidencia. El plan para descubrir sin Google (sugerencias de usuarios y fuentes propias, con ubicación de OpenStreetMap) y la migración del catálogo a datos propios están documentados en el repositorio y van con el proyecto.

**Si el descubrimiento sin Google ya está activo al publicar:** cambiar la frase «Mientras dure la pausa, los lugares nuevos
se cargan a mano con evidencia» por «Desde [fecha], los lugares nuevos entran por sugerencias y fuentes propias». Antes de
publicar, volver a contar los aprobados y los de Google Places.

**Dato para quien compre (no va en el párrafo):** el 2026-12-18 solo 14 de los 391 aprobados tenían la ubicación con fuente
propia registrada (`location_source = 'osm'`); el resto espera el backfill y la limpieza de ADR-012 (T10–T12 de
[`PLAN-datos-propios.md`](../plans/PLAN-datos-propios.md)). El bucket R2 `celiacmap-mapa` y el subdominio
`mapa.celiacmap.org` son parte de lo que se transfiere (`docs/DECISIONS.md`, entrada del 2026-12-18).
