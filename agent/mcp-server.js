#!/usr/bin/env node
// Servidor MCP por stdio: expone la TV y la base de conocimiento como herramientas.
// Todo lo que no sea JSON-RPC va a stderr; stdout es solo del protocolo.
const readline = require('readline');
const { TvTools, DEFINITIONS } = require('./tools');

const PROTOCOL = '2024-11-05';
const tools = new TvTools();

function send(message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
}

async function handle(request) {
  const { id, method, params } = request;
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: params?.protocolVersion || PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: 'claro-video-tv', version: '0.1.0' },
        instructions: 'Controla Claro Video en una TV Hisense por el DevTools del puerto 9226. Antes de pulsar teclas consulta tv_pantalla; prefiere tv_paso cuando exista un paso de la biblioteca; busca en kb_buscar cómo se llega a cada pantalla.'
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: DEFINITIONS };
    case 'tools/call': {
      try {
        const result = await tools.call(params.name, params.arguments || {});
        const failed = result && result.ok === false;
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          isError: Boolean(failed)
        };
      } catch (error) {
        return { content: [{ type: 'text', text: error.message }], isError: true };
      }
    }
    default:
      if (id === undefined) return undefined;
      throw Object.assign(new Error(`Método no soportado: ${method}`), { code: -32601 });
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    send({ id: null, error: { code: -32700, message: 'JSON inválido' } });
    return;
  }
  try {
    const result = await handle(request);
    if (request.id !== undefined && result !== undefined) send({ id: request.id, result });
  } catch (error) {
    if (request.id !== undefined) send({ id: request.id, error: { code: error.code || -32603, message: error.message } });
  }
});

rl.on('close', async () => {
  await tools.close().catch(() => {});
  process.exit(0);
});

process.on('uncaughtException', (error) => {
  process.stderr.write(`[mcp] ${error.stack || error.message}\n`);
});
