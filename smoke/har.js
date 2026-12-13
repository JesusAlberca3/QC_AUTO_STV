const fs = require('fs/promises');

const MAX_ENTRIES = 5000;
const MEDIA = /\.(m4v|m4a|m4s|mp4|ts|aac|vtt)$|segment-/i;
const MANIFEST = /\.(mpd|m3u8)$/i;

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function pick(source, pattern) {
  const out = {};
  for (const [key, value] of Object.entries(source || {})) {
    if (pattern.test(key) && value !== '' && value !== null && value !== undefined) {
      out[key] = typeof value === 'string' ? value.slice(0, 300) : value;
    }
  }
  return out;
}

function playerErrors(entries) {
  const reports = [];
  for (const entry of entries) {
    const url = entry.request.url;
    if (/youbora.*\/error/i.test(url)) {
      const query = Object.fromEntries(entry.request.queryString.map((item) => [item.name, item.value]));
      reports.push({
        source: 'youbora',
        at: entry.startedDateTime,
        ...pick(query, /^(errorCode|msg|errorMsg|errorLevel|errorMetadata|player|playerVersion)$/)
      });
    } else if (/bitmovin.*\/analytics\/error/i.test(url) && entry.request.postData?.text) {
      let body;
      try {
        body = JSON.parse(entry.request.postData.text);
      } catch {
        body = { raw: entry.request.postData.text.slice(0, 300) };
      }
      reports.push({
        source: 'bitmovin',
        at: entry.startedDateTime,
        ...pick(body, /error|drm|streamFormat|raw/i)
      });
    }
  }
  return reports;
}

function headerList(headers) {
  return Object.entries(headers || {}).map(([name, value]) => ({
    name,
    value: String(value)
  }));
}

function queryList(url) {
  try {
    return [...new URL(url).searchParams].map(([name, value]) => ({ name, value }));
  } catch {
    return [];
  }
}

function httpVersion(protocol) {
  if (!protocol) return 'HTTP/1.1';
  if (/^h2/i.test(protocol)) return 'HTTP/2';
  if (/^h3/i.test(protocol)) return 'HTTP/3';
  return protocol.toUpperCase();
}

function headerValue(headers, name) {
  const wanted = name.toLowerCase();
  const found = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === wanted);
  return found ? String(found[1]) : '';
}

function timingsOf(timing, totalMs) {
  if (!timing) {
    return {
      blocked: -1,
      dns: -1,
      connect: -1,
      ssl: -1,
      send: 0,
      wait: Math.max(0, totalMs),
      receive: 0
    };
  }

  const span = (start, end) => (start >= 0 && end >= 0 ? Math.max(0, end - start) : -1);
  const blocked = timing.dnsStart >= 0
    ? timing.dnsStart
    : (timing.connectStart >= 0 ? timing.connectStart : Math.max(0, timing.sendStart));
  const send = span(timing.sendStart, timing.sendEnd);
  const wait = span(timing.sendEnd, timing.receiveHeadersEnd);
  const used = Math.max(0, blocked) + Math.max(0, send) + Math.max(0, wait)
    + Math.max(0, span(timing.dnsStart, timing.dnsEnd))
    + Math.max(0, span(timing.connectStart, timing.connectEnd));

  return {
    blocked,
    dns: span(timing.dnsStart, timing.dnsEnd),
    connect: span(timing.connectStart, timing.connectEnd),
    ssl: span(timing.sslStart, timing.sslEnd),
    send: Math.max(0, send),
    wait: Math.max(0, wait),
    receive: Math.max(0, totalMs - used)
  };
}

class HarRecorder {
  constructor(session, options = {}) {
    this.session = session;
    this.pageUrl = options.pageUrl || '';
    this.title = options.title || '';
    this.creator = options.creator || { name: 'hisense-smoke', version: '1.0.0' };
    this.browser = options.browser || { name: 'VIDAA Chromium', version: '' };
    this.active = new Map();
    this.entries = [];
    this.dropped = 0;
    this.listeners = [];
    this.startedAt = null;
  }

  listen(event, fn) {
    this.session.on(event, fn);
    this.listeners.push([event, fn]);
  }

  async start() {
    this.startedAt = new Date();
    this.listen('Network.requestWillBeSent', (event) => this.onRequest(event));
    this.listen('Network.requestWillBeSentExtraInfo', (event) => this.onRequestExtra(event));
    this.listen('Network.responseReceived', (event) => this.onResponse(event));
    this.listen('Network.responseReceivedExtraInfo', (event) => this.onResponseExtra(event));
    this.listen('Network.dataReceived', (event) => this.onData(event));
    this.listen('Network.loadingFinished', (event) => this.onFinished(event));
    this.listen('Network.loadingFailed', (event) => this.onFailed(event));
    await this.session.send('Network.enable', {
      maxTotalBufferSize: 0,
      maxResourceBufferSize: 0
    });
  }

  record(requestId) {
    let item = this.active.get(requestId);
    if (!item) {
      item = { requestId, request: {}, extraRequestHeaders: null, received: 0 };
      this.active.set(requestId, item);
    }
    return item;
  }

  onRequest(event) {
    if (event.redirectResponse) {
      const previous = this.active.get(event.requestId);
      if (previous) {
        previous.response = event.redirectResponse;
        previous.redirectURL = event.request.url;
        previous.endTimestamp = event.timestamp;
        this.finalize(previous);
      }
    }

    const item = {
      requestId: event.requestId,
      request: event.request,
      type: event.type,
      timestamp: event.timestamp,
      wallTime: event.wallTime,
      initiator: event.initiator?.type,
      extraRequestHeaders: null,
      received: 0
    };
    const pendingExtra = this.active.get(event.requestId)?.extraRequestHeaders;
    if (pendingExtra) item.extraRequestHeaders = pendingExtra;
    this.active.set(event.requestId, item);
  }

  onRequestExtra(event) {
    this.record(event.requestId).extraRequestHeaders = event.headers;
  }

  onResponse(event) {
    const item = this.record(event.requestId);
    item.response = event.response;
    if (event.type) item.type = event.type;
  }

  onResponseExtra(event) {
    const item = this.record(event.requestId);
    item.extraResponse = {
      status: event.statusCode,
      headers: event.headers
    };
  }

  onData(event) {
    this.record(event.requestId).received += event.encodedDataLength || event.dataLength || 0;
  }

  onFinished(event) {
    const item = this.active.get(event.requestId);
    if (!item) return;
    item.endTimestamp = event.timestamp;
    item.encodedDataLength = event.encodedDataLength;
    this.finalize(item);
  }

  onFailed(event) {
    const item = this.active.get(event.requestId);
    if (!item) return;
    item.endTimestamp = event.timestamp;
    item.failure = {
      errorText: event.errorText,
      canceled: Boolean(event.canceled),
      blockedReason: event.blockedReason || null,
      corsError: event.corsErrorStatus?.corsError || null
    };
    this.finalize(item);
  }

  finalize(item, incomplete = false) {
    this.active.delete(item.requestId);
    if (!item.request?.url) return;
    if (this.entries.length >= MAX_ENTRIES) {
      this.dropped += 1;
      return;
    }
    this.entries.push(this.toEntry(item, incomplete));
  }

  toEntry(item, incomplete) {
    const request = item.request;
    const response = item.response || null;
    const extra = item.extraResponse || null;
    const totalMs = item.endTimestamp && item.timestamp
      ? Math.max(0, (item.endTimestamp - item.timestamp) * 1000)
      : 0;
    const status = response?.status ?? extra?.status ?? 0;
    const responseHeaders = response?.headers || extra?.headers || {};
    const mimeType = response?.mimeType || headerValue(responseHeaders, 'content-type') || '';
    const bodySize = item.encodedDataLength ?? item.received ?? -1;

    const entry = {
      startedDateTime: new Date((item.wallTime || Date.now() / 1000) * 1000).toISOString(),
      time: Math.round(totalMs),
      request: {
        method: request.method || 'GET',
        url: request.url,
        httpVersion: httpVersion(response?.protocol),
        cookies: [],
        headers: headerList(item.extraRequestHeaders || request.headers),
        queryString: queryList(request.url),
        headersSize: -1,
        bodySize: request.postData ? Buffer.byteLength(request.postData) : 0
      },
      response: {
        status,
        statusText: response?.statusText || '',
        httpVersion: httpVersion(response?.protocol),
        cookies: [],
        headers: headerList(responseHeaders),
        content: {
          size: Math.max(0, bodySize || 0),
          mimeType
        },
        redirectURL: item.redirectURL || '',
        headersSize: -1,
        bodySize: Math.max(-1, bodySize || 0)
      },
      cache: {},
      timings: timingsOf(response?.timing, totalMs),
      _resourceType: (item.type || '').toLowerCase()
    };

    if (request.postData) {
      entry.request.postData = {
        mimeType: headerValue(request.headers, 'content-type'),
        text: request.postData
      };
    }
    if (response?.remoteIPAddress) entry.serverIPAddress = response.remoteIPAddress;
    if (response?.fromDiskCache) entry._fromCache = 'disk';
    if (item.initiator) entry._initiator = item.initiator;
    if (item.failure) {
      entry._error = item.failure.errorText;
      if (item.failure.canceled) entry._canceled = true;
      if (item.failure.blockedReason) entry._blockedReason = item.failure.blockedReason;
      if (item.failure.corsError) entry._corsError = item.failure.corsError;
    }
    if (incomplete) entry._incomplete = true;
    return entry;
  }

  mark() {
    return this.entries.length + this.active.size;
  }

  summary(entries = this.entries) {
    const failed = entries.filter((entry) => entry._error || entry.response.status >= 400);
    const media = entries.filter((entry) => MEDIA.test(pathOf(entry.request.url)));
    const manifests = entries.filter((entry) => MANIFEST.test(pathOf(entry.request.url)));
    const reasons = {};
    for (const entry of failed) {
      const reason = entry._corsError || entry._blockedReason || entry._error || `HTTP ${entry.response.status}`;
      reasons[reason] = (reasons[reason] || 0) + 1;
    }
    return {
      requests: entries.length,
      failed: failed.length,
      reasons,
      playerErrors: playerErrors(entries),
      manifests: manifests.map((entry) => ({
        url: entry.request.url.split('?')[0],
        status: entry.response.status,
        error: entry._corsError || entry._error || null
      })),
      media: {
        requested: media.length,
        ok: media.filter((entry) => !entry._error && entry.response.status >= 200 && entry.response.status < 400).length,
        failed: media.filter((entry) => entry._error || entry.response.status >= 400).length,
        sample: media.filter((entry) => entry._error || entry.response.status >= 400).slice(0, 3).map((entry) => ({
          url: entry.request.url.split('?')[0],
          status: entry.response.status,
          error: entry._corsError || entry._blockedReason || entry._error || null
        }))
      }
    };
  }

  since(mark) {
    return this.entries.slice(Math.min(mark, this.entries.length));
  }

  async stop() {
    for (const [event, fn] of this.listeners) {
      if (typeof this.session.off === 'function') this.session.off(event, fn);
      else this.session.removeListener(event, fn);
    }
    this.listeners = [];
    for (const item of [...this.active.values()]) this.finalize(item, true);

    const pageId = 'page_1';
    return {
      log: {
        version: '1.2',
        creator: this.creator,
        browser: this.browser,
        pages: [{
          startedDateTime: (this.startedAt || new Date()).toISOString(),
          id: pageId,
          title: this.title || this.pageUrl,
          pageTimings: {}
        }],
        entries: this.entries
          .sort((a, b) => a.startedDateTime.localeCompare(b.startedDateTime))
          .map((entry) => ({ pageref: pageId, ...entry })),
        _dropped: this.dropped
      }
    };
  }
}

async function writeHar(file, har) {
  await fs.writeFile(file, JSON.stringify(har, null, 2));
}

module.exports = {
  HarRecorder,
  writeHar,
  playerErrors
};
