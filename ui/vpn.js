// VPN del sistema para entrar a cada región. Por ahora solo macOS (scutil); en Windows y Linux
// el panel avisa que no está disponible (ver docs/PROPUESTA_REGIONES_SO.md).
const { execFile } = require('child_process');
const { REGIONS } = require('../smoke/gherkin');
const { REGION_NAMES } = require('../smoke/evidence');

// Las VPN del laboratorio terminan en servidores de AWS en EE. UU. (Ashburn): es el ambiente de pruebas.
// La IP pública sale como EE. UU. aunque el backend asigne el país de la VPN (pais=peru).
const SALIDA_PRUEBAS = 'AWS EE. UU. (ambiente de pruebas)';
const VPN_TYPE = /L2TP|PPTP|IPSec|IKEv2|VPN/i;
const STATE = { Connected: 'conectada', Disconnected: 'desconectada', Connecting: 'conectando', Disconnecting: 'desconectando', Invalid: 'inválida' };

function scutil(args, timeout = 10000) {
  return new Promise((resolve, reject) => {
    execFile('/usr/sbin/scutil', args, { timeout }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || '').trim() || error.message));
      else resolve(String(stdout));
    });
  });
}

// Iguala "ECUADOR_BERC ", "ECUADOR_BERC" y "ECUADOR BERC" al buscar.
function vpnKey(nombre) {
  return String(nombre || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s_-]+/g, '_')
    .toUpperCase();
}

function findIn(vpns, nombre) {
  const key = vpnKey(nombre);
  if (!key) return null;
  return vpns.find((item) => vpnKey(item.nombre) === key) || null;
}

// Línea de "scutil --nc list":
// * (Disconnected)   2A97274E-…-588C PPP --> L2TP       "PE_PROD"      [PPP:L2TP]
function parseList(output) {
  const vpns = [];
  for (const line of String(output).split('\n')) {
    const match = line.match(/^\s*\*?\s*\(([^)]+)\)\s+([0-9A-F-]{36})\s+.*?"([^"]+)"\s+\[([^\]]+)\]/i);
    if (!match || !VPN_TYPE.test(match[4])) continue;
    // nombre tal cual en scutil (puede traer espacio al final); los comandos nc usan ese string.
    const nombre = match[3];
    const label = nombre.trim();
    const prefix = label.match(/^([A-Za-z]{2})(?=[\s_-])/);
    const country = label.match(/^([A-Za-zÁÉÍÓÚáéíóú]+)[\s_-]+/);
    const countryCode = country && REGION_NAMES[country[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()];
    let region = null;
    let ambiente = '';
    if (prefix && REGIONS.includes(prefix[1].toUpperCase())) {
      region = prefix[1].toUpperCase();
      ambiente = label.slice(2).replace(/^[\s_-]+/, '').toUpperCase();
    } else if (countryCode) {
      region = countryCode;
      ambiente = label.slice(country[0].length).replace(/^[\s_-]+/, '').toUpperCase();
    }
    vpns.push({
      nombre,
      id: match[2],
      tipo: match[4],
      estado: STATE[match[1]] || match[1].toLowerCase(),
      conectada: match[1] === 'Connected',
      region,
      ambiente
    });
  }
  return vpns.sort((a, b) => (a.region || 'ZZ').localeCompare(b.region || 'ZZ') || a.nombre.localeCompare(b.nombre));
}

// Para @region:PE + @ambiente:PROD sugiere PE_PROD; si no hay del ambiente, la primera de la región.
function suggest(vpns, region, ambiente) {
  const same = vpns.filter((vpn) => vpn.region && vpn.region === String(region || '').toUpperCase());
  const env = String(ambiente || '').toUpperCase();
  return (env && same.find((vpn) => vpn.ambiente === env)) || (env && same.find((vpn) => vpn.ambiente.includes(env))) || same[0] || null;
}

function supported() {
  return process.platform === 'darwin';
}

async function list() {
  if (!supported()) {
    return { soportado: false, mensaje: 'Listar VPN desde el panel por ahora solo funciona en macOS', vpns: [] };
  }
  return { soportado: true, vpns: parseList(await scutil(['--nc', 'list'])) };
}

async function status(nombre) {
  const out = await scutil(['--nc', 'status', nombre]);
  const first = out.split('\n')[0].trim();
  const cause = (out.match(/LastCause\s*:\s*(\S+)/) || [])[1];
  return { estado: STATE[first] || first.toLowerCase(), conectada: first === 'Connected', causa: cause || null };
}

async function find(nombre) {
  const { soportado, vpns, mensaje } = await list();
  if (!soportado) throw Object.assign(new Error(mensaje), { status: 400 });
  const vpn = findIn(vpns, nombre);
  if (!vpn) throw Object.assign(new Error(`No existe la VPN "${nombre}" en esta Mac`), { status: 400 });
  return { vpn, vpns };
}

// "scutil --nc start" no recibe el secreto compartido guardado en el llavero del usuario
// ("L2TP: incorrect user shared secret found"); System Events conecta igual que el menú de la Mac.
// La primera vez macOS pide permiso para que la terminal controle System Events.
function startAsUser(nombre) {
  const quoted = nombre.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', ['-e', `tell application "System Events" to tell current location of network preferences to tell service "${quoted}" to connect`], { timeout: 20000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || '').trim() || error.message));
      else resolve(String(stdout));
    });
  });
}

async function connect(nombre, { timeoutMs = 45000 } = {}) {
  const { vpn, vpns } = await find(nombre);
  const real = vpn.nombre; // nombre exacto en scutil (p. ej. con espacio final)
  for (const other of vpns.filter((item) => item.conectada && vpnKey(item.nombre) !== vpnKey(real))) {
    await scutil(['--nc', 'stop', other.nombre]).catch(() => {});
  }
  if (!vpn.conectada) await startAsUser(real).catch(() => scutil(['--nc', 'start', real]));
  const started = Date.now();
  let last = await status(real);
  while (!last.conectada && Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    last = await status(real);
    if (last.estado === 'desconectada' && Date.now() - started > 8000) break;
  }
  if (!last.conectada) {
    throw Object.assign(new Error(`La VPN ${real.trim()} quedó ${last.estado}${last.causa ? ` (causa ${last.causa})` : ''}. Revisa usuario, contraseña o secreto compartido en Ajustes > VPN`), { status: 502 });
  }
  return list();
}

async function disconnect(nombre) {
  const { vpn } = await find(nombre);
  const real = vpn.nombre;
  await scutil(['--nc', 'stop', real]);
  const started = Date.now();
  while ((await status(real)).conectada && Date.now() - started < 15000) {
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return list();
}

// Hora en que macOS levantó la conexión de esta VPN: arranque de su proceso pppd ("serviceid <UUID>").
function parsePppdStart(psOutput, id) {
  for (const line of String(psOutput).split('\n')) {
    if (!line.includes(`serviceid ${id}`)) continue;
    const match = line.match(/^\s*\d+\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]{8}\s+\d{4})/);
    const date = match && new Date(match[1]);
    if (date && !Number.isNaN(date.getTime())) return date;
  }
  return null;
}

function connectedSince(vpn) {
  return new Promise((resolve) => {
    execFile('/bin/ps', ['-axo', 'pid,lstart,command'], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      resolve(error ? null : parsePppdStart(stdout, vpn.id));
    });
  });
}

// Interfaz por la que sale el tráfico hacia internet (ppp0/utun… cuando va por la VPN).
function routeInterface() {
  return new Promise((resolve) => {
    execFile('/sbin/route', ['-n', 'get', '8.8.8.8'], { timeout: 5000 }, (error, stdout) => {
      resolve(error ? null : (String(stdout).match(/interface:\s*(\S+)/) || [])[1] || null);
    });
  });
}

// VPN conectada ahora mismo (null si no hay, o si el sistema no la puede listar).
async function connected() {
  try {
    const { vpns } = await list();
    const vpn = vpns.find((item) => item.conectada);
    return vpn ? { nombre: vpn.nombre, region: vpn.region, ambiente: vpn.ambiente, salida: SALIDA_PRUEBAS } : null;
  } catch {
    return null;
  }
}

module.exports = {
  SALIDA_PRUEBAS,
  connected,
  connectedSince,
  parsePppdStart,
  routeInterface,
  parseList,
  findIn,
  vpnKey,
  suggest,
  supported,
  list,
  status,
  connect,
  disconnect
};
