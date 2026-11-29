# Consulta a Google Maps Platform — uso en un directorio (borrador, L1b)

**Estado:** borrador para el responsable, **no enviado**. Lo manda él desde su cuenta o por el formulario de contacto /
ventas de Google Maps Platform. Esta copia no incluye datos personales: van al enviarla.
**Contexto:** [licencias](licencias-geocodificacion.md) §5 (pendiente L1b) y la [evaluación de alternativas](../plans/EVAL-descubrimiento-y-mapa-app.md).

**Asunto sugerido:** Use of Places API and Maps SDK in a free directory of gluten-free venues — clarification of Terms
§3.2.3(d)(iii)

---

Hello,

I am an individual developer in Uruguay. I run **CeliacMap** (https://celiacmap.org), a free website, and soon a mobile
app, that helps people with celiac disease find venues offering gluten-free food in Uruguay and Argentina. The service has
no user accounts and charges users nothing. In the future we may accept sponsorships from local businesses; they would
be clearly labelled and kept separate from the map and from our labels. Each venue is reviewed by our own process before it is shown, and we publish our own label for it
(for example, «Tiene opciones sin gluten»).

While reviewing the Google Maps Platform Terms of Service, I read section 3.2.3, in particular (d)(iii), which says
Customer will not «use the Google Maps Core Services in a listings or directory service». Our service is, in practice, a
directory of venues, so I would like to confirm how the Terms apply to us before we go any further.

**How we use, or planned to use, Google Maps Platform**

1. **Places API (Legacy): Text Search, Place Details and Find Place.**
   - Used from a monthly server-side job to discover candidate venues and to check that a business exists at an address.
   - We are already moving to a model in which we store only the `place_id` and keep no other Places content (names,
     addresses, coordinates, ratings, reviews). Every published field would come from the business itself, the community,
     official registries or OpenStreetMap.
   - **We paused this job on 2026-11-29** until we have your answer.
2. **Maps URLs.** A «Get directions» link and a «View on Google Maps» search link on each venue's page. Neither uses an API
   key or a place ID.
3. **Maps SDK for Android / iOS** (planned, not launched). We were evaluating it to display our own venue data, never
   Places content, on a native Google map inside our app.

**Our questions**

1. Does section 3.2.3(d)(iii) prohibit each of the three uses above for a service like CeliacMap?
2. If they are prohibited under the standard Terms, is there an agreement, licence or product, through Google Maps Platform
   sales or a partner, that would allow a directory service like ours to use:
   a. Places API to discover and verify venues;
   b. the Maps SDK to display our own data?
   If so, what would the next step be?
3. Are Maps URLs (links that open Google Maps outside our service, without an API key) part of the «Google Maps Core
   Services» for the purposes of that section, or may a directory link to Google Maps this way?
4. If we may not use Places API at all, may we keep the `place_id` values we already stored, only to avoid duplicates, or
   should we delete them?

We want to comply with the Terms and would rather adjust our design now than after launch. A written answer we can keep
on file would be very helpful.

Thank you for your time.

Kind regards,
[Name]
CeliacMap — https://celiacmap.org
[Contact email]

---

**Notas para el responsable (no van en el mensaje)**
- El programa de aliados todavía no está activo (`PARTNER_PROGRAM: false`): por eso el texto dice «in the future».
  Si al enviarlo ya está activo, cambiarlo.
- Si Google pide el número de proyecto o la cuenta de facturación, se agrega al responder, no en este borrador.
- La respuesta se archiva acá, con fecha, y cierra L1b en [licencias](licencias-geocodificacion.md) §6.
