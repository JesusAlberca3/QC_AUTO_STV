const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { convert, findCharles, harToChls } = require('./charles');

test('falla con un mensaje claro si no encuentra Charles', async () => {
  await assert.rejects(
    convert('a.har', 'a.chls', { charles: path.join(os.tmpdir(), 'no-existe-charles') }),
    /ENOENT/
  );
});

test('convierte un HAR a chls con Charles', { skip: !findCharles() || process.env.CHARLES === '0' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chls-'));
  const har = path.join(dir, 'network.har');
  fs.writeFileSync(har, JSON.stringify({
    log: {
      version: '1.2',
      creator: { name: 'test', version: '1' },
      pages: [],
      entries: [{
        startedDateTime: '2026-12-02T00:00:00.000Z',
        time: 10,
        request: { method: 'GET', url: 'https://example.test/a.mpd', httpVersion: 'HTTP/1.1', cookies: [], headers: [], queryString: [], headersSize: -1, bodySize: 0 },
        response: { status: 200, statusText: 'OK', httpVersion: 'HTTP/1.1', cookies: [], headers: [], content: { size: 0, mimeType: 'application/dash+xml' }, redirectURL: '', headersSize: -1, bodySize: 0 },
        cache: {},
        timings: { send: 0, wait: 10, receive: 0 }
      }]
    }
  }));
  const result = await harToChls(har);
  assert.equal(result.file, path.join(dir, 'network.chls'));
  assert.ok(result.size > 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
