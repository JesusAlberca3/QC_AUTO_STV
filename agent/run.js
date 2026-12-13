#!/usr/bin/env node
// Ejecuta un .feature con agente: pasos conocidos van directo; los desconocidos los traduce el modelo
// local (Ollama) a un paso de la biblioteca o a teclas del control, y la traducción que funcione se guarda.
const fs = require('fs');
const path = require('path');
const { parseGherkinFile } = require('../smoke/gherkin');
const { defined, runStep } = require('../smoke/steps');
const { TvTools, stepTemplates } = require('./tools');
const { chatJson, available, MODEL, HOST } = require('./ollama');

const ROOT = path.join(__dirname, '..');
const LEARNED = path.join(ROOT, 'knowledge', 'aprendidos.json');
const REPORTS = path.join(__dirname, 'reportes');
const EVIDENCE_ALL = process.env.EVIDENCE === 'todo';

function loadLearned() {
  try {
    return JSON.parse(fs.readFileSync(LEARNED, 'utf8'));
  } catch {
    return {};
  }
}

function saveLearned(learned) {
  fs.writeFileSync(LEARNED, `${JSON.stringify(learned, null, 2)}\n`);
}

const SYSTEM = `Eres un agente de pruebas de Claro Video en una Smart TV Hisense (VIDAA).
Traduces un paso Gherkin escrito por una persona a una acción ejecutable.
Responde solo JSON con una de estas formas:
{"tipo":"paso","texto":"<un paso que siga exactamente una plantilla de la biblioteca>","razon":"..."}
{"tipo":"teclas","teclas":["ArrowDown","Enter"],"verificar":"<texto que debe verse en pantalla después, o vacío>","razon":"..."}
{"tipo":"no_ejecutable","razon":"..."}
Reglas:
- Prefiere "paso" si alguna plantilla cubre la intención; reemplaza <texto> y <número> por valores concretos, conservando las comillas.
- Usa "teclas" solo si ninguna plantilla sirve. Teclas válidas: ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Enter, Back, 0-9.
- "Back" en la home cierra la app: no la uses en la home.
- No inventes pantallas ni textos: usa la pantalla actual y la base de conocimiento.`;

async function resolveWithModel(tools, text, feedback) {
  const screen = await tools.screen();
  const hits = tools.kb.search(text, { limit: 6 });
  const messages = [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: [
        `Paso a ejecutar: "${text}"`,
        '',
        'Plantillas de la biblioteca:',
        ...stepTemplates().map((item) => `- ${item}`),
        '',
        'Pantalla actual:',
        JSON.stringify({ ruta: screen.ruta, foco: screen.foco, textos: screen.textos.slice(0, 25), navegables: screen.navegables.slice(0, 20) }),
        '',
        'Base de conocimiento:',
        ...hits.map((hit) => `[${hit.tipo}] ${hit.titulo}\n${hit.texto.slice(0, 600)}`),
        feedback ? `\nIntento anterior rechazado: ${feedback}` : ''
      ].join('\n')
    }
  ];
  return chatJson(messages);
}

async function executeResolution(tools, resolution) {
  const session = await tools.ensure();
  if (resolution.tipo === 'paso') {
    await runStep(session, resolution.texto);
    return;
  }
  if (resolution.tipo === 'teclas') {
    for (const key of resolution.teclas || []) {
      if (key === 'Back' && session.hash().startsWith('#/home')) throw new Error('El modelo pidió Back en la home; eso cerraría la app');
      await session.pressKey(key);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (resolution.verificar) {
      const text = await session.screenText();
      if (!text.toLowerCase().includes(String(resolution.verificar).toLowerCase())) {
        throw new Error(`Después de ${resolution.teclas.join(', ')} no se ve "${resolution.verificar}"`);
      }
    }
    return;
  }
  throw new Error(`No ejecutable: ${resolution.razon || 'el modelo no encontró cómo hacerlo'}`);
}

async function runStepAgent(tools, text, learned, modelReady) {
  const session = await tools.ensure();
  if (defined(text)) {
    await runStep(session, text);
    return { via: 'biblioteca' };
  }
  if (learned[text]) {
    await executeResolution(tools, learned[text].resolucion);
    learned[text].usos = (learned[text].usos || 0) + 1;
    return { via: 'aprendido', resolucion: learned[text].resolucion };
  }
  if (!modelReady) throw new Error(`Paso sin definición y sin modelo disponible (${HOST}): ${text}`);

  let feedback = '';
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const resolution = await resolveWithModel(tools, text, feedback);
    if (resolution.tipo === 'paso' && !defined(resolution.texto)) {
      feedback = `"${resolution.texto}" no coincide con ninguna plantilla`;
      continue;
    }
    try {
      await executeResolution(tools, resolution);
      learned[text] = { resolucion: resolution, modelo: MODEL, aprendidoEl: new Date().toISOString(), usos: 1 };
      return { via: `modelo (intento ${attempt})`, resolucion: resolution };
    } catch (error) {
      feedback = `${JSON.stringify(resolution)} falló: ${error.message}`;
      if (attempt === 2) throw new Error(`${error.message} (traducción del modelo: ${JSON.stringify(resolution)})`);
    }
  }
  throw new Error(`El modelo no logró traducir el paso: ${feedback}`);
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('Uso: node agent/run.js features/<archivo>.feature');
    process.exit(1);
  }
  const feature = await parseGherkinFile(path.resolve(file));
  const learned = loadLearned();
  const model = await available();
  const modelReady = model.ok && model.models.some((name) => name.startsWith(MODEL.split(':')[0]));
  console.log(`Modelo ${MODEL} en ${HOST}: ${modelReady ? 'disponible' : `no disponible (${model.error || 'modelo no instalado'})`}`);

  const tools = new TvTools();
  const report = [`Ejecución con agente: ${feature.name}`, `Archivo: ${file}`, `Fecha: ${new Date().toLocaleString('es-MX')}`, `Modelo: ${modelReady ? MODEL : 'sin modelo'}`, ''];
  let failed = 0;

  try {
    for (const scenario of feature.scenarios) {
      const session = await tools.ensure();
      await session.beginScenario(`agente-${scenario.name}`);
      if (session.journal) session.journal.setScenario(`${feature.name} / ${scenario.name}`);
      console.log(`\n  Escenario: ${scenario.name}`);
      report.push(`Escenario: ${scenario.name}`);
      const results = [];
      let status = 'passed';
      let failure = null;

      for (const [index, step] of [...feature.background, ...scenario.steps].entries()) {
        const started = Date.now();
        if (session.journal) session.journal.setStep(step.text);
        try {
          const outcome = await runStepAgent(tools, step.text, learned, modelReady);
          const ms = Date.now() - started;
          results.push({ keyword: step.keyword, text: step.text, status: 'passed', ms, via: outcome.via });
          if (session.journal) await session.journal.stepDone(session, { text: step.text, keyword: step.keyword, status: 'passed', ms });
          console.log(`    ✓ ${step.keyword} ${step.text}  [${outcome.via}]`);
          report.push(`  OK  ${step.keyword} ${step.text} (${outcome.via}, ${ms} ms)${outcome.resolucion ? ` -> ${JSON.stringify(outcome.resolucion)}` : ''}`);
        } catch (error) {
          const ms = Date.now() - started;
          const shot = await session.stepShot(index + 1, step.text).catch(() => null);
          results.push({ keyword: step.keyword, text: step.text, status: 'failed', ms, error: error.message, screenshot: shot });
          if (session.journal) await session.journal.stepDone(session, { text: step.text, keyword: step.keyword, status: 'failed', ms, error: error.message });
          console.log(`    ✗ ${step.keyword} ${step.text}\n      ${error.message}`);
          report.push(`  FALLA ${step.keyword} ${step.text} (${ms} ms)`);
          report.push(`        ${error.message}`);
          status = 'failed';
          failure = error;
          break;
        }
      }

      const finished = await session.finishScenario({ status, error: failure, steps: results });
      if (finished.status === 'failed') {
        failed += 1;
        report.push(`  Evidencia: ${path.relative(ROOT, finished.dir)}`);
      } else if (!EVIDENCE_ALL && finished.dir) {
        fs.rmSync(finished.dir, { recursive: true, force: true });
      }
      report.push('');
    }
  } finally {
    saveLearned(learned);
    await tools.close();
  }

  fs.mkdirSync(REPORTS, { recursive: true });
  const out = path.join(REPORTS, `${new Date().toISOString().replace(/[:.]/g, '-')}-${path.basename(file, '.feature')}.txt`);
  report.push(`Escenarios: ${feature.scenarios.length}. Fallaron: ${failed}.`);
  fs.writeFileSync(out, `${report.join('\n')}\n`);
  console.log(`\nReporte: ${path.relative(ROOT, out)}`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
