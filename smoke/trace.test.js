const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { startChromeTrace, writeChromeTrace } = require('./trace');

function fakeSession() {
  const handlers = {};
  return {
    handlers,
    on(event, fn) {
      handlers[event] = handlers[event] || [];
      handlers[event].push(fn);
    },
    off(event, fn) {
      handlers[event] = (handlers[event] || []).filter((item) => item !== fn);
    },
    emit(event, params) {
      for (const fn of handlers[event] || []) fn(params);
    }
  };
}

test('junta los eventos que DevTools devuelve al cerrar la traza', async () => {
  const session = fakeSession();
  session.send = async (method) => {
    if (method === 'Tracing.end') {
      session.emit('Tracing.dataCollected', { value: [{ name: 'RunTask', ph: 'X' }] });
      session.emit('Tracing.tracingComplete', { dataLossOccurred: false });
    }
    return {};
  };

  const trace = await startChromeTrace(session, { categories: 'toplevel' });
  const result = await trace.stop();
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].name, 'RunTask');
  assert.equal(result.dataLossOccurred, false);
  assert.equal(result.partial, false);
});

test('si la traza ya estaba activa, la cierra y vuelve a empezar', async () => {
  const session = fakeSession();
  let starts = 0;
  let ends = 0;
  session.send = async (method) => {
    if (method === 'Tracing.start') {
      starts += 1;
      if (starts === 1) throw new Error('Tracing already started');
      return {};
    }
    if (method === 'Tracing.end') {
      ends += 1;
      if (ends >= 2) {
        session.emit('Tracing.dataCollected', { value: [{ name: 'AfterRetry' }] });
        session.emit('Tracing.tracingComplete', {});
      }
      return {};
    }
    return {};
  };

  const trace = await startChromeTrace(session, { categories: 'toplevel', commandTimeout: 1000 });
  const result = await trace.stop();
  assert.equal(starts, 2);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].name, 'AfterRetry');
});

test('no se queda colgado si DevTools no cierra la traza', async () => {
  const session = fakeSession();
  session.send = async (method) => {
    if (method === 'Tracing.start') return {};
    if (method === 'Tracing.end') return new Promise(() => {});
    return {};
  };

  const trace = await startChromeTrace(session, {
    categories: 'toplevel',
    commandTimeout: 40,
    completeTimeout: 40
  });
  const result = await trace.stop();
  assert.equal(result.partial, true);
  assert.match(result.error, /Tiempo agotado/);
});

test('escribe un JSON con traceEvents', async () => {
  const file = path.join(os.tmpdir(), `hisense-trace-${Date.now()}.json`);
  await writeChromeTrace(file, [{ name: 'RunTask' }]);
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(saved.traceEvents[0].name, 'RunTask');
  await fs.unlink(file);
});
