const WebSocket = require("ws");

async function main() {
  // Obtener automáticamente el endpoint CDP actual
  const response = await fetch("http://192.168.2.7:9226/json/version");

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} al consultar CDP`);
  }

  const info = await response.json();
  const ws = new WebSocket(info.webSocketDebuggerUrl);

  let nextId = 1;
  let sessionId;

  ws.on("open", () => {
    console.log("Conectado a:", info.Browser);

    ws.send(
      JSON.stringify({
        id: nextId++,
        method: "Target.getTargets",
      }),
    );
  });

  ws.on("message", (raw) => {
    const message = JSON.parse(raw.toString());

    if (message.error) {
      console.error("Error CDP:", message.error);
      ws.close();
      return;
    }

    // Buscar la página de Claro Video
    if (message.id === 1) {
      const targets = message.result.targetInfos;
      const target = targets.find(
        (t) => t.type === "page" && t.url.includes("clarovideo"),
      );

      if (!target) {
        console.error("No se encontró la página de Claro Video");
        ws.close();
        return;
      }

      console.log("Página encontrada:", target.url);

      ws.send(
        JSON.stringify({
          id: nextId++,
          method: "Target.attachToTarget",
          params: {
            targetId: target.targetId,
            flatten: true,
          },
        }),
      );

      return;
    }

    // Conectarse a la sesión de la página
    if (message.id === 2) {
      sessionId = message.result.sessionId;

      console.log("Sesión de página establecida");

      ws.send(
        JSON.stringify({
          id: nextId++,
          sessionId,
          method: "Runtime.evaluate",
          params: {
            
expression: `(async () => {
  const button = document.querySelector('button.Watch-name');

  if (!button) {
    return JSON.stringify({
      success: false,
      error: 'No se encontró el botón VER GRATIS'
    });
  }

  const before = {
    url: location.href,
    text: document.body.innerText.slice(0, 500)
  };

  button.click();

  await new Promise(resolve => setTimeout(resolve, 3000));

  return JSON.stringify({
    success: true,
    before,
    after: {
      url: location.href,
      title: document.title,
      bodyText: document.body.innerText.slice(0, 2000)
    }
  }, null, 2);
})()`,
returnByValue: true,
awaitPromise: true

          },
        }),
      );

      return;
    }

    // Mostrar el resultado de JavaScript
    if (message.id === 3) {
      const result = message.result?.result;

      if (result?.exceptionDetails) {
        console.error("Error JavaScript:", result.exceptionDetails.text);
      } else if (result?.value) {
        console.log("\nResultado de la página:");
        console.log(JSON.parse(result.value));
      } else {
        console.log("Respuesta CDP:", message.result);
      }

      ws.close();
    }
  });

  ws.on("error", (error) => {
    console.error("Error WebSocket:", error.message);
  });

  ws.on("close", () => {
    console.log("Conexión finalizada");
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
