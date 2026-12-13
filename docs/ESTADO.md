# Estado del proyecto: pruebas automatizadas de Claro Video en Hisense (VIDAA)

Actualizado: 8 de diciembre de 2026.

> 11 de diciembre: el proyecto ahora también corre en Android TV, guarda evidencia en `evidencias/<REGIÓN>/<plataforma-versión>/<fecha>/` y tiene panel con selección de TV y región. Ver [ARQUITECTURA.md](ARQUITECTURA.md), [GUIA_EQUIPO.md](GUIA_EQUIPO.md) y [PROPUESTA_REGIONES_SO.md](PROPUESTA_REGIONES_SO.md). Este documento describe la parte de Hisense.

## Cómo está armado

```
hisense_playwright/
├── smoke/                 Motor de pruebas (Node + Playwright por CDP al puerto 9226 de la TV)
│   ├── session.js         Sesión con la TV: teclas del control, navegación, login, fichas, búsqueda,
│   │                      reproducción, renta, Mi lista, capturas, video, HAR, traza
│   ├── explore.js         Exploración y regresión funcional por nodos (ver "Modos")
│   ├── regresion.js       Lista fija de contenidos del modo regresión (congelar desde lo probado)
│   ├── repeats.js         Detector de repeticiones: ficha abierta varias veces, tecla sin efecto,
│   │                      pantalla visitada en bucle; toma captura y lo documenta
│   ├── steps.js           Biblioteca de pasos Gherkin (texto -> acción, sin LLM)
│   ├── run.js             Ejecuta los .feature; guarda evidencia solo de lo que falla
│   ├── journal.js         Registro de cada tecla y paso (pantalla origen, foco, destino, tiempo)
│   ├── har.js / trace.js  HAR y traza de Chrome armados desde los eventos del DevTools
│   ├── charles.js         Conversión HAR -> .chls con el Charles instalado
│   ├── playback.js        Veredicto de reproducción (video + red + 5 zonas de píxeles)
│   └── content.js         Lectores de ficha (película y serie), precios, buscador, textos, imágenes
├── agent/                 Agente
│   ├── tools.js           Herramientas: tv_pantalla, tv_tecla, tv_paso, tv_pasos, tv_captura, kb_buscar
│   ├── mcp-server.js      Las mismas herramientas como servidor MCP (stdio)
│   ├── ollama.js          Cliente de Ollama (temperatura 0, semilla fija); `npm run ollama:check`
│   ├── run.js             Ejecuta un .feature: biblioteca -> aprendido -> modelo
│   └── generar.js         Texto libre (correo, ticket) -> .feature con pasos válidos
├── ui/                    Panel web (sin dependencias): lanzar pruebas, log en vivo, reportes y evidencia
├── features/              Casos en Gherkin (español); generados/ = los que escribe el agente
├── knowledge/             Base de conocimiento
│   ├── catalog.json       Pantallas, puntos estables y teclas del control
│   ├── carruseles.json    Último recorrido: carruseles por nodo, tarjetas, addons, rentas
│   ├── fichas.json        Fichas leídas (datos, botones, precios, cambios de precio)
│   ├── probados.json      Contenidos ya probados por addon (para no repetir en exploración)
│   ├── rentas.json        Títulos revisados para renta (alquilable, ya alquilado, sin oferta)
│   ├── regresion.json     Contenidos fijos del modo regresión
│   ├── journal/*.jsonl    Registro crudo de teclas, pasos y repeticiones por día
│   ├── pasos.json, mapa.json, kb.jsonl   Generados por `npm run kb:build` (RAG por BM25)
│   └── aprendidos.json    Pasos en lenguaje libre que el agente ya tradujo
├── Dockerfile, docker-compose.yml, .env.example, scripts/deploy.sh   Empaquetado para el servidor
├── qa/                    Matriz (casos.txt), tickets AR y PE, copiar.sh para Jira
└── artifacts/             Reportes y evidencia de fallos: captura, HAR, .chls, video, traza
```

## Modos de prueba

| Modo | Qué hace | Para qué |
|---|---|---|
| Regresión (`npm run regresion`) | Mismos contenidos, mismo orden, abiertos por el buscador (no por la posición en carruseles). Mi lista se deja como estaba. | Comparar versiones: corrida N y N+1 hacen lo mismo. Es el criterio de pasa / no pasa. |
| Exploración (`npm run explorar`) | Recorre cada nodo hasta el fondo, toma un título distinto por addon (no repite lo ya probado), revisa chapitas, textos e imágenes. | Encontrar fallos nuevos. No cuenta para pasa / no pasa. |
| Smoke Gherkin (`npm run smoke`) | Ejecuta los .feature con la biblioteca de pasos. | Casos escritos por QA o generados desde un correo. |

En los tres, la ejecución es código fijo: el LLM no decide el camino. Si una prueba falla, se documenta con
evidencia y se pasa a la siguiente. Si la app se cierra, la corrida se detiene y lo documenta.

## Comandos

| Qué | Comando |
|---|---|
| Panel web | `npm run panel` (http://localhost:8080) |
| Regresión | `TV_PASSWORD='...' npm run regresion` |
| Exploración | `TV_PASSWORD='...' npm run explorar` |
| Solo algunas pruebas | `PRUEBAS="Addons|Buscador" npm run explorar` (usa los carruseles guardados) |
| Sin renta | `RENTA=0 npm run explorar` |
| Congelar la regresión con lo probado | `npm run regresion:congelar` |
| Smoke completo / un módulo | `npm run smoke`, `smoke:home`, `smoke:vod`, `smoke:renta`… |
| Evidencia también de lo que pasa | `EVIDENCE=todo …` |
| Base de conocimiento | `npm run kb:build` |
| Probar Ollama | `OLLAMA_HOST=http://<ip>:11434 npm run ollama:check` |
| Feature con agente | `npm run agent -- features/01-home.feature` |
| Generar feature desde un texto | `node agent/generar.js correo.txt` |
| Servidor MCP | `npm run mcp` |
| Desplegar en el servidor | `SERVIDOR=at1@<ip> scripts/deploy.sh` |

Variables en `.env` (ver `.env.example`): `TV_CDP`, `TV_PASSWORD`, `OLLAMA_HOST`, `OLLAMA_MODEL`, `UI_TOKEN`.

## Herramientas que existen hoy

- **Control de la TV:** teclas del control (flechas, OK, Atrás 461, dígitos), foco, lectura de pantalla.
- **Navegación:** menú (Inicio, Claro TV, Películas, Series, Kids, Buscador, Perfil), recorrer carruseles
  hasta el fondo y hasta el final, abrir fichas por tarjeta o por búsqueda.
- **Validaciones:** ficha completa (película y serie), precios, textos rotos, imágenes, chapitas de addon por
  carrusel, reproducción VOD y en vivo (video, red, errores de Bitmovin/Youbora, 5 zonas de píxeles),
  Mi lista (agregar y restaurar), buscador, cambio de canal, opciones del perfil.
- **Transacciones:** renta real con detección de "ya alquilado" y memoria entre corridas.
- **Evidencia:** HAR, .chls, traza de Chrome, video, capturas por paso, reporte por corrida, detector de
  repeticiones con captura.
- **Conocimiento y agente:** registro de teclas, base de conocimiento con búsqueda, MCP, agente Ollama,
  generador de features.
- **Panel web:** estado de TV/app/Ollama, lanzar pruebas (una a la vez), log en vivo, reportes con galería.

## Qué falta, en orden

1. **Terminar la corrida 2 de exploración** al reabrir la app (mgm, stingray, canal en vivo, buscador,
   cambio de canal, Ajustes de perfil, Mis dispositivos, renta) y volver a congelar la regresión.
2. **Probar el modo regresión en vivo** (apertura por buscador).
3. **Estabilidad de la app:** se cerró tras ~30 min de navegación continua. Partir las corridas en bloques
   y, si se confirma, recargar la app entre bloques (hoy solo se detecta y documenta).
4. **Ollama en at1:** `OLLAMA_HOST=0.0.0.0` en el servicio de Ollama, abrir el 11434 hacia la red, y desde
   la Mac `OLLAMA_HOST=http://<ip-at1>:11434 npm run ollama:check`. Luego `generar.js` y `agent/run.js`
   con un correo real.
5. **Servidor:** debe ver la TV (misma red 192.168.2.x o ruta hacia ella) y tener Docker. Copiar con
   `scripts/deploy.sh`, completar `.env` en el servidor y abrir el panel. Charles no está en Linux: se
   guarda el HAR y el .chls se convierte en la Mac (`npm run har:chls`) o se instala Charles para Linux.
6. **Pasos de la matriz que faltan:** perfiles (crear, editar, borrar), PIN y control parental, suscripción
   a addons, guía (EPG) y mosaico, audio y subtítulos, trickplay, cerrar sesión controlado.
7. **Integraciones:** crear el ticket de Jira desde un fallo (hoy se copia con `qa/copiar.sh`), aviso por
   correo o Teams al terminar, corrida programada (cron nocturno en el servidor).
8. Embeddings para la búsqueda si BM25 se queda corto; varias TVs en cola.

## Decisiones y trade-offs

**CDP propio frente a Playwright MCP / codegen**

- La app es una SPA de TV: navegación por foco con flechas, Atrás es la tecla 461, muchos botones son
  imágenes y la guía es un canvas. Playwright MCP hace clics de mouse; aquí hay que mandar teclas y leer
  el foco. Sus herramientas no cubren HAR desde la TV, veredicto de reproducción ni .chls.
- `startTracing` de Playwright se cuelga en este Chrome 111: la traza se pide directo por CDP, y si falla
  la prueba sigue solo con HAR.

**Determinismo**

- La ejecución no usa LLM. El LLM solo escribe Gherkin desde un correo o traduce un paso nuevo una vez
  (temperatura 0, semilla fija); lo traducido se guarda y desde ahí es fijo.
- La variación que queda es de datos (catálogo, títulos ya rentados). La regresión la elimina con
  contenidos fijos abiertos por búsqueda; la exploración la usa a propósito para encontrar fallos.
- LangGraph serviría si el LLM decidiera el siguiente paso. Hoy el grafo está en código.

**Modelo local (qwen2.5) frente a nube**

- Sin costo por uso y sin sacar datos de la red. 14b para generar features y traducir pasos; 7b solo para
  tareas cortas.

**Panel propio frente a Allure / Grafana**

- El panel no tiene dependencias, corre en el mismo contenedor y muestra la evidencia propia (video,
  HAR, .chls). Si luego se quiere histórico y gráficas, los `*.json` de cada corrida se pueden cargar a
  Allure o Grafana.

**Evidencia solo de fallos**

- Menos espacio y reportes más claros. Para demostrar que algo funciona, `EVIDENCE=todo`.

**Ambiente y cuenta**

- La contraseña se define en el panel (Cuenta de prueba) o en `TV_PASSWORD` (.env), nunca en archivos versionados. La renta usa el método de pago
  real; el panel pide confirmación y conviene protegerlo con `UI_TOKEN`.
