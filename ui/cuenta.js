// Cuenta de prueba del panel. La contraseña vive en .panel-cuenta.json (no se versiona
// y no se devuelve al navegador). Si el campo viene vacío, se conserva la anterior.
const fs = require('fs');
const path = require('path');
const config = require('../smoke/config');

const FILE = path.join(config.root, '.panel-cuenta.json');
const EMAIL = /^[^\s@"]+@[^\s@"]+\.[^\s@"]+$/;

function empty() {
  return { correo: '', password: '', pago: false, configurada: false };
}

function read(file = FILE) {
  if (!fs.existsSync(file)) return empty();
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      correo: String(data.correo || '').trim(),
      password: String(data.password || ''),
      pago: Boolean(data.pago),
      configurada: true
    };
  } catch {
    return empty();
  }
}

function publicView(account = read()) {
  return {
    correo: account.correo,
    pago: Boolean(account.pago),
    password: Boolean(account.password),
    configurada: Boolean(account.configurada)
  };
}

function save(input = {}, file = FILE) {
  const current = read(file);
  const correo = input.correo === undefined ? current.correo : String(input.correo || '').trim();
  if (correo && !EMAIL.test(correo)) {
    throw Object.assign(new Error('El correo de la cuenta no es válido'), { status: 400 });
  }
  const typed = String(input.password ?? '').trim();
  const account = {
    correo,
    password: typed || current.password,
    pago: Boolean(input.pago)
  };
  fs.writeFileSync(file, `${JSON.stringify(account, null, 2)}\n`, { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch {}
  return publicView({ ...account, configurada: true });
}

function envForJob(file = FILE) {
  const account = read(file);
  if (!account.configurada) return {};
  const env = { TV_PAGO: account.pago ? '1' : '0' };
  if (account.correo) env.TV_USER = account.correo;
  if (account.password) env.TV_PASSWORD = account.password;
  return env;
}

module.exports = { FILE, read, publicView, save, envForJob };
