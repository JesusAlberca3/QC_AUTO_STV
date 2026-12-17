# QA Claro TV

Robot de pruebas para Claro Video en Smart TVs. Recibe casos y tickets en Gherkin, los ejecuta en una TV física o emulada (Hisense VIDAA, Android TV, LG webOS o Samsung Tizen) y guarda evidencia ordenada por región, plataforma, versión y fecha: capturas, video, traza y registro de la app.

## Empezar

```
npm ci --omit=dev
cp .env.example .env      # opcional: TV_USER, TV_PASSWORD y TV_PAGO para la terminal
npm run panel             # http://localhost:8080
```

En el panel: elegir tipo de TV, dirección y región (VPN) → en **Cuenta de prueba** poner correo, contraseña y si tiene método de pago → pegar el Gherkin → Validar → Ejecutar → ver la pestaña Evidencias.

Sin panel:

```
node smoke/run.js features/tickets/NI --region=NI          # tickets de una región
node smoke/run.js features/androidtv --plataforma=androidtv # suite de Android TV
node smoke/run.js features/webos --plataforma=webos        # suite de LG webOS (inspector :9998)
node smoke/run.js features/tizen --plataforma=tizen        # suite Samsung (Tizen Studio + certificados)
npm run analizar -- evidencias/<región>/.../<corrida>      # agente: párrafo "Análisis de traza"
npm test                                                   # pruebas del propio robot
npm run empaquetar                                         # zip para el equipo
```

## Documentación

| Documento | Para qué |
|---|---|
| [docs/GUIA_EQUIPO.md](docs/GUIA_EQUIPO.md) | Guía del zip: cómo compartirlo e instalarlo paso a paso (TV física) |
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Componentes, drivers, flujo, estructura de evidencias, base de conocimiento, API del panel |
| [docs/AGENTES.md](docs/AGENTES.md) | LangGraph: analista de evidencia (párrafo para el ticket) y siguientes agentes |
| [docs/ANDROID_TV.md](docs/ANDROID_TV.md) | Detalle de Android TV: emulador, selectores, hallazgos |
| [docs/WEBOS.md](docs/WEBOS.md) | LG webOS: Developer Mode, .ipk, inspector 9998, smoke |
| [docs/TIZEN.md](docs/TIZEN.md) | Samsung Tizen: Tizen Studio, certificados, sdb, suite `features/tizen` |
| [docs/TRAZA_RED.md](docs/TRAZA_RED.md) | Traza de red `.har`/`.chls` a nivel de suite, video, VPN y reinstalación |
| [docs/PROPUESTA_REGIONES_SO.md](docs/PROPUESTA_REGIONES_SO.md) | Varias regiones en paralelo y nuevos sistemas operativos (Tizen, webOS, Roku) |
| [knowledge/regiones.json](knowledge/regiones.json) | Contexto por región (MX, PE, NI): menús, servidores, comportamientos; `npm run kb:regiones` suma lo observado |
| [features/tickets/README.md](features/tickets/README.md) | Cómo escribir tickets como Gherkin y estado de los tickets NI |
| [docs/ESTADO.md](docs/ESTADO.md), [docs/DEMO.md](docs/DEMO.md) | Estado del proyecto en Hisense y guion de demo |
