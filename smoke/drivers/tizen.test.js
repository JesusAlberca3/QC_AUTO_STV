const test = require('node:test');
const assert = require('node:assert/strict');
const { createDriver, platformName } = require('./index');
const { TizenDriver } = require('./tizen');
const { KEYS } = require('./vidaa');

test('createDriver reconoce tizen y samsung', () => {
  assert.equal(platformName('Samsung-Tizen'), 'tizen');
  assert.equal(platformName('samsung'), 'tizen');
  assert.equal(createDriver('tizen').platform, 'tizen');
  assert.equal(createDriver('samsung').platform, 'tizen');
  assert.ok(createDriver('tizen') instanceof TizenDriver);
});

test('TizenDriver reutiliza el mapa de teclas CDP de VIDAA', () => {
  const driver = new TizenDriver();
  assert.equal(driver.keys, KEYS);
  assert.ok(KEYS.Enter);
  assert.ok(KEYS.ArrowDown);
  assert.ok(KEYS.Back);
});
