const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const KEYS = {
  Enter: 23,
  ArrowLeft: 21,
  ArrowUp: 19,
  ArrowRight: 22,
  ArrowDown: 20,
  Escape: 4,
  Backspace: 67,
  Back: 4,
  Home: 3,
  Menu: 82,
  Search: 84,
  Guide: 172,
  Info: 165,
  ChannelUp: 166,
  ChannelDown: 167,
  PlayPause: 85,
  Play: 126,
  Pause: 127,
  Stop: 86,
  FastForward: 90,
  Rewind: 89,
  VolumeUp: 24,
  VolumeDown: 25,
  Mute: 164
};
for (let digit = 0; digit <= 9; digit += 1) KEYS[String(digit)] = 7 + digit;

const PLAYBACK_STATES = {
  0: 'none',
  1: 'stopped',
  2: 'paused',
  3: 'playing',
  4: 'fast_forwarding',
  5: 'rewinding',
  6: 'buffering',
  7: 'error',
  8: 'connecting'
};

const PACKAGE_HINT = /claro|com\.dla\.|com\.amx\.|amco/i;

function resolveAdb() {
  if (process.env.ADB) return process.env.ADB;
  const homes = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
    path.join(os.homedir(), 'platform-tools', '..')
  ];
  for (const home of homes.filter(Boolean)) {
    const candidate = path.join(home, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'adb';
}

function decodeXml(value) {
  return String(value || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&');
}

function redactPasswords(xml) {
  return String(xml || '').replace(/<node\b[^>]*?>/g, (node) => {
    const passwordInput = /resource-id="[^"]*pass/i.test(node) && /class="[^"]*EditText"/.test(node);
    if (!passwordInput && !/password="true"/.test(node)) return node;
    return node.replace(/\btext="([^"]*)"/, (_, value) => `text="${value ? '•'.repeat(Math.min(value.length, 8)) : ''}"`);
  });
}

function parseHierarchy(xml) {
  const nodes = [];
  for (const match of String(xml || '').matchAll(/<node\b([^>]*?)\/?>/g)) {
    const attrs = {};
    for (const attr of match[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[attr[1]] = decodeXml(attr[2]);
    const bounds = (attrs.bounds || '').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    nodes.push({
      text: attrs.text || '',
      desc: attrs['content-desc'] || '',
      id: attrs['resource-id'] || '',
      cls: attrs.class || '',
      pkg: attrs.package || '',
      focused: attrs.focused === 'true',
      focusable: attrs.focusable === 'true',
      selected: attrs.selected === 'true',
      bounds: bounds ? bounds.slice(1).map(Number) : null
    });
  }
  return nodes;
}

function area(bounds) {
  if (!bounds) return 0;
  return Math.max(0, bounds[2] - bounds[0]) * Math.max(0, bounds[3] - bounds[1]);
}

function classifyApp(nodes, pkg) {
  const own = pkg ? nodes.filter((node) => node.pkg === pkg) : nodes;
  if (!own.length) return { kind: 'unknown', webviewShare: 0, nodes: 0 };
  const screen = Math.max(...nodes.map((node) => area(node.bounds)), 1);
  const webviews = own.filter((node) => /WebView/.test(node.cls));
  const webviewShare = webviews.length ? Math.max(...webviews.map((node) => area(node.bounds))) / screen : 0;
  let kind = 'native';
  if (webviewShare >= 0.6) kind = 'webview';
  else if (webviews.length) kind = 'hybrid';
  return { kind, webviewShare: Number(webviewShare.toFixed(2)), nodes: own.length };
}

function parseGfxinfo(text) {
  const pick = (re) => {
    const match = String(text || '').match(re);
    return match ? Number(match[1]) : null;
  };
  return {
    frames: pick(/Total frames rendered:\s*(\d+)/),
    janky: pick(/Janky frames:\s*(\d+)/),
    jankyPercent: pick(/Janky frames:\s*\d+\s*\(([\d.]+)%\)/),
    p50: pick(/50th percentile:\s*(\d+)ms/),
    p90: pick(/90th percentile:\s*(\d+)ms/),
    p95: pick(/95th percentile:\s*(\d+)ms/),
    p99: pick(/99th percentile:\s*(\d+)ms/)
  };
}

function parseMediaSessions(text) {
  const sessions = [];
  const blocks = String(text || '').split(/\n(?= {4}\S[^\n]*\(userId=)/);
  for (const block of blocks) {
    const pkg = block.match(/package=([\w.]+)/);
    const state = block.match(/state=PlaybackState\s*\{state=(\d+)(?:\([^)]*\))?,\s*position=(-?\d+)/);
    if (!pkg || !state) continue;
    const code = Number(state[1]);
    sessions.push({
      package: pkg[1],
      active: /active=true/.test(block),
      state: PLAYBACK_STATES[code] || String(code),
      code,
      positionMs: Number(state[2])
    });
  }
  return sessions;
}

function parseAudioPlayers(text) {
  const section = String(text || '').split(/(?:^|\n)\s*players:\s*\n/)[1] || '';
  const players = [];
  for (const line of section.split('\n')) {
    if (!line.trim()) break;
    const match = line.match(/type:(\S+)\s+u\/pid:(\d+)\/(\d+)\s+state:(\w+)/);
    if (match) players.push({ type: match[1], uid: Number(match[2]), pid: Number(match[3]), state: match[4] });
  }
  return players;
}

function parseAmStart(text) {
  const pick = (re) => {
    const match = String(text || '').match(re);
    return match ? Number(match[1]) : null;
  };
  return {
    status: (String(text || '').match(/Status:\s*(\w+)/) || [])[1] || null,
    launchState: (String(text || '').match(/LaunchState:\s*(\w+)/) || [])[1] || null,
    totalMs: pick(/TotalTime:\s*(\d+)/),
    waitMs: pick(/WaitTime:\s*(\d+)/)
  };
}

function parsePackageInfo(text) {
  const pick = (re) => (String(text || '').match(re) || [])[1] || null;
  return {
    versionName: pick(/versionName=(\S+)/),
    versionCode: pick(/versionCode=(\d+)/),
    firstInstall: pick(/firstInstallTime=([^\n]+)/),
    lastUpdate: pick(/lastUpdateTime=([^\n]+)/),
    debuggable: /flags=\[[^\]]*DEBUGGABLE/.test(String(text || ''))
  };
}

function parseDevtoolsSockets(text) {
  const names = new Set();
  for (const match of String(text || '').matchAll(/@((?:webview|chrome)_devtools_remote\w*)/g)) names.add(match[1]);
  return [...names];
}

function redactLog(text) {
  return String(text || '')
    .replace(/(password|passwd|pwd|contrase\w*)(\\?["']?\s*[:=]\s*\\?["']?)[^"'&,\s)\\]+/gi, '$1$2***')
    .replace(/(Authorization:\s*Bearer\s+)\S+/gi, '$1***');
}

const PERFETTO_CATEGORIES = 'sched freq idle gfx view input am wm dalvik res';
const REMOTE_TRACE = '/data/misc/perfetto-traces/cv-scenario.pftrace';

function escapeInputText(text) {
  return String(text)
    .replace(/([\\"'`$&|;<>()*~#!?\[\]{}])/g, '\\$1')
    .replace(/ /g, '%s');
}

class AndroidTvDriver {
  constructor(options = {}) {
    this.platform = 'androidtv';
    this.keys = KEYS;
    this.adb = options.adb || resolveAdb();
    this.serial = options.serial || process.env.ANDROID_SERIAL || '';
    this.package = options.package || process.env.ANDROID_PACKAGE || '';
    this.browser = null;
    this.page = null;
    this.cdp = null;
    this.endpoint = null;
    this.version = null;
    this.device = null;
  }

  run(args, { binary = false, timeoutMs = 20000 } = {}) {
    const full = this.serial ? ['-s', this.serial, ...args] : args;
    return new Promise((resolve, reject) => {
      execFile(this.adb, full, {
        encoding: binary ? 'buffer' : 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: timeoutMs
      }, (error, stdout, stderr) => {
        if (error) {
          const detail = String(stderr || '').trim() || error.message;
          reject(new Error(`adb ${args.join(' ')}: ${detail}`));
          return;
        }
        resolve(stdout);
      });
    });
  }

  shell(command, options) {
    return this.run(['shell', command], options);
  }

  async devices() {
    const out = await new Promise((resolve, reject) => {
      execFile(this.adb, ['devices', '-l'], { timeout: 10000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    });
    return out.split('\n').slice(1).map((line) => line.trim()).filter(Boolean).map((line) => {
      const [serial, state] = line.split(/\s+/);
      return { serial, state, model: (line.match(/model:(\S+)/) || [])[1] || '' };
    });
  }

  async connect() {
    if (this.device) return this.version;
    const tryConnect = () => new Promise((resolve) => {
      if (!/:\d+$/.test(this.serial || '')) return resolve();
      execFile(this.adb, ['connect', this.serial], { timeout: 12000 }, () => resolve());
    });
    await tryConnect();
    let ready = (await this.devices()).filter((item) => item.state === 'device');
    // ADB por red a veces tarda en pasar de "offline" a "device".
    for (let attempt = 0; attempt < 3 && this.serial && !ready.some((item) => item.serial === this.serial); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
      await tryConnect();
      ready = (await this.devices()).filter((item) => item.state === 'device');
    }
    if (!this.serial) {
      if (!ready.length) throw new Error('No hay dispositivos Android conectados (adb devices vacío). Abre el emulador o haz adb connect IP:5555');
      if (ready.length > 1) throw new Error(`Hay varios dispositivos (${ready.map((d) => d.serial).join(', ')}). Define ANDROID_SERIAL`);
      this.serial = ready[0].serial;
    } else if (!ready.some((item) => item.serial === this.serial)) {
      throw new Error(`El dispositivo ${this.serial} no está listo en adb (¿Depuración por red activa? adb connect ${this.serial})`);
    }
    const props = await this.shell('getprop');
    const prop = (name) => (props.match(new RegExp(`\\[${name.replace(/\./g, '\\.')}\\]: \\[([^\\]]*)\\]`)) || [])[1] || '';
    const leanback = (await this.shell('pm has-feature android.software.leanback').catch(() => '')).trim() === 'true';
    this.device = {
      serial: this.serial,
      model: prop('ro.product.model'),
      manufacturer: prop('ro.product.manufacturer'),
      android: prop('ro.build.version.release'),
      sdk: prop('ro.build.version.sdk'),
      tv: leanback || /tv/.test(prop('ro.build.characteristics')),
      emulator: prop('ro.kernel.qemu') === '1' || /^emulator-/.test(this.serial)
    };
    this.endpoint = `adb:${this.serial}`;
    this.version = { Browser: `Android ${this.device.android} ${this.device.model}`.trim() };
    return this.version;
  }

  describe() {
    return { target: this.endpoint || '', browser: this.version?.Browser || '', device: this.device };
  }

  async findPackage() {
    if (this.package) return this.package;
    if (!this.device) await this.connect();
    const out = await this.shell('pm list packages');
    const candidates = out.split('\n').map((line) => line.replace(/^package:/, '').trim()).filter((name) => PACKAGE_HINT.test(name));
    if (candidates.length === 1) this.package = candidates[0];
    return this.package || null;
  }

  async openPage() {
    if (!this.device) await this.connect();
    const pkg = await this.findPackage();
    if (!pkg) throw new Error('No encuentro la app de Claro Video instalada. Instala el APK (adb install) o define ANDROID_PACKAGE');
    return null;
  }

  async pressKey(name) {
    const code = KEYS[name];
    if (code === undefined) throw new Error(`Tecla desconocida "${name}". Usa: ${Object.keys(KEYS).join(', ')}`);
    if (!this.device) await this.connect();
    await this.shell(`input keyevent ${code}`);
  }

  async typeText(text) {
    if (!this.device) await this.connect();
    await this.shell(`input text ${escapeInputText(text)}`);
  }

  async imeShown() {
    if (!this.device) await this.connect();
    return /mInputShown=true/.test(await this.shell('dumpsys input_method'));
  }

  async fill(text, { clear = true, submit = true } = {}) {
    if (!(await this.imeShown())) {
      await this.shell(`input keyevent ${KEYS.Enter}`);
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    if (clear) await this.shell(`input keyevent 123 ${Array(40).fill(67).join(' ')}`);
    await this.typeText(text);
    if (submit) await this.shell('input keyevent 66');
  }

  async screenshot() {
    if (!this.device) await this.connect();
    const data = await this.run(['exec-out', 'screencap', '-p'], { binary: true });
    return { data, ext: 'png' };
  }

  async dumpXml(retries = 3) {
    if (!this.device) await this.connect();
    let lastError;
    for (let attempt = 0; attempt < retries; attempt += 1) {
      try {
        await this.shell('uiautomator dump /sdcard/cv_window.xml', { timeoutMs: 15000 });
        const xml = await this.run(['exec-out', 'cat', '/sdcard/cv_window.xml']);
        if (xml.includes('<hierarchy')) return redactPasswords(xml);
        lastError = new Error('uiautomator devolvió un volcado vacío');
      } catch (error) {
        lastError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    throw new Error(`No pude leer la pantalla con uiautomator (${lastError.message}). Con video en curso suele fallar; usa Appium para esas pantallas`);
  }

  async readScreen() {
    const nodes = parseHierarchy(await this.dumpXml());
    const focused = nodes.filter((node) => node.focused);
    return {
      nodes,
      focused: focused[focused.length - 1] || null,
      text: nodes.map((node) => node.text || node.desc).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
    };
  }

  async screenText() {
    return (await this.readScreen()).text;
  }

  async appKind() {
    const pkg = await this.findPackage();
    const { nodes } = await this.readScreen();
    return { package: pkg, ...classifyApp(nodes, pkg) };
  }

  async devtoolsSockets() {
    if (!this.device) await this.connect();
    return parseDevtoolsSockets(await this.shell('cat /proc/net/unix'));
  }

  async forwardDevtools(socket, localPort = 9227) {
    await this.run(['forward', `tcp:${localPort}`, `localabstract:${socket}`]);
    return `http://127.0.0.1:${localPort}`;
  }

  async appInfo() {
    const pkg = await this.findPackage();
    if (!pkg) return null;
    return { package: pkg, ...parsePackageInfo(await this.shell(`dumpsys package ${pkg}`)) };
  }

  async launchActivity() {
    const pkg = await this.findPackage();
    for (const category of ['android.intent.category.LEANBACK_LAUNCHER', 'android.intent.category.LAUNCHER']) {
      const out = await this.shell(`cmd package resolve-activity --brief -c ${category} ${pkg}`).catch(() => '');
      const component = out.trim().split('\n').pop();
      if (component && component.includes('/')) return component;
    }
    throw new Error(`No encuentro la actividad de inicio de ${pkg}`);
  }

  async launch({ cold = true } = {}) {
    const pkg = await this.findPackage();
    if (cold) await this.shell(`am force-stop ${pkg}`);
    const component = await this.launchActivity();
    return { component, ...parseAmStart(await this.shell(`am start -W -n ${component}`, { timeoutMs: 60000 })) };
  }

  async stopApp() {
    const pkg = await this.findPackage();
    await this.shell(`am force-stop ${pkg}`);
  }

  async isRunning() {
    const pkg = await this.findPackage();
    return Boolean((await this.shell(`pidof ${pkg}`).catch(() => '')).trim());
  }

  async clearLogs() {
    await this.shell('logcat -c').catch(() => {});
  }

  async crashes() {
    const pkg = await this.findPackage();
    const crash = await this.shell('logcat -d -b crash -v time').catch(() => '');
    const anr = await this.shell('logcat -d -v time -s ActivityManager:E').catch(() => '');
    const lines = `${crash}\n${anr}`.split('\n');
    return {
      fatal: lines.filter((line) => (pkg ? new RegExp(`Process: ${pkg.replace(/\./g, '\\.')}\\b`).test(line) : /FATAL EXCEPTION/.test(line))),
      anr: lines.filter((line) => /ANR in/.test(line) && (!pkg || line.includes(pkg)))
    };
  }

  async resetJank() {
    const pkg = await this.findPackage();
    await this.shell(`dumpsys gfxinfo ${pkg} reset`).catch(() => {});
  }

  async jank() {
    const pkg = await this.findPackage();
    return parseGfxinfo(await this.shell(`dumpsys gfxinfo ${pkg}`));
  }

  async playbackState() {
    const pkg = await this.findPackage();
    const sessions = parseMediaSessions(await this.shell('dumpsys media_session', { timeoutMs: 15000 }));
    return sessions.filter((session) => !pkg || session.package === pkg);
  }

  async audioPlaying() {
    const pkg = await this.findPackage();
    const pid = Number((await this.shell(`pidof ${pkg}`).catch(() => '')).trim().split(/\s+/)[0]);
    if (!pid) return false;
    const players = parseAudioPlayers(await this.shell('dumpsys audio', { timeoutMs: 15000 }));
    return players.some((player) => player.pid === pid && player.state === 'started');
  }

  async clockSkewSeconds() {
    if (!this.device) await this.connect();
    const deviceEpoch = Number((await this.shell('date +%s')).trim());
    return Math.round(deviceEpoch - Date.now() / 1000);
  }

  async appUid() {
    const pkg = await this.findPackage();
    const out = await this.shell(`pm list packages -U ${pkg}`).catch(() => '');
    const line = out.split('\n').find((item) => item.includes(`package:${pkg} `) || item.trim().startsWith(`package:${pkg}`));
    return Number((line || '').match(/uid:(\d+)/)?.[1]) || null;
  }

  async startTrace() {
    if (!this.device) await this.connect();
    await this.clearLogs();
    this.traceStartedAt = Date.now();
    await this.shell(`rm -f ${REMOTE_TRACE}`).catch(() => {});
    const bufferMb = Number(process.env.PERFETTO_MB || 32);
    const out = await this.shell(`perfetto -o ${REMOTE_TRACE} -t 1800s -b ${bufferMb}mb ${PERFETTO_CATEGORIES} --background`);
    this.perfettoPid = Number(out.trim().split(/\s+/).pop()) || null;
    return this.perfettoPid;
  }

  async stopTrace(dir) {
    const result = { trace: null, logcat: null, error: null };
    if (this.perfettoPid) {
      const pid = this.perfettoPid;
      this.perfettoPid = null;
      try {
        await this.shell(`kill -TERM ${pid}`);
        for (let i = 0; i < 30; i += 1) {
          if (!(await this.shell(`ls /proc/${pid}`).then(() => true).catch(() => false))) break;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
        const local = path.join(dir, 'trace.pftrace');
        await this.run(['pull', REMOTE_TRACE, local], { timeoutMs: 120000 });
        await this.shell(`rm -f ${REMOTE_TRACE}`).catch(() => {});
        result.trace = local;
      } catch (error) {
        result.error = `Perfetto: ${error.message}`;
      }
    }
    try {
      const uid = await this.appUid();
      const log = await this.shell(`logcat -d -v threadtime${uid ? ` --uid=${uid}` : ''}`, { timeoutMs: 60000 });
      const crash = await this.shell('logcat -d -b crash -v threadtime').catch(() => '');
      const local = path.join(dir, 'logcat.txt');
      fs.writeFileSync(local, redactLog(`${log}${crash.trim() ? `\n----- buffer de crashes -----\n${crash}` : ''}`));
      result.logcat = local;
    } catch (error) {
      result.error = result.error || `logcat: ${error.message}`;
    }
    return result;
  }

  startRecording() {
    if (this.recording) return;
    const recording = { segments: [], stopped: false, child: null };
    this.recording = recording;
    const next = () => {
      if (recording.stopped) return;
      const remote = `/sdcard/cv-rec-${recording.segments.length + 1}.mp4`;
      recording.segments.push(remote);
      const args = [...(this.serial ? ['-s', this.serial] : []), 'shell', 'screenrecord', '--time-limit', '180', '--bit-rate', '2000000', '--size', '1280x720', remote];
      recording.child = require('child_process').spawn(this.adb, args, { stdio: 'ignore' });
      recording.child.on('exit', () => {
        recording.child = null;
        if (!recording.stopped) next();
      });
    };
    next();
  }

  async stopRecording(dir) {
    const recording = this.recording;
    if (!recording) return [];
    this.recording = null;
    recording.stopped = true;
    await this.shell('pkill -INT screenrecord').catch(() => {});
    for (let i = 0; i < 20 && recording.child; i += 1) await new Promise((resolve) => setTimeout(resolve, 300));
    await new Promise((resolve) => setTimeout(resolve, 800));
    const files = [];
    for (const [index, remote] of recording.segments.entries()) {
      const local = path.join(dir, `video-${index + 1}.mp4`);
      try {
        await this.run(['pull', remote, local], { timeoutMs: 120000 });
        files.push(local);
      } catch {}
      await this.shell(`rm -f ${remote}`).catch(() => {});
    }
    return files;
  }

  async setProxy(hostPort) {
    await this.shell(`settings put global http_proxy ${hostPort || ':0'}`);
  }

  async close() {
    if (this.recording) {
      this.recording.stopped = true;
      await this.shell('pkill -INT screenrecord').catch(() => {});
      this.recording = null;
    }
    if (this.perfettoPid) {
      await this.shell(`kill -TERM ${this.perfettoPid}`).catch(() => {});
      this.perfettoPid = null;
    }
    this.device = null;
  }
}

module.exports = {
  AndroidTvDriver,
  KEYS,
  resolveAdb,
  redactLog,
  redactPasswords,
  parseHierarchy,
  classifyApp,
  parseGfxinfo,
  parseMediaSessions,
  parseAudioPlayers,
  parseAmStart,
  parsePackageInfo,
  parseDevtoolsSockets,
  escapeInputText
};
