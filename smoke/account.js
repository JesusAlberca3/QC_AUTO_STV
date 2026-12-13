// Cuenta de prueba que llega por el entorno (panel o .env). Nunca imprime la contraseña.
const fs = require('fs');
const path = require('path');
const config = require('./config');

// Con qué correo dejó el robot la sesión abierta en cada TV, para no reutilizar la sesión de otra cuenta.
const SESSIONS_FILE = process.env.ROBOT_SESSIONS_FILE || path.join(config.root, '.robot-sesion.json');

function readSessions() {
  try {
    return JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function rememberedLogin(device) {
  return readSessions()[device] || null;
}

function rememberLogin(device, email) {
  const sessions = readSessions();
  if (email) sessions[device] = email;
  else delete sessions[device];
  fs.writeFileSync(SESSIONS_FILE, `${JSON.stringify(sessions, null, 2)}\n`);
}

function loginEmail(written) {
  const fromPanel = String(process.env.TV_USER || '').trim();
  return fromPanel || String(written || '').trim();
}

// Si el panel definió una cuenta, el inicio de sesión usa ese correo
// aunque el Gherkin nombre otro.
function applyAccount(text) {
  const user = String(process.env.TV_USER || '').trim();
  if (!user) return text;
  return String(text).replace(
    /^(inicio sesión con ")[^"]*("(?: y una contraseña inválida)?)$/i,
    `$1${user}$2`
  );
}

function hasPaymentMethod() {
  return process.env.TV_PAGO !== '0';
}

function requirePayment() {
  if (hasPaymentMethod()) return;
  const error = new Error('La cuenta de prueba no tiene método de pago; este paso se omite');
  error.skip = true;
  throw error;
}

// "Administrador" en los Gherkin es el primer perfil (o el único) de la lista de perfiles, aunque la cuenta lo
// haya renombrado: el primero en aparecer es el administrador.
function isAdminProfile(name) {
  return /^(administrador|administradora|admin|administrator)$/i.test(String(name || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
}

module.exports = { isAdminProfile, loginEmail, applyAccount, hasPaymentMethod, requirePayment, rememberedLogin, rememberLogin };
