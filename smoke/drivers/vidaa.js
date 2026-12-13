const { chromium } = require('playwright');
const config = require('../config');

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  Back: { key: 'GoBack', code: 'BrowserBack', windowsVirtualKeyCode: 461 }
};
for (let digit = 0; digit <= 9; digit += 1) {
  KEYS[String(digit)] = {
    key: String(digit),
    code: `Digit${digit}`,
    windowsVirtualKeyCode: 48 + digit,
    text: String(digit)
  };
}

class VidaaDriver {
  constructor() {
    this.platform = 'vidaa';
    this.keys = KEYS;
    this.browser = null;
    this.page = null;
    this.cdp = null;
    this.endpoint = null;
    this.version = null;
  }

  async connect(port) {
    const endpoint = config.resolveCdp(port);
    if (this.browser) {
      if (endpoint !== this.endpoint) {
        throw new Error(`La sesión ya está conectada a ${this.endpoint}`);
      }
      return this.version;
    }

    let version;
    try {
      const response = await fetch(`${endpoint}/json/version`, {
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      version = await response.json();
    } catch (error) {
      throw new Error(`No hay DevTools en ${endpoint}. ${error.message}`);
    }

    this.browser = await chromium.connectOverCDP(endpoint, {
      timeout: config.connectTimeout,
      noDefaults: true
    });
    this.endpoint = endpoint;
    this.version = version;
    return version;
  }

  describe() {
    return { target: this.endpoint || '', browser: this.version?.Browser || '' };
  }

  async openPage() {
    if (!this.browser) await this.connect();
    const pages = this.browser.contexts().flatMap((context) => context.pages());
    const page = pages.find((item) => /clarovideo/i.test(item.url()));
    if (!page) {
      const urls = pages.map((item) => item.url()).join(', ') || '(ninguna)';
      throw new Error(`No está abierta la página de Claro Video. Pestañas: ${urls}`);
    }
    this.page = page;
    page.setDefaultTimeout(8000);
    if (!this.cdp) this.cdp = await page.context().newCDPSession(page);
    return page;
  }

  async pressKey(name) {
    const key = KEYS[name];
    if (!key) {
      throw new Error(`Tecla desconocida "${name}". Usa: ${Object.keys(KEYS).join(', ')}`);
    }
    if (!this.cdp) await this.openPage();
    const { text, ...base } = key;
    const event = { ...base, nativeVirtualKeyCode: base.windowsVirtualKeyCode };
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
    if (text) {
      await this.cdp.send('Input.dispatchKeyEvent', {
        type: 'char',
        key: base.key,
        text,
        unmodifiedText: text,
        windowsVirtualKeyCode: base.windowsVirtualKeyCode
      });
    }
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  }

  async typeText(text) {
    if (!this.cdp) await this.openPage();
    await this.cdp.send('Input.insertText', { text });
  }

  async screenshot({ format = 'png', quality } = {}) {
    if (!this.cdp) await this.openPage();
    const options = format === 'jpeg' ? { format, quality: quality || 70 } : { format };
    const shot = await this.cdp.send('Page.captureScreenshot', options);
    return { data: Buffer.from(shot.data, 'base64'), ext: format === 'jpeg' ? 'jpg' : 'png' };
  }

  async screenText() {
    if (!this.page) await this.openPage();
    return this.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim());
  }

  async close() {
    const browser = this.browser;
    this.browser = null;
    this.page = null;
    this.cdp = null;
    if (!browser) return;
    await Promise.race([
      browser.close().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 5000))
    ]);
  }
}

module.exports = { VidaaDriver, KEYS };
