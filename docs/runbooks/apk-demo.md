# APK de demostración (Android) — compilar, firmar, instalar y probar

La app Android es la misma web empaquetada con Capacitor (`apps/mobile/`). Se distribuye como archivo APK para demos:
**sin Play Store, sin CI y sin publicar el archivo en una URL pública.** Para Google Play se compila un AAB con otra clave (§7). Decisión y alcance: [DECISIONS](../DECISIONS.md#android-demo-app-with-capacitor-2026-10-03).

## 1. Qué hay instalado en la PC (opción «línea de comandos», sin Android Studio)

| Qué | Dónde | Peso aprox. |
|---|---|---:|
| Android SDK: cmdline-tools, platform-tools (`adb`), plataforma 36, build-tools 35 y 36 | `%LOCALAPPDATA%\Android\Sdk` | 0,6 GB |
| Gradle 8.14.3 y dependencias descargadas en el primer build | `%USERPROFILE%\.gradle` | 1–1,5 GB |
| Paquetes de Capacitor | `apps/mobile/node_modules` | 30 MB |
| JDK 21 (ya estaba) | `C:\Program Files\Android\openjdk\jdk-21.0.8` | — |

Node ≥ 22 (Capacitor 8). El `java` del PATH puede ser otro: el build usa `JAVA_HOME` apuntando al JDK 21.

## 2. Compilar

Desde `apps/mobile/`, en Git Bash:

```bash
export JAVA_HOME="/c/Program Files/Android/openjdk/jdk-21.0.8"
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
npm ci                 # solo la primera vez o si cambia package-lock.json
npm run build:release  # copia la web a www/, sincroniza Capacitor y compila
```

Resultado: `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`, firmado si existe la clave (§3).
`npm run build:debug` genera `…/debug/app-debug.apk`, que permite inspeccionar la app con `chrome://inspect`; lleva otra
firma, así que **no se instala encima del release** (hay que desinstalar antes).

`www/` es una copia generada (nunca se versiona): `app.html` con `native.js`; `privacidad.html` y `terminos.html` con
«← Volver» a Más, el logo e «Inicio» a `app.html` y `native.js`; un `index.html` sin scripts que solo redirige a `app.html`
(la app no tiene landing); `css/`, `js/` sin `chat.js`, `assets/` y `native.js`. Si una página legal pierde su «Volver al
sitio» o suma otro enlace a `index.html`, el build se detiene (desde 1.0.1).

Antes de cada APK nuevo: subir `versionName` (MAYOR.MENOR.PARCHE) y `versionCode` en `apps/mobile/android/app/build.gradle`, con `versionCode = mayor×10000 + menor×100 + parche` (1.0.0 = 10000, la primera de Play; 1.0.1 = 10001; 1.1.0 = 10100). Lo controla `tests/frontend_app_qa.test.js`.

## 3. Clave de firma — fuera del repo

Generada el 2026-10-03. **Sin estos dos archivos no se puede actualizar la app ya instalada** (habría que desinstalarla y
reinstalar con otra firma):

| Archivo | Qué es |
|---|---|
| `%USERPROFILE%\celiacmap-signing\celiacmap-release.jks` | La clave (PKCS12, RSA 2048, alias `celiacmap`, válida 10 000 días) |
| `%USERPROFILE%\celiacmap-signing\keystore.properties` | Ruta de la clave, alias y contraseña (aleatoria de 32 caracteres; solo está en este archivo) |

Respaldar **los dos** en un lugar fuera de esta PC (gestor de contraseñas con adjuntos o un pendrive guardado). No
mandarlos por mail ni chat, no copiarlos al repo: `.gitignore` rechaza `*.jks`, `*.keystore` y `keystore.properties`.
Huella SHA-256 del certificado: `43:7C:77:60:12:02:86:AE:0F:6F:4B:26:7D:31:01:82:8F:FD:79:07:9A:BB:56:D6:60:0C:45:82:0C:DA:4B:03`.

El build busca `keystore.properties` en esa carpeta, o en la ruta de la variable `CELIACMAP_KEYSTORE_PROPERTIES`. Si no
existe, `assembleRelease` deja un APK sin firmar que Android no instala.

Verificar la firma de un APK:

```bash
"$ANDROID_HOME/build-tools/36.0.0/apksigner.bat" verify --print-certs app-release.apk
```

## 4. Instalar en un Android sin Play Store

**Por archivo (cualquier teléfono, Android 7 o superior):**

1. Pasar el APK al teléfono: cable USB (copiar a Descargas), Google Drive propio o un chat con uno mismo.
2. Abrirlo desde la app Archivos. Android avisa que esa app no puede instalar apps desconocidas: *Configuración* →
   activar *Permitir de esta fuente* → volver atrás → *Instalar*.
3. Si Play Protect dice que no reconoce la app: *Más detalles* → *Instalar de todos modos* (es esperable: no está en la tienda).
4. Queda «CeliacMap» con el pin verde en el cajón de apps.

**Por cable (teléfono propio):** activar *Opciones de desarrollador* (7 toques en «Número de compilación») y *Depuración USB*,
conectar, aceptar la huella de la PC y:

```bash
"$ANDROID_HOME/platform-tools/adb.exe" install -r app-release.apk
```

**Actualizar:** instalar un APK con `versionCode` mayor y la misma firma; no se pierde nada. No hay actualización automática.
**Quitar:** desinstalar como cualquier app; no deja datos (no hay cuentas y `allowBackup` está desactivado).

## 5. Lista de pruebas en el teléfono

Marcar cada punto; ante una falla, anotar qué se vio y en qué paso.

**Arranque y mapa**
1. Abre con fondo crema y el pin; la cabecera no queda tapada por la barra de estado ni el pie por la barra de gestos.
2. El mapa dibuja sus mosaicos (clave de CARTO aceptada dentro de la app) y aparecen los pines sin recargar.
3. Buscar por nombre, filtrar por categoría y nivel, abrir una ficha, «Expandir mapa».

**Botón Atrás**
4. Atrás cierra la ficha, después los filtros, después el teclado, vuelve a Mapa desde otra pestaña.
5. Sin nada abierto, Atrás manda la app al fondo (no la cierra de golpe ni queda en blanco).
5b. Más → Privacidad / Términos: «← Volver» y Atrás vuelven a Más; el logo e «Inicio» a Mapa. Nada lleva a la landing ni
    muestra el chat. En Sugerir, «política de privacidad» abre el navegador y lo escrito sigue al volver (desde 1.0.1).

**«Cerca mío»**
6. Primer toque: explicación propia y después el permiso de Android (*precisa / aproximada*, *solo esta vez / mientras se usa*).
7. Concedido: punto azul y distancia dentro de la ficha; un aviso breve que se va solo y nada fijo sobre el mapa; el botón
   queda verde con el ícono relleno y otro toque lo apaga. Ir a Lista y volver: apagado, sin carteles (desde 1.0.1).
8. Aproximada: aviso de ubicación aproximada y kilómetros enteros.
9. Rechazado: el mapa sigue funcionando.
10. Ir a otra app y volver: la ubicación ya no está (hay que tocar de nuevo).
11. Ajustes → Apps → CeliacMap → Permisos: solo «Ubicación», nunca «todo el tiempo».

**Formulario** (la app no tiene chat desde 1.0.1: `js/chat.js` no se empaqueta)
13. El teclado no tapa los campos de Sugerir.
14. No enviar sugerencias de prueba: escriben en producción.

**Enlaces e idioma**
15. «Cómo llegar», el sitio web y las redes de una ficha abren fuera de la app (Maps / navegador); el teléfono abre el marcador.
16. Cambiar a inglés y volver a español.

**Sin conexión**
17. En modo avión aparece el aviso de sin conexión; al volver la red, desaparece.

**Privacidad (con el APK debug y la PC):** `chrome://inspect` → pestaña Network → tocar «Cerca mío» y usar el chat: ningún
pedido lleva las coordenadas del teléfono, y no hay pedidos a `cloudflareinsights.com`.

## 6. Límites conocidos

- La app necesita internet: Leaflet, las fuentes, los lugares, los mosaicos y el chat se piden en línea, igual que la web.
- El proveedor de mosaicos puede deducir la zona que se mira; no recibe el GPS.
- Los datos de Google siguen como riesgo abierto ([auditoría](../legal/auditoria-datos-google.md)): el APK no cambia esa
  situación ni es una excepción. Decidir antes de mostrarlo a instituciones o de publicar en una tienda.
- iOS no está compilado ni probado.

## 7. AAB para Google Play (clave de subida)

Google Play no recibe APK sino un **AAB** (Android App Bundle), firmado con una **clave de subida** propia, distinta de la
clave de las demos (§3). Con Play App Signing, Google guarda la clave que firma la app que se instala en los teléfonos;
la clave de subida solo prueba ante Play que el AAB viene del responsable, y si se pierde Google la puede reemplazar.
Se compila y se firma en esta PC, **nunca en CI**, y lo sube el responsable a mano
([play-console.md](play-console.md)).

**Crear la clave (una sola vez, la crea el responsable).** En PowerShell; `keytool` pide la contraseña dos veces y no
queda en el historial:

```powershell
& "C:\Program Files\Android\openjdk\jdk-21.0.8\bin\keytool.exe" -genkeypair -v -storetype PKCS12 `
  -keystore "$env:USERPROFILE\celiacmap-signing\celiacmap-upload.jks" -alias celiacmap-upload `
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=CeliacMap, O=CeliacMap, C=UY"
```

Después, `%USERPROFILE%\celiacmap-signing\upload.properties` con cuatro líneas (en PKCS12 la contraseña de la clave es
la misma que la del almacén):

```text
storeFile=C:/Users/<usuario>/celiacmap-signing/celiacmap-upload.jks
storePassword=<la contraseña>
keyAlias=celiacmap-upload
keyPassword=<la contraseña>
```

Respaldar los dos archivos como los de §3. `.gitignore` rechaza `*.jks` y `upload.properties`. Para otra ruta, la
variable `CELIACMAP_UPLOAD_PROPERTIES`.

**Compilar el AAB** desde `apps/mobile/`, con `JAVA_HOME` y `ANDROID_HOME` como en §2:

```bash
npm run build:bundle   # bundleRelease -PceliacmapUpload: firma solo con la clave de subida
```

Si `upload.properties` no existe, el build **se detiene**: nunca sale un AAB sin firmar ni firmado con la clave de las
demos. Resultado: `apps/mobile/android/app/build/outputs/bundle/release/app-release.aab`. Ver qué certificado lo firmó
(la huella SHA-256 tiene que ser la de `keytool -list -v -keystore …\celiacmap-upload.jks`):

```bash
"$JAVA_HOME/bin/keytool" -printcert -jarfile app-release.aab
```

Otra comprobación, sin contraseñas: `node scripts/gradle.mjs :app:signingReport -PceliacmapUpload` muestra el alias y la
huella SHA-256 de la clave que Gradle leyó de `upload.properties`; tiene que ser la misma del AAB.

**APK universal desde el AAB (para instalar en el teléfono lo mismo que recibe Play).** Con
[bundletool](https://github.com/google/bundletool/releases) (comprobar el SHA-256 del `.jar` contra la página del
release), `build-apks --mode=universal --ks=… --ks-key-alias=celiacmap-upload --ks-pass=file:… --key-pass=file:…` y sacar
`universal.apk` del `.apks`. Las contraseñas van en archivos temporales que se borran al terminar, nunca en la línea de
comandos ni en la salida. Comprobar con `apksigner verify --print-certs`. La firma es distinta de la de las demos: para
instalarlo hay que desinstalar antes la app (se pierden el idioma, el permiso de ubicación y la copia de lugares).
