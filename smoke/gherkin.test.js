const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseGherkin, parseGherkinFile, tagInfo, withPhases } = require('./gherkin');
const { defined } = require('./steps');

test('lee la característica, los antecedentes y los escenarios', () => {
  const feature = parseGherkin(`
# language: es
Característica: Smoke

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9226
    Y la página de Claro Video está abierta

  Escenario: La aplicación responde
    Entonces la página tiene título
  `);

  assert.equal(feature.name, 'Smoke');
  assert.equal(feature.background.length, 2);
  assert.equal(feature.background[0].text, 'que el DevTools de la TV está disponible en el puerto 9226');
  assert.equal(feature.scenarios.length, 1);
  assert.equal(feature.scenarios[0].steps[0].keyword, 'Entonces');
});

test('rechaza una línea que no es un paso', () => {
  assert.throws(
    () => parseGherkin(`
Característica: Smoke
  Escenario: Uno
    esto no es un paso
    `),
    /no entiendo/
  );
});

test('las etiquetas de la característica se heredan y las del escenario se suman', () => {
  const feature = parseGherkin(`
@region:NI @androidtv
Característica: Tickets NI
  @NI-5 @critical
  Escenario: VOD avanza solo
    Cuando pulso la tecla "Enter"
  Escenario: Otro
    Cuando pulso la tecla "Back"
`);
  assert.deepEqual(feature.tags, ['@region:NI', '@androidtv']);
  assert.deepEqual(feature.scenarios[0].tags, ['@region:NI', '@androidtv', '@NI-5', '@critical']);
  assert.deepEqual(feature.scenarios[1].tags, ['@region:NI', '@androidtv']);
});

test('tagInfo reconoce tickets, región y plataforma', () => {
  const base = { origin: null, environment: null, version: null, intermittent: false };
  assert.deepEqual(tagInfo(['@ni-5', '@androidtv', '@critical']), { ...base, tickets: ['NI-5'], region: 'NI', platform: 'androidtv', others: ['critical'] });
  assert.deepEqual(tagInfo(['@region:pe', '@vidaa']), { ...base, tickets: [], region: 'PE', platform: 'vidaa', others: [] });
  assert.equal(tagInfo(['@stv-010']).tickets.length, 0);
});

test('tagInfo entiende las etiquetas de los tickets que vienen de correo', () => {
  const info = tagInfo(['@adtv', '@region:PE', '@ambiente:prod', '@origen:Operacion', '@version:3.11.0', '@ticket:adtv-pe-01', '@jira:CV-1234', '@intermitente']);
  assert.equal(info.platform, 'androidtv');
  assert.deepEqual(info.tickets, ['ADTV-PE-01', 'CV-1234']);
  assert.equal(info.region, 'PE');
  assert.equal(info.environment, 'PROD');
  assert.equal(info.origin, 'operacion');
  assert.equal(info.version, '3.11.0');
  assert.equal(info.intermittent, true);
  assert.equal(tagInfo(['@samsung']).platform, 'tizen');
  assert.equal(tagInfo(['@LG']).platform, 'webos');
  assert.equal(tagInfo(['@atv']).platform, 'androidtv');
});

test('un esquema del escenario se expande en un escenario por fila de Ejemplos', () => {
  const feature = parseGherkin(`
Característica: Trickplay
  @ticket:X-1
  Esquema del escenario: miniatura en "<titulo>"
    Cuando busco "<titulo>"
    Entonces veo el texto "<titulo>"

    Ejemplos:
      | titulo |
      | Rocky  |
      | Shrek  |
`);
  assert.equal(feature.scenarios.length, 2);
  assert.equal(feature.scenarios[0].name, 'miniatura en "Rocky"');
  assert.equal(feature.scenarios[1].steps[1].text, 'veo el texto "Shrek"');
  assert.deepEqual(feature.scenarios[1].tags, ['@ticket:X-1']);
  assert.throws(() => parseGherkin('Característica: X\n  Esquema del escenario: sin filas\n    Cuando busco "<a>"\n'), /no tiene Ejemplos/);
});

test('cada paso queda con su fase: Dado prepara, Cuando actúa, Entonces verifica', () => {
  const phases = withPhases([
    { keyword: 'Dado', text: 'a' }, { keyword: 'Y', text: 'b' },
    { keyword: 'Cuando', text: 'c' }, { keyword: 'Y', text: 'd' },
    { keyword: 'Entonces', text: 'e' }, { keyword: 'Y', text: 'f' }
  ]).map((step) => step.phase);
  assert.deepEqual(phases, ['preparacion', 'preparacion', 'accion', 'accion', 'verificacion', 'verificacion']);
});

function featureFiles(dir, skip = ['panel', 'generados']) {
  return fs.readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) return skip.includes(name) ? [] : featureFiles(full, skip);
    return name.endsWith('.feature') ? [full] : [];
  });
}

test('los tickets se pueden leer aunque tengan pasos que el robot todavía no sabe hacer', async () => {
  const files = featureFiles(path.join(__dirname, '../features/tickets'), []);
  assert.ok(files.length >= 2);
  for (const name of files) assert.ok((await parseGherkinFile(name)).scenarios.length, name);
});

test('los features solo usan pasos definidos', async () => {
  const dir = path.join(__dirname, '../features');
  const files = featureFiles(dir, ['panel', 'generados', 'tickets']);
  assert.ok(files.some((file) => file.endsWith('00-acceso.feature')));
  assert.ok(files.some((file) => file.endsWith('03-claro-tv.feature')));
  for (const name of files) {
    const feature = await parseGherkinFile(name);
    const texts = [
      ...feature.background.map((step) => step.text),
      ...feature.scenarios.flatMap((scenario) => scenario.steps.map((step) => step.text))
    ];
    const missing = texts.filter((text) => !defined(text));
    assert.deepEqual(missing, [], name);
  }
});
