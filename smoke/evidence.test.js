const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'evidencias-'));
process.env.EVIDENCE_DIR = tmp;
const { RunEvidence, readIndex, regionFromText, cdnFromText, ticketVerdict } = require('./evidence');

test('cdnFromText reconoce los servidores de TV en vivo y de licencias por región', () => {
  const log = 'GET https://mxlivechannelsvosdash.clarovideo.com/a.mpd https://pelivechannelsvosdash.clarovideo.com/b.mpd '
    + 'https://widevine-claroper-vod.clarovideo.net/lic https://clarovideocdn9.clarovideo.net/img.jpg https://mfwkandroidtv-api.clarovideo.net/x';
  const found = cdnFromText(log);
  assert.deepEqual(found.codes.sort(), ['MX', 'PE']);
  assert.deepEqual(found.regional.find((item) => item.code === 'PE' && item.tipo === 'licencia').host, 'widevine-claroper-vod.clarovideo.net');
  assert.equal(found.hosts['clarovideocdn9.clarovideo.net'], 1);
  assert.equal(found.regional.some((item) => item.host.startsWith('mfwk')), false);
});

test('regionFromText toma la región más frecuente del tráfico de la app', () => {
  assert.deepEqual(regionFromText('a?region=nicaragua&x region=nicaragua "region":"mexico"'), { code: 'NI', name: 'nicaragua', hits: 2 });
  assert.equal(regionFromText('sin datos'), null);
});

test('regionFromText prefiere el país de la IP sobre la región de la cuenta', () => {
  const log = 'region=peru region=peru region=peru push session : WG(countryCodeIp=1.2.3.4, nombreRegion=mexico, pais=mexico, region=mexico)';
  assert.deepEqual(regionFromText(log), { code: 'MX', name: 'mexico', hits: 1, by: 'ip' });
});

test('una corrida queda ordenada por región, plataforma, fecha y resultado, con resumen e índice', () => {
  const run = new RunEvidence({ name: 'Tickets NI', file: null, platform: 'androidtv', region: 'NI' });
  const scenarios = [
    { name: 'Lentitud de nodos', tags: ['@NI-1'], tickets: ['NI-1'], status: 'failed', region: 'nicaragua' },
    { name: 'Login', tags: [], tickets: [], status: 'passed', region: 'nicaragua' }
  ];
  scenarios.forEach((item, i) => {
    const dir = run.scenarioDir(i + 1, item, item.tickets);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'logcat.txt'), `GET /services?region=${item.region}`);
    run.addScenario({
      index: i + 1,
      feature: 'Tickets NI',
      scenario: item,
      tickets: item.tickets,
      finished: { dir, status: item.status, error: item.status === 'failed' ? new Error('tardó 7.2 s') : null },
      failedStep: item.status === 'failed' ? 'Entonces el menú "Películas" carga en menos de 5 segundos' : null,
      metrics: { menuTimes: { Películas: 7200 } }
    });
  });
  const record = run.finalize({ version: '3.11.0', device: 'TV' });

  const parts = record.ruta.split('/').slice(-4);
  assert.equal(parts[0], 'NI');
  assert.equal(parts[1], 'androidtv-3.11.0');
  assert.match(parts[2], /^\d{4}-\d{2}-\d{2}$/);
  assert.match(parts[3], /^\d{4}_tickets-ni$/);
  const dirs = fs.readdirSync(run.dir).filter((name) => fs.statSync(path.join(run.dir, name)).isDirectory()).sort();
  assert.deepEqual(dirs, ['01_FALLO_NI-1_lentitud-de-nodos', '02_OK_login']);
  assert.equal(record.regionDetectada, 'NI');
  assert.equal(record.regionCoincide, true);
  assert.deepEqual(record.tickets, ['NI-1']);

  const summary = fs.readFileSync(path.join(run.dir, 'resumen.md'), 'utf8');
  assert.match(summary, /FALLO \(se replicó en QC\) \| NI-1/);
  assert.match(summary, /Películas 7\.2 s/);
  assert.equal(readIndex().corridas[0].id, record.id);
  assert.ok(fs.existsSync(path.join(tmp, 'INDICE.md')));
  assert.equal(fs.existsSync(path.join(tmp, '_en-curso', path.basename(run.staging))), false);
});

test('el veredicto del ticket distingue replicado, no replicado (Operación), no concluyente y pendiente', () => {
  const ops = ['@ticket:ADTV-PE-01', '@origen:operacion'];
  assert.equal(ticketVerdict({ estado: 'FALLO', tickets: ['ADTV-PE-01'], etiquetas: ops }), 'se replicó en QC');
  assert.equal(ticketVerdict({ estado: 'OK', tickets: ['ADTV-PE-01'], etiquetas: ops }), 'no se replicó en QC; Operación sí lo reportó');
  assert.equal(ticketVerdict({ estado: 'OK', tickets: ['NI-1'], etiquetas: [] }), 'no se replicó en QC');
  assert.equal(ticketVerdict({ estado: 'NO-CONCLUYENTE', tickets: ['ADTV-PE-01'], etiquetas: ops }), 'no concluyente: el robot no llegó a la verificación');
  assert.equal(ticketVerdict({ estado: 'PENDIENTE', tickets: [], etiquetas: [] }), 'pendiente de automatizar: validar a mano');
  assert.equal(ticketVerdict({ estado: 'FALLO', tickets: ['ADTV-PE-01'], etiquetas: ops }, false), 'no concluyente: región distinta');
});

test('los escenarios pendientes quedan en el resumen con los pasos que faltan', () => {
  const run = new RunEvidence({ name: 'Pendientes', platform: 'androidtv', region: 'PE' });
  const pending = [{ line: 7, text: 'Cuando entro a TV en vivo', why: 'el robot todavía no tiene este paso' }];
  run.addScenario({ index: 1, feature: 'Pendientes', scenario: { name: 'Live', tags: ['@ticket:ADTV-PE-03'] }, tickets: ['ADTV-PE-03'], finished: { dir: null, status: 'pending', error: new Error('Pendiente de automatizar'), pending } });
  const record = run.finalize({ version: '3.11.0' });
  assert.equal(record.pendientes, 1);
  assert.equal(record.escenarios[0].estado, 'PENDIENTE');
  assert.equal(record.escenarios[0].veredicto, 'pendiente de automatizar: validar a mano');
  const summary = fs.readFileSync(path.join(run.dir, 'resumen.md'), 'utf8');
  assert.match(summary, /línea 7: Cuando entro a TV en vivo/);
  assert.match(summary, /1 pendientes de automatizar/);
});

test('avisa cuando la región elegida no coincide con la de la app', () => {
  const run = new RunEvidence({ name: 'Otra', platform: 'androidtv', region: 'PE' });
  const dir = run.scenarioDir(1, { name: 'x' });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'logcat.txt'), 'region=mexico region=mexico');
  run.addScenario({ index: 1, feature: 'Otra', scenario: { name: 'x' }, tickets: [], finished: { dir, status: 'passed' } });
  const record = run.finalize({ version: null });
  assert.equal(record.region, 'PE');
  assert.equal(record.regionDetectada, 'MX');
  assert.equal(record.regionCoincide, false);
  assert.match(fs.readFileSync(path.join(run.dir, 'resumen.md'), 'utf8'), /revisa la VPN/);
});
