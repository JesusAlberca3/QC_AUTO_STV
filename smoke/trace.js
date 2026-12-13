const fs = require('fs/promises');

const DEFAULT_CATEGORIES = 'devtools.timeline,toplevel,blink.user_timing,blink.console';
const MAX_EVENTS = 60000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Tiempo agotado en ${label} (${ms} ms)`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function takeEvents(params) {
  if (Array.isArray(params)) return params;
  if (Array.isArray(params?.value)) return params.value;
  return [];
}

function unlisten(session, event, fn) {
  if (typeof session.off === 'function') session.off(event, fn);
  else session.removeListener(event, fn);
}

async function ensureTracingStopped(session, timeoutMs = 4000) {
  if (!session) return;
  const ms = Math.min(timeoutMs, 5000);
  await withTimeout(session.send('Tracing.end'), ms, 'Tracing.end').catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 120));
}

async function startChromeTrace(session, options = {}) {
  const categories = options.categories || DEFAULT_CATEGORIES;
  const commandTimeout = options.commandTimeout ?? 8000;
  const completeTimeout = options.completeTimeout ?? 8000;
  const events = [];
  let complete = null;
  let truncated = false;

  const onData = (params) => {
    if (truncated) return;
    for (const event of takeEvents(params)) {
      if (events.length >= MAX_EVENTS) {
        truncated = true;
        return;
      }
      events.push(event);
    }
  };
  const onComplete = (params) => {
    complete = params || {};
  };

  session.on('Tracing.dataCollected', onData);
  session.on('Tracing.tracingComplete', onComplete);

  const detach = () => {
    unlisten(session, 'Tracing.dataCollected', onData);
    unlisten(session, 'Tracing.tracingComplete', onComplete);
  };

  const start = () => session.send('Tracing.start', {
    transferMode: 'ReportEvents',
    categories
  });

  try {
    await withTimeout(start(), commandTimeout, 'Tracing.start');
  } catch (error) {
    if (!/already (been )?started/i.test(error.message)) {
      detach();
      await session.send('Tracing.end').catch(() => {});
      throw error;
    }

    await withTimeout(session.send('Tracing.end'), commandTimeout, 'Tracing.end').catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 100));
    events.length = 0;
    complete = null;

    try {
      await withTimeout(start(), commandTimeout, 'Tracing.start');
    } catch (retryError) {
      detach();
      await session.send('Tracing.end').catch(() => {});
      throw retryError;
    }
  }

  return {
    categories,
    async stop() {
      let stopError = null;
      try {
        await withTimeout(session.send('Tracing.end'), commandTimeout, 'Tracing.end');
        const begin = Date.now();
        while (!complete && Date.now() - begin < completeTimeout) {
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
      } catch (error) {
        stopError = error.message;
      } finally {
        detach();
      }

      return {
        events,
        categories,
        truncated,
        partial: !complete || Boolean(stopError),
        dataLossOccurred: Boolean(complete?.dataLossOccurred),
        error: stopError
      };
    }
  };
}

async function writeChromeTrace(file, events) {
  await fs.writeFile(file, JSON.stringify({ traceEvents: events }));
}

module.exports = {
  ensureTracingStopped,
  startChromeTrace,
  writeChromeTrace,
  DEFAULT_CATEGORIES
};
