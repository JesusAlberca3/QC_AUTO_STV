const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FakeListChatModel } = require('@langchain/core/utils/testing');
const { collect } = require('./hechos');
const { construirGrafo, numbers } = require('./analista');

function evidencia() {
  const run = fs.mkdtempSync(path.join(os.tmpdir(), 'analista-'));
  const dir = path.join(run, '01_FALLO_HN-1_carga-lenta');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(run, 'corrida.json'), JSON.stringify({
    plataforma: 'vidaa', version: '3.11.0', region: 'HN', regionDetectada: 'HN', regionCoincide: true,
    escenarios: [{ ruta: `x/${path.basename(dir)}`, estado: 'FALLO', tickets: ['HN-1'] }]
  }));
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({
    scenario: 'El Home carga rápido',
    status: 'failed',
    steps: [
      { keyword: 'Dado', text: 'estoy en la home', status: 'passed', ms: 1200 },
      { keyword: 'Entonces', text: 'veo el texto "Películas"', status: 'failed', ms: 8000, error: 'No veo "Películas" en pantalla' }
    ]
  }));
  const entry = (url, time, status = 200, extra = {}) => ({ request: { url, method: 'GET', ...extra.request }, response: { status, ...extra.response }, time });
  fs.writeFileSync(path.join(dir, 'network.har'), JSON.stringify({ log: { entries: [
    entry('https://api.claro/services/epg/channel?d=1', 12800),
    entry('https://api.claro/services/epg/channel?d=2', 11500),
    entry('https://api.claro/services/epg/channel?d=3', 900),
    entry('https://api.claro/services/epg/channel?d=4', 800),
    entry('https://cdn.claro/live/seg-1.m4v', 100, 0, { response: { _error: 'net::ERR_ABORTED' } }),
    entry('https://infinity.youboranqs01.com/error?x=1', 200, 200, { request: { postData: { text: '{"errorCode":"FAILURE","msg":"FAILURE"}' } } })
  ] } }));
  return dir;
}

test('collect arma hechos con cifras exactas desde result.json, corrida y HAR', () => {
  const datos = collect(evidencia());
  const textos = datos.hechos.map((fact) => fact.texto).join('\n');
  assert.equal(datos.veredicto, 'reproducida');
  assert.deepEqual(datos.tickets, ['HN-1']);
  assert.match(textos, /#1 epg\/channel \(12\.8 s\), #2 epg\/channel \(11\.5 s\)/);
  assert.match(textos, /epg\/channel se repite 4 veces \(#1, #2, #3, #4\)/);
  assert.match(textos, /1 peticiones fallidas a cdn\.claro · sin respuesta \(net::ERR_ABORTED\) \(#5\)/);
  assert.match(textos, /error FAILURE en la petición #6/);
  assert.match(textos, /Paso que falló: "Entonces veo el texto "Películas""/);
});

test('el grafo usa la redacción del modelo cuando solo cita hechos', async () => {
  const dir = evidencia();
  const modelo = new FakeListChatModel({ responses: [JSON.stringify({
    parrafo: 'Análisis de traza: Al cargar la guía, la consulta epg/channel tardó 12.8 s (#1) y 11.5 s (#2), y se repitió 4 veces. El reproductor reportó un error FAILURE (#6).',
    hechos_usados: ['H4', 'H5', 'H7']
  })] });
  const result = await construirGrafo({ modelo }).invoke({ dir });
  assert.equal(result.modo, 'modelo');
  assert.equal(result.intentos, 1);
  assert.match(fs.readFileSync(path.join(dir, 'analisis.md'), 'utf8'), /tardó 12\.8 s \(#1\)/);
});

test('si el modelo inventa una cifra, el verificador lo hace corregir', async () => {
  const dir = evidencia();
  const modelo = new FakeListChatModel({ responses: [
    JSON.stringify({ parrafo: 'Análisis de traza: La guía tardó 25 s en la petición #40.', hechos_usados: ['H4'] }),
    JSON.stringify({ parrafo: 'Análisis de traza: La guía tardó 12.8 s en la petición #1.', hechos_usados: ['H4'] })
  ] });
  const result = await construirGrafo({ modelo }).invoke({ dir });
  assert.equal(result.intentos, 2);
  assert.equal(result.modo, 'modelo');
  assert.match(result.borrador, /12\.8 s en la petición #1/);
});

test('si el modelo insiste en inventar, se guarda la redacción por plantilla', async () => {
  const dir = evidencia();
  const malo = JSON.stringify({ parrafo: 'Análisis de traza: Tardó 99 s.', hechos_usados: ['H99'] });
  const result = await construirGrafo({ modelo: new FakeListChatModel({ responses: [malo, malo] }) }).invoke({ dir });
  assert.match(result.modo, /^plantilla \(el modelo no pasó la verificación/);
  assert.doesNotMatch(result.borrador, /99 s/);
  assert.match(result.borrador, /^Análisis de traza: /);
});

test('numbers normaliza decimales para comparar cifras', () => {
  assert.deepEqual([...numbers('5,7 s y #12 y 3.0')], ['5.7', '12', '3']);
});

test('harFacts no trata un túnel HTTPS de larga duración como consulta lenta y resume los servidores', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { harFacts } = require('./hechos');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'har-')), 'network.har');
  const tunnel = (host, ms, bytes, extra = {}) => ({ startedDateTime: '2026-12-12T00:00:00Z', time: ms, request: { method: 'CONNECT', url: `https://${host}:443/` }, response: { status: 200, content: { size: bytes } }, _tunel: true, _host: host, _bytesRecibidos: bytes, ...extra });
  fs.writeFileSync(file, JSON.stringify({ log: { entries: [
    tunnel('mfwkandroidtv-api.clarovideo.net', 90000, 2048),
    tunnel('pelivechannelsdash-5.clarovideo.com', 60000, 5 * 1048576),
    { startedDateTime: '2026-12-12T00:00:01Z', time: 40, request: { method: 'CONNECT', url: 'https://caido.example:443/' }, response: { status: 0 }, _tunel: true, _host: 'caido.example', _bytesRecibidos: 0, _error: 'getaddrinfo ENOTFOUND caido.example' }
  ] } }));
  const texts = harFacts(file).map((fact) => fact.texto);
  assert.ok(!texts.some((text) => /tardaron 3 s o más/.test(text)));
  assert.ok(texts.some((text) => /3 conexiones HTTPS a 3 servidores/.test(text) && /pelivechannelsdash-5\.clarovideo\.com \(5\.0 MB/.test(text)));
  assert.ok(texts.some((text) => /caido\.example/.test(text) && /ENOTFOUND/.test(text)));
});
