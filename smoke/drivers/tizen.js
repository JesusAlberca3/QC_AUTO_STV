// Driver Samsung Tizen: mismo contrato que VIDAA/webOS (CDP + DOM).
// Requisitos: Tizen Studio en esta PC (certificados de dispositivo), TV en Developer Mode,
// app .wgt firmada e instalada, inspector CDP (suele quedar en localhost tras sdb forward / Debug as).
// Playwright se engancha con connectOverCDP({ noDefaults: true }).
const { VidaaDriver, KEYS } = require('./vidaa');

class TizenDriver extends VidaaDriver {
  constructor() {
    super();
    this.platform = 'tizen';
  }

  async openPage() {
    if (!this.browser) await this.connect();
    const pages = this.browser.contexts().flatMap((context) => context.pages());
    let page = pages.find((item) => /clarovideo|claro.?video|samsung/i.test(item.url()));
    if (!page && pages.length === 1) page = pages[0];
    if (!page) {
      page = pages.find((item) => /^https?:/i.test(item.url()) && !/devtools|chrome-error/i.test(item.url()));
    }
    if (!page) {
      const urls = pages.map((item) => item.url()).join(', ') || '(ninguna)';
      throw new Error(
        `No está abierta la página de Claro Video en Tizen. Lanza el .wgt en modo debug (Tizen Studio / sdb) y apunta TV_CDP al puerto reenviado. Pestañas: ${urls}`
      );
    }
    this.page = page;
    page.setDefaultTimeout(8000);
    if (!this.cdp) this.cdp = await page.context().newCDPSession(page);
    return page;
  }
}

module.exports = { TizenDriver, KEYS };
