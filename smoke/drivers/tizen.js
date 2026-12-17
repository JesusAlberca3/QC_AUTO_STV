// Driver Samsung Tizen: mismo contrato que VIDAA/webOS (CDP + DOM), pero sin Playwright.
// Tizen 5.5 trae Chrome 69: Playwright (connectOverCDP) no ve las pestañas, así que se habla CDP directo
// por WebSocket (smoke/drivers/raw-cdp.js).
// Requisitos: Tizen Studio en esta PC (certificados), TV en Developer Mode, app .wgt firmada lanzada en debug
// y el puerto reenviado (npm run tizen:conectar).
const config = require('../config');
const { KEYS, VidaaDriver } = require('./vidaa');
const { RawCdpSession, RawPage } = require('./raw-cdp');

const APP_URL = /clarovideo|claro.?video|amx|telmex|samsung/i;
const SKIP_URL = /^(devtools:|chrome-extension:|chrome-error:|about:blank$)/i;

class TizenDriver extends VidaaDriver {
  constructor() {
    super();
    this.platform = 'tizen';
    this.raw = null;
  }

  async connect(port) {
    const endpoint = config.resolveCdp(port);
    if (this.endpoint && endpoint !== this.endpoint) {
      throw new Error(`La sesión ya está conectada a ${this.endpoint}`);
    }
    if (this.version) return this.version;
    let version;
    try {
      const response = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      version = await response.json();
    } catch (error) {
      throw new Error(`No hay DevTools en ${endpoint}. ${error.message}. ¿Corriste npm run tizen:conectar (sdb forward)?`);
    }
    // "Tizen 5.5" / "Tizen 9.0" sale del User-Agent; sirve para el reporte y para saber si el Chrome es viejo.
    const tizen = (String(version['User-Agent'] || '').match(/Tizen\s+([\d.]+)/i) || [])[1] || '';
    const chrome = Number((String(version.Browser || '').match(/Chrome\/(\d+)/) || [])[1]) || 0;
    this.tizenVersion = tizen;
    this.legacy = chrome > 0 && chrome < 80;
    this.endpoint = endpoint;
    this.version = { ...version, Browser: `${tizen ? `Tizen ${tizen} · ` : ''}${version.Browser || ''}`.trim() };
    return this.version;
  }

  async targets() {
    const list = await (await fetch(`${this.endpoint}/json/list`, { signal: AbortSignal.timeout(8000) })).json();
    return list.filter((item) => item.type === 'page' && item.webSocketDebuggerUrl);
  }

  async openPage() {
    if (!this.endpoint) await this.connect();
    if (this.page && !this.page.isClosed()) return this.page;
    const targets = await this.targets();
    const usable = targets.filter((item) => !SKIP_URL.test(item.url || ''));
    const target = usable.find((item) => APP_URL.test(`${item.url} ${item.title || ''}`)) || usable[0];
    if (!target) {
      const seen = targets.map((item) => `${item.title || '(sin título)'} ${item.url}`).join(' | ') || '(ninguna)';
      throw new Error(
        `El inspector responde pero no hay página de Claro Video abierta en la TV. Abre la app en modo debug y vuelve a correr npm run tizen:conectar. Pestañas: ${seen}`
      );
    }
    let wsUrl = target.webSocketDebuggerUrl;
    // El inspector anuncia 127.0.0.1 o la IP de la TV; el forward está en el host de TV_CDP.
    const base = new URL(this.endpoint);
    const socket = new URL(wsUrl);
    socket.hostname = base.hostname;
    socket.port = base.port;
    wsUrl = socket.toString();

    this.raw = await new RawCdpSession(wsUrl).open();
    this.cdp = this.raw;
    this.page = await new RawPage(this.raw, target, { legacy: this.legacy !== false }).init();
    return this.page;
  }

  describe() {
    return { target: this.endpoint || '', browser: this.version?.Browser || '' };
  }

  async close() {
    const raw = this.raw;
    this.raw = null;
    if (this.page?.dispose) this.page.dispose();
    this.page = null;
    this.cdp = null;
    this.version = null;
    this.endpoint = null;
    if (raw) await raw.detach().catch(() => {});
  }
}

module.exports = { TizenDriver, KEYS };
