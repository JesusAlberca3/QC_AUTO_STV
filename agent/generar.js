#!/usr/bin/env node
// Genera un .feature a partir de un texto libre (correo, ticket, cambio editorial) usando solo pasos de la biblioteca.
// Uso: node agent/generar.js correo.txt  |  echo "texto" | node agent/generar.js -
const fs = require('fs');
const path = require('path');
const { defined } = require('../smoke/steps');
const { slug } = require('../smoke/knowledge');
const { stepTemplates } = require('./tools');
const { KnowledgeBase } = require('./kb');
const { chatJson, MODEL, HOST } = require('./ollama');

const ROOT = path.join(__dirname, '..');
const BACKGROUNDS = {
  vidaa: [
    'Dado que el DevTools de la TV está disponible en el puerto 9226',
    'Y la página de Claro Video está abierta',
    'Y estoy en la home',
    'Y inicio la traza de DevTools'
  ],
  androidtv: [
    'Dado que el dispositivo Android TV está conectado',
    'Y la app de Claro Video está abierta'
  ]
};
const REGION_WORDS = { nicaragua: 'NI', peru: 'PE', perú: 'PE', honduras: 'HN', 'el salvador': 'SV', argentina: 'AR', mexico: 'MX', méxico: 'MX', guatemala: 'GT', 'costa rica': 'CR' };

const ANDROID_STEPS = [
  /dispositivo Android TV/, /app de Claro Video está abierta/, /inicio sesión/, /pantalla de entrada/, /perfil/, /tutorial/,
  /pantalla actual/, /menú principal tiene/, /navego al menú/, /carga en menos/, /no se cerró/, /pantalla de error/,
  /pulso la tecla/, /espero/, /tomo una captura/, /veo el texto/, /(estoy en|vuelvo a) la home/, /grabo/
];

const ANDROID_SCREENS = ['home', 'profiles', 'landing', 'loginForm', 'tutorial', 'error'];

function keysFor(platform) {
  return platform === 'androidtv' ? require('../smoke/drivers/androidtv').KEYS : require('../smoke/drivers/vidaa').KEYS;
}

function templatesFor(platform) {
  const all = stepTemplates();
  return platform === 'androidtv' ? all.filter((item) => ANDROID_STEPS.some((re) => re.test(item))) : all;
}

function androidMenus() {
  try {
    const kb = JSON.parse(fs.readFileSync(path.join(ROOT, 'knowledge', 'androidtv.json'), 'utf8'));
    return kb.screens?.home?.ids?.custom_tab_text?.textos || [];
  } catch {
    return [];
  }
}

function sourceTags(source, platform) {
  const tickets = [...new Set((source.match(/\b(AR|BR|CL|CO|CR|DO|EC|GT|HN|MX|NI|PA|PE|PR|PY|SV|UY)-\d+\b/g) || []))];
  const lower = source.toLowerCase();
  const region = tickets[0]?.slice(0, 2) || Object.entries(REGION_WORDS).find(([word]) => lower.includes(word))?.[1] || null;
  return { feature: [region && `@region:${region}`, `@${platform}`].filter(Boolean), scenario: tickets.map((id) => `@${id}`) };
}

const SYSTEM = `Eres analista de QA de Claro Video para Smart TV Hisense.
A partir de un reporte de error o una solicitud de cambio, escribes escenarios Gherkin en español.
Responde solo JSON: {"caracteristica":"...","escenarios":[{"nombre":"...","pasos":[{"palabra":"Cuando|Entonces|Y","texto":"..."}]}]}
Reglas:
- Cada "texto" debe seguir exactamente una plantilla de la biblioteca, reemplazando <texto> y <número> por valores concretos y conservando las comillas.
- No incluyas los antecedentes de conexión ni "estoy en la home": se agregan solos.
- Un escenario por comportamiento a verificar; termina cada uno con una verificación ("Entonces ...").`;

async function readInput(arg) {
  if (!arg || arg === '-') {
    return new Promise((resolve) => {
      let data = '';
      process.stdin.on('data', (chunk) => { data += chunk; });
      process.stdin.on('end', () => resolve(data));
    });
  }
  return fs.readFileSync(arg, 'utf8');
}

async function main() {
  const args = process.argv.slice(2);
  const platformArg = (args.find((arg) => arg.startsWith('--plataforma=')) || '').split('=')[1];
  const platform = platformArg === 'androidtv' || process.env.PLATFORM === 'androidtv' ? 'androidtv' : 'vidaa';
  const source = (await readInput(args.find((arg) => !arg.startsWith('--')))).trim();
  if (!source) throw new Error('El texto de entrada está vacío');
  const kb = new KnowledgeBase();
  const related = [
    ...kb.search(source, { limit: 4, tipo: 'escenario' }),
    ...kb.search(source, { limit: 3, tipo: 'falla' }),
    ...kb.search(source, { limit: 3, tipo: 'caso' })
  ];

  let feedback = '';
  let plan = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    plan = await chatJson([
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: [
          `Plataforma: ${platform === 'androidtv' ? `Android TV (app nativa). Usa solo estas plantillas. Menús que existen: ${androidMenus().join(', ') || 'Inicio, Películas, Series, Canales'}` : 'Hisense VIDAA'}`,
          `Teclas válidas para "pulso la tecla": ${Object.keys(keysFor(platform)).join(', ')}`,
          platform === 'androidtv' ? `Pantallas válidas para "la pantalla actual es": ${ANDROID_SCREENS.join(', ')}` : '',
          'Texto recibido:', source, '',
          'Plantillas de la biblioteca:', ...templatesFor(platform).map((item) => `- ${item}`), '',
          'Referencias de la base de conocimiento:',
          ...related.map((hit) => `[${hit.tipo}] ${hit.titulo}\n${hit.texto.slice(0, 500)}`),
          feedback ? `\nCorrige estos pasos, no siguen ninguna plantilla o usan una tecla o pantalla que no existe:\n${feedback}` : ''
        ].join('\n')
      }
    ]);
    const invalid = (plan.escenarios || []).flatMap((scenario) => (scenario.pasos || []).filter((step) => {
      if (!defined(step.texto)) return true;
      const key = String(step.texto).match(/^pulso la tecla "([^"]+)"$/i);
      if (key && !Object.keys(keysFor(platform)).includes(key[1])) return true;
      const screen = String(step.texto).match(/^la pantalla actual es "([^"]+)"$/i);
      return Boolean(platform === 'androidtv' && screen && !ANDROID_SCREENS.includes(screen[1]));
    }).map((step) => step.texto));
    if (!invalid.length) break;
    feedback = invalid.map((text) => `- ${text}`).join('\n');
    if (attempt === 3) console.warn(`Quedaron ${invalid.length} pasos sin plantilla; se marcan como comentario para revisión.`);
  }

  const tags = sourceTags(source, platform);
  const lines = [
    '# language: es',
    `# Generado con ${MODEL} (${HOST}) el ${new Date().toLocaleString('es-MX')}. Revisar antes de ejecutar.`,
    ...source.split('\n').filter((line) => line.trim()).slice(0, 6).map((line) => `# Origen: ${line.trim()}`),
    '',
    tags.feature.join(' '),
    `Característica: ${plan.caracteristica || 'Caso generado'}`,
    '',
    '  Antecedentes:',
    ...BACKGROUNDS[platform].map((line) => `    ${line}`),
    ''
  ];
  for (const scenario of plan.escenarios || []) {
    if (tags.scenario.length) lines.push(`  ${tags.scenario.join(' ')}`);
    lines.push(`  Escenario: ${scenario.nombre}`);
    for (const step of scenario.pasos || []) {
      const line = `${step.palabra || 'Y'} ${step.texto}`;
      lines.push(defined(step.texto) ? `    ${line}` : `    # PASO SIN DEFINIR: ${line}`);
    }
    lines.push('');
  }

  const dir = path.join(ROOT, 'features', 'generados');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${slug(plan.caracteristica || 'caso')}.feature`);
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  console.log(path.relative(ROOT, file));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
