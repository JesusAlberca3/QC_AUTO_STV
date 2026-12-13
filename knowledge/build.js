const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = (name) => path.join(__dirname, name);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function readJournal() {
  const dir = path.join(__dirname, 'journal');
  if (!fs.existsSync(dir)) return [];
  const entries = [];
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.jsonl')).sort()) {
    for (const line of fs.readFileSync(path.join(dir, name), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        entries.push(JSON.parse(line));
      } catch {}
    }
  }
  return entries;
}

function template(pattern) {
  return pattern.source
    .replace(/^\^|\$$/g, '')
    .replace(/\(\?:que \)\?/g, '')
    .replace(/\(\?:([^()|]+)\|([^()]+)\)/g, '$1')
    .replace(/"\?\(\\d\+\)"\?/g, '"<número>"')
    .replace(/"\(\[\^"\]\*\)"/g, '"<texto>"')
    .replace(/\(\\d\+\)/g, '<número>')
    .replace(/\(\?:[^)]*\)\?/g, '')
    .replace(/\\/g, '')
    .replace(/s\?/g, 's')
    .replace(/\s+/g, ' ')
    .trim();
}

function featureFilesFor(dir, prefix) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) {
      if (name !== 'generados') files.push(...featureFilesFor(full, `${prefix}${name}/`));
    }
    else if (name.endsWith('.feature')) files.push({ full, rel: `${prefix}${name}` });
  }
  return files;
}

function featureExamples() {
  const { parseGherkin } = require('../smoke/gherkin');
  const examples = [];
  for (const { full, rel } of featureFilesFor(path.join(root, 'features'), 'features/')) {
    let feature;
    try {
      feature = parseGherkin(fs.readFileSync(full, 'utf8'));
    } catch {
      continue;
    }
    for (const scenario of feature.scenarios) {
      examples.push({
        file: rel,
        plataforma: rel.startsWith('features/androidtv/') || rel.includes('/androidtv/') ? 'androidtv' : 'vidaa',
        feature: feature.name,
        scenario: scenario.name,
        steps: [...feature.background, ...scenario.steps].map((step) => `${step.keyword} ${step.text}`)
      });
    }
  }
  return examples;
}

function buildSteps(journal, examples) {
  const { steps } = require('../smoke/steps');
  const stats = new Map();
  let current = null;
  for (const entry of journal) {
    if (entry.type === 'key') {
      const id = `${entry.scenario}::${entry.step}`;
      if (!current || current.id !== id) current = { id, keys: [] };
      current.keys.push(entry.key);
    }
    if (entry.type === 'step') {
      const item = stats.get(entry.text) || { runs: 0, passed: 0, failed: 0, skipped: 0, ms: 0, lastError: null, keys: null, screens: new Set() };
      item.runs += 1;
      item[entry.status] = (item[entry.status] || 0) + 1;
      item.ms += entry.ms || 0;
      if (entry.status === 'failed') item.lastError = entry.error;
      if (entry.status === 'passed' && current && current.id === `${entry.scenario}::${entry.text}`) item.keys = current.keys;
      if (entry.at_screen && entry.at_screen.hash) item.screens.add(entry.at_screen.hash);
      stats.set(entry.text, item);
      current = null;
    }
  }

  return steps.map((step, index) => {
    const used = examples.flatMap((example) => example.steps.map((line) => line.replace(/^\S+\s/, '')))
      .filter((text) => step.pattern.test(text));
    const uniqueUsed = [...new Set(used)];
    const runs = uniqueUsed.map((text) => ({ text, ...(stats.get(text) || {}) })).filter((item) => item.runs);
    const total = runs.reduce((acc, item) => {
      acc.runs += item.runs;
      acc.passed += item.passed || 0;
      acc.failed += item.failed || 0;
      acc.skipped += item.skipped || 0;
      acc.ms += item.ms || 0;
      return acc;
    }, { runs: 0, passed: 0, failed: 0, skipped: 0, ms: 0 });
    return {
      id: `paso-${String(index + 1).padStart(2, '0')}`,
      plantilla: template(step.pattern),
      regex: step.pattern.source,
      ejemplos: uniqueUsed.slice(0, 5),
      ejecuciones: total.runs,
      pasaron: total.passed,
      fallaron: total.failed,
      omitidos: total.skipped,
      ms_promedio: total.runs ? Math.round(total.ms / total.runs) : null,
      teclas_ultima_vez: (runs.find((item) => item.keys) || {}).keys || null,
      pantallas: [...new Set(runs.flatMap((item) => [...(item.screens || [])]))],
      ultimo_error: (runs.find((item) => item.lastError) || {}).lastError || null
    };
  });
}

function buildMap(journal, catalog, android = {}) {
  const screens = {};
  const touch = (hash) => {
    if (!hash) return null;
    if (!screens[hash]) {
      screens[hash] = { hash, visitas: 0, focos: {}, transiciones: {} };
    }
    return screens[hash];
  };
  for (const entry of journal.filter((item) => item.type === 'key' && item.from && item.to)) {
    const from = touch(entry.from.hash);
    touch(entry.to.hash);
    if (!from) continue;
    from.visitas += 1;
    const focus = entry.from.text ? `${entry.from.focus} "${entry.from.text}"` : entry.from.focus;
    from.focos[focus] = (from.focos[focus] || 0) + 1;
    const key = `${entry.key} desde ${focus}`;
    const target = entry.to.hash === entry.from.hash
      ? (entry.to.text ? `foco ${entry.to.focus} "${entry.to.text}"` : `foco ${entry.to.focus}`)
      : `pantalla ${entry.to.hash}`;
    const slot = from.transiciones[key] || (from.transiciones[key] = {});
    slot[target] = slot[target] || { veces: 0, ms: 0 };
    slot[target].veces += 1;
    slot[target].ms += entry.ms || 0;
  }
  for (const screen of Object.values(screens)) {
    for (const targets of Object.values(screen.transiciones)) {
      for (const value of Object.values(targets)) {
        value.ms_promedio = Math.round(value.ms / value.veces);
        delete value.ms;
      }
    }
    const known = Object.values(catalog.screens || {}).find((item) => item.hashIncludes && screen.hash.startsWith(item.hashIncludes));
    if (known) screen.descripcion = known.description;
    if (screen.hash.startsWith('android/')) {
      const key = screen.hash.slice('android/'.length);
      const learned = (android.screens || {})[key];
      screen.plataforma = 'androidtv';
      if (learned) screen.descripcion = `Android TV: ${learned.nombre || key}${learned.conocida ? '' : ' (aprendida automáticamente)'}`;
    }
  }
  return screens;
}

function androidDocs(android) {
  return Object.entries(android.screens || {}).map(([key, screen]) => {
    const ids = Object.entries(screen.ids || {})
      .sort((a, b) => b[1].vecesVisto - a[1].vecesVisto)
      .slice(0, 30)
      .map(([id, info]) => `${id}${info.enfocable ? ' (enfocable)' : ''}${info.textos.length ? `: ${info.textos.slice(0, 3).map((text) => `"${text}"`).join(', ')}` : ''}`);
    const focos = Object.entries(screen.focos || {}).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => id);
    return {
      id: `androidtv-${key}`,
      tipo: 'pantalla',
      titulo: `Android TV · ${screen.nombre || key}`,
      texto: [
        `Pantalla Android TV ${screen.nombre || key}${screen.conocida ? '' : ' (aprendida automáticamente, sin nombre todavía)'}`,
        `Paquete ${android.package || ''}; versiones vistas: ${(android.versions || []).join(', ')}`,
        `Visitas: ${screen.visitas}; última vez ${screen.ultimaVez || ''}`,
        screen.pasos?.length ? `Pasos Gherkin donde apareció: ${screen.pasos.join(' | ')}` : '',
        focos.length ? `Focos frecuentes: ${focos.join(', ')}` : '',
        `Elementos (resource-id): ${ids.join('; ')}`
      ].filter(Boolean).join('\n')
    };
  });
}

function loadTickets() {
  const dir = path.join(root, 'qa', 'tickets_txt');
  const tickets = [];
  if (!fs.existsSync(dir)) return tickets;
  for (const region of fs.readdirSync(dir)) {
    const regionDir = path.join(dir, region);
    if (!fs.statSync(regionDir).isDirectory()) continue;
    for (const name of fs.readdirSync(regionDir).filter((file) => file.endsWith('.txt')).sort()) {
      const text = fs.readFileSync(path.join(regionDir, name), 'utf8');
      tickets.push({ region, file: `qa/tickets_txt/${region}/${name}`, title: text.split('\n')[0], text });
    }
  }
  return tickets;
}

function loadCases() {
  const file = path.join(root, 'qa', 'casos.txt');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
    const [id, modulo, alcance, criticidad, usuario, descripcion] = line.split(' | ');
    return { id, modulo, alcance, criticidad, usuario, descripcion };
  });
}

function main() {
  const regiones = require('./regiones');
  const aprendidas = regiones.learn();
  const catalog = readJson(path.join(__dirname, 'catalog.json'), { screens: {} });
  const android = readJson(path.join(__dirname, 'androidtv.json'), { screens: {} });
  const fichas = readJson(path.join(__dirname, 'fichas.json'), { titles: {} });
  const journal = readJournal();
  const examples = featureExamples();
  const pasos = buildSteps(journal, examples);
  const mapa = buildMap(journal, catalog, android);
  const tickets = loadTickets();
  const casos = loadCases();

  fs.writeFileSync(out('pasos.json'), `${JSON.stringify(pasos, null, 2)}\n`);
  fs.writeFileSync(out('mapa.json'), `${JSON.stringify(mapa, null, 2)}\n`);

  const docs = [];
  for (const paso of pasos) {
    docs.push({
      id: paso.id,
      tipo: 'paso',
      titulo: paso.plantilla,
      texto: [
        `Paso Gherkin: ${paso.plantilla}`,
        paso.ejemplos.length ? `Ejemplos: ${paso.ejemplos.join(' | ')}` : '',
        paso.ejecuciones ? `Ejecuciones: ${paso.ejecuciones}, pasaron ${paso.pasaron}, fallaron ${paso.fallaron}, ${paso.ms_promedio} ms en promedio` : 'Sin ejecuciones registradas',
        paso.teclas_ultima_vez ? `Teclas del control que usó: ${paso.teclas_ultima_vez.join(', ')}` : '',
        paso.pantallas.length ? `Pantallas: ${paso.pantallas.join(', ')}` : '',
        paso.ultimo_error ? `Último error: ${paso.ultimo_error}` : ''
      ].filter(Boolean).join('\n')
    });
  }
  for (const screen of Object.values(mapa)) {
    const moves = Object.entries(screen.transiciones)
      .slice(0, 40)
      .map(([key, targets]) => `${key} -> ${Object.keys(targets).join(' o ')}`);
    docs.push({
      id: `pantalla-${screen.hash.replace(/[^a-z0-9]+/gi, '-')}`,
      tipo: 'pantalla',
      titulo: `Pantalla ${screen.hash}`,
      texto: [
        `Pantalla ${screen.hash}`,
        screen.descripcion || '',
        `Focos vistos: ${Object.keys(screen.focos).slice(0, 15).join('; ')}`,
        moves.length ? `Navegación registrada:\n${moves.join('\n')}` : ''
      ].filter(Boolean).join('\n')
    });
  }
  for (const [id, screen] of Object.entries(catalog.screens || {})) {
    docs.push({
      id: `catalogo-${id}`,
      tipo: 'pantalla',
      titulo: `Catálogo ${id}`,
      texto: [
        `Pantalla ${id} (${screen.hashIncludes || 'sin ruta'})`,
        screen.description || '',
        `Puntos: ${Object.entries(screen.landmarks || {}).map(([key, value]) => `${key} (${value.selector || ''} "${value.text || ''}")`).join('; ')}`
      ].join('\n')
    });
  }
  docs.push(...androidDocs(android));
  docs.push(...regiones.docs());
  if (catalog.remote) {
    docs.push({
      id: 'control-remoto',
      tipo: 'tecla',
      titulo: 'Teclas del control remoto',
      texto: Object.entries(catalog.remote).map(([key, value]) => `${key}: ${value}`).join('\n')
    });
  }
  for (const example of examples) {
    docs.push({
      id: `ejemplo-${example.file}-${example.scenario}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase(),
      tipo: 'escenario',
      titulo: `${example.feature} / ${example.scenario}`,
      texto: `Archivo ${example.file} (plataforma ${example.plataforma})\nCaracterística: ${example.feature}\nEscenario: ${example.scenario}\n${example.steps.join('\n')}`
    });
  }
  for (const ticket of tickets) {
    docs.push({
      id: `ticket-${ticket.region}-${path.basename(ticket.file, '.txt')}`,
      tipo: 'falla',
      titulo: ticket.title,
      texto: ticket.text
    });
  }
  for (const caso of casos) {
    docs.push({
      id: `caso-${caso.id}`,
      tipo: 'caso',
      titulo: `${caso.id} ${caso.modulo}: ${caso.descripcion}`,
      texto: `Caso ${caso.id} de la matriz 3.11\nMódulo: ${caso.modulo}\nCriticidad: ${caso.criticidad}\nUsuario: ${caso.usuario}\n${caso.descripcion}`
    });
  }
  for (const [title, ficha] of Object.entries(fichas.titles || {})) {
    docs.push({
      id: `ficha-${title}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase(),
      tipo: 'ficha',
      titulo: title,
      texto: `Ficha ${title} (${ficha.originalTitle || ''})\n${ficha.genre || ''} ${ficha.year || ''} ${ficha.duration || ''} ${ficha.rating || ''}\nAcceso: ${ficha.access}\nPrecios: ${(ficha.prices || []).join(', ') || 'ninguno'}\nBotones: ${(ficha.buttons || []).join(', ')}`
    });
  }

  fs.writeFileSync(out('kb.jsonl'), `${docs.map((doc) => JSON.stringify(doc)).join('\n')}\n`);
  const count = (tipo) => docs.filter((doc) => doc.tipo === tipo).length;
  console.log(`knowledge/kb.jsonl: ${docs.length} documentos`);
  console.log(`  regiones ${count('region')} (corridas observadas: ${aprendidas.total}, nuevas ${aprendidas.added})`);
  console.log(`  pasos ${count('paso')}, pantallas ${count('pantalla')}, escenarios ${count('escenario')}, fallas ${count('falla')}, casos ${count('caso')}, fichas ${count('ficha')}`);
  console.log(`knowledge/pasos.json: ${pasos.length} pasos (${pasos.filter((item) => item.ejecuciones).length} con ejecuciones registradas)`);
  console.log(`knowledge/mapa.json: ${Object.keys(mapa).length} pantallas con navegación registrada (${journal.filter((item) => item.type === 'key').length} teclas en el registro)`);
}

main();
