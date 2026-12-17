const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const WebSocket = require('ws');
const { downlevelOptionalChaining, RawCdpSession, RawPage } = require('./raw-cdp');
const { TizenDriver } = require('./tizen');

function same(source, ...envs) {
  const down = downlevelOptionalChaining(source);
  assert.ok(!/\?\.(?!\d)/.test(down), `quedó "?." en: ${down}`);
  for (const env of envs) {
    const run = (code) => new Function('env', `with (env) { return (${code}); }`)(env);
    assert.deepEqual(run(down), run(source));
  }
}

test('reescribe ?. sin cambiar el resultado', () => {
  same('a?.b', { a: { b: 1 } }, { a: null }, { a: undefined });
  same('a?.b.c', { a: { b: { c: 2 } } }, { a: { b: null } === null ? null : { b: { c: 3 } } });
  same('a?.b?.c', { a: { b: { c: 4 } } }, { a: { b: null } }, { a: null });
  same("a?.[k]", { a: { x: 5 }, k: 'x' }, { a: null, k: 'x' });
  same('a?.f(1, 2)', { a: { f: (x, y) => x + y } }, { a: null });
  same("String(a?.b || '').trim()", { a: { b: ' hola ' } }, { a: null });
  same('(a?.b) ? 1 : 2', { a: { b: 1 } }, { a: null });
  same('x ? .5 : 1', { x: true });
  same("[1, 2].map((n) => n?.toString())", {});
});

test('no toca "?." dentro de cadenas ni regex', () => {
  const src = "const s = 'a?.b'; const r = /x?.y/; s";
  assert.equal(downlevelOptionalChaining(src), src);
});

test('RawPage evalúa funciones con argumentos contra un CDP falso', async () => {
  const server = http.createServer();
  const wss = new WebSocket.Server({ server });
  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      const { id, method, params } = JSON.parse(String(raw));
      let result = {};
      if (method === 'Runtime.evaluate') {
        if (params.expression === 'location.href') result = { result: { value: 'https://tv.test/#/home' } };
        else if (/^\(\(/.test(params.expression) || /^\(\(?\(/.test(params.expression) || /^\(\s*\(/.test(params.expression)) {
          result = { result: { value: new Function(`return (${params.expression})`)() } };
        }
      }
      ws.send(JSON.stringify({ id, result }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const session = await new RawCdpSession(`ws://127.0.0.1:${port}`).open();
  const page = await new RawPage(session, { url: '' }).init();
  try {
    assert.equal(page.url(), 'https://tv.test/#/home');
    assert.equal(await page.evaluate((n) => ({ a: n }).a?.toFixed(1), 3), '3.0');
    assert.equal(await page.evaluate(() => null?.x), undefined);
  } finally {
    page.dispose();
    await session.detach();
    wss.close();
    server.close();
  }
});

test('TizenDriver no depende de Playwright', () => {
  const driver = new TizenDriver();
  assert.equal(driver.platform, 'tizen');
  assert.equal(driver.browser, null);
});
