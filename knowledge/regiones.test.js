const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const regiones = require('./regiones');

test('factsFor solo devuelve comportamientos de la región cuyo "cuando" coincide', () => {
  const base = regiones.curated();
  const menu = regiones.factsFor({ region: 'PE', plataforma: 'androidtv', texto: 'navego al menú "Series"' }, base);
  assert.ok(menu.some((item) => item.id === 'pe-atv-menus'));
  assert.ok(!menu.some((item) => item.id === 'pe-atv-vivo-emulador'));
  const vivo = regiones.factsFor({ region: 'PE', plataforma: 'androidtv', texto: 'entro a TV en vivo' }, base);
  assert.ok(vivo.some((item) => item.id === 'pe-atv-vivo-emulador'));
  assert.deepEqual(regiones.factsFor({ region: 'XX', plataforma: 'androidtv', texto: 'menú' }, base).filter((item) => /^pe-|^mx-/.test(item.id)), []);
});

test('learn guarda corridas por id, no repite y separa las de región distinta', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'regiones-'));
  const run = path.join(dir, 'PE', 'androidtv-3.11.0', '2026-12-12', '1900_x');
  fs.mkdirSync(run, { recursive: true });
  const record = (id, detected) => ({ id, fecha: '2026-12-12T10:00:00Z', region: 'PE', regionElegida: 'PE', regionDetectada: detected, regionCoincide: detected === 'PE', plataforma: 'androidtv', version: '3.11.0', total: 1, ok: 1, fallos: 0, escenarios: [{ cdn: { regional: [{ host: 'pelivechannelsdash-5.clarovideo.com', tipo: 'live', code: 'PE' }] } }] });
  fs.writeFileSync(path.join(run, 'corrida.json'), JSON.stringify(record('a@1', 'PE')));
  const file = path.join(dir, 'observado.json');
  assert.equal(regiones.learn({ evidenceDir: dir, file }).added, 1);
  assert.equal(regiones.learn({ evidenceDir: dir, file }).added, 0);
  fs.writeFileSync(path.join(run, 'corrida.json'), JSON.stringify(record('b@2', 'MX')));
  const result = regiones.learn({ evidenceDir: dir, file });
  assert.equal(result.total, 2);
  const stats = regiones.aggregate(JSON.parse(fs.readFileSync(file, 'utf8'))).PE.androidtv;
  assert.equal(stats.regionCoincide, 1);
  assert.equal(stats.descartadas, 1);
  assert.equal(stats.servidores.size, 1);
});

test('docs genera un documento por región más el general', () => {
  const ids = regiones.docs().map((doc) => doc.id);
  for (const id of ['region-generales', 'region-mx', 'region-pe', 'region-ni']) assert.ok(ids.includes(id), id);
});
