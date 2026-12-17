# Samsung Tizen

Automatización de Claro Video en TVs Samsung (Tizen) vía inspector remoto (CDP), el mismo enfoque que Hisense VIDAA y LG webOS.

## ¿Hace falta Tizen Studio?

**Sí.** En la PC donde corres las pruebas (o instalas/actualizas la app) necesitas:

| Qué | Para qué |
|---|---|
| **Tizen Studio** + Certificate Manager | Perfil de dispositivo / certificados que permiten instalar y depurar el `.wgt` |
| TV Samsung en **Developer Mode** | Acepta apps firmadas y depuración |
| CLI **`sdb`** (viene con Tizen Studio) | `sdb connect`, instalar, lanzar en modo debug, reenviar el puerto del inspector |
| Build **`.wgt` de desarrollo** firmado con el certificado de esa TV | La app de tienda no se inspecciona |
| Robot (panel o CLI) | `PLATFORM=tizen` / tipo **Samsung Tizen** |

Sin certificados de dispositivo en esa máquina no podrás instalar ni abrir el inspector de la app. Por eso la suite Tizen se diseña para la PC que ya tiene Tizen Studio y la TV certificada.

## Preparar la TV (en la PC con Tizen Studio)

1. Instala [Tizen Studio](https://developer.tizen.org/development/tizen-studio/download) y crea el certificado de dispositivo para tu TV.
2. En la TV: activa Developer Mode e indica la IP de la PC (según el menú de Samsung).
3. Conecta e instala:

```bash
sdb connect IP_DE_LA_TV
sdb devices
# Instalar el .wgt firmado (desde Tizen Studio Device Manager o CLI del paquete)
# Lanzar en modo debug — el Studio abre un puerto CDP en localhost
```

**Importante:** el puerto `26101` de `sdb connect IP:26101` es solo del puente sdb. El robot necesita el puerto de **depuración de la app** (CDP), que se abre al lanzar la app en modo debug y se reenvía a localhost. Eso lo hace el script:

```bash
npm run tizen:conectar -- 192.168.1.50:26101            # busca la app Claro, la lanza en debug y hace sdb forward
npm run tizen:conectar -- 192.168.1.50:26101 ABCDE12345.ClaroVideo   # si hay varias apps o no la encuentra
# imprime: http://127.0.0.1:9998  → ponlo en el panel (Samsung Tizen) o en TV_CDP
```

Equivale a hacer a mano (hotspot compartido con la TV → `sdb connect` → debug → forward):

```bash
~/tizen-studio/tools/sdb connect 192.168.2.9:26101
~/tizen-studio/tools/sdb shell 0 debug L9xI0aMnPB.ClaroVideo   # → "... debug 1 port: 33562" (cambia cada vez)
~/tizen-studio/tools/sdb forward tcp:9998 tcp:33562             # el puerto de arriba
# TV_CDP=http://127.0.0.1:9998
```

El `appId` por defecto del script es `L9xI0aMnPB.ClaroVideo`; cámbialo con el 2.º argumento o `TIZEN_APP_ID`.

Si `sdb` no está en el PATH: `SDB=~/tizen-studio/tools/sdb npm run tizen:conectar -- IP:26101` (en Windows `C:\tizen-studio\tools\sdb.exe`).

4. Comprueba DevTools: `http://127.0.0.1:PUERTO/json/version` (el puerto lo muestra el lanzamiento debug / `sdb forward`).

## Correr con el robot

**Panel:** tipo **Samsung Tizen** → dirección `http://127.0.0.1:PUERTO` → Conectar → cuenta → Smoke o Gherkin (`features/tizen`).

**CLI:**

```bash
export PLATFORM=tizen
export TV_CDP=http://127.0.0.1:9998   # el puerto real de tu sesión debug
export TV_USER=... TV_PASSWORD=... TV_PAGO=0
npm run tizen:smoke
# o
node smoke/run.js features/tizen --plataforma=tizen
```

Suite en `features/tizen/` (misma cobertura base que webOS/VIDAA):

| Feature | Contenido |
|---|---|
| `00-acceso` | Login inválido / login + perfil + tutorial |
| `01-menu` | Humo de navegación por menús |
| `01-home` | Home, nodos del menú (alias Claro TV / TV en vivo / Canales), ficha |
| `02-peliculas` | Sección Películas |
| `03-claro-tv` | Live player (menú unificado) |
| `05-buscador` | Buscador |
| `06-vod` | Reproducción VOD |
| `08-renta` | Renta (cuenta con método de pago) |

Etiqueta Gherkin: `@tizen` o `@samsung`.  
Antecedentes: `Dado que el DevTools de la TV está disponible` — usa `TV_CDP` / panel.

## Cómo funciona

- Driver: `smoke/drivers/tizen.js` (extiende VIDAA en teclas/capturas).
- **Sin Playwright**: Tizen 5.5 trae Chrome 69 y `connectOverCDP` no ve ninguna pestaña ("Pestañas: (ninguna)"). El driver habla CDP directo por WebSocket (`smoke/drivers/raw-cdp.js`): lista `/json/list`, elige la página de Claro y expone `evaluate`, `url`, `screenshot` y la sesión CDP para HAR/traza/teclas.
- El código que se evalúa en la TV se reescribe para Chrome 69 (`?.` → equivalente) y se inyectan `Object.fromEntries`, `replaceAll`, `at`, `matchAll`.
- Menús: `knowledge/menus.js` unifica **Claro TV / TV en vivo / Canales** según región.
- Traza de red/DevTools: una sola captura desde que abre la app hasta el fin de la suite (`beginRunCapture` / `endRunCapture`).
- Evidencia: `evidencias/<REGIÓN>/tizen-<versión>/<fecha>/...`
- Ollama: se deja igual (análisis/redacción); no se requiere para correr el smoke.

## Límites

- DRM: veredicto por DOM/eventos, no por píxeles del contenido protegido.
- El id del paquete y el puerto CDP exactos dependen del `.wgt` y de la sesión debug de esa PC.
- Si `TV_CDP` apunta a la IP de la TV y no hay inspector escuchando ahí, usa el `localhost` del forward de `sdb`.

## Problemas frecuentes

| Síntoma | Qué revisar |
|---|---|
| `No hay DevTools en http://…` | App lanzada en **debug**, certificado OK, `TV_CDP` = localhost:puerto |
| Sin tráfico en HAR | La traza es de toda la suite (carpeta de la corrida), no por escenario vacío |
| `No hay menú "TV en vivo"` | Alias globales: prueba también Claro TV / Canales; ver `knowledge/menus.js` |
| Instalación rechazada | Certificado de dispositivo de **esta** TV en Certificate Manager |
