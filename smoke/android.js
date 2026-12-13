const fs = require('fs/promises');
const path = require('path');
const config = require('./config');
const { AndroidTvDriver, KEYS } = require('./drivers/androidtv');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function outDir() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(config.artifactsDir, 'android', stamp);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function check(driver) {
  console.log(`adb: ${driver.adb}`);
  const devices = await driver.devices();
  console.log(`dispositivos: ${devices.map((d) => `${d.serial} (${d.state}${d.model ? `, ${d.model}` : ''})`).join(', ') || 'ninguno'}`);
  await driver.connect();
  const { device } = driver.describe();
  console.log(`conectado: ${device.manufacturer} ${device.model}, Android ${device.android} (API ${device.sdk})${device.tv ? ', TV' : ''}${device.emulator ? ', emulador' : ''}`);
  const skew = await driver.clockSkewSeconds();
  if (Math.abs(skew) > 300) {
    const days = (Math.abs(skew) / 86400).toFixed(1);
    console.log(`AVISO: el reloj del dispositivo está desfasado ${days} días. La app fallará con "Chain validation failed" (HTTPS).`);
    console.log(device.emulator
      ? '  Reinicia el emulador en frío: emulator -avd <nombre> -no-snapshot-load  (o en Device Manager: Cold Boot Now)'
      : '  Activa fecha y hora automáticas en la TV.');
  }

  const dir = await outDir();
  const pkg = await driver.findPackage();
  if (!pkg) {
    const shot = await driver.screenshot();
    await fs.writeFile(path.join(dir, `pantalla.${shot.ext}`), shot.data);
    console.log('\nNo encontré la app de Claro Video instalada.');
    console.log('  Instálala con: adb install ruta/al/claro.apk  (o define ANDROID_PACKAGE si el nombre no contiene "claro"/"dla")');
    console.log(`  Captura del estado actual: ${path.relative(config.root, dir)}`);
    return;
  }

  const info = await driver.appInfo();
  console.log(`app: ${pkg} versión ${info.versionName || '?'} (${info.versionCode || '?'})${info.debuggable ? ', build depurable' : ''}`);

  await driver.clearLogs();
  const start = await driver.launch({ cold: true });
  console.log(`arranque en frío: ${start.totalMs ?? '?'} ms (${start.component})`);
  await driver.resetJank();

  const waitMs = Number(process.env.ANDROID_WAIT_MS || 12000);
  console.log(`espero ${Math.round(waitMs / 1000)} s a que cargue la pantalla inicial...`);
  await sleep(waitMs);

  const xml = await driver.dumpXml().catch((error) => {
    console.log(`aviso: ${error.message}`);
    return '';
  });
  if (xml) await fs.writeFile(path.join(dir, 'pantalla.xml'), xml);
  const shot = await driver.screenshot();
  await fs.writeFile(path.join(dir, `pantalla.${shot.ext}`), shot.data);

  const kind = xml ? await driver.appKind() : { kind: 'unknown', webviewShare: 0, nodes: 0 };
  const sockets = await driver.devtoolsSockets().catch(() => []);
  const own = sockets.filter((name) => /webview_devtools_remote/.test(name));
  const crashes = await driver.crashes();
  const jank = await driver.jank();
  const screen = xml ? await driver.readScreen() : { text: '', focused: null };

  console.log(`\ntipo de app: ${kind.kind}${kind.webviewShare ? ` (WebView ocupa ${Math.round(kind.webviewShare * 100)}% de la pantalla)` : ''}, ${kind.nodes} nodos propios`);
  console.log(`DevTools de WebView: ${own.length ? own.join(', ') : 'no expuesto'}`);
  console.log(`foco: ${screen.focused ? `${screen.focused.text || screen.focused.desc || '(sin texto)'} [${screen.focused.id || screen.focused.cls}]` : 'ninguno detectado'}`);
  console.log(`texto visible: ${screen.text.slice(0, 200) || '(vacío)'}`);
  console.log(`frames: ${jank.frames ?? '?'} renderizados, ${jank.janky ?? '?'} lentos (${jank.jankyPercent ?? '?'}%), p90 ${jank.p90 ?? '?'} ms`);
  console.log(`crashes: ${crashes.fatal.length}, ANR: ${crashes.anr.length}`);

  console.log('\nsiguiente paso:');
  if (kind.kind === 'webview' && own.length) {
    console.log(`  La app es WebView y expone DevTools. Se puede reutilizar casi todo lo de VIDAA:`);
    console.log(`  adb forward tcp:9227 localabstract:${own[0]}  y  TV_CDP=http://127.0.0.1:9227 npm run smoke`);
  } else if (kind.kind === 'webview' || kind.kind === 'hybrid') {
    console.log('  La app usa WebView pero el build no expone DevTools. Pide un build de QA con setWebContentsDebuggingEnabled(true),');
    console.log('  o se automatiza como nativa leyendo la jerarquía de UI (PLATFORM=androidtv).');
  } else if (kind.kind === 'native') {
    console.log('  App nativa: se automatiza con PLATFORM=androidtv leyendo la jerarquía de UI.');
    console.log(`  Revisa ${path.relative(config.root, path.join(dir, 'pantalla.xml'))} para ver los resource-id que usaremos como selectores.`);
  } else {
    console.log('  No pude clasificar la app (¿sigue cargando?). Repite con ANDROID_WAIT_MS=25000.');
  }
  console.log(`\nevidencia: ${path.relative(config.root, dir)}`);
}

async function screen(driver) {
  const { nodes, focused } = await driver.readScreen();
  console.log(`foco: ${focused ? `${focused.text || focused.desc || '(sin texto)'} [${focused.id || focused.cls}]` : 'ninguno'}`);
  for (const node of nodes.filter((item) => item.text || item.desc || item.focusable)) {
    const label = node.text || node.desc || '';
    console.log(`${node.focused ? '>' : ' '} ${label.slice(0, 60).padEnd(60)} ${node.id || node.cls}`);
  }
}

async function keys(driver, names) {
  if (!names.length) throw new Error(`Indica teclas: ${Object.keys(KEYS).join(', ')}`);
  for (const name of names) {
    const match = name.match(/^(.+?)(?:x(\d+))?$/);
    const times = Number(match[2] || 1);
    for (let i = 0; i < times; i += 1) {
      await driver.pressKey(match[1]);
      await sleep(Number(process.env.KEY_DELAY_MS || 400));
    }
  }
  const { focused } = await driver.readScreen().catch(() => ({ focused: null }));
  console.log(`foco: ${focused ? focused.text || focused.desc || focused.id : 'no disponible'}`);
}

async function perf(driver) {
  const jank = await driver.jank();
  const playback = await driver.playbackState();
  const crashes = await driver.crashes();
  console.log(JSON.stringify({ jank, playback, crashes }, null, 2));
}

async function shot(driver) {
  const dir = await outDir();
  const image = await driver.screenshot();
  const file = path.join(dir, `captura.${image.ext}`);
  await fs.writeFile(file, image.data);
  console.log(path.relative(config.root, file));
}

// Desinstala (borra datos y caché) e instala el APK de cero. La sesión que el robot recordaba se olvida.
async function reinstall(driver, apk) {
  if (!apk) throw new Error('Indica el APK: npm run android:reinstalar -- ruta/al/app.apk');
  const file = path.resolve(apk);
  await fs.access(file);
  await driver.connect();
  const pkg = await driver.findPackage();
  if (pkg) {
    console.log(`desinstalando ${pkg} (datos y caché)...`);
    await driver.run(['uninstall', pkg], { timeoutMs: 60000 });
  }
  console.log(`instalando ${path.basename(file)}...`);
  await driver.run(['install', file], { timeoutMs: 300000 });
  driver.package = '';
  const installed = await driver.findPackage();
  const info = await driver.appInfo();
  const sessions = path.join(config.root, '.robot-sesion.json');
  const memory = JSON.parse(await fs.readFile(sessions, 'utf8').catch(() => '{}'));
  for (const key of Object.keys(memory)) if (key.startsWith(`${driver.serial}|`)) delete memory[key];
  await fs.writeFile(sessions, `${JSON.stringify(memory, null, 2)}\n`);
  console.log(`listo: ${installed} versión ${info.versionName || '?'} (${info.versionCode || '?'}), sin sesión ni caché`);
}

async function main() {
  const [command = 'check', ...args] = process.argv.slice(2);
  const driver = new AndroidTvDriver();
  const commands = { check, screen, perf, shot, keys: (d) => keys(d, args), reinstalar: (d) => reinstall(d, args[0]) };
  const run = commands[command];
  if (!run) throw new Error(`Comando desconocido "${command}". Usa: ${Object.keys(commands).join(', ')}`);
  await run(driver);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exit(1);
});
