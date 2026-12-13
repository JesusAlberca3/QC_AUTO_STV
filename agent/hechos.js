// Hechos verificables de un escenario: los calcula código, no el modelo.
// Cada hecho tiene un id (H1, H2…) y un texto con las cifras exactas que el analista puede citar.
const fs = require('fs');
const regiones = require('../knowledge/regiones');
const path = require('path');

const PLATFORM_LABEL = { vidaa: 'Hisense VIDAA', androidtv: 'Android TV' };
const MEDIA = /\.(m4v|m4a|m4s|mp4|ts|mpd|m3u8|jpg|jpeg|png|webp|gif|woff2?)(\?|$)|youbora|google-analytics|bitmovin\.com\/licensing|analytics/i;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

function endpointName(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts.slice(-2).join('/') || u.host;
  } catch {
    return String(url).slice(0, 60);
  }
}

function harFacts(file) {
  const har = readJson(file);
  const entries = har?.log?.entries || [];
  if (!entries.length) return [];
  const facts = [];
  // Los túneles HTTPS sin descifrar (CONNECT) duran lo que dura la conexión: no son "consultas lentas"
  const api = entries.map((entry, i) => ({ n: i + 1, entry })).filter(({ entry }) => !MEDIA.test(entry.request.url) && !entry._tunel);

  const slow = api.filter(({ entry }) => entry.time >= 3000).sort((a, b) => b.entry.time - a.entry.time).slice(0, 6);
  if (slow.length) {
    facts.push({ tipo: 'red', texto: `Consultas a servicios que tardaron 3 s o más: ${slow.map(({ n, entry }) => `#${n} ${endpointName(entry.request.url)} (${seconds(entry.time)})`).join(', ')}` });
  }

  const repeated = {};
  for (const { n, entry } of api) {
    const key = entry.request.url.split('?')[0];
    (repeated[key] = repeated[key] || []).push(n);
  }
  for (const [url, list] of Object.entries(repeated).filter(([, list]) => list.length >= 4).sort((a, b) => b[1].length - a[1].length).slice(0, 3)) {
    facts.push({ tipo: 'red', texto: `La consulta ${endpointName(url)} se repite ${list.length} veces (${list.slice(0, 6).map((n) => `#${n}`).join(', ')}${list.length > 6 ? ', …' : ''})` });
  }

  const failed = {};
  entries.forEach((entry, i) => {
    const status = entry.response?.status ?? 0;
    if (status !== 0 && status < 400) return;
    let host = '';
    try { host = new URL(entry.request.url).host; } catch {}
    const label = status === 0 ? `sin respuesta (${entry._error || entry.response?._error || 'abortada'})` : `HTTP ${status}`;
    const key = `${host} · ${label}`;
    (failed[key] = failed[key] || []).push(i + 1);
  });
  for (const [key, list] of Object.entries(failed).sort((a, b) => b[1].length - a[1].length).slice(0, 4)) {
    facts.push({ tipo: 'red', texto: `${list.length} peticiones fallidas a ${key} (${list.slice(0, 5).map((n) => `#${n}`).join(', ')}${list.length > 5 ? ', …' : ''})` });
  }

  const tunnels = entries.filter((entry) => entry._tunel);
  if (tunnels.length) {
    const byHost = {};
    for (const entry of tunnels) {
      const slot = byHost[entry._host] || (byHost[entry._host] = { conexiones: 0, bytes: 0 });
      slot.conexiones += 1;
      slot.bytes += entry._bytesRecibidos || 0;
    }
    const top = Object.entries(byHost).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 3);
    const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;
    facts.push({ tipo: 'red', texto: `Traza de red: ${tunnels.length} conexiones HTTPS a ${Object.keys(byHost).length} servidores (sin descifrar: solo se ven host, tiempos y bytes). Los que más datos recibieron: ${top.map(([host, info]) => `${host} (${mb(info.bytes)} en ${info.conexiones} conexiones)`).join(', ')}` });
  }

  entries.forEach((entry, i) => {
    if (!/youbora.*\/error/i.test(entry.request.url)) return;
    const post = entry.request.postData?.text || '';
    const code = (post.match(/"errorCode"\s*:\s*"([^"]+)"/) || [])[1] || '';
    const msg = (post.match(/"msg"\s*:\s*"([^"]+)"/) || [])[1] || '';
    facts.push({ tipo: 'reproductor', texto: `El reproductor reportó un error${code ? ` ${code}` : ''}${msg && msg !== code ? ` (${msg})` : ''} en la petición #${i + 1}` });
  });
  return facts;
}

const LOG_PATTERNS = [
  [/Chain validation failed|SSLHandshake|CertPathValidator/i, 'Error de certificado HTTPS (validación de cadena)'],
  [/UnknownHostException|Unable to resolve host/i, 'No se pudo resolver el servidor (DNS o red)'],
  [/SocketTimeoutException|timeout/i, 'Tiempo de espera agotado en una consulta de red'],
  [/PlaybackException|ExoPlaybackException|ERROR_CODE_\w+/i, 'Error del reproductor (ExoPlayer)'],
  [/Expected BEGIN_\w+ but was \w+[^\n]*/i, 'Respuesta de servicio con formato inesperado'],
  [/HTTP (4\d\d|5\d\d)|code[=:]\s*(4\d\d|5\d\d)/i, 'Servicio respondió con error HTTP'],
  [/FATAL EXCEPTION/i, 'Cierre inesperado de la app (FATAL EXCEPTION)'],
  [/ANR in/i, 'La app dejó de responder (ANR)']
];

function logcatFacts(file) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const facts = [];
  for (const [re, label] of LOG_PATTERNS) {
    const hits = lines.filter((line) => re.test(line));
    if (!hits.length) continue;
    const sample = (hits[0].match(re) || [''])[0].slice(0, 90);
    const tag = (hits[0].match(/\s[VDIWEF]\s+([\w.$:]+)/) || [])[1] || '';
    facts.push({ tipo: 'registro', texto: `${label}: ${hits.length} ${hits.length === 1 ? 'vez' : 'veces'} en el registro de la app${tag ? ` (${tag.replace(/:\d*:?$/, '')})` : ''}; ejemplo: "${sample}"` });
  }
  return facts;
}

function androidFacts(a) {
  const facts = [];
  if (!a) return facts;
  if (a.menuTimes && Object.keys(a.menuTimes).length) {
    facts.push({ tipo: 'rendimiento', texto: `Tiempo hasta ver contenido al entrar a cada nodo: ${Object.entries(a.menuTimes).map(([k, v]) => `${k} ${v == null ? 'más de 20 s' : seconds(v)}`).join(', ')}` });
  }
  if (a.jank?.frames != null) {
    facts.push({ tipo: 'rendimiento', texto: `Fluidez: ${a.jank.janky} de ${a.jank.frames} cuadros se dibujaron lento (${a.jank.jankyPercent}%), percentil 90 de ${a.jank.p90} ms por cuadro` });
  }
  if (a.tutorial) {
    facts.push({ tipo: 'tutorial', texto: a.tutorial.audio || a.tutorial.playing
      ? `El video del tutorial se reprodujo (unos ${Math.round((a.tutorial.durationMs || a.tutorial.waitedMs) / 1000)} s)`
      : `El video del tutorial no se reprodujo en ${Math.round(a.tutorial.waitedMs / 1000)} s (pantalla en carga con el botón Aceptar)` });
  }
  if (a.crashes) {
    facts.push({ tipo: 'estabilidad', texto: a.crashes.fatal.length || a.crashes.anr.length
      ? `La app tuvo ${a.crashes.fatal.length} cierres inesperados y ${a.crashes.anr.length} bloqueos (ANR) durante el escenario`
      : 'La app no tuvo cierres inesperados ni bloqueos (ANR) durante el escenario' });
  }
  return facts;
}

function collect(dir) {
  const full = path.resolve(dir);
  const result = readJson(path.join(full, 'result.json'));
  if (!result) throw new Error(`No encuentro result.json en ${dir}`);
  const run = readJson(path.join(full, '..', 'corrida.json'));
  const scenario = run?.escenarios?.find((item) => item.ruta && path.basename(item.ruta) === path.basename(full)) || null;
  const facts = [];

  const platform = run?.plataforma || (result.android ? 'androidtv' : 'vidaa');
  const version = run?.version || result.android?.app?.versionName || null;
  facts.push({ tipo: 'contexto', texto: `Escenario "${result.scenario}" en ${PLATFORM_LABEL[platform] || platform}${version ? ` con la app ${version}` : ''}${run?.dispositivo ? ` (${run.dispositivo})` : ''}` });
  if (run?.region) {
    facts.push({ tipo: 'contexto', texto: run.regionDetectada
      ? `Región de la prueba ${run.region}; la app respondió como ${run.regionDetectada}${run.regionCoincide ? '' : ' (no coincide: la evidencia puede no ser de la región del ticket)'}`
      : `Región de la prueba ${run.region} (no confirmada desde el tráfico)` });
  }
  if (run?.vpn) {
    facts.push({ tipo: 'contexto', texto: `La prueba usó la VPN ${run.vpn.nombre}, que sale por ${run.vpn.salida}: la IP pública y los servidores Akamai de imágenes y API pueden aparecer en EE. UU. aunque el servicio asigne ${run.region || 'la región'}` });
  }
  if (scenario?.cdn?.regional?.length) {
    facts.push({ tipo: 'contexto', texto: `Servidores por región que usó la app: ${scenario.cdn.regional.map((cdn) => `${cdn.host} (${cdn.tipo}, ${cdn.code})`).join(', ')}` });
  }
  if (scenario?.cdn?.principales?.length) {
    facts.push({ tipo: 'contexto', texto: `Servidores de contenido más usados: ${scenario.cdn.principales.map((cdn) => cdn.host).join(', ')}` });
  }

  const steps = result.steps || [];
  const conocimiento = regiones.factsFor({
    region: run?.region,
    plataforma: platform,
    texto: `${result.scenario} ${steps.map((step) => step.text).join(' ')}`
  }).slice(0, 3);
  for (const item of conocimiento) facts.push({ tipo: 'conocimiento', texto: `Conocimiento previo${run?.region ? ` de ${run.region}` : ''}: ${item.texto}` });

  const passed = steps.filter((step) => step.status === 'passed');
  const failedStep = steps.find((step) => step.status === 'failed');
  if (passed.length) facts.push({ tipo: 'pasos', texto: `Pasos completados: ${passed.length} de ${steps.length} (${passed.slice(-3).map((step) => `"${step.text}"`).join(', ')}${passed.length > 3 ? ' entre otros' : ''})` });
  if (failedStep) facts.push({ tipo: 'falla', texto: `Paso que falló: "${failedStep.keyword} ${failedStep.text}". Detalle: ${failedStep.error}` });
  else if (result.status === 'passed') facts.push({ tipo: 'falla', texto: 'Todos los pasos se completaron con el resultado esperado' });
  const slowSteps = steps.filter((step) => step.ms >= 10000 && step.status === 'passed').slice(0, 3);
  if (slowSteps.length) facts.push({ tipo: 'rendimiento', texto: `Pasos que tomaron 10 s o más: ${slowSteps.map((step) => `"${step.text}" (${seconds(step.ms)})`).join(', ')}` });

  facts.push(...androidFacts(result.android));
  if (fs.existsSync(path.join(full, 'network.har'))) facts.push(...harFacts(path.join(full, 'network.har')));
  if (fs.existsSync(path.join(full, 'logcat.txt'))) facts.push(...logcatFacts(path.join(full, 'logcat.txt')));

  const files = fs.readdirSync(full);
  const evidence = [
    files.some((name) => /\.mp4$|\.webm$/.test(name)) && 'video',
    files.includes('trace.pftrace') && 'traza Perfetto',
    files.includes('trace.json') && 'traza DevTools',
    files.includes('network.har') && 'HAR',
    files.includes('logcat.txt') && 'logcat',
    files.includes('pasos') && 'capturas de cada paso'
  ].filter(Boolean);
  if (evidence.length) facts.push({ tipo: 'evidencia', texto: `Evidencia adjunta: ${evidence.join(', ')}` });

  const tickets = scenario?.tickets || [];
  const status = scenario?.estado || ({ passed: 'OK', failed: 'FALLO', blocked: 'NO-CONCLUYENTE', pending: 'PENDIENTE', skipped: 'OMITIDO' }[result.status] || result.status);
  const operacion = (scenario?.etiquetas || []).some((tag) => /^@?origen[:=]operacion$/i.test(tag));
  if (operacion) facts.push({ tipo: 'origen', texto: `El problema lo reportó Operación${run?.ambiente ? ` en ambiente ${run.ambiente}` : ''}` });
  let veredicto = 'sin_resultado';
  if (status === 'NO-CONCLUYENTE') veredicto = 'no_concluyente';
  else if (run && !run.regionCoincide) veredicto = 'ambiente';
  else if (status === 'FALLO') veredicto = tickets.length ? 'reproducida' : 'falla';
  else if (status === 'OK') veredicto = tickets.length ? (operacion ? 'no_reproducida_qc' : 'no_reproducida') : 'ok';

  return {
    dir: full,
    escenario: result.scenario,
    tickets,
    estado: status,
    veredicto,
    plataforma: platform,
    version,
    hechos: facts.map((fact, i) => ({ id: `H${i + 1}`, ...fact }))
  };
}

module.exports = { collect, harFacts, logcatFacts, androidFacts };
