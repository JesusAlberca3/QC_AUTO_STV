const test = require('node:test');
const assert = require('node:assert/strict');
const { parseGherkin } = require('./gherkin');
const { scenarioPlan, classifyFailure } = require('./run');

const FEATURE = parseGherkin(`
@androidtv @region:PE
Característica: Correo de Operación
  Antecedentes:
    Dado que el dispositivo Android TV está conectado
    Y la app de Claro Video está abierta

  Escenario: Menú
    Cuando navego al menú "Películas"
    Entonces la app no se cerró ni se reinició

  Escenario: Live
    Cuando entro a TV en vivo
    Y sintonizo el canal "5"
    Entonces veo el texto "Reiniciar"

  @samsung
  Escenario: Samsung
    Cuando navego al menú "Películas"
`);

test('scenarioPlan decide antes de tocar la TV qué escenarios se pueden ejecutar', () => {
  const [menu, live, samsung] = FEATURE.scenarios;
  assert.equal(scenarioPlan(FEATURE, menu, 'androidtv').status, 'run');

  const pending = scenarioPlan(FEATURE, live, 'androidtv');
  assert.equal(pending.status, 'pending');
  assert.deepEqual(pending.pending.map((item) => item.text), ['Cuando entro a TV en vivo', 'Y sintonizo el canal "5"']);
  assert.match(pending.pending[0].why, /no tiene este paso/);
  assert.match(pending.pending[1].why, /todavía no para androidtv/);

  const other = scenarioPlan(FEATURE, samsung, 'androidtv');
  assert.equal(other.status, 'skipped');
  assert.match(other.reason, /Escenario de Samsung Tizen; esta corrida es Android TV/);
});

test('classifyFailure: solo una verificación fallida o un cierre de la app cuentan como falla', () => {
  assert.equal(classifyFailure({ status: 'failed', failedPhase: 'verificacion' }), 'failed');
  assert.equal(classifyFailure({ status: 'failed', failedPhase: 'preparacion' }), 'blocked');
  assert.equal(classifyFailure({ status: 'failed', failedPhase: 'accion', crashes: { fatal: [], anr: [] } }), 'blocked');
  assert.equal(classifyFailure({ status: 'failed', failedPhase: 'accion', crashes: { fatal: ['FATAL EXCEPTION'], anr: [] } }), 'failed');
  assert.equal(classifyFailure({ status: 'passed' }), 'passed');
});

test('parseArgs reconoce --vpn, --apk, --sin-vpn y --sin-reinstalar', () => {
  const { parseArgs } = require('./run');
  const options = parseArgs(['features/tickets/PE', '--region=PE', '--vpn=PE_IPTV', '--apk=/tmp/app.apk', '--sin-vpn', '--sin-reinstalar', '--plataforma=androidtv']);
  assert.equal(options.target, 'features/tickets/PE');
  assert.equal(options.region, 'PE');
  assert.equal(options.vpn, 'PE_IPTV');
  assert.equal(options.apk, '/tmp/app.apk');
  assert.equal(options.platform, 'androidtv');
  assert.equal(options.sinVpn, true);
  assert.equal(options.sinReinstalar, true);
});
