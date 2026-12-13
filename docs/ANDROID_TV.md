# Android TV

El mismo proyecto que automatiza Claro Video en Hisense (VIDAA) corre también contra Android TV, en emulador o en una TV real. Lo que cambia entre plataformas es solo el **driver**; los features, el conocimiento, la evidencia, el panel y el agente son los mismos.

## Estado actual (verificado en emulador con la 3.11.0)

- App: `com.amx.atv` ("Claro Tv+"), versión 3.11.0 (3110), build **depurable**. Actividad `com.amco.clarovideo.presentation.home.HomeActivity`.
- Es **nativa** (no WebView, no expone DevTools). Se automatiza leyendo la jerarquía de UI de Android.
- `npm run android:smoke` corre `features/androidtv/00-acceso.feature` completo (3 escenarios, 22 pasos):
  contraseña inválida rechazada, login + perfil + tutorial, y navegación por el menú.
- Pantallas portadas (`smoke/screens/androidtv.js`): bienvenida, formulario de login, correo, contraseña, perfiles, tutorial, home y menú, y la pantalla de error "Estamos experimentando fallas".
- Pendiente: buscador, ficha, player, renta y TV en vivo.

```
TV_PASSWORD=... npm run android:smoke
EVIDENCE=todo TV_PASSWORD=... npm run android:smoke   # captura de cada paso
```

El `result.json` de cada escenario incluye un bloque `android` con la pantalla final, frames lentos, crashes/ANR, versión de la app, datos del tutorial y **tiempo de carga de cada nodo del menú** (`menuTimes`, en ms; la resolución es de ~1.5 s porque cada lectura de pantalla tarda eso).

### Cómo funciona el login en Android TV

El formulario no se escribe directo: cada campo abre su propia pantalla con el teclado en pantalla.
Bienvenida → `signIn_bt` → formulario → `emailIdText` + Enter → pantalla de correo → escribir + `KEYCODE_ENTER` → `next` → pantalla de contraseña (`password_register`, el teclado ya viene abierto) → `register` → formulario → `login_btn` → perfiles.
`driver.fill()` resuelve el teclado: si no está abierto lo abre, limpia el campo, escribe y confirma.
"estoy en la pantalla de entrada" ejecuta `pm clear` para empezar sin sesión (el tutorial vuelve a aparecer).
El robot recuerda con qué correo dejó la sesión en cada TV (`.robot-sesion.json`, no se versiona). Si el Gherkin o el panel piden otra cuenta, o la app quedó trabada, limpia la app y entra con la cuenta pedida; si es la misma, reutiliza la sesión.

### Hallazgos de la 3.11.0 en Android TV (emulador)

- **Contraseña expuesta a accesibilidad**: el campo `passwordtext` está marcado como contraseña y en pantalla se ve `********`, pero la jerarquía de accesibilidad entrega el texto real. Cualquier servicio de accesibilidad podría leerla. El proyecto la oculta en toda su evidencia.
- **Tutorial intermitente**: en una corrida el video no cargó (spinner por más de 30 s, botón ACEPTAR invisible pero con foco); en otras se reprodujo (~37 s). Parecido a AR-06/PE-06 de Hisense.
- **Pestañas sin descripción accesible**: Claro Sports, Kids y el perfil del menú son solo imagen, sin texto ni `content-desc`.
- **Recordatorios de EPG**: el logcat muestra `Expected BEGIN_ARRAY but was STRING at $.response` al leer los recordatorios.
- **Pantalla "Estamos experimentando fallas"** apareció una vez sin acción clara del usuario; el smoke ahora la detecta y reporta el mensaje.
- El build de debug escribe en logcat las respuestas de la API (útil para análisis; no debería pasar en producción).
- **Cuenta de otra región sin VPN**: con `qc_hntv_pe` desde una IP de México, la home se queda cargando (logo y tres puntos) después del tutorial. El servidor responde `countryCode=PE` para la cuenta y `pais=mexico` para la IP; el robot usa el país de la IP para marcar "región distinta".
- **Canales** abre la TV en vivo a pantalla completa y reproduce en el emulador (cuenta MX). Una tecla Atrás vuelve a la home; una segunda abre "¿Seguro que quieres salir?" con **SALIR** enfocado (el robot lo cancela, nunca pulsa OK ahí).

Los porcentajes de frames lentos del emulador (16–76 %) no son representativos de una TV real; sirven para comparar versiones en el mismo equipo.

## Desde el panel (equipo con TV en la red del hotspot)

1. Abrir el panel (`npm run panel`, o el servidor con Docker) desde un equipo en la misma red que la TV.
2. En **TV**: elegir **Android TV** o **Hisense VIDAA**. **Buscar TVs en la red** revisa la red local (puertos 5555 ADB y 9226 DevTools); clic en una TV encontrada para conectarla. También se puede escribir la dirección (`192.168.x.x:5555`, `emulator-5554`, `http://192.168.x.x:9226`) y pulsar **Conectar**.
   La primera vez, la TV Android pide autorizar la computadora: aceptar con "Permitir siempre".
3. En **Ejecutar → Pegar Gherkin y ejecutarlo**: pegar el Gherkin (o **Insertar ejemplo**), **Validar** (marca pasos sin definición con su línea y pasos de la otra plataforma) y **Ejecutar**.
   El feature se guarda en `features/panel/<plataforma>/` para poder repetirlo desde "Smoke Gherkin".
4. Al terminar, el reporte se abre solo con la evidencia de cada escenario.

Evidencia por escenario en Android TV (`evidencias/<REGIÓN>/androidtv-<versión>/<fecha>/<hora_feature>/<NN_RESULTADO_ticket_escenario>/`, ver `docs/ARQUITECTURA.md`):

| Archivo | Qué es |
|---|---|
| `pasos/*.png` | captura de cada paso (con "Guardar evidencia también de lo que pasa") |
| `trace.pftrace` | traza Perfetto del sistema durante el escenario (CPU, frames, input, actividades). Se abre en [ui.perfetto.dev](https://ui.perfetto.dev). Tope de 32 MB (`PERFETTO_MB`) |
| `logcat.txt` | registro de la app durante el escenario (con contraseñas ocultas) + buffer de crashes |
| `video-N.mp4` | grabación de pantalla 720p (opción "Grabar video", `VIDEO=1`); segmentos de 3 min |
| `result.json` | resultado + bloque `android`: pantalla final, frames lentos, carga de nodos, tutorial, crashes/ANR, versión |

La traza se activa sola en Android (no hace falta escribir "inicio la traza"); se desactiva con la casilla o `TRACE=0`.
Exploración, regresión y agente siguen siendo solo de Hisense; el panel lo avisa si se eligen con Android TV.

### Base de conocimiento que aprende

- Cada pantalla que se lee en Android se registra en `knowledge/androidtv.json`: nombre (o `auto-xxxx` si es nueva), `resource-id` vistos con textos de ejemplo, focos frecuentes, pasos de Gherkin donde apareció y visitas. Para nombrar una pantalla nueva, editar su campo `nombre`.
- Cada tecla queda en `knowledge/journal/` con pantalla y foco de origen y destino (`android/<pantalla>`), igual que en Hisense.
- Al terminar cada Gherkin, el panel reconstruye `kb.jsonl`, `mapa.json` y `pasos.json`: el agente y el generador de features ven las pantallas, la navegación y los ejemplos de Android.
- El chip **Conocimiento** del panel muestra cuántas pantallas hay por plataforma y cuántas son nuevas.

## Arquitectura

```
smoke/drivers/
  index.js       createDriver(PLATFORM) → vidaa | androidtv
  vidaa.js       Hisense: CDP + Playwright, teclas por CDP, DOM
  androidtv.js   Android TV: adb, keyevents, uiautomator, dumpsys, logcat
smoke/session.js TvSession usa this.driver (connect, pressKey, typeText, screenText, screenshot)
smoke/android.js CLI de diagnóstico y control manual
```

Contrato común de cada driver: `connect()`, `openPage()`, `close()`, `describe()`, `pressKey(nombre)`, `typeText(texto)`, `screenText()`, `screenshot()` → `{ data, ext }`, `keys`.

Extras de Android TV: `readScreen()` (nodos con texto, foco, id y posición), `appKind()`, `launch()` (arranque en frío con tiempo), `crashes()`, `jank()`, `playbackState()`, `clockSkewSeconds()`, `setProxy()`.

Los pasos que hoy leen el DOM de VIDAA siguen funcionando igual en Hisense. En Android TV avisan con un error claro ("todavía no está portado") hasta que se escriba su versión con selectores Android.

## Montar el emulador (sin TV física)

1. Android Studio → **Device Manager** → **Create device** → categoría **TV** → *Television (1080p)*.
2. Imagen de sistema: **Android TV** API 34 o superior (arm64 en Mac Apple Silicon). Si se necesita Play Store, elegir una imagen *Google TV* con Play.
3. Arrancar el emulador. Desde terminal, sin ventana:
   ```
   ~/Library/Android/sdk/emulator/emulator -avd Television_1080p -no-window -no-audio -no-snapshot-load
   ```
4. Instalar o actualizar el APK:
   ```
   adb install -r ruta/claro-video-atv.apk
   ```
5. Diagnóstico:
   ```
   npm run android:check
   ```

### Problema conocido: "Chain validation failed" / se queda en el splash

El emulador restaura snapshots con la **fecha del día en que se guardaron**. Con el reloj atrasado, los certificados HTTPS aún "no son válidos" y la app se queda cargando. `npm run android:check` avisa si el reloj está desfasado.

Solución: arranque en frío (`-no-snapshot-load`, o en Device Manager → menú del dispositivo → **Cold Boot Now**). Las imágenes de producción no tienen root, así que no se puede cambiar la hora a mano.

## TV Android real (equipo)

1. En la TV: **Ajustes → Preferencias del dispositivo → Información → Compilación** (pulsar 7 veces) para activar Opciones de desarrollador.
2. **Opciones de desarrollador → Depuración USB** y **Depuración por red** (o ADB inalámbrico).
3. Desde la computadora (misma red):
   ```
   adb connect 192.168.1.50:5555
   ```
   La TV muestra un diálogo para autorizar la computadora: aceptar y marcar "Permitir siempre".
4. En `.env`:
   ```
   PLATFORM=androidtv
   ANDROID_SERIAL=192.168.1.50:5555
   ```
5. `npm run android:check`.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run android:check` | Dispositivo, reloj, versión de la app, arranque en frío, tipo de app, foco, frames lentos, crashes y captura + XML de la pantalla en `artifacts/android/` |
| `npm run android:screen` | Lista lo visible en pantalla con su `resource-id` y marca el foco con `>` |
| `npm run android:keys -- ArrowDown ArrowRightx3 Enter` | Pulsa teclas (`x3` repite) y muestra el nuevo foco |
| `npm run android:perf` | Frames lentos, estado del reproductor y crashes/ANR en JSON |
| `npm run android:shot` | Captura de pantalla |
| `npm run android:reinstalar -- /ruta/app.apk` | Desinstala la app (borra datos y caché), instala el APK y olvida la sesión recordada del dispositivo |

Teclas: las mismas de VIDAA (`Enter`, flechas, `Back`, `Backspace`, dígitos) más `Home`, `ChannelUp`, `ChannelDown`, `PlayPause`, `FastForward`, `Rewind`, `Guide`, `Info`, `Menu`, volumen.

Variables: `PLATFORM`, `ANDROID_SERIAL`, `ANDROID_PACKAGE` (si no se detecta solo), `ADB` (ruta a adb), `ANDROID_WAIT_MS` (espera tras abrir la app en el diagnóstico), `KEY_DELAY_MS`.

## Lo que Android aporta a los tickets

- **Lentitud**: `jank()` da frames renderizados, % de frames lentos y percentiles; `launch()` da el arranque en frío en ms. Son números objetivos para tickets de "navegación lenta".
- **Cierres / reinicios**: `crashes()` lee `FATAL EXCEPTION` y `ANR in` del logcat. Permite demostrar "la app se cerró", algo que un HAR no muestra.
- **Reproducción**: `playbackState()` lee el estado del reproductor (`playing`, `buffering`, `paused`, `error`) desde `dumpsys media_session`, si la app publica MediaSession.
- **Video de evidencia**: `adb shell screenrecord` (hasta 3 minutos por archivo).

## Limitaciones

- **DRM**: el emulador solo tiene Widevine L3. El VOD protegido o en HD puede no reproducir; la reproducción se valida en las TVs reales.
- **Lectura de pantalla con video en curso**: `uiautomator dump` puede fallar mientras hay animación o video. Para el player conviene sumar Appium (UiAutomator2), que tolera pantallas en movimiento.
- **Captura de red (HAR)**: se configura el proxy con `setProxy('IP_MAC:8888')` para Charles. Para ver HTTPS, la app debe confiar en el certificado de Charles; en builds depurables suele permitirse con `network_security_config`. Si no, pedir un build de QA que lo permita.

## Selectores

| Pantalla | resource-id clave |
|---|---|
| Bienvenida | `signIn_bt`, `register_bt` |
| Formulario | `emailIdText`, `passwordtext`, `login_btn`, `login_cancel`, `password_tooltip_textBox` (error) |
| Correo | `please_enter_email_text`, `emailIdText`, `next` |
| Contraseña | `password_register`, `register` |
| Perfiles | `profile_title`, `profile_name`, `edit_profile` |
| Tutorial | `btnVerTutorial`, `btnAccept`, `playerContainer` |
| Home | `home_tabs_layout`, `home_tabs_top_menu_N` + `custom_tab_text`, `home_tabs_search_image_view` |
| Error | `atv_error_title`, `atv_error_subtitle`, `accept_button` |
| Salir de la app | `exit_confirm_txt`, `exit_btn` (SALIR, viene enfocado), `cancel_btn` |

## Siguiente paso

TV en vivo (la piden 5 de los 8 casos de PE: sintonizar canal, opciones del reproductor, trickplay, programa pasado, "Ir al en vivo") → buscador → ficha → player VOD → renta. Cada pantalla se mapea con `npm run android:screen` navegando con `android:keys`, y se agrega a `smoke/screens/androidtv.js`. Durante el video `uiautomator` no devuelve nodos: hay que leer la capa del reproductor justo después de una tecla, o comparar capturas.
