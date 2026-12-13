
const WebSocket = require('ws');

const TV = 'http://192.168.2.7:9226';
const HOST = 'mfwkandroidtv-api.clarovideo.net';
const PATH = '/services/user/startheaderinfo';
const REGION = 'guatemala';

async function main() {
  let sessionId;
  let nextId = 0;

  const pending = new Map();

  // Conexión al endpoint CDP de VIDAA.
  const version = await fetch(`${TV}/json/version`).then(response => {
    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status} al conectar con VIDAA`);
    }
    return response.json();
  });

  const ws = new WebSocket(version.webSocketDebuggerUrl);

  function send(method, params = {}, session = sessionId) {
    const id = ++nextId;

    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });

      const message = {
        id,
        method,
        params
      };

      if (typeof session === 'string') {
        message.sessionId = session;
      }

      ws.send(JSON.stringify(message));
    });
  }

  // Procesamiento de mensajes CDP.
  ws.on('message', async raw => {
    const msg = JSON.parse(raw.toString());

    // Respuestas de comandos.
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);

      if (msg.error) {
        p.reject(new Error(msg.error.message));
      } else {
        p.resolve(msg.result);
      }

      return;
    }

    // Solo procesar solicitudes pausadas de nuestra sesión.
    if (
      msg.method !== 'Fetch.requestPaused' ||
      msg.sessionId !== sessionId
    ) {
      return;
    }

    const request = msg.params;

    try {
      const headers = Object.entries(
        request.request.headers || {}
      )
        .filter(([name]) =>
          name.toLowerCase() !== 'region'
        )
        .map(([name, value]) => ({
          name,
          value: String(value)
        }));

      // Agregar la región Guatemala.
      headers.push({
        name: 'region',
        value: REGION
      });

      // Continuar la petición con el header modificado.
      await send('Fetch.continueRequest', {
        requestId: request.requestId,
        headers
      });

      console.log(
        '[REQUEST MODIFICADA]',
        request.request.url
      );

      console.log('[REGION]', REGION);

    } catch (error) {
      console.error(
        '[REWRITE ERROR]',
        error.message
      );

      // Intentar liberar la petición si ocurre un error.
      try {
        await send('Fetch.continueRequest', {
          requestId: request.requestId
        });
      } catch (continueError) {
        console.error(
          '[CONTINUE ERROR]',
          continueError.message
        );
      }
    }
  });

  ws.on('error', error => {
    console.error('[WEBSOCKET ERROR]', error.message);
  });

  // Esperar conexión WebSocket.
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  console.log('Conectado a Hisense VIDAA.');

  // Localizar la pestaña de Claro Video.
  const targets = await send(
    'Target.getTargets',
    {},
    null
  );

  const target = targets.targetInfos.find(t =>
    t.type === 'page' &&
    /clarovideo/i.test(t.url)
  );

  if (!target) {
    throw new Error(
      'No se encontró la página de Claro Video.'
    );
  }

  console.log('[TARGET]', target.url);

  // Adjuntar sesión a la pestaña.
  const attached = await send(
    'Target.attachToTarget',
    {
      targetId: target.targetId,
      flatten: true
    },
    null
  );

  sessionId = attached.sessionId;

  // Habilitar Fetch SOLO en etapa Request.
  const pattern = `*://${HOST}${PATH}*`;

  await send('Fetch.enable', {
    patterns: [
      {
        urlPattern: pattern,
        requestStage: 'Request'
      }
    ]
  });

  console.log('--------------------------------');
  console.log('REWRITE ACTIVADO');
  console.log('Host:', HOST);
  console.log('Path:', PATH);
  console.log('Región:', REGION);
  console.log('--------------------------------');

  // Habilitar Network.
  await send('Network.enable');

  // Desactivar caché.
  await send('Network.setCacheDisabled', {
    cacheDisabled: true
  });

  console.log('[CACHE] Desactivada.');

  // Habilitar Page.
  await send('Page.enable');

  // Recargar aplicación con Rewrite ya activo.
  console.log('[APP] Recargando Claro Video...');

  await send('Page.reload', {
    ignoreCache: true
  });

  console.log('[APP] Recarga solicitada.');
  console.log('[READY] Esperando peticiones...');

  // Mantener el proceso activo.
  ws.on('close', () => {
    console.log('[CDP] Conexión cerrada.');
  });
}

main().catch(error => {
  console.error('[ERROR GENERAL]', error.message);
  process.exitCode = 1;
});
