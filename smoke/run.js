const fs = require('fs/promises');
const path = require('path');
const config = require('./config');
const { parseGherkinFile, tagInfo, withPhases, REGIONS, PLATFORM_LABEL, SUPPORTED_PLATFORMS } = require('./gherkin');
const { runStep, missingOn } = require('./steps');
const { applyAccount } = require('./account');
const { RunEvidence } = require('./evidence');

// Uso: node smoke/run.js <feature o carpeta> [--plataforma=androidtv|vidaa|webos|tizen] [--region=NI] [--vpn=NI_OPE] [--apk=ruta] [--sin-vpn] [--sin-reinstalar]
function parseArgs(argv) {
  const options = { target: null };
  for (const arg of argv) {
    const match = arg.match(/^--(plataforma|platform|region|vpn|apk)=(.*)$/i);
    if (match) {
      const key = match[1].toLowerCase();
      options[key === 'plataforma' || key === 'platform' ? 'platform' : key] = match[2];
    } else if (/^--sin-vpn$/i.test(arg)) options.sinVpn = true;
    else if (/^--sin-reinstalar$/i.test(arg)) options.sinReinstalar = true;
    else if (!options.target) options.target = arg;
  }
  return options;
}

function relative(file) {
  return file ? path.relative(config.root, file).split(path.sep).join('/') : null;
}

async function featureFiles(target) {
  const stat = await fs.stat(target);
  if (!stat.isDirectory()) return [target];
  const names = (await fs.readdir(target))
    .filter((name) => name.endsWith('.feature'))
    .sort();
  return names.map((name) => path.join(target, name));
}

const EVIDENCE_ALL = process.env.EVIDENCE === 'todo';
const KEEP_PASSED = process.env.EVIDENCE !== 'fallos';

// Antes de tocar la TV: el escenario es de otra plataforma o tiene pasos que el robot no sabe hacer en esta.
function scenarioPlan(feature, scenario, platform) {
  const info = tagInfo(scenario.tags);
  if (info.platform && info.platform !== platform) {
    const driver = SUPPORTED_PLATFORMS.includes(info.platform) ? '' : ' (todavía no hay driver para esa plataforma)';
    return { status: 'skipped', reason: `Escenario de ${PLATFORM_LABEL[info.platform]}; esta corrida es ${PLATFORM_LABEL[platform] || platform}${driver}` };
  }
  const pending = [...feature.background, ...scenario.steps]
    .map((step) => ({ step, why: missingOn(applyAccount(step.text), platform) }))
    .filter((item) => item.why)
    .map(({ step, why }) => ({ line: step.line, text: `${step.keyword} ${applyAccount(step.text)}`, why }));
  if (pending.length) {
    return { status: 'pending', pending, reason: `Pendiente de automatizar en ${PLATFORM_LABEL[platform] || platform}: ${pending.length} paso${pending.length === 1 ? '' : 's'} sin implementar` };
  }
  return { status: 'run' };
}

// Solo una verificación (Entonces) que falla replica el problema. Si falla la preparación o la acción,
// el robot no llegó a verificar, salvo que la app se haya cerrado: un cierre siempre es falla.
function classifyFailure({ status, failedPhase, crashes }) {
  if (status !== 'failed') return status;
  if (failedPhase === 'verificacion' || failedPhase === undefined) return 'failed';
  if (crashes && ((crashes.fatal || []).length || (crashes.anr || []).length)) return 'failed';
  return 'blocked';
}

async function runScenario(session, feature, scenario, dir, guard) {
  console.log(`\n  Escenario: ${scenario.name}`);
  await session.beginScenario(scenario.name, dir);
  if (session.journal) session.journal.setScenario(`${feature.name} / ${scenario.name}`);

  const steps = [];
  let status = 'passed';
  let failure = null;
  let failedPhase;

  const all = withPhases([...feature.background, ...scenario.steps]);
  for (const [index, step] of all.entries()) {
    const text = applyAccount(step.text);
    const started = Date.now();
    if (session.journal) session.journal.setStep(text);
    try {
      if (guard) guard.assertAlive();
      await runStep(session, text);
      if (guard) guard.assertAlive();
      const ms = Date.now() - started;
      steps.push({
        line: step.line,
        keyword: step.keyword,
        text,
        status: 'passed',
        ms,
        screenshot: EVIDENCE_ALL ? await session.stepShot(index + 1, text).catch(() => null) : null
      });
      if (session.journal) await session.journal.stepDone(session, { text, keyword: step.keyword, status: 'passed', ms });
      console.log(`    ✓ ${step.keyword} ${text}`);
    } catch (error) {
      const ms = Date.now() - started;
      if (error.skip || error.pending) {
        const kind = error.pending ? 'pending' : 'skipped';
        steps.push({ line: step.line, keyword: step.keyword, text, phase: step.phase, status: kind, ms, error: error.message });
        if (session.journal) await session.journal.stepDone(session, { text, keyword: step.keyword, status: kind, ms, error: error.message });
        console.log(`    ○ ${step.keyword} ${text}`);
        console.log(`      ${error.pending ? 'pendiente de automatizar' : 'omitido'}: ${error.message}`);
        status = kind;
        failure = error;
        break;
      }
      steps.push({
        line: step.line,
        keyword: step.keyword,
        text,
        phase: step.phase,
        status: 'failed',
        ms,
        error: error.message,
        screenshot: await session.stepShot(index + 1, text).catch(() => null)
      });
      if (session.journal) await session.journal.stepDone(session, { text, keyword: step.keyword, status: 'failed', ms, error: error.message });
      console.log(`    ✗ ${step.keyword} ${text}`);
      console.log(`      ${error.message}`);
      status = 'failed';
      failure = error;
      // Si se cayó la VPN, el robot no pudo verificar nada: siempre no concluyente
      failedPhase = guard?.lost ? 'preparacion' : step.phase;
      break;
    }
  }

  const finished = await session.finishScenario({ status: status === 'pending' ? 'skipped' : status, error: failure, steps });
  finished.steps = steps;
  if (status === 'skipped' || status === 'pending') finished.status = status;
  const classified = classifyFailure({ status: finished.status, failedPhase, crashes: finished.android?.crashes });
  if (classified !== finished.status) {
    finished.status = classified;
    if (finished.dir) {
      const file = path.join(finished.dir, 'result.json');
      const result = JSON.parse(await fs.readFile(file, 'utf8').catch(() => '{}'));
      await fs.writeFile(file, `${JSON.stringify({ ...result, status: classified }, null, 2)}\n`).catch(() => {});
    }
    if (classified === 'blocked') console.log('      → no concluyente: falló la preparación o la acción, el robot no llegó a verificar');
  }
  const ticket = tagInfo(scenario.tags).tickets.length > 0;
  if (!['failed', 'blocked'].includes(finished.status) && !ticket && !KEEP_PASSED && finished.dir) {
    await fs.rm(finished.dir, { recursive: true, force: true });
    finished.dir = null;
    return finished;
  }
  if (finished.android) {
    const a = finished.android;
    const files = [a.network?.har, a.network?.chls, a.trace && 'trace.pftrace', a.logcat && 'logcat.txt', ...(a.videos || [])].filter(Boolean);
    if (files.length) console.log(`      ${files.join(' · ')}`);
    if (a.network?.entries != null) console.log(`      red: ${a.network.entries} conexiones/peticiones en el HAR${a.network.chlsError ? ` (sin .chls: ${a.network.chlsError})` : ''}`);
    if (a.network?.error) console.log(`      red: ${a.network.error}`);
    if (!(a.videos || []).length && process.env.VIDEO !== '0') console.log('      aviso: no se generó video de pantalla');
    if (a.traceError) console.log(`      traza: ${a.traceError}`);
    if (a.crashes?.fatal?.length || a.crashes?.anr?.length) console.log(`      ⚠ crashes ${a.crashes.fatal.length}, ANR ${a.crashes.anr.length}`);
  } else {
    if (finished.tracePath) console.log(`      trace.json · ${finished.events} eventos${finished.dataLossOccurred ? ' · con pérdida de eventos' : ''}`);
    else if (finished.traceError) console.log(`      traza: ${finished.traceError}`);
    if (finished.harPath && finished.network) console.log(`      network.har · ${finished.network.requests} peticiones, ${finished.network.failed} fallidas`);
    if (finished.video) console.log('      video.webm');
    if (finished.playback) console.log(`      reproducción: ${finished.playback.verdict}`);
  }
  return finished;
}

function inferPlatform(options, target, features) {
  const pick = (value) => {
    const name = String(value || '').toLowerCase().replace(/[^a-z]/g, '');
    if (['androidtv', 'android'].includes(name)) return 'androidtv';
    if (['vidaa', 'hisense'].includes(name)) return 'vidaa';
    if (['webos', 'lg'].includes(name)) return 'webos';
    if (['tizen', 'samsung'].includes(name)) return 'tizen';
    return null;
  };
  return pick(options.platform)
    || pick(process.env.PLATFORM)
    || (/[\\/]androidtv([\\/]|$)/i.test(target) ? 'androidtv' : null)
    || (/[\\/]webos([\\/]|$)/i.test(target) ? 'webos' : null)
    || (/[\\/]tizen([\\/]|$)/i.test(target) ? 'tizen' : null)
    || features.map((feature) => tagInfo(feature.tags).platform).find(Boolean)
    || 'vidaa';
}

// Antes de abrir la sesión: el emulador debe haber arrancado después de la VPN y la app se instala limpia.
async function prepareApp({ guard, apk, skip }) {
  const { AndroidTvDriver } = require('./drivers/androidtv');
  const driver = new AndroidTvDriver();
  try {
    await driver.connect();
    await driver.setProxy(null).catch(() => {}); // un proxy olvidado de otra corrida dejaría la TV sin internet
    await require('./vpn-guard').assertEmulatorAfterVpn(driver, guard);
    if (skip) {
      console.log('App: no se reinstala (--sin-reinstalar / ANDROID_REINSTALL=0); la prueba arrastra la sesión y la caché que haya');
      return null;
    }
    if (!apk) {
      throw new Error('Falta el APK: en cada revisión la app se desinstala e instala de nuevo. Indica la ruta con --apk=, ANDROID_APK o el campo "APK" del panel');
    }
    return await require('./android-app').reinstall(driver, apk, (line) => console.log(`App: ${line}`));
  } finally {
    await driver.close().catch(() => {});
  }
}

async function main() {
  if (process.argv.slice(2).some((arg) => ['--help', '-h', '--ayuda'].includes(arg))) {
    console.log('Uso: node smoke/run.js <feature o carpeta> [--plataforma=androidtv|vidaa|webos|tizen] [--region=NI] [--vpn=NI_OPE] [--apk=ruta] [--sin-vpn] [--sin-reinstalar]');
    console.log('Orden: primero la VPN de la región (se conecta sola), luego el APK se desinstala e instala de nuevo (Android), luego la prueba.');
    console.log('Variables: EVIDENCE=todo|fallos, VIDEO=0, NET_CAPTURE=0, TRACE=0, TV_VPN, ANDROID_APK, TV_USER, TV_PASSWORD, TV_PAGO=1|0. Traza de red/DevTools: una por suite (desde abrir app hasta el final).');
    return;
  }
  const options = parseArgs(process.argv.slice(2));
  const target = options.target ? path.resolve(options.target) : config.featurePath;
  const files = await featureFiles(target);
  if (!files.length) throw new Error(`No hay archivos .feature en ${target}`);
  const features = [];
  for (const file of files) features.push({ file, ...(await parseGherkinFile(file)) });

  const platform = inferPlatform(options, target, features);
  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    throw new Error(`Todavía no hay driver para ${PLATFORM_LABEL[platform] || platform}: estos escenarios se validan a mano por ahora`);
  }
  process.env.PLATFORM = platform;
  const region = (options.region || process.env.REGION || features.map((feature) => tagInfo(feature.tags).region).find(Boolean) || '').toUpperCase() || null;
  if (region && !REGIONS.includes(region)) throw new Error(`Región desconocida "${region}". Usa: ${REGIONS.join(', ')}`);

  // 1) La VPN primero: antes de tocar la TV, el emulador o la app
  const guard = await require('./vpn-guard').ensure({
    nombre: options.vpn || process.env.TV_VPN || null,
    region,
    ambiente: features.map((feature) => tagInfo(feature.tags).environment).find(Boolean) || null,
    sinVpn: Boolean(options.sinVpn) || process.env.SIN_VPN === '1'
  });
  guard.watch((message) => console.log(`\n⚠ ${message}`));
  // 2) La app se borra e instala de nuevo en cada revisión (Android)
  let installed = null;
  if (platform === 'androidtv') installed = await prepareApp({ guard, apk: options.apk || process.env.ANDROID_APK, skip: options.sinReinstalar || process.env.ANDROID_REINSTALL === '0' });

  const { TvSession } = require('./session');
  const session = await TvSession.open();
  const runName = files.length === 1 ? features[0].name : path.basename(target);
  const vpn = guard.nombre ? { nombre: guard.nombre, region: guard.region, salida: guard.salida } : null;
  const evidence = new RunEvidence({ name: runName, file: files.length === 1 ? files[0] : target, platform, region, vpn });
  const accountLine = [
    process.env.TV_USER ? `cuenta ${process.env.TV_USER}` : '',
    process.env.TV_PAGO === '1' ? 'con método de pago' : process.env.TV_PAGO === '0' ? 'sin método de pago' : ''
  ].filter(Boolean).join(' · ');
  console.log(`Plataforma ${platform}${region ? ` · región ${region}` : ''}${accountLine ? ` · ${accountLine}` : ''}`);

  // Red + traza desde que la app está lista hasta el último escenario (una sola captura de suite).
  await session.beginRunCapture().catch((error) => console.log(`aviso: no pude iniciar la traza de corrida: ${error.message}`));

  const summary = [];
  let failed = 0;
  let index = 0;
  try {
    for (const feature of features) {
      console.log(`\nCaracterística: ${feature.name}`);
      const otherRegions = [...new Set(feature.scenarios.map((scenario) => tagInfo(scenario.tags).region).filter((code) => code && region && code !== region))];
      if (otherRegions.length) console.log(`  aviso: los escenarios son de ${otherRegions.join(', ')} y la corrida es ${region}`);
      for (const scenario of feature.scenarios) {
        index += 1;
        const info = tagInfo(scenario.tags);
        const plan = scenarioPlan(feature, scenario, platform);
        let finished;
        if (plan.status === 'run') {
          finished = await runScenario(session, feature, scenario, evidence.scenarioDir(index, scenario, info.tickets), guard);
        } else {
          console.log(`\n  Escenario: ${scenario.name}`);
          console.log(`    ○ ${plan.reason}`);
          for (const item of plan.pending || []) console.log(`      línea ${item.line}: ${item.text}`);
          finished = { status: plan.status, error: new Error(plan.reason), dir: null, steps: [], pending: plan.pending || null };
        }
        if (finished.status === 'failed' || finished.status === 'blocked') failed += 1;
        const failedStep = (finished.steps || []).find((step) => step.status === 'failed');
        const dir = evidence.addScenario({
          index,
          feature: feature.name,
          scenario,
          tickets: info.tickets,
          finished,
          failedStep: failedStep ? `${failedStep.keyword} ${failedStep.text}` : null,
          metrics: finished.android ? { menuTimes: finished.android.menuTimes, jank: finished.android.jank, crashes: finished.android.crashes } : null
        });
        summary.push({
          feature: feature.name,
          name: scenario.name,
          tickets: info.tickets,
          status: finished.status,
          failedStep: failedStep ? `${failedStep.keyword} ${failedStep.text}` : null,
          error: finished.error ? finished.error.message : null,
          dirName: dir ? path.basename(dir) : null
        });
      }
    }
  } finally {
    if (session.page && process.env.RETURN_HOME !== '0') {
      await session.goHome().catch((error) => console.log(`\nNo volví a la home: ${error.message}`));
    }
    let version = process.env.APP_VERSION || null;
    let device = session.version?.Browser || null;
    if (session.screens) {
      version = version || session.screens.version || (await session.driver.appInfo().catch(() => null))?.versionName || null;
      device = session.driver.describe().device?.model || device;
    }
    await session.endRunCapture(evidence.staging).catch((error) => console.log(`aviso: traza de suite: ${error.message}`));
    await session.disconnect();
    guard.stop();
    const record = evidence.finalize({ version, device });
    for (const item of summary) item.evidence = item.dirName ? `${record.ruta}/${item.dirName}` : null;

    await fs.mkdir(config.artifactsDir, { recursive: true });
    await fs.writeFile(
      path.join(config.artifactsDir, 'latest.json'),
      `${JSON.stringify({ kind: 'smoke', finishedAt: new Date().toISOString(), run: record.ruta, scenarios: summary }, null, 2)}\n`
    );
    const repeatsFile = await session.repeats.writeReport(new Date().toISOString().replace(/[:.]/g, '-'));

    const total = summary.length;
    const count = (status) => summary.filter((item) => item.status === status).length;
    console.log(`\n${total} escenario${total === 1 ? '' : 's'}: ${count('failed')} con falla, ${count('passed')} OK, ${count('blocked')} no concluyentes, ${count('pending')} pendientes de automatizar, ${count('skipped')} omitidos`);
    if (record.regionDetectada) {
      console.log(`Región: ${record.region}; la app respondió como ${record.regionDetectada}${record.regionCoincide ? '' : ' ⚠ no coincide: revisa la VPN'}`);
    }
    console.log(`Evidencia: ${record.ruta}`);
    console.log(`Reporte: ${record.resumen}`);
    if (repeatsFile) console.log(`Repeticiones: ${session.repeats.findings.length} · ${relative(repeatsFile)}`);
    if (session.screens) {
      const screens = Object.keys(session.screens.knowledge.data.screens).length;
      console.log(`Base de conocimiento: knowledge/androidtv.json (${screens} pantallas) y knowledge/journal/`);
    } else {
      console.log(`Base de conocimiento: ${relative(config.catalogPath)}`);
    }
  }

  if (failed > 0) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { parseArgs, inferPlatform, scenarioPlan, classifyFailure };
