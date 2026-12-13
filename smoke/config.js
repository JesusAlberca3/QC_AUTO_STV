const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined && match[2] !== '') {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

loadEnvFile(path.join(root, '.env'));

function resolveCdp(port) {
  const raw = process.env.TV_CDP || 'http://192.168.2.7:9226';
  const url = new URL(raw);
  if (port) url.port = String(port);
  url.pathname = '';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

module.exports = {
  root,
  catalogPath: path.join(root, 'knowledge', 'catalog.json'),
  featurePath: path.join(root, 'features'),
  artifactsDir: path.join(root, 'artifacts'),
  resolveCdp,
  connectTimeout: 15000,
  traceTimeout: 20000,
  categories: process.env.TRACE_CATEGORIES
    || 'devtools.timeline,toplevel,blink.user_timing,blink.console'
};
