const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { NetCapture, hostFor } = require('./net-capture');

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

test('anota una petición HTTP completa y un túnel HTTPS, y guarda el HAR', async () => {
  const web = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('hola');
  });
  const webPort = await listen(web);
  const echo = net.createServer((socket) => socket.on('data', (chunk) => socket.write(chunk)));
  const echoPort = await listen(echo);
  const capture = await new NetCapture({ port: 18899 }).start();
  try {
    const body = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: capture.port, path: `http://127.0.0.1:${webPort}/api/x?a=1`, headers: { host: `127.0.0.1:${webPort}` } }, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, data }));
      }).on('error', reject);
    });
    assert.deepEqual(body, { status: 200, data: 'hola' });

    await new Promise((resolve, reject) => {
      const socket = net.connect(capture.port, '127.0.0.1', () => {
        socket.write(`CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\nHost: 127.0.0.1:${echoPort}\r\n\r\n`);
      });
      let stage = 0;
      socket.on('data', (chunk) => {
        if (stage === 0 && /200 Connection Established/.test(chunk.toString())) {
          stage = 1;
          socket.write('ping');
        } else if (stage === 1) {
          assert.equal(chunk.toString(), 'ping');
          socket.end();
        }
      });
      socket.on('close', resolve);
      socket.on('error', reject);
    });
    await new Promise((resolve) => setTimeout(resolve, 100));

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'net-'));
    const saved = await capture.save(dir, { chls: false });
    const har = JSON.parse(fs.readFileSync(saved.har, 'utf8'));
    assert.equal(har.log.version, '1.2');
    const [http1, tunnel] = [har.log.entries.find((e) => e.request.method === 'GET'), har.log.entries.find((e) => e.request.method === 'CONNECT')];
    assert.equal(http1.response.status, 200);
    assert.equal(http1.response.content.size, 4);
    assert.deepEqual(http1.request.queryString, [{ name: 'a', value: '1' }]);
    assert.equal(tunnel._tunel, true);
    assert.equal(tunnel.response.status, 200);
    assert.equal(tunnel._bytesEnviados, 4);
    assert.equal(tunnel._bytesRecibidos, 4);
  } finally {
    await capture.stop();
    web.close();
    echo.close();
  }
});

test('un túnel que no conecta queda con estado 0 y el error', async () => {
  const capture = await new NetCapture({ port: 18920 }).start();
  try {
    await new Promise((resolve) => {
      const socket = net.connect(capture.port, '127.0.0.1', () => socket.write('CONNECT 127.0.0.1:1 HTTP/1.1\r\nHost: x\r\n\r\n'));
      socket.on('data', () => {});
      socket.on('close', resolve);
      socket.on('error', resolve);
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const [entry] = capture.har().log.entries;
    assert.equal(entry.response.status, 0);
    assert.match(entry._error, /ECONNREFUSED/);
  } finally {
    await capture.stop();
  }
});

test('hostFor: emulador usa 10.0.2.2 y una TV de red usa la IP de esta Mac en su subred', () => {
  assert.equal(hostFor('emulator-5554'), '10.0.2.2');
  const interfaces = { en0: [{ family: 'IPv4', internal: false, address: '192.168.2.1', netmask: '255.255.255.0' }], lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0' }] };
  assert.equal(hostFor('192.168.2.35:5555', interfaces), '192.168.2.1');
  assert.equal(hostFor('10.9.9.9:5555', interfaces), null);
});
