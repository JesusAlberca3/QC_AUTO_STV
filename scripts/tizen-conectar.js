#!/usr/bin/env node
// Prepara el inspector (CDP) de una TV Samsung ya conectada con sdb.
//   node scripts/tizen-conectar.js 192.168.1.50:26101 [appId] [puertoLocal]
//   npm run tizen:conectar -- 192.168.1.50:26101
// 1) sdb connect  2) busca la app Claro  3) la lanza en modo debug  4) sdb forward a localhost
// Al final imprime TV_CDP=http://127.0.0.1:PUERTO para el panel o la terminal.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const APP_HINT = /claro|amx|clarovideo|telmex/i;
// App de desarrollo de Claro Video en la TV de laboratorio (se cambia con TIZEN_APP_ID o el 2.º argumento).
const DEFAULT_APP_ID = 'L9xI0aMnPB.ClaroVideo';

function sdbPath() {
  if (process.env.SDB) return process.env.SDB;
  const exe = process.platform === 'win32' ? 'sdb.exe' : 'sdb';
  const candidates = [
    path.join(os.homedir(), 'tizen-studio', 'tools', exe),
    path.join('C:\\', 'tizen-studio', 'tools', exe),
    path.join(os.homedir(), 'Tizen Studio', 'tools', exe)
  ];
  return candidates.find((file) => fs.existsSync(file)) || 'sdb';
}

const SDB = sdbPath();

function run(args, timeout = 20000) {
  return new Promise((resolve) => {
    execFile(SDB, args, { timeout }, (error, stdout, stderr) => {
      resolve({ ok: !error, out: `${stdout || ''}${stderr || ''}`.trim(), error });
    });
  });
}

function parseDebugPort(text) {
  const match = String(text).match(/port:\s*(\d{3,5})/i) || String(text).match(/debug.*?(\d{4,5})/i);
  return match ? Number(match[1]) : null;
}

function parseApps(text) {
  return String(text).split('\n').map((line) => {
    const id = (line.match(/\b([A-Za-z0-9]{10}\.[A-Za-z0-9_.-]+)\b/) || [])[1]
      || (line.match(/appid\s*[:=]\s*(\S+)/i) || [])[1]
      || (line.match(/'([^']+)'\s*$/) || [])[1];
    return id ? { id, line: line.trim() } : null;
  }).filter(Boolean);
}

async function main() {
  const target = process.argv[2] || process.env.TIZEN_TV || '';
  let appId = process.argv[3] || process.env.TIZEN_APP_ID || DEFAULT_APP_ID;
  const localPort = Number(process.argv[4] || process.env.TIZEN_CDP_PORT || 9998);
  if (!target) {
    console.log('Uso: node scripts/tizen-conectar.js IP[:26101] [appId] [puertoLocal=9998]');
    process.exit(1);
  }
  const serial = /:\d+$/.test(target) ? target : `${target}:26101`;

  console.log(`sdb: ${SDB}`);
  const version = await run(['version']);
  if (!version.ok) {
    console.log('No encuentro sdb. Instala Tizen Studio o define SDB=/ruta/a/sdb (suele estar en ~/tizen-studio/tools/).');
    process.exit(1);
  }

  const connect = await run(['connect', serial]);
  console.log(connect.out || '(sin salida)');
  const devices = await run(['devices']);
  console.log(devices.out);
  if (!devices.out.includes(serial) || /offline|unauthorized/i.test(devices.out.split('\n').find((l) => l.includes(serial)) || '')) {
    console.log(`\nLa TV ${serial} no aparece lista en "sdb devices". Revisa Developer Mode, la IP de esta PC en la TV y el certificado.`);
    process.exit(1);
  }

  if (!appId) {
    const list = await run(['-s', serial, 'shell', '0', 'applist']);
    const apps = parseApps(list.out);
    const claro = apps.filter((app) => APP_HINT.test(app.line));
    if (claro.length === 1) appId = claro[0].id;
    else if (claro.length > 1) {
      console.log('\nHay varias apps parecidas; vuelve a ejecutar con el appId:');
      claro.forEach((app) => console.log(`  ${app.line}`));
      process.exit(1);
    } else {
      console.log('\nNo encontré la app de Claro en la TV. Instala el .wgt de desarrollo y pasa el appId:');
      console.log('  node scripts/tizen-conectar.js', serial, 'ABCDE12345.ClaroVideo');
      if (list.out) console.log(`\napplist:\n${list.out.slice(0, 1500)}`);
      process.exit(1);
    }
  }
  console.log(`\nApp: ${appId}`);

  const debug = await run(['-s', serial, 'shell', '0', 'debug', appId], 30000);
  console.log(debug.out);
  const remotePort = parseDebugPort(debug.out);
  if (!remotePort) {
    console.log('\nNo obtuve el puerto de depuración. La app debe ser un .wgt de desarrollo firmado con el certificado de esta TV.');
    console.log('Alternativa: en Tizen Studio, Run/Debug la app y usa el puerto que muestra la consola.');
    process.exit(1);
  }

  await run(['-s', serial, 'forward', '--remove', `tcp:${localPort}`]).catch(() => {});
  const forward = await run(['-s', serial, 'forward', `tcp:${localPort}`, `tcp:${remotePort}`]);
  if (!forward.ok) {
    console.log(`No pude reenviar el puerto: ${forward.out}`);
    process.exit(1);
  }

  const endpoint = `http://127.0.0.1:${localPort}`;
  try {
    const info = await (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(6000) })).json();
    console.log(`\nDevTools OK: ${info.Browser || 'inspector'}`);
  } catch (error) {
    console.log(`\nPuerto reenviado, pero /json/version no responde aún (${error.message}). Espera 3 s y reintenta o relanza la app en debug.`);
  }
  console.log('\nUsa en el panel (Samsung Tizen) → Dirección:');
  console.log(`  ${endpoint}`);
  console.log('o en terminal:');
  console.log(`  export PLATFORM=tizen TV_CDP=${endpoint}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { parseDebugPort, parseApps };
