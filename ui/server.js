#!/usr/bin/env node
// Panel web: lanza pruebas sobre la TV (una a la vez), muestra el log en vivo y los reportes con su evidencia.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const config = require('../smoke/config');
const ollama = require('../agent/ollama');
const tv = require('./tv');
const vpn = require('./vpn');
const { readIndex } = require('../smoke/evidence');
const { parseGherkin, tagInfo } = require('../smoke/gherkin');

const ROOT = config.root;
const PORT = Number(process.env.UI_PORT || 8080);
const TOKEN = process.env.UI_TOKEN || '';
const SERVED = ['artifacts', 'evidencias', 'features', 'knowledge', 'agent/reportes', 'docs'];
const MAX_LOG = 4000;

const JOBS = {
  smoke: { label: 'Smoke Gherkin', args: (body) => ['smoke/run.js', body.archivo || defaultFeatures()] },
  gherkin: { label: 'Gherkin pegado', args: (body) => ['smoke/run.js', body.archivo] },
  exploracion: { label: 'Exploración funcional', args: () => ['smoke/explore.js'], env: () => ({ MODO: 'exploracion' }) },
  regresion: { label: 'Regresión (contenidos fijos)', args: () => ['smoke/explore.js'], env: () => ({ MODO: 'regresion' }) },
  agente: { label: 'Feature con agente (Ollama)', args: (body) => ['agent/run.js', body.archivo] },
  generar: { label: 'Generar feature desde texto', args: (body) => ['agent/generar.js', body.entrada] },
  kb: { label: 'Reconstruir base de conocimiento', args: () => ['knowledge/build.js'] },
  analista: { label: 'Analista de evidencia (agente)', args: (body) => ['agent/analista.js', body.archivo] }
};

const VIDAA_ONLY = ['exploracion', 'regresion', 'agente'];

function defaultFeatures() {
  const plataforma = tv.getTarget().plataforma;
  if (plataforma === 'androidtv') return 'features/androidtv';
  if (plataforma === 'webos') return 'features/webos';
  if (plataforma === 'tizen') return 'features/tizen';
  return 'features';
}

let job = null;
const listeners = new Set();

function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}

function authorized(req, url) {
  if (!TOKEN) return true;
  return req.headers['x-token'] === TOKEN || url.searchParams.get('token') === TOKEN;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

function insideRoot(relative) {
  const full = path.resolve(ROOT, relative);
  const ok = SERVED.some((dir) => full === path.join(ROOT, dir) || full.startsWith(path.join(ROOT, dir) + path.sep));
  return ok ? full : null;
}

function broadcast(line) {
  if (!job) return;
  job.log.push(line);
  if (job.log.length > MAX_LOG) job.log.splice(0, job.log.length - MAX_LOG);
  for (const res of listeners) res.write(`data: ${JSON.stringify({ line })}\n\n`);
}

function publicJob() {
  if (!job) return null;
  const { child, log, ...rest } = job;
  return { ...rest, lines: log.length };
}

function startJob(body) {
  if (job && job.running) throw Object.assign(new Error(`Ya hay una prueba corriendo en la TV: ${job.label}`), { status: 409 });
  const kind = JOBS[body.tipo];
  if (!kind) throw Object.assign(new Error(`Tipo desconocido: ${body.tipo}`), { status: 400 });
  if (body.archivo && !insideRoot(body.archivo)) throw Object.assign(new Error('Archivo fuera del proyecto'), { status: 400 });
  if (body.tipo === 'agente' && !body.archivo) throw Object.assign(new Error('Elige un .feature'), { status: 400 });
  if (body.tipo === 'analista' && !String(body.archivo || '').startsWith('evidencias/')) throw Object.assign(new Error('Elige una carpeta de evidencias/'), { status: 400 });
  const target = tv.getTarget();
  if (target.plataforma !== 'vidaa' && VIDAA_ONLY.includes(body.tipo)) {
    throw Object.assign(new Error(`"${kind.label}" todavía solo existe para Hisense VIDAA. En ${target.label} usa Smoke o Gherkin pegado`), { status: 400 });
  }
  if (body.tipo === 'gherkin') {
    const check = tv.validateGherkin(body.gherkin, target.plataforma);
    if (check.error) throw Object.assign(new Error(`Gherkin inválido: ${check.error}`), { status: 400 });
    body.archivo = tv.savePastedFeature(body.gherkin);
  }
  if (body.tipo === 'generar') {
    if (!String(body.texto || '').trim()) throw Object.assign(new Error('Pega el texto del correo o ticket'), { status: 400 });
    body.entrada = path.join(os.tmpdir(), `generar-${Date.now()}.txt`);
    fs.writeFileSync(body.entrada, body.texto);
  }
  if (body.cuenta) tv.cuenta.save(body.cuenta);
  const account = tv.cuenta.publicView();
  const extra = {};
  for (const key of ['PRUEBAS', 'NODOS', 'EVIDENCE', 'RENTA', 'MAX_ADDONS', 'TRACE', 'VIDEO', 'NET_CAPTURE']) {
    if (body.env && body.env[key] !== undefined && body.env[key] !== '') extra[key] = String(body.env[key]);
  }
  if (account.configurada && !account.pago) extra.RENTA = '0';
  const args = kind.args(body);
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...tv.jobEnv(), ...(kind.env ? kind.env(body) : {}), ...extra, FORCE_COLOR: '0' }
  });
  job = {
    id: Date.now(),
    tipo: body.tipo,
    label: `${kind.label} · ${target.label}`,
    tv: target,
    command: `node ${args.join(' ')}`,
    env: extra,
    startedAt: new Date().toISOString(),
    running: true,
    exitCode: null,
    output: null,
    child,
    log: []
  };
  for (const res of listeners) res.write(`data: ${JSON.stringify({ reset: true, job: publicJob() })}\n\n`);
  broadcast(`$ ${job.command}${Object.keys(extra).length ? `  (${Object.entries(extra).map(([k, v]) => `${k}=${v}`).join(' ')})` : ''}`);
  if (account.configurada) {
    broadcast(`cuenta ${account.correo || '(sin correo)'} · ${account.pago ? 'con' : 'sin'} método de pago${account.password ? '' : ' · falta la contraseña'}`);
  }
  const onData = (chunk) => String(chunk).split('\n').filter((line) => line.trim()).forEach((line) => {
    broadcast(line);
    const report = line.match(/(?:Reporte(?: de fallos)?|Reporte:)\s*:?\s*(\S+\.(?:md|txt))/) || line.match(/^(features\/generados\/\S+\.feature)$/);
    if (report) job.output = report[1];
  });
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('close', (code) => {
    const finish = () => {
      job.running = false;
      job.exitCode = code;
      job.endedAt = new Date().toISOString();
      broadcast(`— terminó con código ${code}${job.output ? ` · ${job.output}` : ''}`);
      for (const res of listeners) res.write(`data: ${JSON.stringify({ done: true, job: publicJob() })}\n\n`);
    };
    if (!['smoke', 'gherkin'].includes(body.tipo)) return finish();
    const report = job.output;
    const kb = spawn(process.execPath, ['knowledge/build.js'], { cwd: ROOT });
    let out = '';
    kb.stdout.on('data', (chunk) => { out += chunk; });
    kb.on('close', () => {
      const line = out.split('\n').find((item) => item.startsWith('knowledge/kb.jsonl'));
      if (line) broadcast(`base de conocimiento actualizada: ${line.replace('knowledge/kb.jsonl: ', '')}`);
      if (!body.analista || !report || !report.startsWith('evidencias/')) return finish();
      broadcast('analista de evidencia: redactando el análisis de cada escenario…');
      const agent = spawn(process.execPath, ['agent/analista.js', path.dirname(report)], { cwd: ROOT, env: process.env });
      const relay = (chunk) => String(chunk).split('\n').filter((item) => item.trim() && !item.startsWith('Reporte:')).forEach((item) => broadcast(`  ${item}`));
      agent.stdout.on('data', relay);
      agent.stderr.on('data', relay);
      agent.on('close', () => {
        job.output = report;
        finish();
      });
    });
  });
  return publicJob();
}

async function status() {
  const target = tv.getTarget();
  const model = await ollama.available();
  return {
    target,
    tv: await tv.status(Boolean(job && job.running)),
    ollama: { host: ollama.HOST, model: ollama.MODEL, ok: model.ok, installed: model.ok && model.models.includes(ollama.MODEL), models: model.models || [], error: model.error },
    vpn: await vpn.list().then((r) => ({ soportado: r.soportado, conectada: r.vpns.find((item) => item.conectada) || null })).catch(() => ({ soportado: false, conectada: null })),
    password: Boolean(process.env.TV_PASSWORD) || tv.cuenta.publicView().password,
    cuenta: tv.cuenta.publicView(),
    conocimiento: tv.knowledgeSummary(),
    job: publicJob()
  };
}

function listFiles(dir, filter) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter(filter).map((name) => {
    const stat = fs.statSync(path.join(full, name));
    return { path: `${dir}/${name}`, name, size: stat.size, mtime: stat.mtime.toISOString() };
  }).sort((a, b) => b.mtime.localeCompare(a.mtime));
}

function ticketFeatures() {
  const base = path.join(ROOT, 'features', 'tickets');
  if (!fs.existsSync(base)) return [];
  const items = [];
  for (const region of fs.readdirSync(base).filter((name) => fs.statSync(path.join(base, name)).isDirectory())) {
    for (const item of listFiles(`features/tickets/${region}`, (name) => name.endsWith('.feature'))) {
      let info = { platform: null, tickets: [] };
      try {
        const feature = parseGherkin(fs.readFileSync(path.join(ROOT, item.path), 'utf8'));
        info = tagInfo([...feature.tags, ...feature.scenarios.flatMap((scenario) => scenario.tags)]);
      } catch {}
      items.push({ ...item, plataforma: info.platform || 'ambas', region, tickets: info.tickets, ticket: true });
    }
  }
  return items;
}

function features() {
  const isFeature = (name) => name.endsWith('.feature');
  const tag = (plataforma) => (item) => ({ ...item, plataforma });
  return [
    ...ticketFeatures(),
    ...listFiles('features', isFeature).map(tag('vidaa')),
    ...listFiles('features/generados', isFeature).map(tag('vidaa')),
    ...listFiles('features/panel/vidaa', isFeature).map(tag('vidaa')),
    ...listFiles('features/androidtv', isFeature).map(tag('androidtv')),
    ...listFiles('features/panel/androidtv', isFeature).map(tag('androidtv')),
    ...listFiles('features/webos', isFeature).map(tag('webos')),
    ...listFiles('features/panel/webos', isFeature).map(tag('webos')),
    ...listFiles('features/tizen', isFeature).map(tag('tizen')),
    ...listFiles('features/panel/tizen', isFeature).map(tag('tizen'))
  ];
}

function searchIndex(params) {
  const q = (params.get('q') || '').toLowerCase();
  const filters = ['region', 'plataforma', 'estado'].reduce((acc, key) => ({ ...acc, [key]: params.get(key) || '' }), {});
  const ticket = (params.get('ticket') || '').toUpperCase();
  return readIndex().corridas.filter((run) => {
    if (filters.region && run.region !== filters.region) return false;
    if (filters.plataforma && run.plataforma !== filters.plataforma) return false;
    if (filters.estado === 'fallos' && !run.fallos) return false;
    if (filters.estado === 'ok' && (run.fallos || run.noConcluyentes || run.pendientes)) return false;
    if (filters.estado === 'noconcluyentes' && !run.noConcluyentes) return false;
    if (filters.estado === 'pendientes' && !run.pendientes) return false;
    if (filters.estado === 'region' && run.regionCoincide) return false;
    if (ticket && !run.tickets.some((item) => item.toUpperCase().includes(ticket))) return false;
    if (q && !`${run.feature} ${run.escenarios.map((item) => item.nombre).join(' ')} ${run.version || ''}`.toLowerCase().includes(q)) return false;
    return true;
  }).slice(0, 300);
}

const ANDROID_KB = path.join(ROOT, 'knowledge', 'androidtv.json');

function knowledge() {
  const read = (file, fallback) => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
  };
  const android = read(ANDROID_KB, { screens: {} });
  const vidaa = read(path.join(ROOT, 'knowledge', 'catalog.json'), { screens: {} });
  const kbFile = path.join(ROOT, 'knowledge', 'kb.jsonl');
  return {
    resumen: tv.knowledgeSummary(),
    kbActualizado: fs.existsSync(kbFile) ? fs.statSync(kbFile).mtime.toISOString() : null,
    android: {
      paquete: android.package || null,
      versiones: android.versions || [],
      pantallas: Object.entries(android.screens || {}).map(([id, screen]) => ({
        id,
        nombre: screen.nombre,
        conocida: screen.conocida,
        visitas: screen.visitas,
        ultimaVez: screen.ultimaVez,
        elementos: Object.keys(screen.ids || {}).length,
        textos: Object.values(screen.ids || {}).flatMap((item) => item.textos).slice(0, 8),
        pasos: (screen.pasos || []).slice(0, 5)
      })).sort((a, b) => Number(a.conocida) - Number(b.conocida) || b.visitas - a.visitas)
    },
    vidaa: Object.entries(vidaa.screens || {}).map(([id, screen]) => ({ id, descripcion: screen.description || '', ruta: screen.hashIncludes || '', puntos: Object.keys(screen.landmarks || {}).length }))
  };
}

function renameAndroidScreen({ id, nombre }) {
  const data = JSON.parse(fs.readFileSync(ANDROID_KB, 'utf8'));
  if (!data.screens || !data.screens[id]) throw Object.assign(new Error(`No existe la pantalla ${id}`), { status: 404 });
  const name = String(nombre || '').trim().slice(0, 60);
  if (!name) throw Object.assign(new Error('Escribe un nombre'), { status: 400 });
  data.screens[id].nombre = name;
  fs.writeFileSync(ANDROID_KB, `${JSON.stringify(data, null, 2)}\n`);
  return { id, nombre: name };
}

const DOC_ORDER = ['GUIA_EQUIPO.md', 'ARQUITECTURA.md', 'AGENTES.md', 'ANDROID_TV.md', 'PROPUESTA_REGIONES_SO.md', 'ESTADO.md', 'DEMO.md'];

function docsList() {
  const rank = (name) => (DOC_ORDER.indexOf(name) === -1 ? 99 : DOC_ORDER.indexOf(name));
  return [
    ...listFiles('docs', (name) => name.endsWith('.md')).sort((a, b) => rank(a.name) - rank(b.name)),
    ...listFiles('features/tickets', (name) => name.endsWith('.md')).map((item) => ({ ...item, name: 'TICKETS_GHERKIN.md' }))
  ];
}

function reports() {
  const runs = readIndex().corridas.slice(0, 60).map((run) => ({ path: run.resumen, name: `${run.region} · ${run.feature}`, mtime: run.fecha, run: true }));
  return [
    ...runs,
    ...listFiles('artifacts', (name) => /^(fallos|exploracion|regresion|repeticiones)-.*\.md$/.test(name)),
    ...listFiles('agent/reportes', (name) => name.endsWith('.txt'))
  ].sort((a, b) => b.mtime.localeCompare(a.mtime));
}

function evidence(dir) {
  const full = insideRoot(dir);
  if (!full || !fs.existsSync(full) || !fs.statSync(full).isDirectory()) return null;
  const files = [];
  const walk = (folder, prefix) => {
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      if (fs.statSync(file).isDirectory()) walk(file, `${prefix}${name}/`);
      else files.push({ path: `${dir}/${prefix}${name}`, name: `${prefix}${name}`, size: fs.statSync(file).size });
    }
  };
  walk(full, '');
  let result = null;
  for (const name of ['detalle.json', 'result.json']) {
    const file = path.join(full, name);
    if (fs.existsSync(file)) {
      try {
        result = JSON.parse(fs.readFileSync(file, 'utf8'));
        break;
      } catch {}
    }
  }
  return { dir, files, result };
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.feature': 'text/plain; charset=utf-8', '.jsonl': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webm': 'video/webm', '.mp4': 'video/mp4',
  '.har': 'application/json', '.chls': 'application/octet-stream', '.pftrace': 'application/octet-stream', '.xml': 'text/plain; charset=utf-8'
};

function serveFile(res, file, download) {
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type };
  if (download) headers['Content-Disposition'] = `attachment; filename="${path.basename(file)}"`;
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return serveFile(res, path.join(__dirname, 'index.html'));
    }
    if (!authorized(req, url)) return send(res, 401, { error: 'Falta el token (UI_TOKEN)' });

    if (url.pathname === '/api/estado') return send(res, 200, await status());
    if (url.pathname === '/api/vpn' && req.method === 'GET') {
      const result = await vpn.list();
      const target = tv.getTarget();
      return send(res, 200, { ...result, sugerida: vpn.suggest(result.vpns, url.searchParams.get('region') || target.region, url.searchParams.get('ambiente'))?.nombre || null });
    }
    if (url.pathname === '/api/vpn' && req.method === 'POST') {
      if (job && job.running) throw Object.assign(new Error('Hay una prueba corriendo; detenla antes de cambiar de VPN'), { status: 409 });
      const body = await readBody(req);
      if (body.accion === 'desconectar') return send(res, 200, await vpn.disconnect(String(body.nombre || '')));
      return send(res, 200, await vpn.connect(String(body.nombre || '')));
    }
    if (url.pathname === '/api/cuenta' && req.method === 'GET') return send(res, 200, tv.cuenta.publicView());
    if (url.pathname === '/api/cuenta' && req.method === 'POST') return send(res, 200, tv.cuenta.save(await readBody(req)));
    if (url.pathname === '/api/tv' && req.method === 'GET') return send(res, 200, { target: tv.getTarget() });
    if (url.pathname === '/api/tv' && req.method === 'POST') {
      if (job && job.running) throw Object.assign(new Error('Hay una prueba corriendo; detenla antes de cambiar de TV'), { status: 409 });
      const target = tv.setTarget(await readBody(req));
      return send(res, 200, { target, tv: await tv.status(false) });
    }
    if (url.pathname === '/api/escanear') return send(res, 200, await tv.scan());
    if (url.pathname === '/api/indice') return send(res, 200, searchIndex(url.searchParams));
    if (url.pathname === '/api/conocimiento' && req.method === 'GET') return send(res, 200, knowledge());
    if (url.pathname === '/api/conocimiento/pantalla' && req.method === 'POST') return send(res, 200, renameAndroidScreen(await readBody(req)));
    if (url.pathname === '/api/docs') return send(res, 200, docsList());
    if (url.pathname === '/api/regiones') return send(res, 200, tv.REGIONS);
    if (url.pathname === '/api/validar' && req.method === 'POST') {
      const body = await readBody(req);
      return send(res, 200, tv.validateGherkin(body.gherkin, tv.getTarget().plataforma));
    }
    if (url.pathname === '/api/features') return send(res, 200, features());
    if (url.pathname === '/api/reportes') return send(res, 200, reports());
    if (url.pathname === '/api/evidencia') {
      const found = evidence(url.searchParams.get('dir') || '');
      return found ? send(res, 200, found) : send(res, 404, { error: 'No existe esa evidencia' });
    }
    if (url.pathname === '/api/ejecutar' && req.method === 'POST') return send(res, 200, startJob(await readBody(req)));
    if (url.pathname === '/api/detener' && req.method === 'POST') {
      if (!job || !job.running) return send(res, 200, { stopped: false });
      job.child.kill('SIGINT');
      setTimeout(() => job && job.running && job.child.kill('SIGKILL'), 8000);
      broadcast('— detenido desde el panel');
      return send(res, 200, { stopped: true });
    }
    if (url.pathname === '/api/log') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ reset: true, job: publicJob(), lines: job ? job.log : [] })}\n\n`);
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return null;
    }
    if (url.pathname.startsWith('/files/')) {
      const file = insideRoot(decodeURIComponent(url.pathname.slice('/files/'.length)));
      if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, { error: 'No existe' });
      return serveFile(res, file, url.searchParams.has('descargar'));
    }
    return send(res, 404, { error: 'No existe' });
  } catch (error) {
    return send(res, error.status || 500, { error: error.message });
  }
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Panel en http://localhost:${PORT}${TOKEN ? ' (con UI_TOKEN)' : ''}`);
    const target = tv.getTarget();
    console.log(`TV ${target.label} ${target.destino || '(único dispositivo adb)'} · Ollama ${ollama.HOST} (${ollama.MODEL})`);
  });
}

module.exports = { server, insideRoot, reports, features };
