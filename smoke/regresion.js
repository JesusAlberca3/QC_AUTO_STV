const fs = require('fs');
const path = require('path');
const config = require('./config');

const FILE = path.join(config.root, 'knowledge', 'regresion.json');

const DEFAULTS = {
  descripcion: 'Contenidos fijos para el modo regresión: siempre los mismos, en el mismo orden, abiertos por el buscador.',
  addons: [],
  milista: null,
  busquedas: [
    { query: 'rocky', espera: 'Rocky' },
    { query: 'zxqwv', espera: 'vacio' }
  ],
  canal: '105',
  renta: true
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch {
    return null;
  }
}

function freeze() {
  const probados = JSON.parse(fs.readFileSync(path.join(config.root, 'knowledge', 'probados.json'), 'utf8')).titles || {};
  const byProvider = new Map();
  for (const item of Object.values(probados).sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    if (!byProvider.has(item.provider)) byProvider.set(item.provider, item);
  }
  const current = load() || DEFAULTS;
  let fichas = {};
  try {
    fichas = JSON.parse(fs.readFileSync(path.join(config.root, 'knowledge', 'fichas.json'), 'utf8')).titles || {};
  } catch {}
  const fixed = current.addons || [];
  const added = [...byProvider.values()].filter((item) => !fixed.some((entry) => entry.addon === item.provider)).map((item) => ({
    addon: item.provider,
    titulo: item.title,
    anio: fichas[item.title]?.year || '',
    tipo: /series/.test(fichas[item.title]?.hash || '') ? 'serie' : 'película',
    nodo: item.node
  }));
  const addons = [...fixed, ...added];
  const regression = {
    ...current,
    addons,
    milista: current.milista || (addons[0] ? { titulo: addons[0].titulo } : null),
    congeladoEl: new Date().toISOString()
  };
  fs.writeFileSync(FILE, `${JSON.stringify(regression, null, 2)}\n`);
  return regression;
}

module.exports = { FILE, DEFAULTS, load, freeze };

if (require.main === module) {
  if (process.argv[2] !== 'congelar') {
    console.error('Uso: node smoke/regresion.js congelar');
    process.exitCode = 1;
  } else {
    const result = freeze();
    console.log(`${path.relative(config.root, FILE)}: ${result.addons.length} addons`);
    for (const item of result.addons) console.log(`  ${item.addon}: ${item.titulo}`);
  }
}
