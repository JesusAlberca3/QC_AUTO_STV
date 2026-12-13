const { test } = require('node:test');
const assert = require('node:assert/strict');
const { HarRecorder } = require('./har');

function fakeSession() {
  const handlers = {};
  return {
    sent: [],
    on(event, fn) {
      (handlers[event] = handlers[event] || []).push(fn);
    },
    off(event, fn) {
      handlers[event] = (handlers[event] || []).filter((item) => item !== fn);
    },
    emit(event, params) {
      for (const fn of handlers[event] || []) fn(params);
    },
    async send(method) {
      this.sent.push(method);
      return {};
    }
  };
}

test('arma una entrada HAR con petición, respuesta y tiempos', async () => {
  const session = fakeSession();
  const recorder = new HarRecorder(session, { pageUrl: 'http://tv/#/home' });
  await recorder.start();
  assert.deepEqual(session.sent, ['Network.enable']);

  session.emit('Network.requestWillBeSent', {
    requestId: '1',
    request: { url: 'https://api.test/manifest.mpd?x=1', method: 'GET', headers: { Accept: '*/*' } },
    timestamp: 100,
    wallTime: 1796000000,
    type: 'XHR'
  });
  session.emit('Network.responseReceived', {
    requestId: '1',
    type: 'XHR',
    response: {
      status: 200,
      statusText: 'OK',
      headers: { 'Content-Type': 'application/dash+xml' },
      mimeType: 'application/dash+xml',
      protocol: 'h2',
      remoteIPAddress: '1.2.3.4',
      timing: { dnsStart: 1, dnsEnd: 3, connectStart: 3, connectEnd: 8, sslStart: 4, sslEnd: 8, sendStart: 9, sendEnd: 10, receiveHeadersEnd: 40 }
    }
  });
  session.emit('Network.loadingFinished', { requestId: '1', timestamp: 100.05, encodedDataLength: 900 });

  const har = await recorder.stop();
  const [entry] = har.log.entries;
  assert.equal(har.log.version, '1.2');
  assert.equal(entry.request.url, 'https://api.test/manifest.mpd?x=1');
  assert.deepEqual(entry.request.queryString, [{ name: 'x', value: '1' }]);
  assert.equal(entry.response.status, 200);
  assert.equal(entry.response.httpVersion, 'HTTP/2');
  assert.equal(entry.response.content.size, 900);
  assert.equal(entry.time, 50);
  assert.equal(entry.timings.wait, 30);
  assert.equal(entry.serverIPAddress, '1.2.3.4');
  assert.equal(entry._resourceType, 'xhr');
});

test('un segmento bloqueado por CORS queda con su estado real y el motivo', async () => {
  const session = fakeSession();
  const recorder = new HarRecorder(session);
  await recorder.start();
  session.emit('Network.requestWillBeSent', {
    requestId: '2',
    request: { url: 'https://cdn.test/Channel(A)/item_Segment-1.m4v', method: 'GET', headers: {} },
    timestamp: 10,
    wallTime: 1796000001,
    type: 'XHR'
  });
  session.emit('Network.responseReceivedExtraInfo', {
    requestId: '2',
    statusCode: 403,
    headers: { 'content-type': 'text/html' }
  });
  session.emit('Network.loadingFailed', {
    requestId: '2',
    timestamp: 10.2,
    errorText: 'net::ERR_FAILED',
    corsErrorStatus: { corsError: 'MissingAllowOriginHeader' }
  });

  const summary = recorder.summary();
  assert.equal(summary.failed, 1);
  assert.equal(summary.media.failed, 1);
  assert.equal(summary.reasons.MissingAllowOriginHeader, 1);

  const har = await recorder.stop();
  const [entry] = har.log.entries;
  assert.equal(entry.response.status, 403);
  assert.equal(entry._corsError, 'MissingAllowOriginHeader');
  assert.equal(entry._error, 'net::ERR_FAILED');
});

test('una redirección cierra la primera entrada y sigue con la nueva dirección', async () => {
  const session = fakeSession();
  const recorder = new HarRecorder(session);
  await recorder.start();
  session.emit('Network.requestWillBeSent', {
    requestId: '3',
    request: { url: 'http://a.test/', method: 'GET', headers: {} },
    timestamp: 1,
    wallTime: 1796000002
  });
  session.emit('Network.requestWillBeSent', {
    requestId: '3',
    request: { url: 'https://a.test/', method: 'GET', headers: {} },
    timestamp: 1.1,
    wallTime: 1796000002.1,
    redirectResponse: { status: 301, statusText: 'Moved', headers: { Location: 'https://a.test/' } }
  });
  session.emit('Network.responseReceived', {
    requestId: '3',
    response: { status: 200, headers: {}, mimeType: 'text/html' }
  });
  session.emit('Network.loadingFinished', { requestId: '3', timestamp: 1.2, encodedDataLength: 10 });

  const har = await recorder.stop();
  assert.equal(har.log.entries.length, 2);
  assert.equal(har.log.entries[0].response.status, 301);
  assert.equal(har.log.entries[0].response.redirectURL, 'https://a.test/');
  assert.equal(har.log.entries[1].response.status, 200);
});

test('al cerrar, las peticiones sin terminar quedan marcadas como incompletas', async () => {
  const session = fakeSession();
  const recorder = new HarRecorder(session);
  await recorder.start();
  session.emit('Network.requestWillBeSent', {
    requestId: '4',
    request: { url: 'https://slow.test/', method: 'GET', headers: {} },
    timestamp: 1,
    wallTime: 1796000003
  });
  const har = await recorder.stop();
  assert.equal(har.log.entries[0]._incomplete, true);
});
