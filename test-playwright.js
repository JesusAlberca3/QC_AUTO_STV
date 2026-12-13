
const { chromium } = require('playwright');

async function main() {
  let browser;

  try {
    browser = await chromium.connectOverCDP(
      'http://192.168.2.7:9226',
      {
        timeout: 10000,
        noDefaults: true
      }
    );

    const contexts = browser.contexts();
    if (!contexts.length) {
      throw new Error('Playwright no encontró contextos de navegador');
    }

    const pages = contexts.flatMap(context => context.pages());
    const page = pages.find(p =>
      /clarovideo/i.test(p.url())
    );

    if (!page) {
      throw new Error(
        'Conexión establecida, pero no se encontró la página de Claro Video'
      );
    }

    console.log('URL:', page.url());
    console.log('Título:', await page.title());

    const watchButton = page.locator('button.Watch-name');

    console.log(
      'Botón VER GRATIS visible:',
      await watchButton.isVisible()
    );

    console.log(
      'Texto del botón:',
      await watchButton.innerText()
    );

    await page.screenshot({
      path: 'pantalla-hisense.png'
    });

    console.log('Screenshot guardado.');

  } catch (error) {
    console.error('Diagnóstico Playwright:', error.message);
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {}
    }
  }
}

main();

