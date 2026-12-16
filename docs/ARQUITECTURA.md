# Arquitectura

Robot de QA para Claro Video en Smart TVs. Recibe casos en **Gherkin** (incluidos tickets reportados ya convertidos), los ejecuta sobre una TV física o emulada, y guarda **evidencia ordenada por región, plataforma, versión y fecha**. Cada corrida alimenta una **base de conocimiento** que mejora la navegación y la generación de casos.

## Vista general

```mermaid
flowchart LR
  subgraph Entrada
    T[Ticket reportado] -->|conversión fuera del robot| G[Gherkin .feature]
    P[Panel: pegar Gherkin] --> G
  end
  G --> R[Runner smoke/run.js]
  R --> S[TvSession smoke/session.js]
  S --> D{Driver}
  D -->|CDP 9226| V[Hisense VIDAA]
  D -->|ADB 5555| A[Android TV]
  S --> E[Evidencias/región/plataforma/fecha]
  S --> K[Base de conocimiento]
  K --> AG[Agente / generador Ollama]
  E --> UI[Panel web]
  K --> UI
```

La ejecución es **código fijo** (biblioteca de pasos con expresiones regulares). El LLM (Ollama) solo se usa para generar features desde texto y en el modo agente; nunca decide el resultado de una prueba.

## Componentes

| Capa | Archivos | Responsabilidad |
|---|---|---|
| Entrada | `features/**/*.feature`, panel | Casos en Gherkin español. Tickets en `features/tickets/<REGIÓN>/` con etiquetas `@NI-5` |
| Parser | `smoke/gherkin.js` | Característica, antecedentes, escenarios, etiquetas heredadas; `tagInfo()` lee ticket, región y plataforma |
| Pasos | `smoke/steps.js` | Texto del paso → método de la sesión. Es el "idioma" del robot (ver `knowledge/pasos.json`) |
| Runner | `smoke/run.js` | Elige plataforma y región, ejecuta escenarios, arma la evidencia, escribe resumen e índice |
| Sesión | `smoke/session.js` | Una sesión con la TV: pasos de negocio (login, perfil, menú, ficha, reproducción, renta), capturas, traza, cierre del escenario |
| Drivers | `smoke/drivers/vidaa.js`, `smoke/drivers/androidtv.js` | Protocolo de cada TV (ver contrato abajo) |
| Pantallas Android | `smoke/screens/androidtv.js` | Cómo encontrar y operar cada pantalla de la app Android (resource-ids) |
| Evidencia | `smoke/evidence.js` | Estructura de carpetas, `resumen.md`, `corrida.json`, `evidencias/indice.json`, detección de región |
| Conocimiento | `smoke/knowledge.js`, `smoke/knowledge-android.js`, `smoke/journal.js`, `knowledge/build.js` | Catálogo de pantallas, journal de teclas, KB para el agente |
| Exploración (VIDAA) | `smoke/explore.js`, `smoke/regresion.js`, `smoke/content.js`, `smoke/playback.js` | Recorridos automáticos por nodos, regresión con contenidos fijos |
| Agente | `agent/*` | Ollama: generar features, ejecutar pasos libres, servidor MCP |
| Analista (LangGraph) | `agent/analista.js`, `agent/hechos.js` | Evidencia de un escenario → hechos verificables → párrafo "Análisis de traza" (`analisis.md`). Ver `docs/AGENTES.md` |
| Panel | `ui/server.js`, `ui/tv.js`, `ui/index.html` | Elegir TV y región, pegar/validar Gherkin, log en vivo, buscador de evidencias, conocimiento, ayuda |
| Empaque | `scripts/empaquetar.js`, `Dockerfile`, `docker-compose.yml` | Zip para el equipo y despliegue en servidor |

## Contrato de un driver

Cada plataforma implementa lo mismo; el resto del código no sabe en qué TV corre.

| Método | VIDAA (`vidaa.js`) | webOS (`webos.js`) | Android TV (`androidtv.js`) |
|---|---|---|---|
| `connect()` / `close()` / `describe()` | Playwright `connectOverCDP` a `TV_CDP` (:9226) | Igual, puerto **9998** | `adb connect`, propiedades del dispositivo |
| `openPage()` | Pestaña de Claro Video | Pestaña Claro / única página del inspector | Paquete instalado (`com.amx.atv`) |
| `pressKey(nombre)` | `Input.dispatchKeyEvent` | Igual (hereda VIDAA) | `input keyevent` (DPAD, CHANNEL_DOWN, etc.) |
| `typeText()` / `fill()` | `Input.insertText` | Igual | `input text` + teclado en pantalla |
| `screenText()` / `readScreen()` | DOM (`innerText`) | DOM | `uiautomator dump` → nodos con texto, foco, id, posición |
| `screenshot()` | `Page.captureScreenshot` | Igual | `screencap` |
| Traza | `trace.json` (DevTools) + `network.har` | Igual (CDP) | `trace.pftrace` (Perfetto) + `logcat.txt` |
| Video | screencast CDP → `video.webm` | Igual (paso o VIDEO) | `screenrecord` → `video-N.mp4` |
| Métricas extra | reproducción por píxeles y red | Pendiente de validar en TV | frames lentos (`gfxinfo`), arranque en frío, crashes/ANR, estado del player |

Para agregar una plataforma (Tizen, Roku…): crear `smoke/drivers/<plataforma>.js` con este contrato, registrarlo en `smoke/drivers/index.js`, y si la app no es web, un `smoke/screens/<plataforma>.js` con los selectores. Ver `docs/PROPUESTA_REGIONES_SO.md` y `docs/WEBOS.md`.

## Flujo de una corrida

```mermaid
sequenceDiagram
  participant U as Panel / CLI
  participant R as run.js
  participant S as TvSession
  participant T as TV
  participant E as evidence.js
  U->>R: feature + plataforma + región
  R->>E: RunEvidence (carpeta _en-curso)
  loop cada escenario
    R->>S: beginScenario(dir)
    S->>T: inicia traza (Perfetto/DevTools) y video
    loop cada paso
      R->>S: runStep(texto)
      S->>T: teclas / lectura de pantalla
      S-->>S: journal (pantalla y foco antes/después)
    end
    R->>S: finishScenario
    S->>T: detiene traza, captura final, métricas
    R->>E: addScenario (renombra NN_RESULTADO_ticket_escenario, detecta región)
  end
  R->>E: finalize (mueve a evidencias/REGIÓN/..., resumen.md, índice)
  U->>U: panel reconstruye la base de conocimiento
```

## Estructura de evidencias

```
evidencias/
├── indice.json                  todas las corridas (lo usa el buscador del panel)
├── INDICE.md                    lo mismo, legible, agrupado por región
├── _en-curso/                   corridas en ejecución (si queda algo aquí, la corrida se interrumpió)
└── NI/                          región (VPN)
    └── androidtv-3.11.0/        plataforma y versión de la app
        └── 2026-12-11/          día
            └── 1430_ni-1-lentitud-global/           hora y feature
                ├── resumen.md                        reporte legible de la corrida
                ├── corrida.json                      lo mismo en JSON (va al índice)
                ├── 01_FALLO_NI-1_los-nodos-cargan/   escenario: número, resultado, ticket, nombre
                │   ├── pasos/01-....png              captura de cada paso
                │   ├── screenshot.png                pantalla final
                │   ├── video-1.mp4                   grabación (opcional)
                │   ├── trace.pftrace                 traza (Android) o trace.json (VIDAA)
                │   ├── logcat.txt                    registro de la app (Android) o network.har (VIDAA)
                │   ├── result.json                   detalle: pasos, tiempos, métricas, errores
                │   └── analisis.md                   párrafo "Análisis de traza" del agente analista (opcional)
                └── 02_OK_login/
```

Reglas:

- **Resultado en el nombre** de la carpeta: `OK`, `FALLO`, `OMITIDO`.
- **Ticket**: el escenario describe el resultado esperado; `FALLO` = falla reproducida, `OK` = no se reprodujo.
- **Región**: la elegida en el panel (`--region`), o la etiqueta `@region:XX`, o la detectada. El robot lee la región real del tráfico de la app (`region=nicaragua` en logcat o HAR) y avisa si no coincide con la elegida (VPN mal conectada).
- Se guarda evidencia también de lo que pasa (`EVIDENCE=fallos` para guardar solo fallos). `EVIDENCE=todo` agrega captura de cada paso.

Los modos exploración y regresión (VIDAA) siguen escribiendo en `artifacts/` con sus propios reportes.

## Base de conocimiento

| Archivo | Qué guarda | Quién lo escribe |
|---|---|---|
| `knowledge/catalog.json` | Pantallas VIDAA y puntos estables | sesión VIDAA |
| `knowledge/androidtv.json` | Pantallas Android: ids, textos, focos, pasos donde aparecen; nuevas como `auto-xxxx` | `knowledge-android.js` en cada lectura |
| `knowledge/journal/AAAA-MM-DD.jsonl` | Cada tecla (pantalla/foco origen y destino, ms) y cada paso (resultado) | `journal.js` (ambas plataformas) |
| `knowledge/pasos.json` | Pasos disponibles con ejemplos, ejecuciones y último error | `knowledge/build.js` |
| `knowledge/mapa.json` | Grafo de navegación por pantalla | `knowledge/build.js` |
| `knowledge/regiones.json` | Contexto curado por región (MX, PE, NI): menús, servidores, comportamientos, cuentas (sin contraseña), VPN y pendientes | a mano, revisado por QA |
| `knowledge/regiones-observado.json` | Corridas resumidas por región (región detectada, VPN, tiempos por menú, frames lentos, crashes, servidores). No se borra aunque se limpie `evidencias/` | `knowledge/regiones.js` (`npm run kb:regiones`, y en cada `kb:build`) |
| `knowledge/kb.jsonl` | Documentos para el agente (BM25): pasos, pantallas, escenarios, tickets, matriz, fichas | `knowledge/build.js` |

**Contexto por región.** `kb.jsonl` incluye un documento `tipo: region` por región probada (más uno general) que mezcla lo curado con lo observado. Solo cuentan para tiempos y servidores las corridas donde la app respondió como esa región. Los comportamientos de `regiones.json` marcados `"analisis": true` y con un `"cuando"` (expresión regular) que coincida con el nombre o los pasos del escenario se convierten en hechos "Conocimiento previo de PE: …" que el analista puede citar. Para agregar una región nueva: copiar un bloque de `regiones.json`, llenar menús, servidores, cuentas y comportamientos, y correr `npm run kb:build`.

El panel reconstruye `kb.jsonl`, `mapa.json` y `pasos.json` al terminar cada Gherkin. Las pantallas nuevas de Android se pueden nombrar en la pestaña Conocimiento.

### Verificación de servidores (CDN) en la evidencia

`smoke/evidence.js` revisa `logcat.txt` y `network.har` de cada escenario (`cdnFromText`, `detectCdn`): reconoce los servidores regionales de la app (TV en vivo `<cc>live…` / `pelivechannelsdash-N`, licencias `widevine-claro<xxx>-vod…`), los compara con la región de la corrida (✓/✗) y lista los servidores Claro/Akamai más usados. El resumen los imprime en "Servidores por región" y "Servidores más usados". La región se toma de `pais=` (país deducido de la IP) y, si no está, de `region=` (de la cuenta).

## Panel (API)

| Ruta | Uso |
|---|---|
| `GET/POST /api/tv` | TV elegida: plataforma, dirección, región |
| `GET /api/estado` | Estado de TV, app, Ollama, conocimiento y trabajo en curso |
| `GET /api/escanear` | Busca TVs en la red local (9226 VIDAA, 5555 ADB) |
| `POST /api/validar` | Valida un Gherkin (pasos sin definición, plataforma) |
| `POST /api/ejecutar` / `POST /api/detener` | Lanza o detiene un trabajo (uno a la vez) |
| `GET /api/log` | Log en vivo (Server-Sent Events) |
| `GET /api/indice` | Buscador de evidencias (región, plataforma, ticket, resultado, texto) |
| `GET /api/evidencia?dir=` | Archivos y `result.json` de un escenario |
| `GET /api/conocimiento`, `POST /api/conocimiento/pantalla` | Ver la base y nombrar pantallas |
| `GET /api/vpn?region=&ambiente=`, `POST /api/vpn` | Lista las VPN del sistema (solo macOS), sugiere una y conecta o desconecta (`{nombre, accion}`; 409 si hay un trabajo en curso) |
| `GET /api/cuenta`, `POST /api/cuenta` | Correo y método de pago de la cuenta de prueba. La respuesta no trae la contraseña |
| `GET /files/<ruta>` | Archivos de `evidencias/`, `artifacts/`, `features/`, `knowledge/`, `docs/` |

`UI_TOKEN` protege todas las rutas salvo la página. Solo corre un trabajo a la vez porque hay una TV por panel.

## Seguridad y datos

- La cuenta de prueba (correo, contraseña, método de pago) se define en el panel y se guarda en `.panel-cuenta.json` (permisos 600, no se versiona). El panel la pasa al proceso de la prueba como `TV_USER`, `TV_PASSWORD` y `TV_PAGO`. Para la terminal, las mismas variables pueden ir en `.env`. La API no devuelve la contraseña. Nunca en features ni evidencia.
- En Android se ocultan los campos de contraseña en las lecturas de pantalla y se filtran `password=` en logcat.
- `npm run empaquetar` revisa que ningún valor de contraseña o token del `.env` termine en el zip.
- `.env`, `.panel-tv.json`, `.panel-cuenta.json`, `.android-keys/`, `evidencias/`, `artifacts/` y `dist/` no se versionan.

## Mapa del repositorio

```
smoke/          motor: runner, sesión, pasos, drivers, pantallas, evidencia, conocimiento, traza/HAR
agent/          Ollama: generar features, agente, MCP
ui/             panel web (server.js, tv.js, index.html)
features/       Gherkin: raíz = VIDAA; androidtv/; tickets/<REGIÓN>/; panel/ (pegados); generados/
knowledge/      base de conocimiento (ver tabla)
evidencias/     evidencia de corridas Gherkin (no se versiona)
artifacts/      reportes de exploración/regresión y evidencia antigua (no se versiona)
docs/           ARQUITECTURA, GUIA_EQUIPO, ANDROID_TV, PROPUESTA_REGIONES_SO, ESTADO, DEMO
scripts/        empaquetar.js, deploy.sh
qa/             matriz de casos y tickets
```
