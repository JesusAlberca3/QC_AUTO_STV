// CDP "a pelo" por WebSocket para navegadores de TV demasiado viejos para el modo de Playwright
// (Tizen 5.5 = Chrome 69 no soporta Target.setAutoAttach con flatten, así que Playwright no ve pestañas).
// Ofrece lo que el robot usa de una pestaña: evaluate(fn, arg), url(), title(), screenshot({ path }), y una
// sesión con send()/on()/off() compatible con la de Playwright (HAR, traza, grabación, teclas).
const { EventEmitter } = require('events');
const fs = require('fs/promises');
const WebSocket = require('ws');

// V8 7.0 (Chrome 69) no entiende "?." — se reescribe el código antes de mandarlo a la TV.
function skipString(src, i) {
  const quote = src[i];
  let j = i + 1;
  while (j < src.length && src[j] !== quote) j += src[j] === '\\' ? 2 : 1;
  return j + 1;
}

function matchClose(src, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [pairs[src[open]]];
  let i = open + 1;
  while (i < src.length && stack.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") { i = skipString(src, i); continue; }
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === stack[stack.length - 1]) stack.pop();
    i += 1;
  }
  return i - 1;
}

function matchOpenBackwards(src, close) {
  const pairs = { ')': '(', ']': '[', '}': '{' };
  const stack = [pairs[src[close]]];
  let i = close - 1;
  while (i >= 0 && stack.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i -= 1;
      while (i >= 0 && !(src[i] === quote && src[i - 1] !== '\\')) i -= 1;
      i -= 1;
      continue;
    }
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === stack[stack.length - 1]) stack.pop();
    i -= 1;
  }
  return i + 1;
}

const IDENT = /[A-Za-z0-9_$]/;

function exprStart(src, end) {
  let i = end - 1;
  while (i >= 0) {
    const ch = src[i];
    if (IDENT.test(ch) || ch === '.') { i -= 1; continue; }
    if (ch === ')' || ch === ']') { i = matchOpenBackwards(src, i) - 1; continue; }
    break;
  }
  return i + 1;
}

function chainEnd(src, from) {
  let i = from;
  while (i < src.length) {
    if (src[i] === '?' && src[i + 1] === '.' && !/\d/.test(src[i + 2] || '')) { i += 2; continue; }
    if (src[i] === '.') { i += 1; continue; }
    if (IDENT.test(src[i])) { while (i < src.length && IDENT.test(src[i])) i += 1; continue; }
    if (src[i] === '(' || src[i] === '[') { i = matchClose(src, i) + 1; continue; }
    break;
  }
  return i;
}

// Indices de "?." reales (fuera de cadenas, comentarios y expresiones regulares).
function findOptional(src, start = 0) {
  let i = start;
  let last = '';
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") { i = skipString(src, i); last = 'x'; continue; }
    if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i += 1; continue; }
    if (ch === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 2; continue; }
    if (ch === '/' && /[(,=:[!&|?{};+\-*%<>~^]|^$/.test(last)) {
      let j = i + 1;
      let inClass = false;
      while (j < src.length && (inClass || src[j] !== '/')) {
        if (src[j] === '\\') j += 1;
        else if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        j += 1;
      }
      i = j + 1;
      last = 'x';
      continue;
    }
    if (ch === '?' && src[i + 1] === '.' && !/\d/.test(src[i + 2] || '')) return i;
    if (!/\s/.test(ch)) last = ch;
    i += 1;
  }
  return -1;
}

function downlevelOptionalChaining(source) {
  let src = String(source);
  for (let guard = 0; guard < 500; guard += 1) {
    const at = findOptional(src);
    if (at < 0) return src;
    const start = exprStart(src, at);
    const end = chainEnd(src, at + 2);
    const left = src.slice(start, at);
    const rest = src.slice(at + 2, end);
    const accessor = rest.startsWith('[') || rest.startsWith('(') ? rest : `.${rest}`;
    src = `${src.slice(0, start)}((__o)=>__o==null?undefined:__o${accessor})(${left})${src.slice(end)}`;
  }
  throw new Error('No pude reescribir el código para esta TV (demasiados "?.")');
}

// Funciones modernas que Chrome 69 aún no trae.
const POLYFILLS = `
(function () {
  if (!Object.fromEntries) Object.fromEntries = function (it) { var o = {}; for (var e of it) o[e[0]] = e[1]; return o; };
  if (!String.prototype.replaceAll) String.prototype.replaceAll = function (a, b) {
    return a instanceof RegExp ? this.replace(a, b) : this.split(a).join(b);
  };
  if (!Array.prototype.at) Array.prototype.at = function (n) { n = Math.trunc(n) || 0; if (n < 0) n += this.length; return this[n]; };
  if (!String.prototype.matchAll) String.prototype.matchAll = function (re) {
    var flags = re.flags.indexOf('g') < 0 ? re.flags + 'g' : re.flags; var r = new RegExp(re.source, flags); var out = []; var m;
    while ((m = r.exec(this)) !== null) { out.push(m); if (m[0] === '') r.lastIndex += 1; } return out[Symbol.iterator]();
  };
})();
`;

class RawCdpSession extends EventEmitter {
  constructor(wsUrl) {
    super();
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
  }

  async open(timeoutMs = 10000) {
    this.ws = new WebSocket(this.wsUrl, { perMessageDeflate: false, handshakeTimeout: timeoutMs });
    await new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
    this.ws.on('message', (data) => {
      let message;
      try { message = JSON.parse(String(data)); } catch { return; }
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message || 'error CDP'}${message.error.data ? `: ${message.error.data}` : ''}`));
        else resolve(message.result || {});
      } else if (message.method) {
        this.emit(message.method, message.params || {});
      }
    });
    this.ws.on('close', () => {
      this.closed = true;
      for (const { reject } of this.pending.values()) reject(new Error('Se cerró la conexión con la TV'));
      this.pending.clear();
      this.emit('close');
    });
    this.ws.on('error', () => {});
    return this;
  }

  send(method, params = {}) {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('La conexión con la TV está cerrada'));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }), (error) => {
        if (error) {
          this.pending.delete(id);
          reject(error);
        }
      });
    });
  }

  off(event, fn) { return this.removeListener(event, fn); }

  async detach() {
    if (this.closed) return;
    await new Promise((resolve) => {
      this.ws.once('close', resolve);
      this.ws.close();
      setTimeout(resolve, 1500);
    });
  }
}

class RawPage {
  // legacy: Chrome < 80 (Tizen 5.x/6.x): reescribe "?." e inyecta polyfills. En Tizen 7+/9 se manda el código tal cual.
  constructor(session, target, { legacy = true } = {}) {
    this.session = session;
    this.target = target;
    this.legacy = legacy;
    this.currentUrl = target.url || '';
    this.timeout = 8000;
  }

  async init() {
    await this.session.send('Page.enable').catch(() => {});
    await this.session.send('Runtime.enable').catch(() => {});
    if (this.legacy) {
      await this.session.send('Page.addScriptToEvaluateOnNewDocument', { source: POLYFILLS }).catch(() => {});
      await this.session.send('Runtime.evaluate', { expression: POLYFILLS }).catch(() => {});
    }
    this.session.on('Page.frameNavigated', (params) => {
      if (params.frame && !params.frame.parentId) this.currentUrl = params.frame.url;
    });
    this.session.on('Page.navigatedWithinDocument', (params) => { if (params.url) this.currentUrl = params.url; });
    await this.refreshUrl().catch(() => {});
    this.timer = setInterval(() => { this.refreshUrl().catch(() => {}); }, 300);
    if (this.timer.unref) this.timer.unref();
    return this;
  }

  setDefaultTimeout(ms) { this.timeout = ms; }

  isClosed() { return this.session.closed; }

  url() { return this.currentUrl; }

  async refreshUrl() {
    const result = await this.session.send('Runtime.evaluate', { expression: 'location.href', returnByValue: true });
    if (typeof result.result?.value === 'string') this.currentUrl = result.result.value;
    return this.currentUrl;
  }

  async evaluate(fn, arg) {
    const body = typeof fn === 'function' ? fn.toString() : String(fn);
    const code = this.legacy ? downlevelOptionalChaining(body) : body;
    const expression = typeof fn === 'function'
      ? `(${code})(${arg === undefined ? 'undefined' : JSON.stringify(arg)})`
      : code;
    const result = await this.session.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    });
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      throw new Error(details.exception?.description || details.exception?.value || details.text || 'Error al evaluar en la TV');
    }
    return result.result ? result.result.value : undefined;
  }

  async title() {
    return this.evaluate(() => document.title);
  }

  async screenshot({ path: file, format = 'png' } = {}) {
    const shot = await this.session.send('Page.captureScreenshot', { format });
    const data = Buffer.from(shot.data, 'base64');
    if (file) await fs.writeFile(file, data);
    return data;
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

module.exports = { RawCdpSession, RawPage, downlevelOptionalChaining, POLYFILLS };
