const test = require('node:test');
const assert = require('node:assert/strict');
const { createDriver, platformName } = require('./index');
const { WebOsDriver } = require('./webos');
const { KEYS } = require('./vidaa');

test('createDriver reconoce webos y lg', () => {
  assert.equal(platformName('LG-webOS'), 'webos');
  assert.equal(createDriver('webos').platform, 'webos');
  assert.equal(createDriver('lg').platform, 'webos');
  assert.ok(createDriver('webos') instanceof WebOsDriver);
});

test('WebOsDriver reutiliza el mapa de teclas CDP de VIDAA', () => {
  const driver = new WebOsDriver();
  assert.equal(driver.keys, KEYS);
  assert.ok(KEYS.Enter);
  assert.ok(KEYS.ArrowDown);
  assert.ok(KEYS.Back);
});
