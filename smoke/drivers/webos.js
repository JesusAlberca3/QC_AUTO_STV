// Driver LG webOS: mismo contrato que VIDAA (CDP + DOM).
// Requisitos: Developer Mode en la TV, app .ipk de desarrollo instalada e inspector en el puerto 9998
// (ares-inspect o http://IP:9998). Playwright se engancha con connectOverCDP({ noDefaults: true }).
const { VidaaDriver, KEYS } = require('./vidaa');

class WebOsDriver extends VidaaDriver {
  constructor() {
    super();
    this.platform = 'webos';
  }

  async openPage() {
    if (!this.browser) await this.connect();
    const pages = this.browser.contexts().flatMap((context) => context.pages());
    let page = pages.find((item) => /clarovideo|claro.?video/i.test(item.url()));
    if (!page && pages.length === 1) page = pages[0];
    if (!page) {
      page = pages.find((item) => /^https?:/i.test(item.url()) && !/devtools|chrome-error/i.test(item.url()));
    }
    if (!page) {
      const urls = pages.map((item) => item.url()).join(', ') || '(ninguna)';
      throw new Error(
        `No está abierta la página de Claro Video en webOS. Abre la app en la TV (Developer Mode + .ipk de desarrollo). Pestañas: ${urls}`
      );
    }
    this.page = page;
    page.setDefaultTimeout(8000);
    if (!this.cdp) this.cdp = await page.context().newCDPSession(page);
    return page;
  }
}

module.exports = { WebOsDriver, KEYS };
