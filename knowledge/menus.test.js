const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveMenuName } = require('./menus');

test('resuelve TV en vivo → Canales cuando solo existe Canales', () => {
  assert.equal(resolveMenuName('TV en vivo', ['Inicio', 'Películas', 'Canales']), 'Canales');
  assert.equal(resolveMenuName('Claro TV', ['Catálogo', 'TV en vivo']), 'TV en vivo');
  assert.equal(resolveMenuName('Canales', ['Inicio', 'Claro TV', 'Series']), 'Claro TV');
});

test('resuelve Inicio ↔ Catálogo', () => {
  assert.equal(resolveMenuName('Inicio', ['Catálogo', 'Películas']), 'Catálogo');
  assert.equal(resolveMenuName('Catálogo', ['Inicio', 'Series']), 'Inicio');
});

test('si el nombre está en pantalla, lo deja igual', () => {
  assert.equal(resolveMenuName('Películas', ['Inicio', 'Películas']), 'Películas');
});

test('sin coincidencia devuelve null', () => {
  assert.equal(resolveMenuName('Deportes', ['Inicio', 'Series']), null);
});
