# Agentes (LangChain / LangGraph)

Regla del proyecto: **el LLM orquesta, interpreta y redacta; el código fijo ejecuta los pasos y decide pasa o falla.** Los hechos (números de petición, tiempos, errores, región) los calcula el robot; el modelo nunca los inventa ni cambia el veredicto.

## Quién hace qué en el análisis de un escenario

| Qué | Quién | Detalle |
|---|---|---|
| Identificar el error en la traza, el logcat y el HAR | **Código fijo** (`agent/hechos.js`) | Reglas y expresiones regulares: consultas lentas, repetidas o fallidas (#n y segundos), errores HTTP, certificados, formato inesperado, errores del reproductor, crashes y ANR, tiempos por nodo, frames lentos, región y servidores. Cada hallazgo es un hecho numerado (H1, H2…) |
| Veredicto (reproducida, no reproducida, no concluyente, ambiente) | **Código fijo** | Sale del resultado de los pasos y de la región detectada; el modelo no lo cambia |
| Conocimiento de la región | Código + base de conocimiento | `knowledge/regiones.json` agrega hechos "Conocimiento previo de PE: …" cuando aplican al escenario |
| Redactar el párrafo "Análisis de traza" | **Modelo** `glm-5.3-flash` en Ollama en la nube (o Ollama local; sin modelo, una plantilla) | Solo recibe los hechos y dos párrafos de ejemplo de tickets reales |
| Verificar el párrafo | **Código fijo** | Rechaza cifras o hechos que no existan; si el modelo falla dos veces usa la plantilla |

## Implementado: Analista de evidencia

Toma la carpeta de un escenario en `evidencias/` y escribe `analisis.md` con el párrafo **"Análisis de traza"** en el estilo de los tickets de Claro, el veredicto y la lista de hechos que respaldan cada frase.

```mermaid
flowchart LR
  A[cargar: result.json, corrida.json, HAR, logcat] --> B[buscar_ejemplos: párrafos de tickets enviados]
  B --> C[redactar: Ollama o plantilla]
  C --> D[verificar: cifras e ids citados existen en los hechos]
  D -->|problemas y quedan intentos| C
  D --> E[guardar: analisis.md]
```

| Pieza | Archivo | Qué hace |
|---|---|---|
| Hechos | `agent/hechos.js` | Extrae hechos numerados (H1, H2…) con cifras exactas: paso que falló, tiempos de nodos, fluidez, crashes, tutorial, región; en HAR: consultas lentas (#n, segundos), repetidas, fallidas y errores del reproductor; en logcat: errores de certificado, red, reproductor, formato de respuesta, crashes |
| Grafo | `agent/analista.js` | `StateGraph` de LangGraph.js con los nodos de arriba; máximo 2 intentos de redacción |
| Veredicto | `agent/hechos.js` | Decidido por código: reproducida / no reproducida / no concluyente por ambiente (región distinta) |
| Verificación | `agent/analista.js` | Rechaza párrafos que citen cifras o hechos que no existen y pide corrección; si el modelo insiste, usa la plantilla |
| Pruebas | `agent/analista.test.js` | Grafo completo con modelo simulado: redacción correcta, cifra inventada corregida al reintentar, y respaldo por plantilla |

Uso:

```
npm run analizar -- evidencias/NI/androidtv-3.11.0/2026-12-11/1424_ni-1-lentitud-global-en-la-navegacion
```

En el panel: pestaña Evidencias → escenario → **Redactar análisis (agente)**, o la casilla "Al terminar, el agente redacta…" en Ejecutar. El análisis aparece en la tarjeta del escenario con un botón para copiar el párrafo.

Sin Ollama, el mismo grafo redacta con una plantilla a partir de los hechos (menos natural, igual de verificable). `ANALISTA_LLM=0` fuerza la plantilla.

### Activar el modelo

**Ollama en la nube** (sin instalar nada): poner la llave en `.env` y listo.

```
OLLAMA_API_KEY=...                 # en .env (no se versiona ni entra al zip)
OLLAMA_CLOUD_MODEL=glm-5.3-flash   # opcional, es el valor por defecto
npm run ollama:check
```

Con `OLLAMA_API_KEY` definida, `agent/ollama.js` y el analista llaman a `https://ollama.com/api/chat` con `Authorization: Bearer` y `think: false`. `OLLAMA_CLOUD=0` vuelve al Ollama local sin borrar la llave.

**Ollama local**, en el equipo o servidor:

```
ollama pull qwen2.5:14b
OLLAMA_HOST=http://IP_DEL_SERVIDOR:11434   # en .env
npm run ollama:check
```

Temperatura 0 y semilla fija (`OLLAMA_TEMPERATURE`, `OLLAMA_SEED`). El modelo se cambia con `OLLAMA_MODEL`.

### Privacidad

- Con Ollama local, los tickets, cuentas y tráfico no salen de la red. Con la nube, al modelo solo le llegan los hechos del escenario y párrafos de ejemplo (nunca contraseñas: se ocultan antes en logcat y pantallas).
- LangChain incluye el cliente de LangSmith (trazas en la nube) **apagado por defecto**. No definir `LANGSMITH_TRACING` ni `LANGCHAIN_TRACING_V2`. Para observar los grafos, usar Langfuse en un servidor propio.

## Implementado: Generador de Gherkin desde un ticket

```
node agent/generar.js ticket.txt --plataforma=androidtv   # o sin --plataforma para Hisense
```

Usa la base de conocimiento como referencia y solo plantillas de la biblioteca. En Android TV además:
toma el ticket (`NI-1`) y la región del texto como etiquetas, ofrece al modelo solo los pasos que existen en Android,
los menús reales aprendidos (`knowledge/androidtv.json`), las teclas y pantallas válidas, y devuelve al modelo
cualquier paso, tecla o pantalla inexistente para que lo corrija (hasta 3 intentos). El resultado queda en
`features/generados/` con la cabecera "Revisar antes de ejecutar": la sintaxis se valida sola, pero que cada
escenario tenga sentido respecto al ticket lo debe revisar una persona.

## Siguientes agentes (propuesta)

| Agente | Qué hace | Puntos de control humano |
|---|---|---|
| Correo → Gherkin | Recibe el correo de Operación (después del agente que crea los tickets en Jira), separa los casos por plataforma (Android TV, Samsung, LG, Hisense), y escribe un `.feature` por región con las etiquetas de `features/tickets/README.md` (`@ticket:<clave Jira>`, `@adtv`, `@region:PE`, `@origen:operacion`, `@ambiente:PROD`). Ejemplo hecho a mano: `features/tickets/PE/pe-adtv-3.11-prod-sesiones-tata.feature` | Revisar que cada escenario describa el resultado esperado del caso |
| Validador de tickets | Ticket/Gherkin → mapear pasos con la base → revisar ambiente (TV, región) → ejecutar → hechos → clasificar → reintentar si es inestable → reporte | Aprobar el Gherkin antes de ejecutar; revisar antes de publicar; obligatorio antes de rentar |
| Pasos faltantes | Si un Gherkin trae pasos sin definición, propone el paso existente equivalente o redacta el código del paso nuevo | Revisión de código antes de agregarlo a `smoke/steps.js` |
| Navegador | Llega a pantallas desconocidas usando `knowledge/androidtv.json` y `mapa.json`, y guarda el camino como paso reutilizable | Revisar el camino aprendido |
| Orquestador de regiones | Envía cada ticket al nodo de su región (`@region:XX`) y junta la evidencia | Elegir regiones y horarios |

Bases técnicas para esos agentes:

- **Herramientas**: el servidor MCP existente (`agent/mcp-server.js`) se carga en LangGraph con los adaptadores MCP de LangChain; se suman `ejecutar_gherkin`, `buscar_evidencia` y `hechos_de_corrida` (este último ya existe como `agent/hechos.js`).
- **Estado persistente**: checkpointer en SQLite para retomar un flujo si la app o la TV se caen a mitad.
- **Aprobación humana**: `interrupt()` de LangGraph, mostrado en el panel como "pendiente de aprobar".
- **Salidas estructuradas**: JSON con esquema para veredictos y clasificaciones.
- **Calidad**: los párrafos de tickets ya enviados (AR, PE) sirven como referencia para medir la redacción cada vez que cambie el prompt o el modelo.
