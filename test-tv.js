
const { chromium } = require('playwright');

(async () => {
  let browser;

  try {
    browser = await chromium.connectOverCDP(
      'http://192.168.2.7:9226',
      { timeout: 10000 }
    );

    console.log('Conexión con VIDAA establecida');

    const contexts = browser.contexts();

    console.log('Contextos:', contexts.length);

    for (const context of contexts) {
      const pages = context.pages();

      console.log('Pestañas encontradas:', pages.length);

      for (const page of pages) {
        console.log('URL:', page.url());
        console.log('Título:', await page.title());
      }
    }

    // No cerrar browser: queremos conservar
    // el navegador que está ejecutándose en la TV.
  } catch (error) {
    console.error('Error de conexión:', error.message);
  }
})();
