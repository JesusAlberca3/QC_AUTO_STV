// Traza de red en el formato de la organización (.har y .chls) para Android TV.
// Un proxy HTTP local anota todo lo que pasa por él y lo guarda como HAR 1.2; después se convierte a .chls con
// la línea de comandos de Charles (smoke/charles.js). No se usa Charles como proxy: arrancarlo activa el proxy
// del sistema de macOS y puede dejar la Mac sin internet si se cierra mal.
//
//  - HTTP sin cifrar: petición, respuesta, tiempos y tamaños completos.
//  - HTTPS: el proxy abre un túnel (CONNECT) y NO descifra. Queda una entrada por conexión con host, hora, tiempos,
//    bytes enviados y recibidos, o el error si no pudo conectar. Para ver URLs y respuestas HTTPS la TV debe confiar
//    en una CA propia y el proxy descifrar (ver docs/TRAZA_RED.md); en un emulador sin root no se puede instalar.
// El proxy solo acepta conexiones de esta Mac y de la TV indicada.
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const CREATOR = { name: 'robot QA Claro TV', version: '1.0' };

function headerList(headers) {
  const list = [];
  for (const [name, value] of Object.entries(headers || {})) {
    for (const item of [].concat(value)) list.push({ name, value: String(item) });
  }
  return list;
}

function queryList(search) {
  return [...new URLSearchParams(search || '').entries()].map(([name, value]) => ({ name, value }));
}

function isLocal(address) {
  return /^(::1|127\.|::ffff:127\.)/.test(address || '');
}

// IP de esta Mac en la misma red que la TV (para que la TV encuentre el proxy). El emulador usa 10.0.2.2.
function hostFor(serial, interfaces = os.networkInterfaces()) {
  if (/^emulator-/.test(serial || '')) return '10.0.2.2';
  const ip = String(serial || '').split(':')[0];
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return null;
  const same = (a, b, mask) => {
    const n = (value) => value.split('.').reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
    return (n(a) & n(mask)) === (n(b) & n(mask));
  };
  for (const list of Object.values(interfaces)) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal && same(item.address, ip, item.netmask)) return item.address;
    }
  }
  return null;
}

class NetCapture {
  constructor({ port = Number(process.env.NET_CAPTURE_PORT || 8899), allow = [] } = {}) {
    this.port = port;
    this.allow = new Set(allow);
    this.entries = [];
    this.startedAt = new Date();
    this.server = null;
    this.sockets = new Set();
  }

  allowed(address) {
    const clean = String(address || '').replace(/^::ffff:/, '');
    return isLocal(address) || this.allow.has(clean);
  }

  push(entry) {
    this.entries.push(entry);
  }

  clear() {
    this.entries = [];
    this.startedAt = new Date();
  }

  async start() {
    this.server = http.createServer((req, res) => this.forward(req, res));
    this.server.on('connect', (req, socket, head) => this.tunnel(req, socket, head));
    this.server.on('connection', (socket) => {
      if (!this.allowed(socket.remoteAddress)) return socket.destroy();
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('error', () => {});
    });
    await new Promise((resolve, reject) => {
      const attempt = (port) => {
        this.server.once('error', (error) => {
          if (error.code === 'EADDRINUSE' && port < this.port + 20) attempt(port + 1);
          else reject(error);
        });
        this.server.listen(port, '0.0.0.0', () => {
          this.port = port;
          resolve();
        });
      };
      attempt(this.port);
    });
    return this;
  }

  // HTTP sin cifrar: se reenvía y se anota completo.
  forward(clientReq, clientRes) {
    const started = Date.now();
    const startedDateTime = new Date(started).toISOString();
    let url;
    try {
      url = new URL(clientReq.url);
    } catch {
      clientRes.writeHead(400).end('Proxy: se esperaba una URL absoluta');
      return;
    }
    const entry = {
      startedDateTime,
      time: 0,
      request: {
        method: clientReq.method,
        url: url.href,
        httpVersion: `HTTP/${clientReq.httpVersion}`,
        cookies: [],
        headers: headerList(clientReq.headers),
        queryString: queryList(url.search),
        headersSize: -1,
        bodySize: 0
      },
      response: { status: 0, statusText: '', httpVersion: 'HTTP/1.1', cookies: [], headers: [], content: { size: 0, mimeType: '' }, redirectURL: '', headersSize: -1, bodySize: 0 },
      cache: {},
      timings: { blocked: -1, dns: -1, connect: -1, send: 0, wait: 0, receive: 0, ssl: -1 }
    };
    let sent = 0;
    let received = 0;
    let firstByte = null;
    const headers = { ...clientReq.headers };
    delete headers['proxy-connection'];
    const upstream = http.request({ host: url.hostname, port: url.port || 80, path: `${url.pathname}${url.search}`, method: clientReq.method, headers }, (upRes) => {
      firstByte = Date.now();
      entry.response.status = upRes.statusCode;
      entry.response.statusText = upRes.statusMessage || '';
      entry.response.httpVersion = `HTTP/${upRes.httpVersion}`;
      entry.response.headers = headerList(upRes.headers);
      entry.response.content.mimeType = String(upRes.headers['content-type'] || '');
      entry.response.redirectURL = String(upRes.headers.location || '');
      clientRes.writeHead(upRes.statusCode, upRes.headers);
      upRes.on('data', (chunk) => { received += chunk.length; });
      upRes.pipe(clientRes);
      upRes.on('end', () => finish());
    });
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      const ended = Date.now();
      entry.time = ended - started;
      entry.request.bodySize = sent;
      entry.response.bodySize = received;
      entry.response.content.size = received;
      entry.timings.wait = firstByte ? firstByte - started : entry.time;
      entry.timings.receive = firstByte ? ended - firstByte : 0;
      if (error) entry._error = error.message;
      this.push(entry);
    };
    upstream.on('error', (error) => {
      finish(error);
      if (!clientRes.headersSent) clientRes.writeHead(502).end(`Proxy: ${error.message}`);
      else clientRes.destroy();
    });
    clientReq.on('data', (chunk) => { sent += chunk.length; });
    clientReq.pipe(upstream);
  }

  // HTTPS: túnel sin descifrar.
  tunnel(req, clientSocket, head) {
    const [host, portText] = String(req.url).split(':');
    const port = Number(portText) || 443;
    const started = Date.now();
    const entry = {
      startedDateTime: new Date(started).toISOString(),
      time: 0,
      request: { method: 'CONNECT', url: `https://${host}:${port}/`, httpVersion: 'HTTP/1.1', cookies: [], headers: headerList(req.headers), queryString: [], headersSize: -1, bodySize: 0 },
      response: { status: 0, statusText: '', httpVersion: 'HTTP/1.1', cookies: [], headers: [], content: { size: 0, mimeType: 'x-unknown/tunnel' }, redirectURL: '', headersSize: -1, bodySize: 0 },
      cache: {},
      timings: { blocked: -1, dns: -1, connect: -1, send: 0, wait: 0, receive: 0, ssl: -1 },
      comment: 'HTTPS sin descifrar (túnel): solo host, tiempos y bytes',
      _tunel: true,
      _host: host,
      _bytesEnviados: head ? head.length : 0,
      _bytesRecibidos: 0
    };
    let connectedAt = null;
    let firstByte = null;
    let closed = false;
    const finish = (error) => {
      if (closed) return;
      closed = true;
      const ended = Date.now();
      entry.time = ended - started;
      entry.response.bodySize = entry._bytesRecibidos;
      entry.response.content.size = entry._bytesRecibidos;
      entry.request.bodySize = entry._bytesEnviados;
      if (connectedAt) {
        entry.timings.connect = connectedAt - started;
        entry.timings.wait = firstByte ? firstByte - connectedAt : ended - connectedAt;
        entry.timings.receive = firstByte ? ended - firstByte : 0;
      } else {
        entry.timings.connect = ended - started;
      }
      if (error) entry._error = error.message || String(error);
      this.push(entry);
    };
    const upstream = net.connect(port, host, () => {
      connectedAt = Date.now();
      entry.response.status = 200;
      entry.response.statusText = 'Connection Established';
      entry.serverIPAddress = upstream.remoteAddress;
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.on('data', (chunk) => {
      if (!firstByte) firstByte = Date.now();
      entry._bytesRecibidos += chunk.length;
    });
    clientSocket.on('data', (chunk) => { entry._bytesEnviados += chunk.length; });
    upstream.on('error', (error) => {
      finish(error);
      if (!connectedAt) clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      else clientSocket.destroy();
    });
    clientSocket.on('error', () => upstream.destroy());
    upstream.on('close', () => { finish(); clientSocket.destroy(); });
    clientSocket.on('close', () => { finish(); upstream.destroy(); });
  }

  har() {
    return {
      log: {
        version: '1.2',
        creator: CREATOR,
        comment: 'Capturado con un proxy local entre la TV y la red. Las entradas _tunel son HTTPS sin descifrar.',
        pages: [],
        entries: [...this.entries].sort((a, b) => a.startedDateTime.localeCompare(b.startedDateTime))
      }
    };
  }

  async save(dir, { chls = true } = {}) {
    const har = path.join(dir, 'network.har');
    fs.writeFileSync(har, `${JSON.stringify(this.har(), null, 2)}\n`);
    const result = { har, chls: null, chlsError: null, entries: this.entries.length };
    if (chls) {
      try {
        const { harToChls } = require('./charles');
        result.chls = (await harToChls(har, { timeoutMs: 90000 })).file;
      } catch (error) {
        result.chlsError = error.message;
      }
    }
    return result;
  }

  async stop() {
    for (const socket of this.sockets) socket.destroy();
    await new Promise((resolve) => (this.server ? this.server.close(resolve) : resolve()));
    this.server = null;
  }
}

module.exports = { NetCapture, hostFor };
