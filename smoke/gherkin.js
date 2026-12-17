const fs = require('fs/promises');

const FEATURE = /^(?:Feature|Característica|Caracteristica|Funcionalidad):\s*(.*)$/i;
const BACKGROUND = /^(?:Background|Antecedentes|Contexto):\s*(.*)$/i;
const SCENARIO = /^(?:Scenario|Escenario):\s*(.*)$/i;
const OUTLINE = /^(?:Scenario Outline|Scenario Template|Esquema del escenario|Esquema de escenario|Esquema de un escenario):\s*(.*)$/i;
const EXAMPLES = /^(?:Examples|Scenarios|Ejemplos|Escenarios):\s*(.*)$/i;
const STEP = /^(Given|When|Then|And|But|Dado|Dada|Dados|Dadas|Cuando|Entonces|Y|E|Pero)\s+(.+)$/i;

function tableCells(line) {
  return line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
}

function fill(text, row) {
  return text.replace(/<([^<>]+)>/g, (whole, key) => (Object.hasOwn(row, key) ? row[key] : whole));
}

function expandOutline(outline) {
  if (!outline.examples.length) throw new Error(`Línea ${outline.line}: el esquema "${outline.name}" no tiene Ejemplos`);
  return outline.examples.map((row, i) => {
    const named = fill(outline.name, row);
    return {
      name: named === outline.name ? `${outline.name} (${Object.values(row).join(', ')})` : named,
      tags: outline.tags,
      line: outline.line,
      example: i + 1,
      steps: outline.steps.map((step) => ({ ...step, text: fill(step.text, row) }))
    };
  });
}

function parseGherkin(source) {
  const feature = {
    name: '',
    tags: [],
    description: [],
    background: [],
    scenarios: []
  };
  let bucket = null;
  let pendingTags = [];
  let outline = null;
  let header = null;

  source.split(/\r?\n/).forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;

    if (line.startsWith('@')) {
      pendingTags.push(...line.split(/\s+/).filter((tag) => tag.startsWith('@')));
      return;
    }

    let match = line.match(FEATURE);
    if (match) {
      feature.name = match[1].trim();
      feature.tags = pendingTags;
      pendingTags = [];
      bucket = 'feature';
      return;
    }

    match = line.match(BACKGROUND);
    if (match) {
      bucket = feature.background;
      return;
    }

    match = line.match(OUTLINE) || line.match(SCENARIO);
    if (match) {
      const scenario = {
        name: match[1].trim(),
        tags: [...new Set([...feature.tags, ...pendingTags])],
        line: lineNo,
        steps: []
      };
      pendingTags = [];
      outline = OUTLINE.test(line) ? { ...scenario, examples: [] } : null;
      feature.scenarios.push(outline || scenario);
      bucket = (outline || scenario).steps;
      return;
    }

    match = line.match(EXAMPLES);
    if (match) {
      if (!outline) throw new Error(`Línea ${lineNo}: "Ejemplos" solo va dentro de un "Esquema del escenario"`);
      pendingTags = [];
      header = null;
      bucket = 'examples';
      return;
    }

    if (bucket === 'examples' && line.startsWith('|')) {
      const cells = tableCells(line);
      if (!header) header = cells;
      else outline.examples.push(Object.fromEntries(header.map((key, i) => [key, cells[i] ?? ''])));
      return;
    }

    match = line.match(STEP);
    if (match) {
      if (!Array.isArray(bucket)) {
        throw new Error(`Línea ${lineNo}: el paso está fuera de un escenario o antecedente`);
      }
      bucket.push({
        line: lineNo,
        keyword: match[1],
        text: match[2].trim()
      });
      return;
    }

    if (bucket === 'feature' || bucket === null) {
      feature.description.push(line);
      bucket = 'feature';
      return;
    }

    throw new Error(`Línea ${lineNo}: no entiendo "${line}"`);
  });

  feature.scenarios = feature.scenarios.flatMap((item) => (item.examples ? expandOutline(item) : [item]));
  if (!feature.name) throw new Error('El archivo no tiene Característica');
  if (!feature.scenarios.length) throw new Error('El archivo no tiene escenarios');
  return feature;
}

// Dado = preparación, Cuando = acción, Entonces = verificación; Y / Pero heredan la fase anterior.
function withPhases(steps) {
  let phase = 'preparacion';
  return steps.map((step) => {
    if (/^(given|dado|dada|dados|dadas)$/i.test(step.keyword)) phase = 'preparacion';
    else if (/^(when|cuando)$/i.test(step.keyword)) phase = 'accion';
    else if (/^(then|entonces)$/i.test(step.keyword)) phase = 'verificacion';
    return { ...step, phase };
  });
}

const REGIONS = ['AR', 'BR', 'CL', 'CO', 'CR', 'DO', 'EC', 'GT', 'HN', 'MX', 'NI', 'PA', 'PE', 'PR', 'PY', 'SV', 'UY'];
const PLATFORM_LABEL = { androidtv: 'Android TV', vidaa: 'Hisense VIDAA', tizen: 'Samsung Tizen', webos: 'LG webOS' };
const SUPPORTED_PLATFORMS = ['androidtv', 'vidaa', 'webos', 'tizen'];
const PLATFORM_TAGS = [
  ['androidtv', /^(androidtv|android|adtv|atv)$/i],
  ['vidaa', /^(vidaa|hisense)$/i],
  ['tizen', /^(samsung|tizen)$/i],
  ['webos', /^(lg|webos)$/i]
];

// @NI-5 → ticket NI-5 (región NI); @ticket:X / @jira:X → ticket X; @region:PE → región PE;
// @androidtv @adtv @vidaa @samsung @lg → plataforma; @origen:operacion; @ambiente:PROD; @version:3.11.0; @intermitente.
function tagInfo(tags = []) {
  const info = { tickets: [], region: null, platform: null, origin: null, environment: null, version: null, intermittent: false, others: [] };
  for (const raw of tags) {
    const tag = raw.replace(/^@/, '');
    const ticket = tag.match(/^([A-Za-z]{2})-(\d+)$/);
    const keyed = tag.match(/^(?:ticket|jira)[:=](.+)$/i);
    const region = tag.match(/^region[:=]([A-Za-z]{2})$/i);
    const field = tag.match(/^(origen|ambiente|version)[:=](.+)$/i);
    const platform = PLATFORM_TAGS.find(([, re]) => re.test(tag));
    if (ticket && REGIONS.includes(ticket[1].toUpperCase())) {
      info.tickets.push(`${ticket[1].toUpperCase()}-${ticket[2]}`);
      info.region = info.region || ticket[1].toUpperCase();
    } else if (keyed) {
      info.tickets.push(keyed[1].toUpperCase());
    } else if (region) {
      info.region = region[1].toUpperCase();
    } else if (platform) {
      info.platform = platform[0];
    } else if (field) {
      const key = { origen: 'origin', ambiente: 'environment', version: 'version' }[field[1].toLowerCase()];
      info[key] = key === 'environment' ? field[2].toUpperCase() : field[2].toLowerCase();
    } else if (/^intermitente$/i.test(tag)) {
      info.intermittent = true;
    } else {
      info.others.push(tag);
    }
  }
  info.tickets = [...new Set(info.tickets)];
  return info;
}

async function parseGherkinFile(file) {
  const source = await fs.readFile(file, 'utf8');
  return parseGherkin(source);
}

module.exports = {
  REGIONS,
  PLATFORM_LABEL,
  SUPPORTED_PLATFORMS,
  parseGherkin,
  parseGherkinFile,
  tagInfo,
  withPhases
};
