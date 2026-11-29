# ADR-013 — App en tiendas: Capacitor con mapa nativo de Google, sin cuentas, Uruguay primero

## Estado

Propuesto el 2026-11-29. Amplía [ADR-010](ADR-010-mobile-strategy.md) (piloto PWA + Capacitor Android) y adelanta la
publicación en tiendas que ese ADR dejaba para después de una financiación. Depende de
[ADR-012](ADR-012-datos-propios-sin-google.md): no se publica en tiendas hasta completar su Fase 4.

## Contexto

El piloto de ADR-010 ya empaqueta el sitio en `apps/mobile/` para APKs de demo. El objetivo ahora es una app pública en
Google Play y App Store, gratuita y sin cuentas, para sumar usuarios y aportes de la comunidad. La referencia de
experiencia es iOverlander: un mapa protagonista, lindo y rápido, con los mismos lugares que la web.

Se evaluó reescribir la app en Expo / React Native con `react-native-maps`. Se descarta: duplicaría la interfaz (chat,
ranking, opiniones, formularios, aliados, bilingüe) y rompería la regla «Android app = the site's files» para un responsable
que trabaja solo. Se conserva Capacitor y se cambia solo la capa de mapa dentro de la app.

## Decisión

1. **Una sola interfaz.** La app sigue usando los archivos del sitio (regla vigente). El mapa pasa a un adaptador en `js/`
   con dos implementaciones: Leaflet/CARTO en la web y **Google Maps nativo** en la app, mediante el plugin oficial
   `@capacitor/google-maps`. Esta decisión es la que la regla del shell Android exige para sumar un plugin.
2. **Mapa estilo GPS.** Estilo propio (colores de marca, menos puntos de interés de Google), cámara inclinada y edificios en
   3D donde Google los tenga. El SDK nativo de Maps no tiene costo por carga. Quedan afuera los mapas 3D fotorrealistas
   (Map Tiles API, de pago). Si el spike muestra que el plugin no cubre algo necesario (clustering, inclinación, convivencia
   con la WebView), la app sigue con Leaflet y se registra el resultado.
3. **Solo datos propios sobre el mapa.** La app nunca llama a Places API. Muestra lo que la web muestra desde Supabase, con
   la anon key, las mismas columnas públicas y las dos etiquetas públicas («Espacio 100% sin gluten» / «Tiene opciones sin
   gluten»), sin «seguro», «verificado» ni «validado».
4. **Alcance de la v1.** Sin cuentas, sin pagos, sin push, sin fotos, sin SDK de analítica. Mapa, búsqueda, filtros, ficha,
   «Cómo llegar», «Cerca mío», sugerir y reportar lugares (formularios anónimos existentes), ranking y opiniones como en la
   web. Los lugares y fichas ya cargados se pueden consultar sin señal si el plan encuentra una forma que respete la regla
   del service worker (sin cachear lugares en él); el mapa base de Google necesita conexión.
5. **Ubicación.** Se mantiene «Cerca mío»: una lectura al tocar, en memoria, nunca enviada ni guardada. La capa nativa de
   «mi ubicación» de Google (seguimiento continuo) queda desactivada salvo una decisión posterior.
6. **Uruguay primero.** La app abre en Uruguay y muestra solo lugares de Uruguay, con la lista de países en configuración.
   Argentina se habilita en una versión posterior, después de revisar sus datos, sin cambiar código. La web no cambia.
7. **Publicación.** Cuentas de desarrollador a nombre del responsable como persona física. El AAB / IPA se firma con claves
   fuera del repo, nunca en CI (regla vigente). Android primero (prueba cerrada de Play, después producción); iOS después,
   con un build en macOS (runner macOS de GitHub Actions sin firma, o un servicio de build) que el plan elige.
8. **Privacidad y tiendas.** Antes de publicar: política de privacidad actualizada (Google como proveedor del mapa en la app),
   fichas de privacidad de Play y App Store, aviso visible de que CeliacMap informa y no certifica.

## Fases

0. **Spike** del plugin en Android: estilo, inclinación, marcadores, clustering y convivencia con la interfaz. Resultado
   documentado antes de seguir.
1. **Adaptador de mapa** en `js/` con tests; la web sigue con Leaflet sin cambios visibles.
2. **App Android** con el mapa nativo, configuración de países y QA en dispositivo físico.
3. **Prueba cerrada en Play** con personas de la comunidad de Uruguay.
4. **Publicación en Play** (Uruguay), con ADR-012 completo.
5. **iOS** y App Store.
6. **Argentina** en la app.

## Consecuencias positivas

Se reutiliza todo lo construido (interfaz, reglas, tests, pipeline de deploy) y la app tiene un mapa nativo, familiar y sin
costo por uso. Web y app comparten datos y backend.

## Consecuencias negativas / trade-offs

Dos implementaciones de mapa para mantener detrás de un adaptador. El plugin dibuja el mapa nativo por debajo de la WebView,
lo que necesita QA real (gestos, teclado, superposiciones). Sin mapa base offline: la experiencia completa estilo
iOverlander requeriría otra decisión (por ejemplo MapLibre con datos propios). iOS necesita un entorno macOS para compilar.
Google recibe el uso del mapa en la app, lo que debe constar en la política de privacidad.
