# Traza de red (.har y .chls) y video

La traza de **red / DevTools / ADB (Perfetto)** cubre **toda la suite**: desde que se abre la app hasta que termina el último escenario. Así el HAR no queda vacío por reinicios entre casos. Las **capturas de pantalla** siguen por escenario (`EVIDENCE=fallos` o `todo` en el panel).

En la carpeta de la **corrida** (staging de evidencia):

| Archivo | Qué es |
|---|---|
| `network.har` | Traza de red de toda la suite (HAR 1.2: Charles, Chrome DevTools, etc.) |
| `network.chls` | La misma traza en formato Charles (`charles convert`) |
| `trace.json` / `trace.pftrace`, `logcat.txt` | DevTools (VIDAA/webOS/Tizen) o Perfetto+logcat (Android) de toda la suite |

Por escenario (si aplica):

| Archivo | Qué es |
|---|---|
| `video-1.mp4`… | Grabación de pantalla del escenario (`VIDEO=0` la apaga) |
| capturas `.png` | Según `EVIDENCE` |

## Cómo se captura

1. Al inicio de la corrida (`beginRunCapture`) se abre la app y se arranca proxy / traza.
2. Android: proxy local (`smoke/net-capture.js`, `NET_CAPTURE_PORT` ≈ 8899) + `adb shell settings put global http_proxy`.
   Emulador: `10.0.2.2`. TV física: IP del Mac en la misma subred.
3. Al final (`endRunCapture`) se guarda HAR/traza en la carpeta de la corrida y se limpia el proxy (`http_proxy :0`).
   También se limpia al iniciar si quedó colgado de otra sesión.

El robot **no** usa Charles como proxy: Charles activa el proxy del sistema macOS (127.0.0.1:8888) y deja
sin red al Mac si se cierra mal. Charles solo se usa para convertir HAR → `.chls`.

## Alcance y límites

- HTTP: petición y respuesta completas.
- HTTPS: el proxy ve los túneles (`CONNECT`): servidor, hora, duración y bytes, **sin descifrar**
  (entradas con `_tunel` en el HAR). Para ver el contenido hace falta que el dispositivo confíe en una CA
  del proxy. En el emulador (imagen `user`, sin root) no se puede instalar la CA; en una TV física se
  instala a mano y el proxy deberá hacer MITM (pendiente).
- El proxy añade latencia: los tiempos medidos con captura activa son algo mayores. Desactívalo con
  `NET_CAPTURE=0` (o la casilla del panel) si quieres medir tiempos limpios.
- El video puede salir negro en contenido con DRM. Se desactiva con `VIDEO=0`.

## Variables relacionadas

`NET_CAPTURE=0`, `NET_CAPTURE_PORT`, `VIDEO=0`, `TV_VPN`, `SIN_VPN=1`, `VPN_WATCH_MS`,
`ANDROID_APK`, `ANDROID_REINSTALL=0`.

## Orden de una corrida (Android TV)

1. VPN primero: se conecta (o se verifica) la de la región y se comprueba que la ruta por defecto sale por ella.
2. Se verifica que el emulador arrancó **después** de la VPN (si no, se aborta: hay que reiniciarlo con `adb emu kill`).
3. Se desinstala e instala la app (`--apk` / `ANDROID_APK`) en cada revisión.
4. Se ejecutan los escenarios con la VPN vigilada; si cae, la corrida queda como bloqueada por preparación.

Perfil «Administrador» en la app = el primer (o único) perfil de la lista, aunque tenga otro nombre.
