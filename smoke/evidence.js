const fs = require('fs');
const path = require('path');
const config = require('./config');
const { tagInfo } = require('./gherkin');

const ROOT = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(config.root, 'evidencias');
const INDEX = path.join(ROOT, 'indice.json');
const MAX_INDEX = 5000;

const REGION_NAMES = {
  argentina: 'AR', brasil: 'BR', brazil: 'BR', chile: 'CL', colombia: 'CO', costarica: 'CR', dominicana: 'DO',
  ecuador: 'EC', guatemala: 'GT', honduras: 'HN', mexico: 'MX', nicaragua: 'NI', panama: 'PA', peru: 'PE',
  puertorico: 'PR', paraguay: 'PY', elsalvador: 'SV', salvador: 'SV', uruguay: 'UY'
};
const PLATFORM_LABEL = { vidaa: 'Hisense VIDAA', androidtv: 'Android TV', webos: 'LG webOS', tizen: 'Samsung Tizen' };
const STATUS = { passed: 'OK', failed: 'FALLO', blocked: 'NO-CONCLUYENTE', pending: 'PENDIENTE', skipped: 'OMITIDO' };

function slug(value, max = 40) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, max)
    .replace(/-+$/, '') || 'sin-nombre';
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function localStamp(date = new Date()) {
  return {
    day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
    human: date.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
  };
}

// "pais" es el país que el servidor deduce de la IP de salida (lo que cambia la VPN); "region" puede
// venir de la cuenta, así que solo se usa si no aparece el país de la IP.
function regionFromText(text) {
  const byIp = String(text || '').match(/\bpais["']?\s*[=:]\s*["']?([a-z]{4,})/i);
  if (byIp && REGION_NAMES[byIp[1].toLowerCase()]) {
    return { code: REGION_NAMES[byIp[1].toLowerCase()], name: byIp[1].toLowerCase(), hits: 1, by: 'ip' };
  }
  const counts = {};
  for (const match of String(text || '').matchAll(/region["']?\s*[=:]\s*["']?([a-z]{4,})/gi)) {
    const name = match[1].toLowerCase();
    if (REGION_NAMES[name]) counts[name] = (counts[name] || 0) + 1;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best ? { code: REGION_NAMES[best[0]], name: best[0], hits: best[1] } : null;
}

// Servidores que llevan la región en el nombre: TV en vivo (mxlivechannelsvosdash…) y licencias
// (widevine-claromex-vod…). Con la VPN correcta deberían ser los del país de la prueba.
const LICENSE_REGION = {
  mex: 'MX', per: 'PE', arg: 'AR', col: 'CO', chl: 'CL', chi: 'CL', ecu: 'EC', gua: 'GT', gtm: 'GT', hon: 'HN', hnd: 'HN',
  nic: 'NI', sal: 'SV', slv: 'SV', cri: 'CR', pan: 'PA', par: 'PY', pry: 'PY', uru: 'UY', ury: 'UY', dom: 'DO', bra: 'BR', pri: 'PR'
};
const REGION_CODES = new Set(Object.values(REGION_NAMES));

function cdnFromText(text) {
  const hosts = {};
  for (const match of String(text || '').matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) {
    const host = match[1].toLowerCase();
    hosts[host] = (hosts[host] || 0) + 1;
  }
  const regional = [];
  for (const [host, hits] of Object.entries(hosts)) {
    const first = host.split('.')[0];
    const live = first.match(/^([a-z]{2})(live|vod|epg|catchup|npvr)/);
    const license = first.match(/^widevine-claro([a-z]{3})/);
    if (live && REGION_CODES.has(live[1].toUpperCase())) regional.push({ host, code: live[1].toUpperCase(), tipo: live[2], hits });
    else if (license && LICENSE_REGION[license[1]]) regional.push({ host, code: LICENSE_REGION[license[1]], tipo: 'licencia', hits });
  }
  return { hosts, regional, codes: [...new Set(regional.map((item) => item.code))] };
}

function detectCdn(dir) {
  const text = ['logcat.txt', 'network.har']
    .map((name) => path.join(dir, name))
    .filter((file) => fs.existsSync(file))
    .map((file) => fs.readFileSync(file, 'utf8'))
    .join('\n');
  const found = cdnFromText(text);
  const principales = Object.entries(found.hosts)
    .filter(([host]) => /clarovideo|claro|akamai|uninet/.test(host))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([host, hits]) => ({ host, hits }));
  if (!found.regional.length && !principales.length) return null;
  return { regional: found.regional, codes: found.codes, principales };
}

function detectRegion(dir) {
  for (const name of ['logcat.txt', 'network.har']) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    const found = regionFromText(fs.readFileSync(file, 'utf8'));
    if (found) return { ...found, source: name };
  }
  return null;
}

function moveDir(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

function rel(file) {
  return file ? path.relative(config.root, file).split(path.sep).join('/') : null;
}

class RunEvidence {
  constructor({ name, file, platform, region, vpn }) {
    this.startedAt = new Date();
    this.name = name;
    this.file = file;
    this.platform = platform;
    this.region = region || null;
    this.vpn = vpn || null;
    this.staging = path.join(ROOT, '_en-curso', `${localStamp(this.startedAt).day}-${localStamp(this.startedAt).time}-${slug(name, 30)}`);
    this.scenarios = [];
    fs.mkdirSync(this.staging, { recursive: true });
  }

  scenarioDir(index, scenario, tickets = []) {
    const prefix = tickets.length ? `${tickets.join('-')}_` : '';
    return path.join(this.staging, `${pad(index)}_${prefix}${slug(scenario.name, 40)}`);
  }

  addScenario({ index, feature, scenario, tickets, finished, failedStep, metrics }) {
    let dir = finished.dir;
    const detected = dir && fs.existsSync(dir) ? detectRegion(dir) : null;
    const cdn = dir && fs.existsSync(dir) ? detectCdn(dir) : null;
    if (dir && fs.existsSync(dir)) {
      const status = STATUS[finished.status] || finished.status.toUpperCase();
      const named = path.join(path.dirname(dir), path.basename(dir).replace(/^(\d+)_/, `$1_${status}_`));
      fs.renameSync(dir, named);
      dir = named;
    }
    this.scenarios.push({
      index,
      feature,
      name: scenario.name,
      tags: scenario.tags || [],
      tickets,
      status: finished.status,
      error: finished.error ? finished.error.message || String(finished.error) : null,
      failedStep,
      pending: finished.pending || null,
      dirName: dir ? path.basename(dir) : null,
      detected,
      cdn,
      metrics
    });
    return dir;
  }

  finalize({ version, device }) {
    const detectedCodes = this.scenarios.map((item) => item.detected?.code).filter(Boolean);
    const detected = detectedCodes.length
      ? Object.entries(detectedCodes.reduce((acc, code) => ({ ...acc, [code]: (acc[code] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0][0]
      : null;
    const region = this.region || detected || 'SIN-REGION';
    const stamp = localStamp(this.startedAt);
    const platformDir = `${this.platform}${version ? `-${version}` : ''}`;
    const finalDir = path.join(ROOT, region, platformDir, stamp.day, `${stamp.time.slice(0, 4)}_${slug(this.name, 40)}`);
    let target = finalDir;
    for (let n = 2; fs.existsSync(target); n += 1) target = `${finalDir}-${n}`;
    moveDir(this.staging, target);
    this.dir = target;
    const pending = path.dirname(this.staging);
    if (fs.existsSync(pending) && !fs.readdirSync(pending).length) fs.rmdirSync(pending);

    const count = (status) => this.scenarios.filter((item) => item.status === status).length;
    const origin = tagInfo(this.scenarios[0]?.tags || []);
    const regionCoincide = !this.region || !detected || this.region === detected;
    const record = {
      id: path.basename(target) + '@' + this.startedAt.toISOString(),
      fecha: this.startedAt.toISOString(),
      dia: stamp.day,
      region,
      regionElegida: this.region,
      regionDetectada: detected,
      regionCoincide,
      plataforma: this.platform,
      version: version || null,
      dispositivo: device || null,
      vpn: this.vpn,
      origen: origin.origin,
      ambiente: origin.environment,
      versionReportada: origin.version,
      feature: this.name,
      archivo: this.file ? rel(this.file) : null,
      ruta: rel(target),
      resumen: rel(path.join(target, 'resumen.md')),
      total: this.scenarios.length,
      ok: count('passed'),
      fallos: count('failed'),
      noConcluyentes: count('blocked'),
      pendientes: count('pending'),
      omitidos: count('skipped'),
      tickets: [...new Set(this.scenarios.flatMap((item) => item.tickets))],
      escenarios: this.scenarios.map((item) => {
        const scenario = {
          n: item.index,
          nombre: item.name,
          feature: item.feature,
          estado: STATUS[item.status] || item.status,
          tickets: item.tickets,
          etiquetas: item.tags,
          error: item.error,
          pasoFallido: item.failedStep,
          pasosPendientes: item.pending,
          ruta: item.dirName ? rel(path.join(target, item.dirName)) : null,
          regionDetectada: item.detected?.code || null,
          cdn: item.cdn,
          metricas: item.metrics || null
        };
        return { ...scenario, veredicto: ticketVerdict(scenario, regionCoincide) };
      })
    };
    fs.writeFileSync(path.join(target, 'corrida.json'), `${JSON.stringify(record, null, 2)}\n`);
    fs.writeFileSync(path.join(target, 'resumen.md'), summaryMarkdown(record));
    updateIndex(record);
    return record;
  }
}

// Texto que va al ticket. FALLO solo existe cuando falló una verificación (o la app se cerró).
function ticketVerdict(item, regionCoincide = true) {
  if (item.estado === 'PENDIENTE') return 'pendiente de automatizar: validar a mano';
  if (item.estado === 'NO-CONCLUYENTE') return 'no concluyente: el robot no llegó a la verificación';
  if (!item.tickets.length) return '';
  if (item.estado === 'OMITIDO') return 'omitido';
  if (!regionCoincide) return 'no concluyente: región distinta';
  const operacion = tagInfo(item.etiquetas || []).origin === 'operacion';
  if (item.estado === 'FALLO') return 'se replicó en QC';
  if (item.estado === 'OK') return operacion ? 'no se replicó en QC; Operación sí lo reportó' : 'no se replicó en QC';
  return 'sin resultado';
}

function metricsLine(metrics) {
  if (!metrics) return '';
  const parts = [];
  if (metrics.menuTimes) parts.push(`carga de nodos: ${Object.entries(metrics.menuTimes).map(([k, v]) => `${k} ${v == null ? '>20 s' : `${(v / 1000).toFixed(1)} s`}`).join(', ')}`);
  if (metrics.jank?.frames != null) parts.push(`frames lentos ${metrics.jank.jankyPercent}% (p90 ${metrics.jank.p90} ms)`);
  if (metrics.crashes) parts.push(`crashes ${metrics.crashes.fatal.length}, ANR ${metrics.crashes.anr.length}`);
  return parts.join(' · ');
}

function summaryMarkdown(record) {
  const date = new Date(record.fecha).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });
  const regionLine = record.regionDetectada
    ? `${record.region} (la app respondió como ${record.regionDetectada}${record.regionCoincide ? ' ✓' : ' ✗ revisa la VPN'})`
    : `${record.region} (no se pudo confirmar desde el tráfico de la app)`;
  const verdict = (item) => item.veredicto ?? ticketVerdict(item, record.regionCoincide);
  const reported = [record.origen && `reportado por ${record.origen === 'operacion' ? 'Operación' : record.origen}`, record.ambiente && `ambiente ${record.ambiente}`, record.versionReportada && `versión ${record.versionReportada}`].filter(Boolean).join(' · ');
  const counts = [
    `${record.ok} OK`,
    `${record.fallos} con falla`,
    record.noConcluyentes ? `${record.noConcluyentes} no concluyentes` : '',
    record.pendientes ? `${record.pendientes} pendientes de automatizar` : '',
    `${record.omitidos} omitidos`
  ].filter(Boolean).join(', ');
  const lines = [
    `# ${record.feature}`,
    '',
    `- Fecha: ${date}`,
    `- Región: ${regionLine}`,
    `- Plataforma: ${PLATFORM_LABEL[record.plataforma] || record.plataforma}${record.version ? ` · app ${record.version}` : ''}${record.dispositivo ? ` · ${record.dispositivo}` : ''}`,
    record.vpn ? `- VPN: ${record.vpn.nombre} · sale por ${record.vpn.salida}; por eso la IP pública y los servidores Akamai de imágenes y API pueden verse en EE. UU. aunque el servicio asigne ${record.region || 'la región'}` : '',
    reported ? `- Origen: ${reported}` : '',
    record.archivo ? `- Gherkin: ${record.archivo}` : '',
    `- Resultado: ${counts} (de ${record.total})`,
    '',
    '| # | Resultado | Ticket | Escenario | Carpeta |',
    '|---|---|---|---|---|',
    ...record.escenarios.map((item) => `| ${pad(item.n)} | ${item.estado}${verdict(item) ? ` (${verdict(item)})` : ''} | ${item.tickets.join(', ') || '—'} | ${item.nombre} | ${item.ruta ? path.basename(item.ruta) : '—'} |`),
    ''
  ];
  if (!record.regionCoincide) {
    lines.push(`> Aviso: la corrida se marcó como ${record.regionElegida} pero la app respondió como ${record.regionDetectada}. La evidencia puede no corresponder a la región del ticket.`, '');
  }
  for (const item of record.escenarios) {
    lines.push(`## ${pad(item.n)} · ${item.tickets.length ? `${item.tickets.join(', ')} · ` : ''}${item.nombre}`, '');
    lines.push(`Resultado: [${item.estado}]${verdict(item) ? ` ${verdict(item)}` : ''}`);
    if (item.pasoFallido) lines.push(`Paso que falló: ${item.pasoFallido}`);
    if (item.error) lines.push(`Detalle: ${item.error}`);
    if (item.pasosPendientes?.length) {
      lines.push('Pasos que el robot todavía no sabe hacer:');
      for (const step of item.pasosPendientes) lines.push(`- línea ${step.line}: ${step.text} (${step.why})`);
    }
    const metrics = metricsLine(item.metricas);
    if (metrics) lines.push(`Métricas: ${metrics}`);
    if (item.cdn?.regional?.length) {
      const ok = (code) => (record.region && REGION_CODES.has(record.region) ? (code === record.region ? ' ✓' : ' ✗') : '');
      lines.push(`Servidores por región: ${item.cdn.regional.map((cdn) => `${cdn.host} (${cdn.tipo}, ${cdn.code}${ok(cdn.code)})`).join(', ')}`);
    }
    if (item.cdn?.principales?.length) {
      lines.push(`Servidores más usados: ${item.cdn.principales.map((cdn) => `${cdn.host} (${cdn.hits})`).join(', ')}`);
    }
    if (item.ruta) lines.push(`Evidencia: ${item.ruta}`);
    lines.push('');
  }
  lines.push('Contenido de cada carpeta: pasos/ (captura de cada paso), screenshot (pantalla final), video, trace.pftrace o trace.json (traza de rendimiento), network.har y network.chls (traza de red para Charles), logcat.txt (registro de la app), result.json (detalle).', '');
  return lines.filter((line, index, all) => line !== '' || all[index - 1] !== '').join('\n');
}

function readIndex() {
  try {
    return JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  } catch {
    return { corridas: [] };
  }
}

function updateIndex(record) {
  const index = readIndex();
  index.corridas = [record, ...index.corridas.filter((item) => item.id !== record.id)].slice(0, MAX_INDEX);
  index.actualizado = new Date().toISOString();
  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(INDEX, `${JSON.stringify(index, null, 2)}\n`);
  fs.writeFileSync(path.join(ROOT, 'INDICE.md'), indexMarkdown(index));
}

function indexMarkdown(index) {
  const lines = ['# Índice de evidencias', '', `Actualizado: ${new Date(index.actualizado).toLocaleString('es-MX')}`, ''];
  const byRegion = {};
  for (const run of index.corridas.slice(0, 500)) (byRegion[run.region] = byRegion[run.region] || []).push(run);
  for (const region of Object.keys(byRegion).sort()) {
    lines.push(`## ${region}`, '', '| Fecha | Plataforma | Tickets | Resultado | Feature | Resumen |', '|---|---|---|---|---|---|');
    for (const run of byRegion[region]) {
      const when = new Date(run.fecha).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
      lines.push(`| ${when} | ${PLATFORM_LABEL[run.plataforma] || run.plataforma}${run.version ? ` ${run.version}` : ''} | ${run.tickets.join(', ') || '—'} | ${run.ok}/${run.total} OK${run.regionCoincide ? '' : ' ⚠ región'} | ${run.feature} | ${run.resumen} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = { RunEvidence, readIndex, regionFromText, detectRegion, cdnFromText, detectCdn, slug, summaryMarkdown, indexMarkdown, ticketVerdict, EVIDENCE_ROOT: ROOT, REGION_NAMES };
