const test = require('node:test');
const assert = require('node:assert');
const { validateGherkin, normalizeTarget } = require('./tv');

const ANDROID = `# language: es
Característica: Prueba
  Antecedentes:
    Dado que el dispositivo Android TV está conectado
    Y la app de Claro Video está abierta
  Escenario: Menú
    Cuando navego al menú "Películas"
    Entonces la pantalla actual es "home"
`;

test('validateGherkin acepta un feature de Android TV completo', () => {
  const result = validateGherkin(ANDROID, 'androidtv');
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.escenarios, 1);
  assert.strictEqual(result.pasos, 4);
  assert.deepStrictEqual(result.sinDefinicion, []);
});

test('validateGherkin señala pasos sin definición con su línea', () => {
  const result = validateGherkin(ANDROID.replace('navego al menú "Películas"', 'vuelo a la luna'), 'androidtv');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.sinDefinicion.length, 1);
  assert.match(result.sinDefinicion[0].texto, /vuelo a la luna/);
  assert.strictEqual(result.sinDefinicion[0].linea, 7);
});

test('validateGherkin avisa si los pasos son de otra plataforma', () => {
  const result = validateGherkin(ANDROID, 'vidaa');
  assert.strictEqual(result.ok, false);
  assert.ok(result.avisos.some((item) => /Android TV/.test(item)));
});

test('validateGherkin reporta Gherkin mal formado', () => {
  assert.match(validateGherkin('hola', 'androidtv').error, /no entiendo|Característica/);
});

test('normalizeTarget completa puertos según la plataforma', () => {
  assert.strictEqual(normalizeTarget('androidtv', '192.168.1.50'), '192.168.1.50:5555');
  assert.strictEqual(normalizeTarget('androidtv', 'emulator-5554'), 'emulator-5554');
  assert.strictEqual(normalizeTarget('androidtv', ''), '');
  assert.strictEqual(normalizeTarget('vidaa', '192.168.2.7'), 'http://192.168.2.7:9226');
  assert.strictEqual(normalizeTarget('vidaa', 'http://192.168.2.7:9226/'), 'http://192.168.2.7:9226');
  assert.strictEqual(normalizeTarget('webos', '192.168.1.40'), 'http://192.168.1.40:9998');
  assert.strictEqual(normalizeTarget('webos', 'http://192.168.1.40:9998/'), 'http://192.168.1.40:9998');
  assert.strictEqual(normalizeTarget('tizen', '127.0.0.1'), 'http://127.0.0.1:9998');
  assert.strictEqual(normalizeTarget('tizen', 'http://127.0.0.1:9222/'), 'http://127.0.0.1:9222');
});

test('validateGherkin acepta un feature webOS con DevTools', () => {
  const text = `# language: es
Característica: webOS
  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9998
    Y la página de Claro Video está abierta
  Escenario: Menú
    Cuando navego al menú "Películas"
`;
  const result = validateGherkin(text, 'webos');
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.escenarios, 1);
});
