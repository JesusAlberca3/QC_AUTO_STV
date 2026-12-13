# Demo: QA automatizado de Claro Video en Hisense (15 minutos)

## Antes de empezar (10 minutos antes)

1. TV encendida, app de Claro Video abierta en la home, sesión iniciada con la cuenta de pruebas.
2. Panel corriendo: `npm run panel` (o en el servidor) y abierto en el navegador.
   Las cuatro marcas de arriba en verde: TV, App, Ollama, Contraseña.
3. `npm run ollama:check` responde.
4. Tener a mano un reporte ya generado con fallos (por ejemplo `exploracion-2026-12-08T09-02-corrida-1.md`)
   por si la TV falla en vivo.
5. Texto de correo de ejemplo copiado (abajo).

## Guion

**1. El problema (1 min)**
Probar la app en la TV es manual: navegar con el control, revisar cada addon, sacar trazas con Charles y
redactar tickets. Esto lo hace solo y deja la evidencia lista para Jira.

**2. Panel y conexión (1 min)**
Mostrar las marcas de estado: la herramienta se conecta al DevTools de la TV (puerto 9226) y al modelo
local en el servidor. Nada sale de la red.

**3. Regresión en vivo (4 min)**
Elegir "Regresión", en "Solo estas pruebas" poner `Menú|Mi lista|Buscador` y quitar la renta.
Ejecutar y mostrar el log en vivo mientras la TV navega sola: menú, Mi lista (agrega y deja como estaba),
búsqueda. Explicar: siempre los mismos contenidos y el mismo camino; sirve para comparar versiones.

**4. Reporte y evidencia (4 min)**
Abrir el reporte de la exploración completa:
- VOD no reproduce en ningún addon: error 2006 DRM_NO_KEY_SYSTEM. Abrir la evidencia: capturas del
  reproductor negro, video de la prueba y descarga del HAR / .chls para Charles.
- Claro TV: segmentos bloqueados por CORS.
- Kids: el carrusel de Crunchyroll sin chapita del addon.
- La app se cierra tras 30 minutos de uso.
Mostrar que cada fallo trae ruta, captura y traza: el ticket se redacta con eso.

**5. Del correo a la prueba (3 min)**
Elegir "Generar feature desde un correo o ticket", pegar el correo de ejemplo y ejecutar. El modelo
(qwen2.5 en el servidor) escribe el .feature usando solo pasos que existen. Abrirlo, y ejecutarlo con
"Feature con agente". En el log se ve cómo se resolvió cada paso: biblioteca, aprendido o modelo.

**6. Confiabilidad (1 min)**
- La ejecución no usa el LLM: son funciones fijas por nodo. El modelo solo traduce texto a pasos.
- Regresión = contenidos fijos (pasa / no pasa). Exploración = rota contenidos para encontrar fallos nuevos.
- Si algo falla, se documenta y sigue; si la app se cae, se detiene y lo reporta.

**7. Siguientes pasos (1 min)**
Corrida nocturna en el servidor, ticket de Jira automático desde el fallo, más módulos de la matriz
(perfiles, control parental, EPG, trickplay).

## Correo de ejemplo

```
Asunto: Hisense AR 3.11 - Mi lista y buscador
En la TV Hisense, al agregar una película a Mi lista el botón no cambia a "Quitar de Mi lista".
También reportan que buscar "rocky" no devuelve resultados. Favor de validar en Películas.
```

## Si algo falla en vivo

- TV o app sin responder: mostrar el reporte y la evidencia ya generados (punto 4) y el video de la prueba.
- Ollama lento: el .feature generado de ejemplo está en `features/generados/`.
- Grabar la demo completa un día antes como respaldo.
