#!/usr/bin/env node
// Contexto por región para la base de conocimiento.
//  - Parte curada (a mano): knowledge/regiones.json → "generales" y "regiones".
//  - Parte observada (automática): se lee evidencias/**/corrida.json y los result.json de cada escenario y se
//    guarda en knowledge/regiones-observado.json por id de corrida, así no se pierde aunque se borren evidencias/.
// El analista usa solo los comportamientos marcados "analisis" y cuyo "cuando" coincida con el escenario.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CURATED = path.join(__dirname, 'regiones.json');
const OBSERVED = path.join(__dirname, 'regiones-observado.json');
const EVIDENCE = path.join(ROOT, 'evidencias');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function curated() {
  return readJson(CURATED, { generales: [], regiones: {} });
}

function observed() {
  return readJson(OBSERVED, { corridas: {} });
}

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
}

function runDirs(root = EVIDENCE) {
  const found = [];
  const walk = (dir, depth) => {
    if (!fs.existsSync(dir) || depth > 5) return;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (name === 'corrida.json') found.push(dir);
      else if (!name.startsWith('_') && fs.statSync(full).isDirectory()) walk(full, depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

function summarizeRun(dir) {
  const run = readJson(path.join(dir, 'corrida.json'), null);
  if (!run || !run.region) return null;
  const menus = {};
  const jank = [];
  let fatal = 0;
  let anr = 0;
  for (const item of run.escenarios || []) {
    if (!item.ruta) continue;
    const result = readJson(path.join(ROOT, item.ruta, 'result.json'), null);
    const android = result?.android;
    if (!android) continue;
    for (const [menu, ms] of Object.entries(android.menuTimes || {})) {
      if (ms != null) (menus[menu] = menus[menu] || []).push(Math.round(ms) / 1000);
    }
    if (android.jank?.jankyPercent != null) jank.push(android.jank.jankyPercent);
    fatal += android.crashes?.fatal?.length || 0;
    anr += android.crashes?.anr?.length || 0;
  }
  const hosts = new Map();
  for (const item of run.escenarios || []) {
    for (const cdn of item.cdn?.regional || []) hosts.set(cdn.host, { tipo: cdn.tipo, code: cdn.code });
  }
  return {
    fecha: run.fecha,
    plataforma: run.plataforma,
    version: run.version,
    regionElegida: run.regionElegida || null,
    regionDetectada: run.regionDetectada || null,
    coincide: run.regionCoincide !== false,
    vpn: run.vpn?.nombre || null,
    escenarios: run.total,
    ok: run.ok,
    fallos: run.fallos,
    noConcluyentes: run.noConcluyentes || 0,
    pendientes: run.pendientes || 0,
    menus: Object.fromEntries(Object.entries(menus).map(([menu, list]) => [menu, median(list)])),
    jankPercent: median(jank),
    crashes: fatal,
    anr,
    servidores: [...hosts].map(([host, info]) => ({ host, ...info }))
  };
}

// Suma las corridas nuevas de evidencias/ al archivo observado (nunca borra las que ya estaban).
function learn({ evidenceDir = EVIDENCE, file = OBSERVED } = {}) {
  const data = readJson(file, { corridas: {} });
  let added = 0;
  for (const dir of runDirs(evidenceDir)) {
    const run = readJson(path.join(dir, 'corrida.json'), null);
    if (!run?.id || data.corridas[run.id]) continue;
    const summary = summarizeRun(dir);
    if (!summary) continue;
    data.corridas[run.id] = { ...summary, region: run.region };
    added += 1;
  }
  if (added || !fs.existsSync(file)) {
    data.actualizado = new Date().toISOString();
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
  return { added, total: Object.keys(data.corridas).length };
}

// Resumen por región y plataforma a partir de las corridas guardadas.
function aggregate(data = observed()) {
  const out = {};
  for (const run of Object.values(data.corridas || {})) {
    const region = out[run.region] || (out[run.region] = {});
    const item = region[run.plataforma] || (region[run.plataforma] = { corridas: 0, conVpn: new Set(), regionCoincide: 0, menus: {}, jank: [], crashes: 0, anr: 0, descartadas: 0, servidores: new Map(), versiones: new Set(), ultima: null });
    item.corridas += 1;
    if (run.vpn) item.conVpn.add(run.vpn);
    if (!(run.coincide && run.regionDetectada)) {
      // La app no respondió como esta región: sus tiempos y servidores son de otro país y no se mezclan.
      item.descartadas += 1;
      continue;
    }
    item.regionCoincide += 1;
    for (const [menu, seconds] of Object.entries(run.menus || {})) (item.menus[menu] = item.menus[menu] || []).push(seconds);
    if (run.jankPercent != null) item.jank.push(run.jankPercent);
    item.crashes += run.crashes || 0;
    item.anr += run.anr || 0;
    for (const server of run.servidores || []) item.servidores.set(server.host, `${server.tipo}, ${server.code}`);
    if (run.version) item.versiones.add(run.version);
    if (!item.ultima || run.fecha > item.ultima) item.ultima = run.fecha;
  }
  return out;
}

function observedText(region, platform, item) {
  const menus = Object.entries(item.menus).map(([menu, list]) => `${menu} ${median(list)} s`).join(', ');
  return [
    `Observado por el robot en ${platform}${item.versiones.size ? ` (app ${[...item.versiones].join(', ')})` : ''}: ${item.corridas} corrida${item.corridas === 1 ? '' : 's'} marcada${item.corridas === 1 ? '' : 's'} como ${region}; en ${item.regionCoincide} la app respondió como ${region} y solo esas cuentan para tiempos y servidores${item.descartadas ? ` (${item.descartadas} descartada${item.descartadas === 1 ? '' : 's'} por región distinta o sin confirmar)` : ''}.`,
    item.conVpn.size ? `VPN usadas: ${[...item.conVpn].join(', ')}.` : 'Sin VPN registrada en esas corridas.',
    menus ? `Tiempo mediano hasta ver contenido (emulador): ${menus}.` : '',
    item.jank.length ? `Frames lentos medianos: ${median(item.jank)}%.` : '',
    `Cierres inesperados ${item.crashes}, bloqueos ANR ${item.anr}.`,
    item.servidores.size ? `Servidores regionales vistos: ${[...item.servidores].map(([host, info]) => `${host} (${info})`).join(', ')}.` : ''
  ].filter(Boolean).join(' ');
}

// Documentos para kb.jsonl: uno por región y uno general.
function docs() {
  const base = curated();
  const watched = aggregate();
  const out = [];
  if (base.generales?.length) {
    out.push({
      id: 'region-generales',
      tipo: 'region',
      titulo: 'Contexto general de las regiones y las VPN de prueba',
      texto: base.generales.map((item) => `- ${item.texto}`).join('\n')
    });
  }
  for (const [code, region] of Object.entries(base.regiones || {})) {
    const lines = [`Región ${code} (${region.nombre}); el servidor la reporta como pais=${region.servidor}.`];
    if (region.vpn) lines.push(`VPN: ${region.vpn.sugeridas.join(', ')}. ${region.vpn.nota || ''}`.trim());
    if (region.cuentas?.length) lines.push(`Cuentas de prueba (sin contraseña): ${region.cuentas.join(', ')}.`);
    for (const [platform, info] of Object.entries(region.plataformas || {})) {
      if (info.menus?.length) lines.push(`Menús en ${platform}: ${info.menus.join(', ')}.`);
      for (const item of info.comportamientos || []) lines.push(`- ${item.texto}`);
      const item = watched[code]?.[platform];
      if (item) lines.push(observedText(code, platform, item));
    }
    const servers = region.servidores || {};
    if (Object.keys(servers).length) {
      lines.push(`Servidores: ${Object.entries(servers).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${Array.isArray(value) ? value.join(', ') : value}`).join('; ')}.`);
    }
    if (region.tickets?.length) lines.push(`Tickets: ${region.tickets.join(' | ')}`);
    if (region.pendientes?.length) lines.push(`Pendiente: ${region.pendientes.join(' | ')}`);
    out.push({ id: `region-${code.toLowerCase()}`, tipo: 'region', titulo: `Región ${code} · ${region.nombre}`, texto: lines.join('\n') });
  }
  return out;
}

// Hechos citables por el analista: solo los marcados "analisis" y cuyo "cuando" coincide con el texto del escenario.
function factsFor({ region, plataforma, texto }, base = curated()) {
  const haystack = String(texto || '');
  const matches = (item) => item.analisis && (!item.cuando || new RegExp(item.cuando, 'i').test(haystack));
  const specific = Object.entries(base.regiones?.[region]?.plataformas || {})
    .filter(([platform]) => !plataforma || platform === plataforma)
    .flatMap(([, info]) => info.comportamientos || [])
    .filter(matches);
  const general = (base.generales || []).filter(matches);
  return [...specific, ...general].map((item) => ({ id: item.id, texto: item.texto }));
}

module.exports = { curated, observed, learn, aggregate, docs, factsFor, summarizeRun, median };

if (require.main === module) {
  const result = learn();
  console.log(`knowledge/regiones-observado.json: ${result.total} corridas (${result.added} nuevas)`);
  for (const doc of docs()) console.log(`\n${doc.titulo}\n${doc.texto}`);
}
