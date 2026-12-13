// Instalación limpia de la app en la TV: en cada revisión se desinstala (se borran datos, caché y sesión) y se
// instala el APK de nuevo, para no heredar el estado de otra región o de otra cuenta.
const fs = require('fs/promises');
const path = require('path');
const config = require('./config');

async function reinstall(driver, apk, log = console.log) {
  if (!apk) throw new Error('Indica el APK de la app (--apk=ruta, ANDROID_APK o el campo APK del panel)');
  const file = path.resolve(apk);
  await fs.access(file).catch(() => { throw new Error(`No encuentro el APK ${file}`); });
  await driver.connect();
  const pkg = await driver.findPackage().catch(() => '');
  if (pkg) {
    log(`desinstalando ${pkg} (datos y caché)...`);
    await driver.run(['uninstall', pkg], { timeoutMs: 60000 });
  }
  log(`instalando ${path.basename(file)}...`);
  await driver.run(['install', file], { timeoutMs: 300000 });
  driver.package = '';
  const installed = await driver.findPackage();
  const info = await driver.appInfo();
  const sessions = path.join(config.root, '.robot-sesion.json');
  const memory = JSON.parse(await fs.readFile(sessions, 'utf8').catch(() => '{}'));
  for (const key of Object.keys(memory)) if (key.startsWith(`${driver.serial}|`)) delete memory[key];
  await fs.writeFile(sessions, `${JSON.stringify(memory, null, 2)}\n`);
  log(`listo: ${installed} versión ${info.versionName || '?'} (${info.versionCode || '?'}), sin sesión ni caché`);
  return { package: installed, versionName: info.versionName || null, versionCode: info.versionCode || null, apk: path.basename(file) };
}

module.exports = { reinstall };
