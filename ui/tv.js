// Selección de TV del panel: plataforma + dirección, estado, búsqueda en la red local y validación de Gherkin.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const config = require('../smoke/config');
const { AndroidTvDriver } = require('../smoke/drivers/androidtv');
const { parseGherkin, tagInfo, REGIONS, PLATFORM_LABEL } = require('../smoke/gherkin');
const { defined, missingOn, platformOfStep, hasConnectStep } = require('../smoke/steps');
const cuenta = require('./cuenta');

const STATE_FILE = path.join(config.root, '.panel-tv.json');
const PLATFORMS = {
  vidaa: { label: 'Hisense VIDAA', port: 9226 },
  androidtv: { label: 'Android TV', port: 5555 },
  webos: { label: 'LG webOS', port: 9998 },
  tizen: { label: 'Samsung Tizen', port: 9998 }
};

function platformOf(value) {
  const name = String(value || '').toLowerCase().replace(/[^a-z]/g, '');
  if (name === 'hisense' || name === 'vidaa') return 'vidaa';
  if (name === 'android' || name === 'androidtv') return 'androidtv';
  if (name === 'lg' || name === 'webos') return 'webos';
  if (name === 'samsung' || name === 'tizen') return 'tizen';
  return null;
}

function defaults() {
  const plataforma = platformOf(process.env.PLATFORM) || 'vidaa';
  let destino = '';
  if (plataforma === 'androidtv') destino = process.env.ANDROID_SERIAL || '';
  else if (plataforma === 'webos') destino = process.env.TV_CDP || 'http://192.168.2.7:9998';
  else if (plataforma === 'tizen') destino = process.env.TV_CDP || 'http://127.0.0.1:9998';
  else destino = config.resolveCdp();
  return {
    plataforma,
    destino,
    region: regionOf(process.env.REGION),
    apk: process.env.ANDROID_APK || '',
    vpn: process.env.TV_VPN || ''
  };
}

function regionOf(value) {
  const code = String(value || '').trim().toUpperCase();
  return REGIONS.includes(code) ? code : null;
}

let current = (() => {
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (platformOf(saved.plataforma)) {
      return {
        plataforma: platformOf(saved.plataforma),
        destino: String(saved.destino || ''),
        region: regionOf(saved.region),
        apk: String(saved.apk || ''),
        vpn: String(saved.vpn || '')
      };
    }
  } catch {}
  return defaults();
})();

function normalizeTarget(plataforma, destino) {
  const raw = String(destino || '').trim();
  if (plataforma === 'vidaa' || plataforma === 'webos' || plataforma === 'tizen') {
    const port = PLATFORMS[plataforma].port;
    if (!raw) {
      if (plataforma === 'webos') return process.env.TV_CDP || `http://192.168.2.7:${port}`;
      if (plataforma === 'tizen') return process.env.TV_CDP || `http://127.0.0.1:${port}`;
      return config.resolveCdp();
    }
    const withScheme = /^https?:\/\//.test(raw) ? raw : `http://${raw}`;
    const url = new URL(withScheme);
    if (!url.port) url.port = String(port);
    return `${url.protocol}//${url.host}`;
  }
  if (!raw) return '';
  if (/^emulator-\d+$/.test(raw) || /^[\w.-]+:\d+$/.test(raw)) return raw;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(raw)) return `${raw}:${PLATFORMS.androidtv.port}`;
  return raw;
}

function getTarget() {
  return { ...current, label: PLATFORMS[current.plataforma].label };
}

function setTarget({ plataforma, destino, region, apk, vpn }) {
  const platform = platformOf(plataforma);
  if (!platform) throw Object.assign(new Error('Tipo de TV desconocido: usa vidaa, androidtv, webos o tizen'), { status: 400 });
  if (region && !regionOf(region)) throw Object.assign(new Error(`Región desconocida: ${region}`), { status: 400 });
  current = {
    plataforma: platform,
    destino: normalizeTarget(platform, destino),
    region: regionOf(region),
    apk: String(apk ?? current.apk ?? '').trim(),
    vpn: String(vpn ?? current.vpn ?? '').trim()
  };
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(current, null, 2)}\n`);
  return getTarget();
}

function jobEnv() {
  const region = current.region ? { REGION: current.region } : {};
  const account = cuenta.envForJob();
  const vpn = current.vpn ? { TV_VPN: current.vpn } : {};
  if (current.plataforma === 'androidtv') {
    return {
      PLATFORM: 'androidtv',
      ...region,
      ...vpn,
      ...(current.apk ? { ANDROID_APK: current.apk } : {}),
      ...(current.destino ? { ANDROID_SERIAL: current.destino } : {}),
      ...account
    };
  }
  return {
    PLATFORM: current.plataforma,
    ...region,
    ...vpn,
    TV_CDP: current.destino || normalizeTarget(current.plataforma, ''),
    ...account
  };
}

async function cdpStatus(plataforma, endpoint) {
  const tv = { plataforma, endpoint, ok: false, app: null, browser: null };
  try {
    const version = await (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(4000) })).json();
    tv.browser = version.Browser;
    const targets = await (await fetch(`${endpoint}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
    const page = targets.find((target) => target.type === 'page' && /clarovideo|claro.?video/i.test(target.url || ''));
    tv.ok = true;
    tv.app = page ? new URL(page.url).hash || page.url : null;
    if (!page && plataforma === 'webos') {
      tv.warning = 'DevTools responde; abre la app Claro Video (.ipk de desarrollo) en la TV';
    }
    if (!page && plataforma === 'tizen') {
      tv.warning = 'DevTools responde; lanza la app .wgt en modo debug (sdb) y usa el puerto reenviado';
    }
  } catch (error) {
    const hint = plataforma === 'webos'
      ? ' Si usas ares-inspect, prueba http://127.0.0.1:PUERTO en vez de la IP:9998 de la TV.'
      : plataforma === 'tizen'
        ? ' En Tizen el inspector suele quedar en localhost tras sdb forward / "Debug as".'
        : '';
    tv.error = `${error.message}${hint}`;
  }
  return tv;
}

let androidCache = null;

async function androidStatus(serial, busy) {
  if (busy && androidCache && androidCache.serial === serial) return { ...androidCache.tv, cached: true };
  const tv = { plataforma: 'androidtv', endpoint: serial || '(único dispositivo de adb)', ok: false, app: null, browser: null };
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const driver = new AndroidTvDriver({ serial });
      await driver.connect();
      const { device } = driver.describe();
      tv.ok = true;
      tv.browser = `${device.manufacturer} ${device.model} · Android ${device.android}${device.emulator ? ' (emulador)' : ''}`;
      tv.device = device;
      const info = await driver.appInfo().catch(() => null);
      if (info) {
        tv.version = info.versionName;
        tv.app = (await driver.isRunning().catch(() => false)) ? `Claro ${info.versionName} abierta` : `Claro ${info.versionName} (cerrada)`;
      } else {
        tv.app = null;
        tv.error = 'La app de Claro Video no está instalada';
      }
      const skew = await driver.clockSkewSeconds().catch(() => 0);
      if (Math.abs(skew) > 300) tv.warning = `Reloj desfasado ${(Math.abs(skew) / 86400).toFixed(1)} días: la app fallará por HTTPS`;
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
    }
  }
  if (lastError) tv.error = lastError.message;
  androidCache = { serial, tv };
  return tv;
}

function status(busy) {
  if (current.plataforma === 'androidtv') return androidStatus(current.destino, busy);
  const endpoint = current.destino || normalizeTarget(current.plataforma, '');
  return cdpStatus(current.plataforma, endpoint);
}

function localSubnets() {
  const subnets = new Map();
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family !== 'IPv4' || address.internal) continue;
      if (!/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address.address)) continue;
      const base = address.address.split('.').slice(0, 3).join('.');
      if (!subnets.has(base)) subnets.set(base, { base, interfaz: name, propia: address.address });
    }
  }
  return [...subnets.values()];
}

function probe(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function scan({ timeoutMs = 400, concurrency = 96 } = {}) {
  const subnets = localSubnets();
  const jobs = [];
  for (const subnet of subnets) {
    for (let i = 1; i < 255; i += 1) {
      const host = `${subnet.base}.${i}`;
      if (host === subnet.propia) continue;
      for (const [plataforma, { port }] of Object.entries(PLATFORMS)) jobs.push({ host, port, plataforma, subnet });
    }
  }
  const found = [];
  let index = 0;
  const worker = async () => {
    while (index < jobs.length) {
      const job = jobs[index];
      index += 1;
      if (await probe(job.host, job.port, timeoutMs)) found.push(job);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));

  const results = [];
  for (const item of found) {
    const result = { ip: item.host, puerto: item.port, plataforma: item.plataforma, interfaz: item.subnet.interfaz };
    if (item.plataforma === 'vidaa' || item.plataforma === 'webos' || item.plataforma === 'tizen') {
      try {
        const version = await (await fetch(`http://${item.host}:${item.port}/json/version`, { signal: AbortSignal.timeout(2000) })).json();
        result.detalle = version.Browser || 'DevTools';
      } catch {
        result.detalle = item.plataforma === 'webos'
          ? 'puerto 9998 abierto (¿inspector webOS?)'
          : item.plataforma === 'tizen'
            ? 'puerto 9998 abierto (¿inspector Tizen / sdb forward?)'
            : 'puerto 9226 abierto (sin DevTools)';
      }
      result.destino = `http://${item.host}:${item.port}`;
    } else {
      result.detalle = 'ADB por red (activa Depuración por red en la TV)';
      result.destino = `${item.host}:${item.port}`;
    }
    results.push(result);
  }
  return {
    redes: subnets.map(({ base, interfaz, propia }) => ({ red: `${base}.0/24`, interfaz, propia })),
    tvs: results.sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))
  };
}

function validateGherkin(text, plataforma = current.plataforma) {
  const result = {
    ok: false,
    feature: null,
    escenarios: 0,
    ejecutables: 0,
    pasos: 0,
    sinDefinicion: [],
    pendientes: [],
    otraPlataforma: [],
    avisos: [],
    error: null
  };
  let feature;
  try {
    feature = parseGherkin(String(text || ''));
  } catch (error) {
    result.error = error.message;
    return result;
  }
  result.feature = feature.name;
  result.escenarios = feature.scenarios.length;
  if (!feature.scenarios.length) {
    result.error = 'No hay ningún "Escenario:" en el texto';
    return result;
  }
  const all = [...feature.background, ...feature.scenarios.flatMap((scenario) => scenario.steps)];
  result.pasos = all.length;
  const seen = new Set();
  for (const step of all) {
    if (seen.has(step.line)) continue;
    seen.add(step.line);
    if (!defined(step.text)) result.sinDefinicion.push({ linea: step.line, texto: `${step.keyword} ${step.text}` });
    else if (missingOn(step.text, plataforma)) {
      result.pendientes.push({
        linea: step.line,
        texto: `${step.keyword} ${step.text}`,
        motivo: missingOn(step.text, plataforma)
      });
    }
    const stepPlatform = platformOfStep(step.text);
    if (stepPlatform && stepPlatform !== plataforma) {
      result.avisos.push(
        `Línea ${step.line}: "${step.text}" es de ${PLATFORMS[stepPlatform].label}, pero la TV elegida es ${PLATFORMS[plataforma].label}`
      );
    }
  }
  for (const scenario of feature.scenarios) {
    const tagged = tagInfo(scenario.tags).platform;
    if (tagged && tagged !== plataforma) {
      result.otraPlataforma.push({ escenario: scenario.name, plataforma: PLATFORM_LABEL[tagged] || tagged });
      continue;
    }
    if ([...feature.background, ...scenario.steps].every((step) => !missingOn(step.text, plataforma))) result.ejecutables += 1;
  }
  if (!hasConnectStep(all, plataforma)) {
    result.avisos.push(
      plataforma === 'androidtv'
        ? 'Falta el paso de conexión: agrega "Dado que el dispositivo Android TV está conectado" y "Y la app de Claro Video está abierta" (en Antecedentes)'
        : 'Falta el paso de conexión: agrega "Dado que el DevTools de la TV está disponible" y "Y la página de Claro Video está abierta" (en Antecedentes)'
    );
  }
  if (plataforma === 'tizen') {
    result.avisos.push('Samsung Tizen requiere Tizen Studio + certificado de dispositivo en esta PC (sdb). Ver docs/TIZEN.md');
  }
  result.ok = result.ejecutables > 0 && !result.avisos.some((item) => item.includes('es de'));
  return result;
}

function savePastedFeature(text) {
  const firstLine = (String(text).match(/Caracter[ií]stica:\s*(.+)/i) || [])[1] || 'gherkin';
  const slug = firstLine
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'gherkin';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(config.root, 'features', 'panel', current.plataforma);
  fs.mkdirSync(dir, { recursive: true });
  const content = /^#\s*language:/m.test(text) ? String(text) : `# language: es\n${text}`;
  const file = path.join(dir, `${stamp}-${slug}.feature`);
  fs.writeFileSync(file, content.endsWith('\n') ? content : `${content}\n`);
  return path.relative(config.root, file);
}

function knowledgeSummary() {
  const read = (file, fallback) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(config.root, 'knowledge', file), 'utf8'));
    } catch {
      return fallback;
    }
  };
  const android = read('androidtv.json', { screens: {} });
  const androidScreens = Object.values(android.screens || {});
  const vidaa = read('catalog.json', { screens: {} });
  let docs = 0;
  try {
    docs = fs.readFileSync(path.join(config.root, 'knowledge', 'kb.jsonl'), 'utf8').split('\n').filter(Boolean).length;
  } catch {}
  return {
    vidaa: Object.keys(vidaa.screens || {}).length,
    androidtv: androidScreens.length,
    androidSinNombre: androidScreens.filter((screen) => !screen.conocida).length,
    documentos: docs
  };
}

module.exports = {
  PLATFORMS,
  REGIONS,
  getTarget,
  setTarget,
  jobEnv,
  status,
  scan,
  validateGherkin,
  savePastedFeature,
  knowledgeSummary,
  normalizeTarget,
  cuenta
};
