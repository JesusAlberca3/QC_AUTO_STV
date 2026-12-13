const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { save, read, publicView, envForJob } = require('./cuenta');

function tempFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cuenta-')), 'panel-cuenta.json');
}

test('la vista pública no incluye la contraseña', () => {
  const file = tempFile();
  const view = save({ correo: 'qa@ejemplo.com', password: 'clave-panel-test', pago: true }, file);
  assert.strictEqual(view.correo, 'qa@ejemplo.com');
  assert.strictEqual(view.pago, true);
  assert.strictEqual(view.password, true);
  assert.strictEqual(view.configurada, true);
  assert.strictEqual(Object.hasOwn(view, 'password') && typeof view.password, 'boolean');
  assert.ok(!JSON.stringify(view).includes('clave-panel-test'));
  assert.strictEqual(read(file).password, 'clave-panel-test');
});

test('una contraseña vacía conserva la anterior y un correo inválido se rechaza', () => {
  const file = tempFile();
  save({ correo: 'qa@ejemplo.com', password: 'clave-panel-test', pago: true }, file);
  const view = save({ correo: 'otra@ejemplo.com', password: '   ', pago: false }, file);
  assert.strictEqual(view.correo, 'otra@ejemplo.com');
  assert.strictEqual(view.pago, false);
  assert.strictEqual(read(file).password, 'clave-panel-test');
  assert.throws(() => save({ correo: 'no-es-correo', pago: false }, file), /no es válido/);
});

test('el entorno del trabajo lleva cuenta y método de pago, sin archivo si no hay cuenta', () => {
  const file = tempFile();
  assert.deepStrictEqual(envForJob(file), {});
  save({ correo: 'qa@ejemplo.com', password: 'clave-panel-test', pago: false }, file);
  assert.deepStrictEqual(envForJob(file), {
    TV_USER: 'qa@ejemplo.com',
    TV_PASSWORD: 'clave-panel-test',
    TV_PAGO: '0'
  });
  assert.deepStrictEqual(publicView(read(file)).password, true);
});
