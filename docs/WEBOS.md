# LG webOS

Automatización de Claro Video en TVs LG (webOS) vía el inspector remoto (CDP), el mismo enfoque que Hisense VIDAA.

## Requisitos

| Qué | Para qué |
|---|---|
| TV LG en la misma red que la PC | Conexión al inspector |
| **Developer Mode** (app de LG) | Activa el puerto de depuración |
| Build **`.ipk` de desarrollo** de Claro Video | La app de tienda no se inspecciona |
| CLI webOS (`ares-*`) | Instalar/lanzar la app (opcional si ya está instalada) |
| Robot (panel o CLI) | `PLATFORM=webos` / tipo **LG webOS** |

Sin el `.ipk` de desarrollo el inspector no ve la app y el robot no puede leer el DOM.

## Preparar la TV

1. Instala y abre la app **Developer Mode** en la TV LG (cuenta de desarrollador LG).
2. Activa el modo desarrollador y anota la IP de la TV.
3. En la PC (con [webOS TV SDK / CLI](https://webostv.developer.lge.com/develop/tools/cli-installation)):

```bash
ares-setup-device          # registra la TV (IP, clave de Dev Mode)
ares-install ClaroVideo.ipk
ares-launch com.amx.clarovideo   # el id exacto depende del appinfo.json del .ipk
ares-inspect com.amx.clarovideo  # opcional: abre el inspector
```

4. Comprueba el inspector en el navegador: `http://IP_DE_LA_TV:9998`  
   Debe listar targets DevTools (`/json/version`, `/json/list`).

## Correr con el robot

**Panel:** tipo **LG webOS** → dirección `http://IP:9998` → Conectar → cuenta de prueba → Smoke o Gherkin (`features/webos`).

**CLI:**

```bash
export PLATFORM=webos
export TV_CDP=http://192.168.1.40:9998
export TV_USER=... TV_PASSWORD=... TV_PAGO=0
npm run webos:smoke
# o
node smoke/run.js features/webos --plataforma=webos
```

Suite en `features/webos/` (misma cobertura base que VIDAA):

| Feature | Contenido |
|---|---|
| `00-acceso` | Login inválido / login + perfil + tutorial |
| `01-menu` | Humo de navegación por menús |
| `01-home` | Home, nodos del menú, ficha en Series |
| `02-peliculas` | Sección Películas y fichas |
| `03-claro-tv` | Live player y sintonía |
| `05-buscador` | Buscador |
| `06-vod` | Reproducción VOD |
| `08-renta` | Renta (requiere cuenta con método de pago) |

Etiqueta Gherkin: `@webos` o `@lg`.  
Antecedentes: `Dado que el DevTools de la TV está disponible` **sin puerto fijo** — usa la dirección del panel / `TV_CDP` (`:9998` o `localhost:PUERTO` de `ares-inspect`).

Orden sugerido: `00-acceso` → resto (home asume sesión en `#/home`).

## Cómo funciona

- Driver: `smoke/drivers/webos.js` (extiende el de VIDAA).
- Playwright: `chromium.connectOverCDP(TV_CDP, { noDefaults: true })` — necesario porque el Chromium de la TV no soporta gestión completa de contextos.
- Teclas, capturas y lectura de pantalla: CDP + DOM (como VIDAA).
- Evidencia: `evidencias/<REGIÓN>/webos-<versión>/<fecha>/...`

## Límites

- DRM: no se valida el contenido por píxeles; se usan eventos/DOM/logs.
- Generaciones antiguas de webOS (4–5) pueden exigir un Chrome antiguo solo para inspeccionar a mano; el robot con `noDefaults` suele conectar igual.
- Regresión/exploración del panel siguen siendo solo VIDAA; en webOS usa Smoke o Gherkin.
- El id del paquete (`ares-launch`) y la URL exacta de la app se confirman con el `.ipk` real del equipo de builds.

## Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| No hay DevTools en `:9998` | Developer Mode activo; app lanzada; misma red |
| Pestañas vacías / sin Claro | Instalar `.ipk` de desarrollo, no el de tienda |
| `Browser.setDownloadBehavior` | Actualizar Playwright; el driver ya usa `noDefaults: true` |
| Login/DOM distinto a VIDAA | Ajustar selectores tras la primera corrida real; documentar en knowledge |
