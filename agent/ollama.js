require('../smoke/config');

// Nube de Ollama si hay OLLAMA_API_KEY (https://ollama.com, modelo glm-5.3-flash); si no, el Ollama local de siempre.
// La llave solo se usa en código de servidor y nunca se imprime.
const API_KEY = process.env.OLLAMA_API_KEY || '';
const CLOUD = Boolean(API_KEY) && process.env.OLLAMA_CLOUD !== '0';
const HOST = (CLOUD
  ? process.env.OLLAMA_CLOUD_HOST || 'https://ollama.com'
  : process.env.OLLAMA_HOST || 'http://localhost:11434').replace(/\/$/, '');
const MODEL = CLOUD
  ? process.env.OLLAMA_CLOUD_MODEL || 'glm-5.3-flash'
  : process.env.OLLAMA_MODEL || 'qwen2.5:14b';
const TEMPERATURE = Number(process.env.OLLAMA_TEMPERATURE ?? 0);
const SEED = Number(process.env.OLLAMA_SEED ?? 42);
const THINK = process.env.OLLAMA_THINK === undefined ? (CLOUD ? false : undefined) : process.env.OLLAMA_THINK === 'true';

const STATUS = {
  401: 'la llave OLLAMA_API_KEY falta o no es válida',
  402: 'la cuenta de Ollama necesita créditos de uso',
  404: 'el modelo no existe en ese servidor',
  429: 'se alcanzó el límite de uso de Ollama'
};

function authHeaders() {
  return CLOUD ? { Authorization: `Bearer ${API_KEY}` } : {};
}

async function chat(messages, { model = MODEL, format, tools, temperature = TEMPERATURE, think = THINK, timeoutMs = 180000 } = {}) {
  const body = {
    model,
    messages,
    stream: false,
    options: { temperature, seed: SEED, num_ctx: 16384 }
  };
  if (format) body.format = format;
  if (tools) body.tools = tools;
  if (think !== undefined) body.think = think;
  const response = await fetch(`${HOST}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 200);
    const error = new Error(`Ollama respondió ${response.status} en ${HOST}${STATUS[response.status] ? ` (${STATUS[response.status]})` : ''}: ${detail}`);
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  return data.message;
}

function parseJson(text) {
  const raw = String(text || '').trim();
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('sin objeto JSON');
    return JSON.parse(raw.slice(start, end + 1));
  }
}

async function chatJson(messages, options = {}) {
  const message = await chat(messages, { ...options, format: 'json' });
  try {
    return parseJson(message.content);
  } catch {
    throw new Error(`El modelo no devolvió JSON válido: ${String(message.content).slice(0, 200)}`);
  }
}

async function available() {
  try {
    const response = await fetch(`${HOST}/api/tags`, { headers: authHeaders(), signal: AbortSignal.timeout(5000) });
    if (!response.ok) return { ok: false, error: `HTTP ${response.status}${STATUS[response.status] ? ` (${STATUS[response.status]})` : ''}` };
    const data = await response.json();
    return { ok: true, models: (data.models || []).map((item) => item.name) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = {
  HOST,
  MODEL,
  CLOUD,
  TEMPERATURE,
  SEED,
  THINK,
  authHeaders,
  parseJson,
  chat,
  chatJson,
  available
};

if (require.main === module) {
  (async () => {
    const status = await available();
    if (!status.ok) {
      console.error(`Ollama no responde en ${HOST}: ${status.error}`);
      if (!CLOUD) console.error('En el servidor: OLLAMA_HOST=0.0.0.0 ollama serve (o el servicio con esa variable) y abrir el puerto 11434');
      process.exitCode = 1;
      return;
    }
    console.log(`Ollama ${CLOUD ? 'en la nube' : 'local'} en ${HOST}: ${status.models.length} modelos`);
    if (!status.models.includes(MODEL)) {
      console.error(CLOUD ? `El modelo ${MODEL} no está en ${HOST}/api/tags` : `Falta el modelo ${MODEL}: ollama pull ${MODEL}`);
      process.exitCode = 1;
      return;
    }
    const started = Date.now();
    const answer = await chatJson([{ role: 'user', content: 'Responde solo {"ok":true}' }]);
    console.log(`${MODEL} responde ${JSON.stringify(answer)} en ${Date.now() - started} ms (temperatura ${TEMPERATURE}, semilla ${SEED})`);
  })();
}
