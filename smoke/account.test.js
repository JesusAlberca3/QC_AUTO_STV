const test = require('node:test');
const assert = require('node:assert');
const { loginEmail, applyAccount, requirePayment, hasPaymentMethod } = require('./account');

function withEnv(values, fn) {
  const previous = {};
  for (const key of Object.keys(values)) previous[key] = process.env[key];
  Object.assign(process.env, values);
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('el correo del panel reemplaza al del Gherkin', () => {
  withEnv({ TV_USER: 'panel@ejemplo.com' }, () => {
    assert.strictEqual(loginEmail('ticket@ejemplo.com'), 'panel@ejemplo.com');
    assert.strictEqual(
      applyAccount('inicio sesión con "ticket@ejemplo.com"'),
      'inicio sesión con "panel@ejemplo.com"'
    );
    assert.strictEqual(
      applyAccount('inicio sesión con "ticket@ejemplo.com" y una contraseña inválida'),
      'inicio sesión con "panel@ejemplo.com" y una contraseña inválida'
    );
  });
  withEnv({ TV_USER: '' }, () => {
    assert.strictEqual(loginEmail('ticket@ejemplo.com'), 'ticket@ejemplo.com');
    assert.strictEqual(applyAccount('navego al menú "Películas"'), 'navego al menú "Películas"');
  });
});

test('sin método de pago el paso de renta se omite', () => {
  withEnv({ TV_PAGO: '0' }, () => {
    assert.strictEqual(hasPaymentMethod(), false);
    assert.throws(() => requirePayment(), (error) => error.skip === true && /método de pago/.test(error.message));
  });
  withEnv({ TV_PAGO: '1' }, () => {
    assert.strictEqual(hasPaymentMethod(), true);
    assert.doesNotThrow(() => requirePayment());
  });
  const prev = process.env.TV_PAGO;
  delete process.env.TV_PAGO;
  try {
    assert.strictEqual(hasPaymentMethod(), true);
  } finally {
    if (prev !== undefined) process.env.TV_PAGO = prev;
  }
});

test('"Administrador" es el primer perfil, con o sin acento y en cualquier caso', () => {
  const { isAdminProfile } = require('./account');
  for (const name of ['Administrador', 'administrador', ' ADMINISTRADOR ', 'Admin', 'Administradora']) assert.equal(isAdminProfile(name), true, name);
  for (const name of ['Kids', 'Juan', '', null, undefined]) assert.equal(isAdminProfile(name), false, String(name));
});
