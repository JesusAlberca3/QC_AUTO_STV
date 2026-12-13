const fs = require('fs');
const path = require('path');
const { TvSession } = require('../smoke/session');
const { HarRecorder, writeHar } = require('../smoke/har');
const { harToChls } = require('../smoke/charles');
const content = require('../smoke/content');

const EVIDENCE = path.join(__dirname, 'evidencia');

async function open(moduleName) {
  const s = await TvSession.open();
  await s.connect();
  await s.openPage();
  const dir = path.join(EVIDENCE, moduleName);
  fs.mkdirSync(dir, { recursive: true });
  const har = new HarRecorder(s.cdp, { title: moduleName });
  await har.start();
  let shots = 0;

  const tv = {
    s,
    dir,
    har,
    page: s.page,
    hash: () => s.hash(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

    async key(name, wait = 1200) {
      await s.pressKey(name);
      await tv.sleep(wait);
      return tv.focus();
    },

    async keys(list, wait = 900) {
      let last;
      for (const name of list) last = await tv.key(name, wait);
      return last;
    },

    focus() {
      return s.page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return { tag: 'BODY', id: '', className: '', text: '' };
        return {
          tag: el.tagName,
          id: el.id || '',
          className: String(el.className || '').trim().replace(/\s+/g, ' '),
          text: String(el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80)
        };
      });
    },

    texts(limit = 80) {
      return s.page.evaluate((max) => {
        const shown = (el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1
            && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
        };
        const out = [];
        for (const el of document.querySelectorAll('body *')) {
          if (el.children.length || !shown(el)) continue;
          const text = String(el.innerText || '').replace(/\s+/g, ' ').trim();
          if (text) out.push(text.slice(0, 120));
          if (out.length >= max) break;
        }
        return out;
      }, limit);
    },

    focusables(limit = 60) {
      return s.page.evaluate((max) => {
        const shown = (el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
        };
        return [...document.querySelectorAll('button, input, a, .focusable, [tabindex]')]
          .filter(shown)
          .slice(0, max)
          .map((el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className || '').trim().split(/\s+/).slice(0, 3).join('.')} "${String(el.innerText || el.value || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 50)}"`);
      }, limit);
    },

    async shot(name) {
      shots += 1;
      const file = path.join(dir, `${String(shots).padStart(2, '0')}-${name}.jpg`);
      const result = await s.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
      fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
      return file;
    },

    async clickText(selector, text) {
      return s.page.evaluate(({ selector: sel, text: wanted }) => {
        const normText = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
        const target = [...document.querySelectorAll(sel)].find((el) => normText(el.innerText || el.value).includes(normText(wanted)));
        if (!target) return false;
        target.focus();
        target.click();
        return true;
      }, { selector, text });
    },

    async focusText(selector, text) {
      return s.page.evaluate(({ selector: sel, text: wanted }) => {
        const normText = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
        const target = [...document.querySelectorAll(sel)].find((el) => normText(el.innerText || el.value).includes(normText(wanted)));
        if (!target) return false;
        target.focus();
        return document.activeElement === target;
      }, { selector, text });
    },

    async typeKeyboard(text) {
      for (const char of text) {
        const result = await s.page.evaluate(content.typeOnKeyboard, char);
        if (!result.ok) return { ok: false, char, keys: result.keys };
        await tv.sleep(200);
      }
      return { ok: true };
    },

    broken() {
      return s.page.evaluate(content.readTexts).then((texts) => texts
        .map((item) => ({ text: item.text, reasons: content.brokenReasons(item.text) }))
        .filter((item) => item.reasons.length || /^N\/A$|\bN\/A\b/.test(item.text)));
    },

    images() {
      return s.page.evaluate(content.readImages);
    },

    async close() {
      const log = await har.stop();
      const harFile = path.join(dir, 'network.har');
      await writeHar(harFile, log);
      try {
        await harToChls(harFile);
      } catch (error) {
        console.log('chls:', error.message);
      }
      await s.disconnect();
      return har.summary();
    }
  };
  return tv;
}

module.exports = { open, EVIDENCE };
