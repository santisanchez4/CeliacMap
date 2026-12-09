# ADR-013 — App en tiendas: Capacitor con MapLibre + PMTiles, sin cuentas, Uruguay primero

## Estado

**Aceptado el 2026-12-03** por el responsable, con las decisiones D1–D8 del
[plan de la app](../plans/PLAN-app-tiendas.md) (§10). Propuesto el 2026-11-29 con el mapa nativo de Google; ese mapa se
descartó por el §3.2.3 (d)(iii) de los términos de Maps Platform y por la [prueba de MapLibre](../../db/checks/2026-11-29-spike-maplibre.md)
(ver «Historia»). El nombre del archivo se conserva para no romper enlaces.

Amplía [ADR-010](ADR-010-mobile-strategy.md) (piloto PWA + Capacitor Android). **2026-12-04:** la app muestra Uruguay y
Argentina, como la web. **2026-12-07:** se publica cuando [ADR-012](ADR-012-datos-propios-sin-google.md) esté completo
para Uruguay; hasta que Argentina termine su migración, la ficha de la app no muestra teléfono, horarios ni sitio web de
los lugares argentinos (decisión 9).

## Contexto

El piloto de ADR-010 ya empaqueta el sitio en `apps/mobile/` para APKs de demo. El objetivo ahora es una app pública en
Google Play y App Store, gratuita y sin cuentas, para sumar usuarios y aportes de la comunidad. Las referencias de
experiencia son iOverlander y Park4night: mapa a pantalla completa, pines agrupados, botones flotantes y ficha en hoja
inferior. Se toma solo el patrón, no sus colores, íconos ni estilo.

Se evaluó reescribir la app en Expo / React Native con `react-native-maps`. Se descarta: duplicaría la interfaz (chat,
ranking, opiniones, formularios, bilingüe) para un responsable que trabaja solo. Se conserva Capacitor.

## Decisión

1. **Una sola base de código (D2).** La app abre `app.html`, una página nueva del sitio que también se publica en la web
   (`celiacmap.org/app.html`, sin enlace desde la portada y con `<meta name="robots" content="noindex">`). Reutiliza los
   módulos de `js/` y `css/`. El único código solo de la app sigue siendo `native.js`. La lógica común de `js/map.js`
   (etiquetas, filtros, búsqueda, ficha, «Cerca mío», distancias) pasa a módulos compartidos; la web sigue con Leaflet.
2. **Mapa de la app: MapLibre GL JS + PMTiles**, sin plugin nativo de mapas. Las librerías (`maplibre-gl`, `pmtiles`,
   `@protomaps/basemaps`, todas BSD-3) van fijadas por versión en `assets/vendor/`, con sus licencias, igual que las fuentes
   y el sprite (≈ 0,9 MB). La app no depende de un CDN para arrancar.
3. **Mosaicos en Cloudflare R2 (D3)**, en `mapa.celiacmap.org`. La v1 publica el extracto de **Uruguay + Argentina z15**
   (`uy-ar-<fecha>.pmtiles`, ~2,32 GB; propuesto el 2026-12-04, ver el plan §3). Reemplaza al de Uruguay z15
   (`uy-<fecha>.pmtiles`, ~201 MB), que queda publicado mientras alguna versión de la app lo use. CORS limitado a
   `https://localhost` y `https://celiacmap.org`. La cuenta, la clave
   y la alerta de facturación las crea el responsable. Cada actualización es local, con `--dry-run` y su «dale»; nunca en
   CI.
4. **Estilo (D8).** El de la prueba: Protomaps «light» con la paleta del sitio y sin `landcover`. Mapa **2D**, sin
   edificios 3D y sin inclinación por defecto, con el norte arriba (se puede rotar y hay brújula para volver). Los íconos
   de puntos de interés del mapa base aparecen solo con zoom alto, a nivel cuadra. Los pines de CeliacMap van siempre por
   encima de cualquier ícono o etiqueta del mapa base.
5. **Pines (D6).** Las dos etiquetas públicas se distinguen **por forma**, no solo por color:
   - «Espacio 100% sin gluten»: cuadrado redondeado verde `#176b4d` con «100» en blanco;
   - «Tiene opciones sin gluten»: círculo ámbar `#a4670f` con un punto blanco.

   El aviso de la comunidad (`community_warning_at`) usa la forma de su etiqueta, en rojo `#b42318` y con «!». Los grupos
   son círculos verdes `#2d6a4f` con el número. Contraste ≥ 3:1 contra todas las superficies del mapa (medido el
   2026-12-03: mínimo 3,16:1 para el ámbar). Sin espiga tachada, escudos, tildes ni estrellas.
6. **Solo datos propios sobre el mapa.** La app nunca llama a Places API. Muestra lo que muestra la web desde Supabase,
   con la anon key, las mismas columnas públicas y las dos etiquetas públicas, sin «seguro», «verificado» ni «validado».
7. **Alcance de la v1.** Sin cuentas, pagos, push, fotos, SDK de analítica, publicidad ni aliados. Barra inferior Mapa ·
   Lista · Sugerir · Más, con mapa, búsqueda, filtros, ficha en hoja inferior, «Cómo llegar», «Cerca mío», sugerir y
   reportar (formularios anónimos existentes), ranking y opiniones. Sin mapa offline: el mapa base necesita conexión.
8. **Lugares con mala señal (D5).** La app guarda la última lista de aprobados (solo las columnas públicas que lee, con su
   fecha) en IndexedDB (`js/places-store.js`) y la muestra con su fecha sin conexión. Nunca en el service worker; nunca
   ubicación, formularios, chat ni datos personales. La revisión de ODbL de esas coordenadas (L7) concluyó que no bloquea:
   [licencias](../legal/licencias-geocodificacion.md) §3.1.
9. **Países y publicación (D1, revisada el 2026-12-04).** La app muestra **Uruguay y Argentina, como la web**, sin filtro
   de países (decisión del responsable, 2026-12-04). El texto anterior («Uruguay se publica cuando ADR-012 esté completo
   para los lugares de Uruguay; Argentina entra después, con una lista de países en la configuración») queda reemplazado.
   **Publicación (D9, decidida por el responsable el 2026-12-07): opción B con la mitigación.** La app se publica cuando
   ADR-012 esté completo para Uruguay (T10, T10b, T11 y T12 sobre las filas uruguayas). Los lugares argentinos se muestran
   como en la web, pero **la ficha de la app no muestra teléfono, horarios ni sitio web de un lugar cuyo país no terminó
   ADR-012**. La regla es una lista cerrada en el código de la app con los países migrados (hoy solo Uruguay): un lugar de
   otro país, o sin país, no muestra esos tres campos. Argentina entra en la lista cuando termine su migración. Nombre,
   dirección, ubicación, etiqueta, «Cómo llegar», «Ver en Google Maps» y el enlace a la cuenta oficial (`social_url`,
   que no es contenido de Google) se muestran como en la web. Se implementa en A1c,
   con su test. La opción A (esperar ADR-012 también para Argentina) se descartó porque atrasaba la publicación.
10. **Ubicación (D4).** El permiso se pide solo al tocar «Mi ubicación» o «Ver lugares cerca tuyo», después de la
    explicación, y solo «mientras se usa la app». Después de ese toque, un `watchPosition` mueve el punto azul y recalcula
    distancias **solo con la pestaña Mapa visible**. Se apaga al salir del mapa, al pasar a segundo plano o bloquear la
    pantalla, y con un segundo toque del botón. No vuelve a encenderse sin un toque nuevo. Nunca sale del teléfono ni se
    guarda. Nunca hay ubicación en segundo plano (`ACCESS_BACKGROUND_LOCATION`, «Always»). La web sigue con una lectura
    por toque.
    *Nota (2026-12-09, app 1.0.1):* el botón del mapa es el único interruptor. Sin cartel fijo ni «Quitar mi ubicación»
    en el mapa: al activarse, un aviso breve (3,5 s). Salir de cualquier pestaña olvida la posición (la Lista ya no hereda
    la del mapa; se ordena con su propio «Ver lugares cerca tuyo», que conserva su «Quitar mi ubicación»). El botón
    cambia etiqueta e ícono, sin `aria-pressed`. Detalle en `docs/DECISIONS.md` (entrada de la app 1.0.1).
11. **Atribución.** «Protomaps © OpenStreetMap» sobre el mapa, con enlace a `openstreetmap.org/copyright`, visible sin
    tocar el mapa (no se compacta). Con la hoja inferior abierta, el crédito sube por encima de ella. En Más hay «Licencias
    y datos del mapa», que incluye el crédito de las ubicaciones de OSM (L4 / L5).
12. **Publicación en tiendas (D7).** Cuentas de desarrollador a nombre del responsable como persona física. El AAB / IPA
    se firma con claves fuera del repo, nunca en CI. Primero Android (prueba cerrada de Play y después producción para
    Uruguay); iOS después de Android, con el entorno de build a decidir en esa fase.
13. **Privacidad.** Antes de publicar: política de privacidad actualizada (punto azul continuo en la app, servidor de
    mosaicos como proveedor, lugares guardados en el teléfono), fichas de privacidad de Play y App Store, y el aviso
    visible de que CeliacMap informa y no certifica.

## Fases

0. **Prueba** de MapLibre + PMTiles: hecha el 2026-11-29 ([informe](../../db/checks/2026-11-29-spike-maplibre.md)).
1. **Módulos compartidos** extraídos de `js/map.js`; la web no cambia (A2).
2. **App Android** (`app.html`, mapa, pines, hoja, ubicación, lugares guardados, Más) y QA en el teléfono real (A3–A10).
3. **Prueba cerrada en Play** con personas de la comunidad de Uruguay.
4. **Publicación en Play** cuando ADR-012 esté completo para Uruguay, con el contacto de Argentina oculto (decisión 9).
5. **iOS** y App Store.
6. ~~**Argentina** en la app.~~ Desde el 2026-12-04 Argentina se ve desde la v1 (decisión 9). Su teléfono, horarios y
   sitio web vuelven a la ficha de la app cuando termine su migración a ADR-012.

## Consecuencias positivas

Se reutiliza todo lo construido (interfaz, reglas, tests, deploy) y la app tiene un mapa propio, rápido (60 FPS en la
prueba) y sin costo por uso dentro del plan gratuito de R2. No depende de los términos de Google para el mapa. Web y app
comparten datos, backend y la lógica del explorador.

## Consecuencias negativas / trade-offs

Dos motores de mapa (Leaflet en la web, MapLibre en la app) detrás de módulos comunes. El extracto de mosaicos hay que
actualizarlo a mano cada 3–6 meses, y con Argentina pesa 2,32 GB por subida. OSM tiene huecos (nombres de calles en ciudades chicas). Si R2 falla, se ven los pines
y la lista sin mapa base. El servidor de mosaicos recibe la IP y la zona mirada, y eso consta en la política. Sin mapa base
offline en la v1. iOS necesita un entorno macOS para compilar.

## Historia

La versión propuesta del 2026-11-29 usaba Google Maps nativo (`@capacitor/google-maps`) con estilo GPS e inclinación 3D.
Se descartó porque el §3.2.3 (d)(iii) de los términos de Maps Platform prohíbe usar los Core Services en un directorio
([licencias](../legal/licencias-geocodificacion.md) §5) y porque la prueba de MapLibre cubrió lo necesario. El plan
también proponía edificios 3D e inclinación; D8 los dejó afuera.

El 2026-12-04 el responsable decidió que la app muestre Uruguay y Argentina, como la web (decisión 9). Los mosaicos pasan
al recorte UY + AR z15, y la condición de publicación quedó abierta. El 2026-12-07 la cerró con la opción B: se publica
con Uruguay migrado y sin el contacto de los lugares argentinos hasta su migración.
