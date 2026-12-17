const fs = require('fs/promises');
const path = require('path');
const config = require('./config');
const { createDriver } = require('./drivers');
const { KEYS } = require('./drivers/vidaa');
const { AndroidTvScreens } = require('./screens/androidtv');
const { ensureTracingStopped, startChromeTrace, writeChromeTrace } = require('./trace');
const { HarRecorder, writeHar } = require('./har');
const { ScreenRecorder } = require('./recorder');
const { analyzeFrames, judgePlayback } = require('./playback');
const { harToChls } = require('./charles');
const content = require('./content');
const { Journal, snapshot } = require('./journal');
const { RepeatWatch } = require('./repeats');
const { requirePayment, isAdminProfile } = require('./account');
const { NetCapture, hostFor } = require('./net-capture');
const {
  slug,
  norm,
  loadCatalog,
  saveCatalog,
  applyObservation,
  matchScreen,
  findLandmark,
  knownLandmarks,
  screenIdFromHash
} = require('./knowledge');

const NAV_SELECTOR = 'button.navfocus';
const ERROR_SELECTOR = '#player-error-screen-div';

function trackedLandmarks(catalog) {
  const tracked = [];
  for (const screen of Object.values(catalog.screens || {})) {
    for (const landmark of Object.values(screen.landmarks || {})) {
      tracked.push({
        selector: landmark.selector || '',
        text: landmark.text || ''
      });
    }
  }
  return tracked;
}

async function readPage(page, tracked) {
  return page.evaluate((trackedLandmarks) => {
    const normText = (value) => String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

    const shown = (el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none'
        && style.visibility !== 'hidden'
        && rect.width > 1
        && rect.height > 1;
    };

    const labelOf = (el) => String(el.innerText || el.getAttribute('aria-label') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);

    const selectorFor = (el) => {
      const tag = el.tagName.toLowerCase();
      const classes = String(el.className || '')
        .split(/\s+/)
        .filter((name) =>
          name
          && name !== 'focusable'
          && name !== 'focus'
          && name !== 'navActive'
          && /^[A-Za-z_][\w-]*$/.test(name)
        );
      const preferred = classes.find((name) => /nav|search|profile|watch|banner|rail|menu/i.test(name))
        || classes[0];
      if (preferred) return `${tag}.${preferred}`;
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return `#${el.id}`;
      return tag;
    };

    const describe = (el) => ({
      tag: el.tagName.toLowerCase(),
      selector: selectorFor(el),
      text: labelOf(el),
      focused: document.activeElement === el || el.classList.contains('navActive')
    });

    const elements = [];
    const seen = new Set();
    const push = (el) => {
      if (!el || !shown(el)) return;
      const item = describe(el);
      const key = `${item.selector}|${item.text}`;
      if (seen.has(key)) return;
      seen.add(key);
      elements.push(item);
    };

    const nodes = [...document.querySelectorAll('button, a, [role="button"], .focusable')];
    for (const el of nodes) {
      push(el);
      if (elements.length >= 50) break;
    }

    for (const landmark of trackedLandmarks || []) {
      const candidates = landmark.selector
        ? [...document.querySelectorAll(landmark.selector)]
        : nodes;
      const match = candidates.find((el) => {
        if (!shown(el)) return false;
        if (!landmark.text) return true;
        return normText(labelOf(el)).includes(normText(landmark.text));
      });
      push(match);
    }

    return {
      url: location.href,
      hash: location.hash,
      title: document.title,
      elements
    };
  }, tracked);
}

class TvSession {
  constructor(catalog, driver = createDriver()) {
    this.config = config;
    this.catalog = catalog;
    this.driver = driver;
    this.screens = driver.platform === 'androidtv' ? new AndroidTvScreens(this) : null;
    this.trace = null;
    this.har = null;
    this.recorder = null;
    this.shots = 0;
    this.playback = null;
    this.scenario = null;
    this.dir = null;
    this.observation = null;
    this.loggedConnection = false;
    this.journal = process.env.JOURNAL === '0' ? null : new Journal();
    this.repeats = new RepeatWatch();
    this.pendingKey = null;
    this.tested = new Map();
  }

  markTested(title, purpose) {
    if (!title) return;
    const key = norm(title);
    const purposes = this.tested.get(key) || new Set();
    purposes.add(purpose);
    this.tested.set(key, purposes);
  }

  wasTested(title, purpose) {
    const purposes = this.tested.get(norm(title || ''));
    return Boolean(purposes && (!purpose || purposes.has(purpose)));
  }

  async flushKey() {
    if (!this.pendingKey) return;
    const pending = this.pendingKey;
    this.pendingKey = null;
    await this.repeats.keyResult(this, pending.key, pending.from, await snapshot(this)).catch(() => {});
  }

  static async open() {
    const catalog = await loadCatalog(config.catalogPath);
    return new TvSession(catalog);
  }

  get platform() { return this.driver.platform; }
  get browser() { return this.driver.browser; }
  set browser(value) { this.driver.browser = value; }
  get page() { return this.driver.page; }
  set page(value) { this.driver.page = value; }
  get cdp() { return this.driver.cdp; }
  set cdp(value) { this.driver.cdp = value; }
  get endpoint() { return this.driver.endpoint; }
  get version() { return this.driver.version; }

  isDomPlatform() {
    return this.platform === 'vidaa' || this.platform === 'webos' || this.platform === 'tizen';
  }

  async connect(port) {
    let lastError;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const version = await this.driver.connect(port);
        const { target, browser } = this.driver.describe();
        this.catalog.cdp = target;
        this.catalog.browser = browser;
        if (!this.loggedConnection) {
          console.log(`${this.isDomPlatform() ? 'DevTools' : 'Dispositivo'} ${browser} en ${target}`);
          this.loggedConnection = true;
        }
        return version;
      } catch (error) {
        lastError = error;
        if (attempt < 3) {
          console.log(`aviso: conexión intento ${attempt}/3 falló (${error.message}); reintento…`);
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
          if (typeof this.driver.close === 'function') await this.driver.close().catch(() => {});
        }
      }
    }
    throw lastError;
  }

  async openPage() {
    if (!this.endpoint) await this.connect();
    const page = await this.driver.openPage();
    if (!this.loggedPage) {
      console.log(page ? `Página ${page.url()}` : `App ${this.driver.package}`);
      this.loggedPage = true;
    }
    return page;
  }

  async openApp() {
    if (this.screens) {
      await this.openPage();
      return this.screens.openApp();
    }
    return this.openPage();
  }

  androidOnly(what) {
    if (this.screens) return this.screens;
    const error = new Error(`"${what}" por ahora solo existe en Android TV`);
    error.skip = true;
    throw error;
  }

  async assertMenuLoad(name, seconds) {
    return this.androidOnly('carga del menú en segundos').assertMenuLoad(name, seconds);
  }

  async assertAppAlive() {
    return this.androidOnly('la app no se cerró').assertAppAlive();
  }

  async assertNoErrorScreen() {
    return this.androidOnly('pantalla de error').assertNoErrorScreen();
  }

  async assertCurrentScreen(name) {
    if (this.screens) return this.screens.assertCurrentScreen(name);
    this.requirePage();
    if (!this.hash().startsWith(`#/${name}`)) throw new Error(`Se esperaba la pantalla "${name}" y está en ${this.hash()}`);
  }

  requirePage() {
    if (!this.isDomPlatform()) {
      throw Object.assign(new Error(`Este paso lee el DOM (VIDAA/webOS) y todavía no está portado a ${this.platform}`), { pending: true });
    }
    if (!this.page) {
      throw new Error('No hay página de Claro Video abierta en la TV');
    }
  }

  // Una sola traza de red/rendimiento desde que abre la app hasta el fin de la suite (no por escenario).
  async beginRunCapture() {
    this.suiteCapture = true;
    if (!this.endpoint) await this.connect().catch(() => {});
    if (this.screens) {
      await this.openApp().catch(() => {});
      await this.startNetCapture({ clear: false });
      await this.startTrace().catch(() => {});
      console.log('Traza de corrida: red (.har/.chls) y Perfetto desde la apertura de la app hasta el final de la suite');
      return;
    }
    await this.openPage().catch(() => {});
    await this.startTrace().catch(() => {});
    console.log('Traza de corrida: HAR/DevTools desde la apertura de la app hasta el final de la suite');
  }

  async endRunCapture(dir) {
    if (!dir) return null;
    await fs.mkdir(dir, { recursive: true });
    const out = { network: null, trace: null, logcat: null };
    if (this.net) {
      try {
        const saved = await this.net.save(dir);
        out.network = {
          har: saved.har ? path.basename(saved.har) : null,
          chls: saved.chls ? path.basename(saved.chls) : null,
          chlsError: saved.chlsError || null,
          entries: saved.entries
        };
        console.log(`Traza de red de la suite: ${out.network.entries || 0} entradas → ${out.network.har || '—'}`);
      } catch (error) {
        out.network = { error: error.message };
      }
      await this.net.stop().catch(() => {});
      this.net = null;
      await this.driver.setProxy(null).catch(() => {});
    }
    if (this.har) {
      try {
        const log = await this.har.stop();
        const harPath = path.join(dir, 'network.har');
        await writeHar(harPath, log);
        out.network = { har: 'network.har', entries: log.entries?.length || 0 };
        if (process.env.CHARLES !== '0') {
          try {
            await harToChls(harPath);
            out.network.chls = 'network.chls';
          } catch (chlsError) {
            out.network.chlsError = chlsError.message;
          }
        }
        console.log(`Traza de red de la suite: ${out.network.entries} entradas → network.har`);
      } catch (error) {
        out.network = { error: error.message };
      }
      this.har = null;
    }
    if (this.screens && this.androidTrace) {
      this.androidTrace = false;
      const traced = await this.driver.stopTrace(dir).catch((error) => ({ error: error.message }));
      out.trace = traced.trace ? path.basename(traced.trace) : null;
      out.logcat = traced.logcat ? path.basename(traced.logcat) : null;
      out.traceError = traced.error || null;
    }
    if (this.trace) {
      const traceResult = await this.stopTrace().catch(() => null);
      if (traceResult?.events?.length) {
        const tracePath = path.join(dir, 'trace.json');
        await writeChromeTrace(tracePath, traceResult.events);
        out.trace = 'trace.json';
      }
    }
    this.suiteCapture = false;
    this.runCapture = out;
    return out;
  }

  async beginScenario(name, dir) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.scenario = name;
    this.dir = dir || path.join(config.artifactsDir, `${stamp}-${slug(name) || 'escenario'}`);
    this.shots = 0;
    this.playback = null;
    this.ficha = null;
    this.titleReview = null;
    this.searchState = null;
    this.menuTimes = null;
    this.traceWarning = null;
    this.pendingKey = null;
    this.repeats.beginScenario(name);
    await fs.mkdir(this.dir, { recursive: true });
    // Red/traza de rendimiento: a nivel de suite (beginRunCapture). Aquí solo video/capturas del escenario.
    if (this.screens) {
      if (!this.suiteCapture) {
        this.androidTrace = false;
        await this.startNetCapture({ clear: true });
        await this.startTrace().catch(() => {});
      }
      if (process.env.VIDEO !== '0') {
        await this.startRecording().catch((error) => console.log(`      aviso: no pude iniciar el video de pantalla: ${error.message}`));
      }
    } else if (!this.suiteCapture) {
      await this.startTrace().catch(() => {});
    }
  }

  // Traza de red (.har y .chls): proxy local. En modo suite no se limpia entre escenarios.
  async startNetCapture({ clear = true } = {}) {
    if (!this.screens || process.env.NET_CAPTURE === '0') return;
    if (!this.endpoint) await this.connect();
    if (this.netWarning) return;
    if (!this.net) {
      const host = hostFor(this.driver.serial);
      if (!host) {
        this.netWarning = `No encontré la IP de esta Mac en la red de la TV (${this.driver.serial}); sigo sin traza de red`;
        console.log(`      aviso: ${this.netWarning}`);
        return;
      }
      const deviceIp = String(this.driver.serial || '').split(':')[0];
      this.net = await new NetCapture({ allow: /^\d+\.\d+\.\d+\.\d+$/.test(deviceIp) ? [deviceIp] : [] }).start();
      await this.driver.setProxy(`${host}:${this.net.port}`);
      this.registerProxyCleanup();
    }
    if (clear) this.net.clear();
  }

  // Si el proceso se corta, la TV no se puede quedar apuntando a un proxy que ya no existe.
  registerProxyCleanup() {
    if (this.proxyCleanup) return;
    const { spawnSync } = require('child_process');
    const { adb, serial } = this.driver;
    this.proxyCleanup = () => {
      if (!this.net) return;
      spawnSync(adb, [...(serial ? ['-s', serial] : []), 'shell', 'settings', 'put', 'global', 'http_proxy', ':0'], { timeout: 8000 });
    };
    process.once('exit', this.proxyCleanup);
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => {
        this.proxyCleanup();
        process.exit(signal === 'SIGINT' ? 130 : 143);
      });
    }
  }

  async startTrace() {
    if (this.screens) {
      if (this.androidTrace || process.env.TRACE === '0') return;
      if (!this.endpoint) await this.connect();
      try {
        await this.driver.startTrace();
        this.androidTrace = true;
      } catch (error) {
        this.traceWarning = `No pude iniciar Perfetto: ${error.message}`;
        console.log(`      aviso: ${this.traceWarning}`);
      }
      return;
    }
    if (!this.page) await this.openPage();
    if (!this.har) {
      this.har = new HarRecorder(this.cdp, {
        pageUrl: this.page.url(),
        title: this.scenario || '',
        browser: { name: 'VIDAA Chromium', version: this.version?.Browser || '' }
      });
      await this.har.start();
    }
    if (process.env.TRACE === '0' || this.traceDisabled) return;
    if (this.trace) return;
    await ensureTracingStopped(this.cdp, Math.min(config.traceTimeout, 5000));
    try {
      this.trace = await startChromeTrace(this.cdp, {
        categories: config.categories,
        commandTimeout: config.traceTimeout,
        completeTimeout: config.traceTimeout
      });
    } catch (error) {
      this.trace = null;
      this.traceDisabled = true;
      this.traceWarning = `No pude iniciar la traza de DevTools: ${error.message}`;
      if (process.env.TRACE_REQUIRED === '1') throw new Error(this.traceWarning);
      console.log(`      aviso: ${this.traceWarning}; sigo solo con HAR`);
    }
  }

  async startRecording() {
    if (this.screens) {
      if (!this.endpoint) await this.connect();
      this.driver.startRecording();
      return;
    }
    if (this.recorder) return;
    if (!this.cdp) await this.openPage();
    const recorder = new ScreenRecorder(this.cdp);
    await recorder.start();
    this.recorder = recorder;
  }

  async stepShot(index, text) {
    if (!this.endpoint || !this.dir || process.env.STEP_SHOTS === '0') return null;
    if (this.isDomPlatform() && !this.cdp) return null;
    const shot = await this.driver.screenshot({ format: 'jpeg', quality: 70 });
    const name = `${String(index).padStart(2, '0')}-${slug(text).slice(0, 40) || 'paso'}.${shot.ext}`;
    await fs.mkdir(path.join(this.dir, 'pasos'), { recursive: true });
    await fs.writeFile(path.join(this.dir, 'pasos', name), shot.data);
    return path.join('pasos', name);
  }

  async namedShot(name) {
    if (this.isDomPlatform()) this.requirePage();
    this.shots += 1;
    const shot = await this.driver.screenshot({ format: 'png' });
    const file = `captura-${String(this.shots).padStart(2, '0')}-${slug(name) || 'captura'}.${shot.ext}`;
    await fs.writeFile(path.join(this.dir, file), shot.data);
    return file;
  }

  hash() {
    this.requirePage();
    return new URL(this.page.url()).hash;
  }

  async waitFor(check, timeoutMs, label) {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeoutMs) {
      last = await check();
      if (last) return last;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw new Error(`Tiempo agotado esperando ${label}`);
  }

  async activeText() {
    return this.page.evaluate((nav) => {
      const el = document.activeElement;
      if (!el) return { text: '', nav: false };
      return {
        text: String(el.innerText || '').replace(/\s+/g, ' ').trim() || el.querySelector('img')?.alt || '',
        nav: el.matches(nav)
      };
    }, NAV_SELECTOR);
  }

  async goHome() {
    if (this.screens) return this.screens.goHome();
    this.requirePage();
    for (let i = 0; i < 5 && !this.hash().startsWith('#/home'); i += 1) {
      const before = this.hash();
      await this.pressKey('Back');
      await this.waitFor(() => this.hash() !== before, 8000, 'que la tecla Atrás cambie de pantalla').catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (!this.hash().startsWith('#/home')) {
      throw new Error(`No pude volver a la home con la tecla Atrás. La TV está en ${this.hash()}`);
    }
  }

  async goToMenu(name) {
    if (this.screens) return this.screens.goToMenu(name);
    this.requirePage();
    const { resolveMenuName } = require('../knowledge/menus');
    const labels = await this.page.evaluate((nav) =>
      [...document.querySelectorAll(nav)].map((el) => String(el.innerText || '').trim() || el.querySelector('img')?.alt || '')
    , NAV_SELECTOR);
    const resolved = resolveMenuName(name, labels, { region: process.env.REGION, platform: this.platform });
    if (!resolved) {
      throw new Error(`No hay menú "${name}" (ni alias Claro TV / TV en vivo / Canales…). Menús: ${labels.filter(Boolean).join(', ')}`);
    }
    const wanted = norm(resolved);
    const target = labels.findIndex((label) => norm(label) === wanted);
    if (target < 0) {
      throw new Error(`No hay menú "${name}". Menús: ${labels.filter(Boolean).join(', ')}`);
    }

    let active = await this.activeText();
    const focusKey = () => this.page.evaluate(() => `${document.activeElement?.id}|${document.activeElement?.className}`);
    for (let i = 0, last = await focusKey(); i < 6 && !active.nav; i += 1) {
      await this.pressKey('ArrowUp');
      await new Promise((resolve) => setTimeout(resolve, 900));
      active = await this.activeText();
      const now = await focusKey();
      if (now === last) break;
      last = now;
    }
    if (!active.nav) {
      await this.page.evaluate((nav) => {
        const items = [...document.querySelectorAll(nav)];
        const item = items.find((el) => el.classList.contains('navActive')) || items[0];
        item?.scrollIntoView({ block: 'center' });
        item?.focus();
      }, NAV_SELECTOR);
      await new Promise((resolve) => setTimeout(resolve, 900));
      active = await this.activeText();
    }
    if (!active.nav) throw new Error('No pude subir el foco al menú principal');

    for (let i = 0; i < labels.length + 2 && norm(active.text) !== wanted; i += 1) {
      const current = labels.findIndex((label) => norm(label) === norm(active.text));
      await this.pressKey(current >= 0 && current > target ? 'ArrowLeft' : 'ArrowRight');
      await new Promise((resolve) => setTimeout(resolve, 900));
      active = await this.activeText();
    }
    if (norm(active.text) !== wanted) {
      throw new Error(`El foco quedó en "${active.text}" y no en "${name}"`);
    }

    const before = this.hash();
    const bodyBefore = await this.page.evaluate(() => document.body.innerText.slice(0, 600));
    await this.pressKey('Enter');
    await this.waitFor(async () => {
      if (this.hash() !== before) return true;
      return this.page.evaluate(({ nav, label, previous }) => {
        const normText = (value) => String(value || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase();
        const button = [...document.querySelectorAll(nav)].find((el) => normText(el.innerText || el.querySelector('img')?.alt) === label);
        return Boolean(button && button.classList.contains('navActive') && document.body.innerText.slice(0, 600) !== previous);
      }, { nav: NAV_SELECTOR, label: wanted, previous: bodyBefore });
    }, 15000, `que abra "${name}"`);
  }

  async tuneChannel(number) {
    this.requirePage();
    if (!this.hash().startsWith('#/livePlayer')) {
      throw new Error(`Para sintonizar hay que estar en el reproductor en vivo. La TV está en ${this.hash()}`);
    }
    const tuned = new RegExp(`(^|\\s)${number}(\\s|$)`);
    const screenText = () => this.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim());
    if (tuned.test(await screenText())) return;

    for (const digit of String(number)) {
      await this.pressKey(digit);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    await this.waitFor(async () => tuned.test(await screenText()), 15000, `que la TV muestre el canal ${number}`);
  }

  async readVideos() {
    return this.page.evaluate(() => [...document.querySelectorAll('video')].map((video) => {
      const rect = video.getBoundingClientRect();
      const quality = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        currentTime: video.currentTime,
        frames: quality ? quality.totalVideoFrames : null,
        dropped: quality ? quality.droppedVideoFrames : null,
        readyState: video.readyState,
        paused: video.paused,
        error: video.error ? video.error.code : null,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight
      };
    }));
  }

  async errorOnScreen() {
    return this.page.evaluate((selector) => {
      const el = document.querySelector(selector);
      if (!el) return '';
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || rect.height < 2) return '';
      return String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    }, ERROR_SELECTOR);
  }

  async checkPlayback(seconds) {
    this.requirePage();
    if (!Number.isFinite(seconds) || seconds < 2 || seconds > 30) {
      throw new Error('La revisión de reproducción dura entre 2 y 30 segundos');
    }
    const mark = this.har ? this.har.mark() : 0;
    const first = await this.readVideos();
    const frames = [];
    const samples = Math.max(3, Math.min(8, Math.round(seconds / 1.5) + 1));
    const started = Date.now();
    for (let i = 0; i < samples; i += 1) {
      const shot = await this.cdp.send('Page.captureScreenshot', { format: 'png' });
      frames.push(Buffer.from(shot.data, 'base64'));
      const due = started + ((i + 1) * seconds * 1000) / samples;
      const wait = due - Date.now();
      if (wait > 0 && i < samples - 1) await new Promise((resolve) => setTimeout(resolve, wait));
    }
    const remaining = started + seconds * 1000 - Date.now();
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    const last = await this.readVideos();
    const zones = analyzeFrames(frames);
    const network = this.har ? this.har.summary() : null;
    if (network) network.duringCheck = this.har.summary(this.har.since(mark)).media;
    const screenText = await this.errorOnScreen();
    const verdict = judgePlayback({ seconds, first, last, zones, network, screenText });

    const report = {
      checkedAt: new Date().toISOString(),
      hash: this.hash(),
      seconds,
      ...verdict,
      zones,
      video: { first, last },
      network
    };
    this.playback = report;
    if (this.dir) {
      await fs.writeFile(path.join(this.dir, 'reproduccion.json'), `${JSON.stringify(report, null, 2)}\n`);
      await fs.writeFile(path.join(this.dir, 'reproduccion-inicio.png'), frames[0]);
      await fs.writeFile(path.join(this.dir, 'reproduccion-fin.png'), frames[frames.length - 1]);
    }
    return report;
  }

  async assertPlayback(seconds) {
    const report = await this.checkPlayback(seconds);
    if (!report.playing) {
      throw new Error(`No hay reproducción (${report.verdict}): ${report.reasons.join('; ')}`);
    }
  }

  async focusedCard() {
    return this.page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      return {
        className: String(el.className || ''),
        text: String(el.innerText || '').replace(/\s+/g, ' ').trim()
      };
    });
  }

  async openFirstTitle() {
    this.requirePage();
    const card = /rail_block|vertical_block|image-layout|premium-carousel-image|toonical-block/;
    let focused = await this.focusedCard();
    for (let i = 0; i < 6 && !card.test(focused?.className || ''); i += 1) {
      await this.pressKey('ArrowDown');
      await new Promise((resolve) => setTimeout(resolve, 1000));
      focused = await this.focusedCard();
    }
    if (!card.test(focused?.className || '')) {
      throw new Error(`No llegué a ninguna tarjeta de contenido. El foco está en ${focused?.className || 'nada'}`);
    }
    await this.openFocusedTitle();
  }

  async openIncludedTitle(maxOpens = 6) {
    this.requirePage();
    const memory = await this.loadRentalMemory();
    const skip = new Set([
      ...[...this.tested.entries()].filter(([, purposes]) => purposes.has('reproduccion')).map(([key]) => key),
      ...Object.entries(memory.titles).filter(([, item]) => item.rentedAt || item.status === 'alquilable').map(([key]) => key)
    ]);
    const candidates = await this.page.evaluate(() => [...document.querySelectorAll('button.rail_block, button.vertical_block')]
      .filter((el) => el.id && !el.querySelector('.rental-badge-text, .rental-badge-image'))
      .map((el) => ({ id: el.id, title: String(el.textContent || '').replace(/\s+/g, ' ').replace(/\.\.\.$/, '').trim() })));
    const skipped = [];
    let opens = 0;
    for (const card of candidates) {
      if (opens >= maxOpens) break;
      if (card.title && [...skip].some((known) => known.startsWith(norm(card.title)))) continue;
      const focused = await this.page.evaluate((id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        el.focus();
        return document.activeElement === el;
      }, card.id);
      if (!focused) continue;
      opens += 1;
      await this.openFocusedTitle();
      await this.waitFor(async () => (await this.page.evaluate(content.readFicha)).buttons.length > 0, 8000, 'los botones de la ficha').catch(() => {});
      const ficha = await this.readFicha();
      const playable = ficha.buttons.some((label) => /reproducir|continuar/i.test(label));
      if (playable && !this.hasClearRentOffer(ficha) && !skip.has(norm(ficha.title))) return ficha;
      skip.add(norm(ficha.title));
      skipped.push(`${ficha.title} (${playable ? 'ya probado o rentado' : ficha.buttons.join(', ') || 'sin botones'})`);
      const back = this.hash();
      await this.pressKey('Back');
      await this.waitFor(() => this.hash() !== back, 8000, 'volver de la ficha').catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error(`No encontré un título incluido sin probar (abrí ${opens} fichas). Revisados: ${skipped.join('; ') || 'ninguno'}`);
  }

  async openFocusedTitle() {
    const before = this.hash();
    const hadFicha = Boolean((await this.page.evaluate(content.readFicha)).title);
    await this.pressKey('Enter');
    const ficha = await this.waitFor(async () => {
      const hash = this.hash();
      if (!/^#\/(movies|series)/.test(hash)) return null;
      if (hash === before && hadFicha) return null;
      const read = await this.page.evaluate(content.readFicha);
      return read.title ? read : null;
    }, 25000, 'que abra la ficha');
    await this.repeats.fichaOpened(this, ficha.title);
    return ficha;
  }

  async openTitle(name) {
    this.requirePage();
    const found = await this.page.evaluate((wanted) => {
      const normText = (value) => String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const target = normText(wanted);
      const cards = [...document.querySelectorAll('button.focusable')];
      const card = cards.find((el) => {
        const label = normText(el.innerText);
        const alts = [...el.querySelectorAll('img')].map((img) => normText(img.alt));
        return label.includes(target) || alts.some((alt) => alt.includes(target));
      });
      if (!card) return false;
      card.scrollIntoView({ block: 'center', inline: 'center' });
      card.focus();
      return document.activeElement === card;
    }, name);
    if (!found) throw new Error(`No encontré el título "${name}" en la pantalla`);
    await this.openFocusedTitle();
  }

  async readFicha() {
    this.requirePage();
    const ficha = await this.page.evaluate(content.readFicha);
    if (!ficha.title) {
      throw new Error(`No estoy en una ficha. La TV está en ${this.hash()}`);
    }
    const allText = [ficha.title, ficha.originalTitle, ficha.genre, ficha.year, ficha.rating,
      ficha.duration, ficha.description, ...ficha.buttons, ...ficha.priceTexts, ...ficha.badges];
    const priceMatches = allText
      .map((text) => (text || '').match(content.PRICE))
      .filter(Boolean)
      .map((match) => match[0]);
    ficha.prices = [...new Set([...ficha.prices, ...priceMatches])];
    ficha.access = ficha.prices.length
      ? 'pago'
      : (ficha.buttons.some((label) => /reproducir|continuar|ver/i.test(label)) ? 'incluido' : 'desconocido');
    ficha.readAt = new Date().toISOString();
    this.ficha = ficha;
    await this.rememberFicha(ficha);
    return ficha;
  }

  async rememberFicha(ficha) {
    const file = path.join(config.root, 'knowledge', 'fichas.json');
    let store = { titles: {} };
    try {
      store = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {}
    store.titles = store.titles || {};
    const previous = store.titles[ficha.title];
    store.titles[ficha.title] = {
      ...ficha,
      firstSeenAt: previous?.firstSeenAt || ficha.readAt,
      priceChanged: Boolean(previous && JSON.stringify(previous.prices) !== JSON.stringify(ficha.prices)),
      previousPrices: previous && JSON.stringify(previous.prices) !== JSON.stringify(ficha.prices)
        ? previous.prices
        : previous?.previousPrices
    };
    store.updatedAt = ficha.readAt;
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, `${JSON.stringify(store, null, 2)}\n`);
    await fs.rename(tmp, file);
  }

  fichaProblems(ficha) {
    const problems = [];
    for (const [field, label] of [
      ['title', 'título'],
      ['year', 'año'],
      ['duration', 'duración'],
      ['rating', 'clasificación'],
      ['description', 'sinopsis']
    ]) {
      if (!ficha[field]) problems.push(`falta ${label}`);
    }
    if (ficha.year && !/^(19|20)\d{2}$/.test(ficha.year)) problems.push(`año raro "${ficha.year}"`);
    if (ficha.duration && !/\d+\s*(h|min)/i.test(ficha.duration)) problems.push(`duración rara "${ficha.duration}"`);
    if (ficha.description && ficha.description.length < 20) problems.push(`sinopsis muy corta "${ficha.description}"`);
    if (!ficha.buttons.length) problems.push('no hay botones de acción');
    for (const text of [ficha.title, ficha.originalTitle, ficha.genre, ficha.description, ...ficha.buttons]) {
      const reasons = content.brokenReasons(text || '');
      if (reasons.length) problems.push(`texto roto (${reasons.join(', ')}): "${text.slice(0, 60)}"`);
    }
    return problems;
  }

  async assertFichaComplete() {
    const ficha = await this.readFicha();
    this.markTested(ficha.title, 'ficha');
    const problems = this.fichaProblems(ficha);
    if (problems.length) {
      throw new Error(`La ficha de "${ficha.title}" tiene problemas: ${problems.join('; ')}`);
    }
  }

  async assertFichaHasPrice() {
    const ficha = await this.readFicha();
    if (!ficha.prices.length) {
      throw new Error(`La ficha de "${ficha.title}" no muestra precio. Botones: ${ficha.buttons.join(', ') || 'ninguno'}`);
    }
  }

  async assertFichaPrice(expected) {
    const ficha = await this.readFicha();
    const clean = (value) => String(value).replace(/\s+/g, '').toLowerCase();
    if (!ficha.prices.some((price) => clean(price) === clean(expected))) {
      throw new Error(`La ficha de "${ficha.title}" muestra ${ficha.prices.join(', ') || 'ningún precio'} y no "${expected}"`);
    }
  }

  async assertFichaButton(label) {
    const ficha = await this.readFicha();
    if (!ficha.buttons.some((button) => norm(button) === norm(label))) {
      throw new Error(`La ficha de "${ficha.title}" no tiene el botón "${label}". Tiene: ${ficha.buttons.join(', ')}`);
    }
  }

  async reviewTitles(count) {
    this.requirePage();
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      throw new Error('Se revisan entre 1 y 20 títulos');
    }
    const report = [];
    const alreadyTested = [];
    await this.openFirstTitle();
    for (let index = 0, attempts = 0; report.length < count && attempts < count + 6; attempts += 1) {
      if (attempts > 0) {
        await this.pressKey('ArrowRight');
        await new Promise((resolve) => setTimeout(resolve, 1200));
        await this.openFocusedTitle();
      }
      const ficha = await this.readFicha();
      if (this.wasTested(ficha.title, 'ficha')) {
        alreadyTested.push(ficha.title);
        const back = this.hash();
        await this.pressKey('Back');
        await this.waitFor(() => this.hash() !== back, 10000, 'volver de la ficha');
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      this.markTested(ficha.title, 'ficha');
      index += 1;
      const problems = this.fichaProblems(ficha);
      const shot = await this.namedShot(`ficha-${index}-${ficha.title}`);
      report.push({
        position: index,
        title: ficha.title,
        year: ficha.year,
        duration: ficha.duration,
        rating: ficha.rating,
        access: ficha.access,
        prices: ficha.prices,
        buttons: ficha.buttons,
        problems,
        screenshot: shot
      });
      const before = this.hash();
      await this.pressKey('Back');
      await this.waitFor(() => this.hash() !== before, 10000, 'volver de la ficha');
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    this.titleReview = report;
    if (this.dir) {
      await fs.writeFile(path.join(this.dir, 'fichas.json'), `${JSON.stringify(report, null, 2)}\n`);
    }
    const titles = [...report.map((item) => item.title), ...alreadyTested];
    const repeated = alreadyTested.filter((title, i) => alreadyTested.indexOf(title) !== i);
    if (report.length < count) {
      throw new Error(`Solo encontré ${report.length} de ${count} fichas nuevas; ya probadas en esta corrida: ${[...new Set(alreadyTested)].join(', ')}`);
    }
    const failing = report.filter((item) => item.problems.length);
    const messages = failing.map((item) => `${item.position}. "${item.title}": ${item.problems.join(', ')}`);
    if (repeated.length) messages.push(`la flecha derecha no avanzó: se repitió ${[...new Set(repeated)].join(', ')}`);
    if (messages.length) throw new Error(`Fichas con problemas: ${messages.join(' | ')}`);
  }

  async assertNoBrokenText() {
    this.requirePage();
    const texts = await this.page.evaluate(content.readTexts);
    const broken = texts
      .map((item) => ({ ...item, reasons: content.brokenReasons(item.text) }))
      .filter((item) => item.reasons.length);
    if (this.dir) {
      await fs.writeFile(path.join(this.dir, 'textos.json'), `${JSON.stringify({ hash: this.hash(), texts, broken }, null, 2)}\n`);
    }
    if (broken.length) {
      const sample = broken.slice(0, 5).map((item) => `"${item.text.slice(0, 50)}" (${item.reasons.join(', ')})`);
      throw new Error(`${broken.length} textos rotos en pantalla: ${sample.join('; ')}`);
    }
  }

  async assertImagesLoaded() {
    this.requirePage();
    let images = await this.page.evaluate(content.readImages);
    for (let i = 0; i < 10 && images.pending > 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      images = await this.page.evaluate(content.readImages);
    }
    if (this.dir) {
      await fs.writeFile(path.join(this.dir, 'imagenes.json'), `${JSON.stringify({ hash: this.hash(), ...images }, null, 2)}\n`);
    }
    const problems = [];
    if (images.broken.length) {
      problems.push(`${images.broken.length} imágenes rotas (${images.broken.slice(0, 3).map((img) => img.src.split('?')[0].split('/').pop()).join(', ')})`);
    }
    if (images.pending) problems.push(`${images.pending} imágenes no terminaron de cargar en 10 s`);
    if (images.emptyCards.length) {
      problems.push(`${images.emptyCards.length} de ${images.cards} tarjetas visibles sin imagen (${images.emptyCards.slice(0, 3).join(', ')})`);
    }
    if (problems.length) throw new Error(problems.join('; '));
  }

  async play() {
    this.requirePage();
    if (await this.onRentalConfirmation()) {
      this.markTested(this.rental?.title || this.ficha?.title, 'reproduccion');
      const confirmed = await this.clickButtonText(/^reproducir$/i);
      await this.waitFor(() => this.hash().startsWith('#/vodPlayer'), 20000, `que "${confirmed}" abra el reproductor`);
      return;
    }
    const label = await this.page.evaluate(() => {
      const shown = (el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
      };
      const button = [...document.querySelectorAll('button.button-icons, button.button-subscription-icons')]
        .filter(shown)
        .find((el) => /reproducir|continuar|ver desde|ver ahora|ver gratis/i.test(el.innerText || ''));
      if (!button) return null;
      button.focus();
      return String(button.innerText || '').replace(/\s+/g, ' ').trim();
    });
    if (!label) {
      const ficha = await this.page.evaluate(content.readFicha);
      throw new Error(`La ficha no tiene botón para reproducir. Botones: ${ficha.buttons.join(', ') || 'ninguno'}`);
    }
    this.markTested(this.ficha?.title, 'reproduccion');
    await this.pressKey('Enter');
    await this.waitFor(async () => {
      if (this.hash().startsWith('#/vodPlayer')) return true;
      if (await this.onResumeDialog()) {
        this.resumeDialog = true;
        await this.clickButtonText(/^desde el principio$/i, 5000).catch(() => null);
      }
      return false;
    }, 25000, `que "${label}" abra el reproductor`);
  }

  async onResumeDialog() {
    return /contin[uú]a con tu reproducci[oó]n/i.test(await this.page.evaluate(() => document.body.innerText.slice(0, 300)));
  }

  async goToSearch() {
    this.requirePage();
    if (this.hash().startsWith('#/search')) return;
    let active = await this.activeText();
    for (let i = 0; i < 6 && !active.nav; i += 1) {
      await this.pressKey('ArrowUp');
      await new Promise((resolve) => setTimeout(resolve, 900));
      active = await this.activeText();
    }
    let onSearch = false;
    for (let i = 0; i < 8; i += 1) {
      onSearch = await this.page.evaluate(() => document.activeElement?.matches('button.search-Icon'));
      if (onSearch) break;
      await this.pressKey('ArrowLeft');
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    if (!onSearch) throw new Error('No pude llevar el foco a la lupa del buscador');
    await this.pressKey('Enter');
    await this.waitFor(() => this.hash().startsWith('#/search'), 15000, 'que abra el buscador');
  }

  async search(query) {
    await this.goToSearch();
    await this.waitFor(async () => (await this.page.evaluate(content.readSearch)).query !== null, 10000, 'el campo de búsqueda');
    const current = await this.page.evaluate(content.readSearch);
    if (current.query) {
      const cleared = await this.page.evaluate(() => {
        const button = document.getElementById('clBtn');
        if (!button) return false;
        button.click();
        return true;
      });
      if (!cleared) throw new Error(`El buscador ya tiene "${current.query}" y no encontré el botón para vaciarlo`);
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    for (const char of query) {
      const typed = await this.page.evaluate(content.typeOnKeyboard, char);
      if (!typed.ok) {
        throw new Error(`El teclado en pantalla no tiene "${char}". Teclas: ${typed.keys.join(' ')}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const typedQuery = (await this.page.evaluate(content.readSearch)).query || '';
    if (norm(typedQuery) !== norm(query)) {
      throw new Error(`Escribí "${query}" y el campo quedó con "${typedQuery}"`);
    }
    let state;
    let previous = null;
    let stableSince = 0;
    const started = Date.now();
    await this.waitFor(async () => {
      state = await this.page.evaluate(content.readSearch);
      const signature = JSON.stringify([state.noMatches, state.results.map((item) => item.title)]);
      if (signature !== previous) {
        previous = signature;
        stableSince = Date.now();
      }
      const settled = !state.loading && Date.now() - stableSince >= 3000;
      return settled && (state.results.length > 0 || state.noMatches || Date.now() - started > 8000);
    }, 30000, `los resultados de "${query}"`);
    this.searchState = state;
    if (this.dir) {
      await fs.writeFile(path.join(this.dir, 'busqueda.json'), `${JSON.stringify({ query, ...state }, null, 2)}\n`);
    }
    return state;
  }

  async assertSearchResults(min = 1) {
    const state = this.searchState || await this.page.evaluate(content.readSearch);
    if (state.results.length < min) {
      throw new Error(`La búsqueda "${state.query}" trajo ${state.results.length} resultados. Pantalla: ${state.text.slice(0, 160)}`);
    }
  }

  async assertSearchContains(title) {
    const state = this.searchState || await this.page.evaluate(content.readSearch);
    if (!state.results.some((item) => norm(item.title).includes(norm(title)))) {
      const seen = state.results.map((item) => item.title).filter(Boolean).slice(0, 8).join(', ');
      throw new Error(`La búsqueda "${state.query}" no trae "${title}". Trae: ${seen || 'nada'}`);
    }
  }

  async assertSearchEmpty() {
    const state = this.searchState || await this.page.evaluate(content.readSearch);
    if (state.results.length) {
      throw new Error(`La búsqueda "${state.query}" debía venir vacía y trajo ${state.results.length} resultados`);
    }
  }

  async stopTrace() {
    let result = null;
    if (this.trace) {
      const running = this.trace;
      this.trace = null;
      result = await running.stop();
    }
    if (this.cdp) await ensureTracingStopped(this.cdp, config.traceTimeout);
    return result;
  }

  async capture() {
    this.requirePage();
    const observation = await readPage(this.page, trackedLandmarks(this.catalog));
    observation.capturedAt = new Date().toISOString();
    this.observation = observation;
    return observation;
  }

  preview(observation = this.observation) {
    const texts = (observation?.elements || [])
      .map((item) => item.text)
      .filter(Boolean)
      .slice(0, 12);
    return texts.length
      ? `Textos visibles: ${texts.join(' | ')}`
      : 'No hay textos visibles en el recorte de la pantalla.';
  }

  async isVisible(landmark) {
    this.requirePage();
    if (!landmark.selector && !landmark.text) {
      throw new Error(`El punto "${landmark.id}" no tiene selector ni texto`);
    }

    try {
      return await this.page.evaluate(({ selector, text }) => {
        const normText = (value) => String(value || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const nodes = selector
          ? [...document.querySelectorAll(selector)]
          : [...document.querySelectorAll('button, a, [role="button"], .focusable')];
        return nodes.some((el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const shown = style.display !== 'none'
            && style.visibility !== 'hidden'
            && rect.width > 1
            && rect.height > 1;
          if (!shown) return false;
          if (!text) return true;
          const content = normText(el.innerText || el.getAttribute('aria-label'));
          return content.includes(normText(text));
        });
      }, {
        selector: landmark.selector || '',
        text: landmark.text || ''
      });
    } catch (error) {
      throw new Error(`No pude buscar el punto "${landmark.id}": ${error.message}`);
    }
  }

  async assertTitle() {
    this.requirePage();
    const title = (await this.page.title()).trim();
    if (!title) throw new Error('La página no tiene título');
  }

  async assertUrlIncludes(fragment) {
    this.requirePage();
    if (this.page.refreshUrl) await this.page.refreshUrl().catch(() => {});
    const url = this.page.url();
    if (!url.includes(fragment)) {
      throw new Error(`La dirección no contiene "${fragment}". Está en ${url}`);
    }
  }

  async assertText(text) {
    if (this.screens) return this.screens.assertText(text);
    const observation = await this.capture();
    const inElements = (observation.elements || [])
      .some((item) => norm(item.text).includes(norm(text)));
    const inBody = norm(await this.page.evaluate(() => document.body.innerText))
      .includes(norm(text));
    if (!inElements && !inBody) {
      throw new Error(`No veo el texto "${text}". ${this.preview(observation)}`);
    }
  }

  async assertLandmark(token) {
    const found = findLandmark(this.catalog, token);
    if (!found) {
      throw new Error(
        `No existe el punto "${token}". Puntos: ${knownLandmarks(this.catalog).join(', ')}`
      );
    }
    const visible = await this.isVisible({ ...found.landmark, id: found.id });
    if (!visible) {
      throw new Error(
        `No está visible el punto "${found.id}" (${found.landmark.selector || 'sin selector'}, "${found.landmark.text || ''}"). ${await this.failurePreview()}`
      );
    }
  }

  async failurePreview() {
    try {
      return this.preview(await this.capture());
    } catch (error) {
      return error.message;
    }
  }

  async assertScreen(screenId) {
    const screen = this.catalog.screens?.[screenId];
    if (!screen) {
      throw new Error(`No existe la pantalla "${screenId}" en la base de conocimiento`);
    }

    this.requirePage();
    const url = this.page.url();
    if (screen.urlIncludes && !url.includes(screen.urlIncludes)) {
      throw new Error(
        `La pantalla "${screenId}" espera una dirección con "${screen.urlIncludes}" y la TV está en ${url}`
      );
    }
    if (screen.hashIncludes && !url.includes(screen.hashIncludes)) {
      throw new Error(
        `La pantalla "${screenId}" espera la ruta "${screen.hashIncludes}" y la TV está en ${url}`
      );
    }

    for (const [id, landmark] of Object.entries(screen.landmarks || {})) {
      if (landmark.required === false) continue;
      const visible = await this.isVisible({ ...landmark, id });
      if (!visible) {
        throw new Error(
          `En la pantalla "${screenId}" no está visible el punto "${id}". ${await this.failurePreview()}`
        );
      }
    }
  }

  async updateScreen(screenId) {
    const observation = await this.capture();
    const screen = applyObservation(this.catalog, screenId, observation);
    this.catalog.cdp = this.endpoint || this.catalog.cdp;
    this.catalog.browser = this.version?.Browser || this.catalog.browser;
    this.catalog.updatedAt = observation.capturedAt;
    await saveCatalog(config.catalogPath, this.catalog);
    return screen;
  }

  async remember(text, id) {
    await this.assertText(text);
    const observation = this.observation || await this.capture();
    const matched = matchScreen(this.catalog, observation);
    const screenId = matched?.id || screenIdFromHash(observation.hash);
    if (!this.catalog.screens[screenId]) {
      applyObservation(this.catalog, screenId, observation);
    }

    const landmarkId = slug(id);
    if (!landmarkId) throw new Error(`No pude usar "${id}" como id de punto`);
    const element = (observation.elements || [])
      .find((item) => norm(item.text).includes(norm(text)));
    const current = this.catalog.screens[screenId].landmarks[landmarkId] || {};
    this.catalog.screens[screenId].landmarks[landmarkId] = {
      ...current,
      text,
      selector: element?.selector || current.selector || '',
      required: current.required !== false,
      source: 'gherkin',
      present: true,
      lastCheckedAt: observation.capturedAt
    };
    this.catalog.updatedAt = observation.capturedAt;
    await saveCatalog(config.catalogPath, this.catalog);
  }

  async pressLandmark(token) {
    const found = findLandmark(this.catalog, token);
    if (!found) {
      throw new Error(
        `No existe el punto "${token}". Puntos: ${knownLandmarks(this.catalog).join(', ')}`
      );
    }

    this.requirePage();
    const clicked = await this.page.evaluate(({ selector, text }) => {
      const normText = (value) => String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const nodes = selector
        ? [...document.querySelectorAll(selector)]
        : [...document.querySelectorAll('button, a, [role="button"], .focusable')];
      const target = nodes.find((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const shown = style.display !== 'none'
          && style.visibility !== 'hidden'
          && rect.width > 1
          && rect.height > 1;
        if (!shown) return false;
        if (!text) return true;
        return normText(el.innerText || el.getAttribute('aria-label')).includes(normText(text));
      });
      if (!target) return false;
      target.click();
      return true;
    }, {
      selector: found.landmark.selector || '',
      text: found.landmark.text || ''
    });

    if (!clicked) {
      throw new Error(`No pude pulsar el punto "${found.id}"`);
    }
  }

  async pressKey(name) {
    const keys = this.driver.keys;
    if (keys[name] === undefined) {
      throw new Error(`Tecla desconocida "${name}". Usa: ${Object.keys(keys).join(', ')}`);
    }
    if (this.isDomPlatform() ? !this.cdp : !this.endpoint) await this.openPage();
    if (this.journal) await this.journal.keyBefore(this, name);
    const from = await snapshot(this);
    if (this.pendingKey) {
      const pending = this.pendingKey;
      await this.repeats.keyResult(this, pending.key, pending.from, from).catch(() => {});
    }
    this.pendingKey = { key: name, from };
    await this.driver.pressKey(name);
    if (this.screens) {
      await new Promise((resolve) => setTimeout(resolve, Number(process.env.KEY_DELAY_MS || 450)));
      await this.screens.state().catch(() => {});
    }
  }

  async focusById(id, timeoutMs = 10000) {
    const focus = () => this.page.evaluate((target) => {
      const el = document.getElementById(target);
      if (!el) return false;
      el.focus();
      return document.activeElement === el;
    }, id);
    await this.waitFor(focus, timeoutMs, `el elemento #${id} en ${this.hash()}`);
  }

  async focusInput(id, timeoutMs = 10000) {
    await this.waitFor(() => this.page.evaluate((target) => {
      const input = document.getElementById(target);
      if (!input || input.tagName !== 'INPUT') return false;
      input.focus();
      input.select();
      return document.activeElement === input;
    }, id), timeoutMs, `el campo #${id}`);
  }

  async typeIntoFocused(text) {
    await this.driver.typeText(text);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  async screenText() {
    return this.driver.screenText();
  }

  async login(email, password) {
    if (this.screens) return this.screens.login(email, password);
    this.requirePage();
    const secret = password ?? process.env.TV_PASSWORD;
    if (!secret) throw new Error('Falta la contraseña: define TV_PASSWORD');
    if (/^#\/(home|watchprofile|videoTutorial|prewelcome)/.test(this.hash())) {
      this.loginSkipped = true;
      return;
    }

    if (this.hash().startsWith('#/loginpassword')) {
      await this.pressKey('Back');
      await this.waitFor(() => !this.hash().startsWith('#/loginpassword'), 8000, 'salir del campo de contraseña');
    }
    if (this.hash().startsWith('#/landing')) {
      await this.focusById('signinId');
      await this.pressKey('Enter');
      await this.waitFor(() => this.hash().startsWith('#/signin'), 10000, 'la pantalla de inicio de sesión');
    }
    if (this.hash().startsWith('#/signin')) {
      await this.focusById('email');
      await this.pressKey('Enter');
      await this.waitFor(() => this.hash().startsWith('#/loginmail'), 10000, 'el campo de correo');
    }
    if (!this.hash().startsWith('#/loginmail')) {
      throw new Error(`Para iniciar sesión la app debe estar en la pantalla de entrada. Está en ${this.hash()}`);
    }
    await this.focusInput('emailAddress');
    await this.typeIntoFocused(email);
    await this.focusById('registernext');
    await this.pressKey('Enter');
    await this.waitFor(() => this.hash().startsWith('#/loginpassword'), 10000, 'el campo de contraseña');
    await this.focusInput('password');
    await this.typeIntoFocused(secret);
    await this.focusById('signin');
    await this.pressKey('Enter');
    await this.waitFor(() => this.hash().startsWith('#/signin'), 10000, 'volver al formulario');

    await this.focusById('signid');
    await this.pressKey('Enter');
    let errorText = '';
    await this.waitFor(async () => {
      if (!/^#\/(signin|login)/.test(this.hash())) return true;
      const text = await this.screenText();
      const match = text.match(/(La contraseña no es válida[^.]*\.|[^.]*no (es|son) válid[oa]s?[^.]*\.|[^.]*incorrect[oa][^.]*\.)/i);
      if (match) {
        errorText = match[0].trim();
        return true;
      }
      return false;
    }, 30000, 'el resultado del inicio de sesión');
    if (errorText) throw new Error(`La app rechazó el inicio de sesión: "${errorText}"`);
  }

  async requireLoggedOut() {
    if (this.screens) return this.screens.requireLoggedOut();
    this.requirePage();
    if (/^#\/(home|watchprofile|videoTutorial|movies|series|livePlayer|vodPlayer|search)/.test(this.hash())) {
      const error = new Error(`La app ya tiene sesión iniciada (${this.hash()}); este escenario necesita la pantalla de entrada`);
      error.skip = true;
      throw error;
    }
  }

  async loadRentalMemory() {
    const file = path.join(config.root, 'knowledge', 'rentas.json');
    let memory = { titles: {}, cards: {} };
    try {
      memory = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {}
    memory.titles = memory.titles || {};
    memory.cards = memory.cards || {};
    try {
      const fichas = JSON.parse(await fs.readFile(path.join(config.root, 'knowledge', 'fichas.json'), 'utf8')).titles || {};
      for (const [title, ficha] of Object.entries(fichas)) {
        if (memory.titles[norm(title)]) continue;
        const hasPlay = (ficha.buttons || []).some((label) => /reproducir|continuar/i.test(label));
        if (hasPlay && !this.hasClearRentOffer(ficha)) {
          memory.titles[norm(title)] = { title, status: 'ya alquilado', buttons: ficha.buttons, at: ficha.readAt };
        }
      }
    } catch {}
    return memory;
  }

  async saveRentalMemory(memory) {
    const file = path.join(config.root, 'knowledge', 'rentas.json');
    memory.updatedAt = new Date().toISOString();
    await fs.writeFile(`${file}.tmp`, `${JSON.stringify(memory, null, 2)}\n`);
    await fs.rename(`${file}.tmp`, file);
  }

  async focusRentalCard(skipIds, skipTitles) {
    return this.page.evaluate(({ ids, titles }) => {
      const normText = (value) => String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const titleOf = (el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('.rental-badges, .rental-badge-text').forEach((badge) => badge.remove());
        return String(clone.textContent || '').replace(/\s+/g, ' ').replace(/\.\.\.$/, '').trim();
      };
      const cards = [...document.querySelectorAll('button.rail_block, button.vertical_block')]
        .filter((el) => el.querySelector('.rental-badge-text, .rental-badge-image'));
      for (const el of cards) {
        const id = `${location.hash}#${el.id || el.dataset.testid || ''}`;
        const title = titleOf(el);
        if (ids.includes(id)) continue;
        if (title && titles.some((known) => known.startsWith(normText(title)) || normText(title).startsWith(known))) continue;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        el.focus();
        if (document.activeElement === el) return { id, title };
      }
      return null;
    }, { ids: [...skipIds], titles: [...skipTitles] });
  }

  rentButtonLabels(ficha) {
    return (ficha.buttons || []).filter((label) => /alquilar|rentar/i.test(label));
  }

  priceTextsHaveCurrency(ficha) {
    return (ficha.priceTexts || []).some((text) => content.PRICE.test(text || ''));
  }

  hasClearRentOffer(ficha) {
    const rentButtons = this.rentButtonLabels(ficha);
    if (!rentButtons.length) return false;
    if (ficha.prices?.length) return true;
    if (this.priceTextsHaveCurrency(ficha)) return true;
    if (rentButtons.some((label) => content.PRICE.test(label))) return true;
    return false;
  }

  rentalFichaSkipReason(ficha) {
    const hasRent = this.rentButtonLabels(ficha).length > 0;
    const hasPlay = (ficha.buttons || []).some((label) => /reproducir|continuar/i.test(label));
    if (this.hasClearRentOffer(ficha)) return null;
    if (hasPlay || hasRent) return 'ya alquilado';
    return 'sin oferta de alquiler';
  }

  async openRentalTitle(maxMoves = 30, maxOpens = 8) {
    requirePayment();
    this.requirePage();
    const memory = await this.loadRentalMemory();
    const skipTitles = new Set(Object.entries(memory.titles)
      .filter(([, item]) => item.status !== 'alquilable')
      .map(([key]) => key));
    const skipIds = new Set(Object.entries(memory.cards)
      .filter(([, key]) => skipTitles.has(key))
      .map(([id]) => id));
    const openedThisRun = new Set();
    const skipped = [];
    let opens = 0;
    let stuck = 0;
    for (let moves = 0; moves <= maxMoves && opens < maxOpens;) {
      const card = await this.focusRentalCard(skipIds, skipTitles);
      if (!card) {
        if (moves === maxMoves || stuck >= 3) break;
        const before = await this.page.evaluate(() => `${location.hash}|${document.activeElement?.id || ''}|${document.querySelectorAll('button.focusable').length}`);
        await this.pressKey('ArrowDown');
        await new Promise((resolve) => setTimeout(resolve, 1200));
        const after = await this.page.evaluate(() => `${location.hash}|${document.activeElement?.id || ''}|${document.querySelectorAll('button.focusable').length}`);
        stuck = before === after ? stuck + 1 : 0;
        moves += 1;
        continue;
      }
      skipIds.add(card.id);
      opens += 1;
      await this.openFocusedTitle();
      const ficha = await this.waitFor(async () => {
        const read = await this.page.evaluate(content.readFicha);
        return read.title && read.buttons.length ? read : null;
      }, 8000, 'los botones de la ficha').catch(() => null) || await this.page.evaluate(content.readFicha);
      const full = ficha.title ? await this.readFicha() : ficha;
      const key = norm(full.title || card.title || card.id);
      memory.cards[card.id] = key;

      if (this.hasClearRentOffer(full)) {
        memory.titles[key] = { title: full.title, status: 'alquilable', prices: full.prices, at: new Date().toISOString() };
        await this.saveRentalMemory(memory);
        return full;
      }

      const repeated = openedThisRun.has(key);
      openedThisRun.add(key);
      const reason = this.rentalFichaSkipReason(full) || 'sin oferta de alquiler';
      memory.titles[key] = { title: full.title || card.title, status: reason, buttons: full.buttons, at: new Date().toISOString() };
      skipTitles.add(key);
      await this.saveRentalMemory(memory);
      skipped.push(`${full.title || card.id} (${repeated ? 'se abrió otra vez' : reason})`);
      await this.pressKey('Back');
      await this.waitFor(() => !/^#\/(movies|series)/.test(this.hash()), 8000, 'volver de la ficha').catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (repeated) {
        throw new Error(`La app abrió de nuevo "${full.title}" en vez de la tarjeta enfocada (${card.id}); dejo de buscar para no saturar la app. Revisados: ${skipped.join('; ')}`);
      }
    }
    const detail = skipped.length ? `. Revisados: ${skipped.join('; ')}` : '';
    throw new Error(`No encontré un título alquilable con precio (abrí ${opens} fichas, bajé hasta ${maxMoves} carruseles)${detail}`);
  }

  async clickButtonText(pattern, timeoutMs = 15000) {
    let label = null;
    await this.waitFor(async () => {
      label = await this.page.evaluate((source) => {
        const re = new RegExp(source, 'i');
        const shown = (el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
        };
        const button = [...document.querySelectorAll('button, [role="button"], .focusable')]
          .filter(shown)
          .find((el) => re.test(String(el.innerText || '').replace(/\s+/g, ' ')));
        if (!button) return null;
        button.focus();
        return String(button.innerText || '').replace(/\s+/g, ' ').trim();
      }, pattern.source);
      return Boolean(label);
    }, timeoutMs, `un botón que diga ${pattern}`);
    await this.pressKey('Enter');
    return label;
  }

  async onRentalConfirmation() {
    if (/finish-subscription/.test(this.hash())) return true;
    return /ya cont[aá]s con/i.test(await this.page.evaluate(() => document.body.innerText.slice(0, 400)));
  }

  async rent() {
    requirePayment();
    this.requirePage();
    const ficha = await this.readFicha();
    const hasRent = this.rentButtonLabels(ficha).length > 0;
    const hasPlay = ficha.buttons.some((label) => /reproducir|continuar/i.test(label));
    if (hasPlay && !hasRent) {
      throw new Error(
        `"${ficha.title}" ya está alquilado (Reproducir/Continuar sin Alquilar). Elegí otro título con openRentalTitle().`
      );
    }
    if (!this.hasClearRentOffer(ficha)) {
      throw new Error(
        `"${ficha.title}" no tiene oferta de alquiler con precio visible. Elegí otro título con openRentalTitle().`
      );
    }
    const steps = [];
    steps.push(await this.clickButtonText(/alquilar|rentar/));
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const hash = this.hash();
      if (/^#\/(movies|series)/.test(hash)) {
        const after = await this.page.evaluate(content.readFicha);
        if (after.buttons.some((label) => /reproducir|continuar/i.test(label))) break;
      }
      if (hash.startsWith('#/vodPlayer')) break;
      const label = await this.clickButtonText(/^(alquilar|confirmar|aceptar|continuar|pagar|siguiente)$/i, 12000).catch(() => null);
      if (!label) break;
      steps.push(label);
    }
    this.rental = { title: ficha.title, prices: ficha.prices, buttons: steps, endedAt: this.hash() };
    if (this.dir) await fs.writeFile(path.join(this.dir, 'renta.json'), `${JSON.stringify(this.rental, null, 2)}\n`);
    await this.waitFor(async () => {
      if (this.hash().startsWith('#/vodPlayer')) return true;
      if (await this.onRentalConfirmation()) return true;
      const after = await this.page.evaluate(content.readFicha);
      return after.buttons.some((label) => /reproducir|continuar/i.test(label));
    }, 30000, `que "${ficha.title}" quede rentado (botones pulsados: ${steps.join(' > ')})`);
    const memory = await this.loadRentalMemory();
    memory.titles[norm(ficha.title)] = { title: ficha.title, status: 'ya alquilado', prices: ficha.prices, rentedAt: new Date().toISOString() };
    await this.saveRentalMemory(memory);
  }

  async assertLoginRejected(email, password) {
    if (this.screens) return this.screens.assertLoginRejected(email, password);
    await this.requireLoggedOut();
    try {
      await this.login(email, password);
    } catch (error) {
      if (/rechazó el inicio de sesión/.test(error.message)) return;
      throw error;
    }
    throw new Error(`La app inició sesión con una contraseña inválida. Pasó a ${this.hash()}`);
  }

  async chooseProfile(name) {
    if (this.screens) return this.screens.chooseProfile(name);
    if (isAdminProfile(name)) name = null; // el primer perfil de la lista
    this.requirePage();
    if (this.hash().startsWith('#/home')) return;
    await this.waitFor(() => /^#\/(watchprofile|prewelcome|chooseprofile)/.test(this.hash()), 30000, 'la pantalla de perfiles');
    await this.waitFor(() => this.hash().startsWith('#/watchprofile'), 30000, 'la lista de perfiles');
    const found = await this.page.evaluate((wanted) => {
      const buttons = [...document.querySelectorAll('button.user-profile-image')];
      const button = wanted == null ? buttons[0] : buttons.find((el) => String(el.innerText || '').trim().toLowerCase() === wanted.toLowerCase());
      if (!button) return buttons.map((el) => String(el.innerText || '').trim());
      button.focus();
      return true;
    }, name);
    if (found !== true) throw new Error(name == null ? 'La cuenta no tiene perfiles para elegir' : `No existe el perfil "${name}". Perfiles: ${found.join(', ')}`);
    await this.pressKey('Enter');
    await this.waitFor(() => !this.hash().startsWith('#/watchprofile'), 40000, `entrar con el perfil "${name || 'Administrador'}"`);
  }

  async passTutorial() {
    if (this.screens) return this.screens.passTutorial();
    this.requirePage();
    const started = Date.now();
    await this.waitFor(() => /^#\/(home|videoTutorial)/.test(this.hash()), 40000, 'la home o el tutorial');
    if (!this.hash().startsWith('#/videoTutorial')) return { shown: false };

    const state = await this.page.evaluate(() => {
      const video = document.getElementById('videoTutorial');
      return {
        hasVideo: Boolean(video),
        source: video ? (video.currentSrc || video.querySelector('source')?.src || '') : '',
        readyState: video ? video.readyState : null
      };
    });
    await this.waitFor(async () => this.page.evaluate(() => {
      const start = document.getElementById('btnStart');
      const skip = document.getElementById('btnSkip');
      if (skip && skip.classList.contains('enabled')) return true;
      if (start) return true;
      return false;
    }), 30000, 'un botón en el tutorial');

    const hasStart = await this.page.evaluate(() => Boolean(document.getElementById('btnStart')));
    if (hasStart) {
      await this.focusById('btnStart');
      await this.pressKey('Enter');
      await this.waitFor(async () => this.page.evaluate(() => {
        const skip = document.getElementById('btnSkip');
        return Boolean(skip && skip.classList.contains('enabled'));
      }), 40000, 'que se habilite Aceptar');
    }
    const playback = await this.page.evaluate(() => {
      const video = document.getElementById('videoTutorial');
      return video ? { currentTime: video.currentTime, readyState: video.readyState, paused: video.paused } : null;
    });
    this.tutorial = { ...state, playback, waitedMs: Date.now() - started };
    await this.focusById('btnSkip');
    await this.pressKey('Enter');
    await this.waitFor(() => this.hash().startsWith('#/home'), 30000, 'la home después del tutorial');
    return { shown: true, ...this.tutorial };
  }

  async assertTutorialVideo() {
    if (this.screens) return this.screens.assertTutorialVideo();
    if (!this.tutorial) {
      const error = new Error('El tutorial no se mostró en esta sesión (la app ya estaba en la home)');
      error.skip = true;
      throw error;
    }
    const { hasVideo, source, playback } = this.tutorial;
    if (!hasVideo || !source) throw new Error('El tutorial no tiene video configurado: la pantalla queda en negro con el botón Aceptar');
    if (!playback || playback.readyState === 0 || playback.currentTime === 0) {
      throw new Error(`El video del tutorial no se reprodujo (readyState ${playback?.readyState}, tiempo ${playback?.currentTime ?? 0} s): la pantalla queda en negro con el botón Aceptar`);
    }
  }

  async assertMenu(label) {
    if (this.screens) return this.screens.assertMenu(label);
    this.requirePage();
    const { resolveMenuName } = require('../knowledge/menus');
    const labels = await this.page.evaluate((nav) =>
      [...document.querySelectorAll(nav)].map((el) => String(el.innerText || '').trim() || el.querySelector('img')?.alt || '').filter(Boolean)
    , NAV_SELECTOR);
    const resolved = resolveMenuName(label, labels, { region: process.env.REGION, platform: this.platform });
    if (!resolved) {
      throw new Error(`El menú principal no tiene "${label}". Tiene: ${labels.join(', ')}`);
    }
  }

  async waitSeconds(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new Error('Los segundos de espera no son válidos');
    }
    if (seconds > 30) throw new Error('La espera máxima de un paso es 30 segundos');
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }

  async finishScenario({ status, error, steps }) {
    await this.flushKey();
    // En modo suite la traza de rendimiento/red sigue hasta endRunCapture.
    const traceResult = this.suiteCapture
      ? { events: [], partial: false, error: null, dataLossOccurred: false, categories: config.categories }
      : await this.stopTrace().catch((stopError) => ({
        events: [],
        partial: true,
        error: stopError.message,
        dataLossOccurred: false,
        categories: config.categories
      }));

    let observation = this.observation;
    let observationError = null;
    if (this.page) {
      try {
        observation = await this.capture();
        const matched = matchScreen(this.catalog, observation);
        if (matched) applyObservation(this.catalog, matched.id, observation);
        this.catalog.cdp = this.endpoint || this.catalog.cdp;
        this.catalog.browser = this.version?.Browser || this.catalog.browser;
        this.catalog.updatedAt = observation.capturedAt;
        await saveCatalog(config.catalogPath, this.catalog);
      } catch (captureError) {
        observationError = captureError.message;
      }
    }

    let screenshot = null;
    if (this.page && this.dir) {
      try {
        screenshot = path.join(this.dir, 'screenshot.png');
        await this.page.screenshot({ path: screenshot, timeout: 8000 });
      } catch (screenshotError) {
        screenshot = null;
        observationError = observationError || screenshotError.message;
      }
    }

    let android = null;
    if (this.screens && this.dir) {
      android = {};
      try {
        const shot = await this.driver.screenshot();
        screenshot = path.join(this.dir, `screenshot.${shot.ext}`);
        await fs.writeFile(screenshot, shot.data);
        android.screen = (await this.screens.state()).screen;
      } catch (androidError) {
        observationError = observationError || androidError.message;
      }
      android.jank = await this.driver.jank().catch(() => null);
      android.crashes = await this.driver.crashes().catch(() => null);
      android.tutorial = this.tutorial || null;
      android.menuTimes = this.menuTimes || null;
      if (this.net && !this.suiteCapture) {
        const saved = await this.net.save(this.dir).catch((netError) => ({ error: netError.message }));
        android.network = saved.error
          ? { error: saved.error }
          : { har: path.basename(saved.har), chls: saved.chls ? path.basename(saved.chls) : null, chlsError: saved.chlsError, entries: saved.entries };
      } else if (this.suiteCapture) {
        android.network = { suite: true, note: 'network.har de toda la suite está en la carpeta de la corrida' };
      }
      if (this.androidTrace && !this.suiteCapture) {
        this.androidTrace = false;
        const traced = await this.driver.stopTrace(this.dir);
        android.trace = traced.trace ? path.basename(traced.trace) : null;
        android.logcat = traced.logcat ? path.basename(traced.logcat) : null;
        android.traceError = traced.error;
      }
      const videos = await this.driver.stopRecording(this.dir).catch(() => []);
      android.videos = videos.map((file) => path.basename(file));
      this.screens.knowledge.save();
      android.app = await this.driver.appInfo().catch(() => null);
    }

    let video = null;
    if (this.recorder) {
      const recorder = this.recorder;
      this.recorder = null;
      try {
        video = await recorder.stop(this.dir);
      } catch (videoError) {
        video = { file: null, error: videoError.message };
      }
    }

    let network = null;
    let harPath = null;
    let chlsPath = null;
    let chlsErrorText = null;
    if (this.har && !this.suiteCapture) {
      const har = this.har;
      this.har = null;
      try {
        const log = await har.stop();
        network = har.summary();
        if (this.dir) {
          harPath = path.join(this.dir, 'network.har');
          await writeHar(harPath, log);
        }
        if (harPath && process.env.CHARLES !== '0') {
          try {
            await harToChls(harPath);
            chlsPath = harPath.replace(/\.har$/, '.chls');
          } catch (chlsError) {
            chlsErrorText = chlsError.message;
          }
        }
      } catch (harError) {
        network = { error: harError.message };
      }
    } else if (this.suiteCapture) {
      network = { suite: true };
    }

    let tracePath = null;
    const usable = Boolean(traceResult?.events?.length);
    if (usable && this.dir) {
      tracePath = path.join(this.dir, 'trace.json');
      await writeChromeTrace(tracePath, traceResult.events);
    }

    let finalStatus = status;
    let finalError = error || null;
    const traceRequired = process.env.TRACE_REQUIRED === '1';
    if (traceRequired && finalStatus === 'passed' && !usable) {
      finalStatus = 'failed';
      finalError = new Error(traceResult?.error || 'La traza de DevTools no trajo eventos');
    }

    const result = {
      scenario: this.scenario,
      status: finalStatus,
      error: finalError ? finalError.message : null,
      steps: steps || [],
      cdp: this.endpoint,
      browser: this.version?.Browser || null,
      url: observation?.url || null,
      hash: observation?.hash || null,
      title: observation?.title || null,
      observationError,
      trace: tracePath ? {
        file: 'trace.json',
        format: 'chrome-trace',
        events: traceResult.events.length,
        categories: traceResult.categories,
        dataLossOccurred: traceResult.dataLossOccurred,
        partial: traceResult.partial,
        truncated: traceResult.truncated,
        openWith: 'chrome://tracing'
      } : null,
      traceError: traceResult?.error || (usable || this.screens ? null : 'La traza de DevTools no trajo eventos'),
      har: harPath ? 'network.har' : null,
      chls: chlsPath ? 'network.chls' : null,
      chlsError: chlsErrorText,
      network,
      video,
      playback: this.playback,
      ficha: this.ficha || null,
      titleReview: this.titleReview || null,
      search: this.searchState || null,
      android,
      screenshot: screenshot ? path.basename(screenshot) : null
    };

    if (this.dir) {
      await fs.writeFile(
        path.join(this.dir, 'result.json'),
        `${JSON.stringify(result, null, 2)}\n`
      );
      if (observation) {
        await fs.writeFile(
          path.join(this.dir, 'observation.json'),
          `${JSON.stringify({
            ...observation,
            scenario: this.scenario,
            trace: result.trace
          }, null, 2)}\n`
        );
      }
    }

    return {
      status: finalStatus,
      error: finalError,
      dir: this.dir,
      android,
      tracePath: tracePath || (android?.trace ? path.join(this.dir, android.trace) : null),
      traceError: usable || this.screens ? null : (traceResult?.error || 'La traza de DevTools no trajo eventos'),
      harPath,
      chlsPath,
      chlsError: chlsErrorText,
      network,
      video: video?.file ? path.join(this.dir, video.file) : null,
      videoError: video?.error || null,
      playback: this.playback,
      screenshot,
      events: traceResult?.events?.length || 0,
      dataLossOccurred: Boolean(traceResult?.dataLossOccurred),
      partial: Boolean(traceResult?.partial)
    };
  }

  async disconnect() {
    if (this.net) {
      await this.driver.setProxy(null).catch(() => {});
      await this.net.stop().catch(() => {});
      this.net = null;
    }
    if (this.trace) await this.stopTrace().catch(() => {});
    else if (this.cdp) await ensureTracingStopped(this.cdp, config.traceTimeout).catch(() => {});
    if (this.recorder) {
      await this.cdp.send('Page.stopScreencast').catch(() => {});
      this.recorder = null;
    }
    if (this.har) {
      await this.har.stop().catch(() => {});
      this.har = null;
    }
    await this.driver.close();
  }
}

module.exports = {
  TvSession,
  KEYS
};
