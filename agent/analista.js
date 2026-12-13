#!/usr/bin/env node
// Agente analista de evidencia (LangGraph): carpeta de un escenario → párrafo "Análisis de traza" para el ticket.
// Los hechos y el veredicto los calcula código (agent/hechos.js); el modelo solo redacta y se verifica que
// no cite cifras que no estén en los hechos. Sin Ollama, redacta con una plantilla a partir de los mismos hechos.
const fs = require('fs');
const path = require('path');
const { StateGraph, Annotation, START, END } = require('@langchain/langgraph');
const { SystemMessage, HumanMessage } = require('@langchain/core/messages');
const config = require('../smoke/config');
const ollama = require('./ollama');
const { collect } = require('./hechos');

const MAX_INTENTOS = 2;

const VEREDICTOS = {
  reproducida: 'La falla del ticket se replicó en QC',
  no_reproducida: 'La falla del ticket no se replicó en QC con estos pasos',
  no_reproducida_qc: 'En QC no se replicó la falla; Operación sí la reportó',
  no_concluyente: 'No concluyente: falló un paso de preparación o acción y el robot no llegó a la verificación',
  ambiente: 'Resultado no concluyente por el ambiente (la región de la app no coincide con la del ticket)',
  falla: 'El escenario falló',
  ok: 'El escenario pasó',
  sin_resultado: 'Sin resultado'
};

const Estado = Annotation.Root({
  dir: Annotation(),
  datos: Annotation(),
  ejemplos: Annotation({ reducer: (_, value) => value, default: () => [] }),
  borrador: Annotation(),
  hechosUsados: Annotation({ reducer: (_, value) => value, default: () => [] }),
  problemas: Annotation({ reducer: (_, value) => value, default: () => [] }),
  intentos: Annotation({ reducer: (_, value) => value, default: () => 0 }),
  modo: Annotation(),
  salida: Annotation()
});

function numbers(text) {
  return new Set((String(text).match(/\d+(?:[.,]\d+)?/g) || []).map((value) => value.replace(',', '.').replace(/\.0+$/, '')));
}

function readExamples() {
  const file = path.join(config.root, 'knowledge', 'kb.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter((doc) => doc && doc.tipo === 'falla')
    .map((doc) => ({ titulo: doc.titulo, parrafo: (doc.texto.match(/Análisis de traza:[^\n]+/) || [])[0] }))
    .filter((doc) => doc.parrafo);
}

function pickExamples(datos, all, count = 2) {
  const words = new Set(datos.hechos.map((fact) => fact.texto).join(' ').toLowerCase().match(/[a-záéíóúñ]{5,}/g) || []);
  return all
    .map((doc) => ({ doc, score: (doc.parrafo.toLowerCase().match(/[a-záéíóúñ]{5,}/g) || []).filter((word) => words.has(word)).length }))
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ doc }) => doc);
}

function plantilla(datos) {
  const by = (tipo) => datos.hechos.filter((fact) => fact.tipo === tipo);
  const used = [];
  const take = (fact) => { used.push(fact.id); return fact.texto.replace(/\.$/, ''); };
  const parts = [];
  const contexto = by('contexto');
  if (contexto[0]) parts.push(`${take(contexto[0])}.`);
  const falla = by('falla')[0];
  if (falla) parts.push(`${take(falla)}.`);
  for (const fact of [...by('rendimiento'), ...by('red'), ...by('reproductor'), ...by('registro'), ...by('tutorial'), ...by('estabilidad')].slice(0, 4)) {
    parts.push(`${take(fact)}.`);
  }
  if (contexto[1]) parts.push(`${take(contexto[1])}.`);
  return { parrafo: `Análisis de traza: ${parts.join(' ')}`, hechosUsados: used };
}

function crearModelo() {
  if (process.env.ANALISTA_LLM === '0') return null;
  const { ChatOllama } = require('@langchain/ollama');
  return new ChatOllama({
    baseUrl: ollama.HOST,
    model: ollama.MODEL,
    headers: ollama.authHeaders(),
    temperature: ollama.TEMPERATURE,
    seed: ollama.SEED,
    ...(ollama.THINK === undefined ? {} : { think: ollama.THINK }),
    format: 'json'
  });
}

async function ollamaDisponible() {
  const status = await ollama.available();
  return status.ok && status.models.includes(ollama.MODEL);
}

function construirGrafo({ modelo } = {}) {
  const cargar = async (state) => ({ datos: collect(state.dir) });

  const ejemplos = async (state) => ({ ejemplos: pickExamples(state.datos, readExamples()) });

  const redactar = async (state) => {
    if (!modelo) {
      const { parrafo, hechosUsados } = plantilla(state.datos);
      return { borrador: parrafo, hechosUsados, modo: 'plantilla', intentos: state.intentos + 1 };
    }
    const hechos = state.datos.hechos.map((fact) => `${fact.id}: ${fact.texto}`).join('\n');
    const ejemplosTexto = state.ejemplos.map((doc) => `- ${doc.parrafo}`).join('\n');
    const correccion = state.problemas.length ? `\n\nTu respuesta anterior tenía problemas, corrígelos:\n${state.problemas.map((item) => `- ${item}`).join('\n')}` : '';
    const mensajes = [
      new SystemMessage([
        'Eres analista de QA de Claro Video en Smart TVs. Redactas el párrafo "Análisis de traza" de un ticket para un público no técnico.',
        'Reglas: usa solo los hechos dados; copia las cifras exactamente como aparecen (números de petición #n, segundos, porcentajes);',
        'no inventes peticiones, tiempos, causas ni nombres de componentes; si un dato no está en los hechos, no lo menciones;',
        'de 3 a 6 oraciones, español neutro, sin viñetas; empieza con "Análisis de traza:"; el veredicto ya está decidido y no lo cambies.',
        'Devuelve solo JSON: {"parrafo": "...", "hechos_usados": ["H1", ...]}.'
      ].join(' ')),
      new HumanMessage([
        `Escenario: ${state.datos.escenario}${state.datos.tickets.length ? ` (ticket ${state.datos.tickets.join(', ')})` : ''}`,
        `Veredicto: ${VEREDICTOS[state.datos.veredicto]}`,
        `Hechos:\n${hechos}`,
        ejemplosTexto ? `Ejemplos del estilo de párrafos ya enviados en tickets:\n${ejemplosTexto}` : '',
        correccion
      ].filter(Boolean).join('\n\n'))
    ];
    const respuesta = await modelo.invoke(mensajes);
    const texto = typeof respuesta.content === 'string' ? respuesta.content : JSON.stringify(respuesta.content);
    try {
      const json = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1));
      return { borrador: String(json.parrafo || ''), hechosUsados: (json.hechos_usados || []).map(String), modo: 'modelo', intentos: state.intentos + 1 };
    } catch {
      return { borrador: '', hechosUsados: [], modo: 'modelo', intentos: state.intentos + 1, problemas: ['No devolviste JSON válido'] };
    }
  };

  const verificar = async (state) => {
    const problemas = [];
    const draft = state.borrador || '';
    if (!draft.trim()) problemas.push('El párrafo está vacío');
    if (draft && !/^Análisis de traza:/.test(draft.trim())) problemas.push('El párrafo debe empezar con "Análisis de traza:"');
    const ids = new Set(state.datos.hechos.map((fact) => fact.id));
    const desconocidos = state.hechosUsados.filter((id) => !ids.has(id));
    if (desconocidos.length) problemas.push(`Citaste hechos que no existen: ${desconocidos.join(', ')}`);
    const permitidos = new Set([...numbers(state.datos.hechos.map((fact) => fact.texto).join(' ')), ...numbers(state.datos.tickets.join(' '))]);
    const inventados = [...numbers(draft)].filter((value) => !permitidos.has(value));
    if (inventados.length) problemas.push(`Estas cifras no están en los hechos: ${inventados.join(', ')}`);
    return { problemas };
  };

  const decidir = (state) => (state.problemas.length && state.modo === 'modelo' && state.intentos < MAX_INTENTOS ? 'redactar' : 'guardar');

  const guardar = async (state) => {
    let { borrador, hechosUsados, modo, problemas } = state;
    if (modo === 'modelo' && problemas.length) {
      const respaldo = plantilla(state.datos);
      borrador = respaldo.parrafo;
      hechosUsados = respaldo.hechosUsados;
      modo = `plantilla (el modelo no pasó la verificación: ${problemas.join('; ')})`;
      problemas = [];
    }
    const datos = state.datos;
    const md = [
      `# Análisis · ${datos.tickets.length ? `${datos.tickets.join(', ')} · ` : ''}${datos.escenario}`,
      '',
      `Veredicto: **${VEREDICTOS[datos.veredicto]}** (${datos.estado})`,
      '',
      borrador,
      '',
      '## Hechos verificados',
      '',
      ...datos.hechos.map((fact) => `- ${fact.id}${hechosUsados.includes(fact.id) ? ' ✓' : ''}: ${fact.texto}`),
      '',
      `Redacción: ${modo === 'modelo' ? `modelo ${ollama.MODEL}${ollama.CLOUD ? ' (Ollama en la nube)' : ''} (verificado: no cita cifras fuera de los hechos)` : modo}. Los hechos y el veredicto los calcula el robot, no el modelo.`,
      ''
    ].join('\n');
    const file = path.join(datos.dir, 'analisis.md');
    fs.writeFileSync(file, md);
    return { borrador, hechosUsados, modo, problemas, salida: file };
  };

  return new StateGraph(Estado)
    .addNode('cargar', cargar)
    .addNode('buscar_ejemplos', ejemplos)
    .addNode('redactar', redactar)
    .addNode('verificar', verificar)
    .addNode('guardar', guardar)
    .addEdge(START, 'cargar')
    .addEdge('cargar', 'buscar_ejemplos')
    .addEdge('buscar_ejemplos', 'redactar')
    .addEdge('redactar', 'verificar')
    .addConditionalEdges('verificar', decidir, { redactar: 'redactar', guardar: 'guardar' })
    .addEdge('guardar', END)
    .compile();
}

async function analizar(dir, { modelo } = {}) {
  let model = modelo;
  if (model === undefined) model = (await ollamaDisponible()) ? crearModelo() : null;
  const grafo = construirGrafo({ modelo: model });
  return grafo.invoke({ dir });
}

async function main() {
  const dir = process.argv[2];
  if (!dir || ['--help', '-h'].includes(dir)) {
    console.log('Uso: node agent/analista.js <carpeta de un escenario en evidencias/>');
    return;
  }
  const full = path.resolve(dir);
  const dirs = fs.existsSync(path.join(full, 'result.json'))
    ? [full]
    : fs.readdirSync(full).map((name) => path.join(full, name)).filter((item) => fs.existsSync(path.join(item, 'result.json')));
  if (!dirs.length) throw new Error(`No hay escenarios con result.json en ${dir}`);
  const online = process.env.ANALISTA_LLM !== '0' && await ollamaDisponible();
  console.log(online ? `Redacta: Ollama ${ollama.CLOUD ? 'en la nube' : 'local'} · ${ollama.MODEL}` : 'Ollama no disponible: redacto con plantilla a partir de los hechos');
  for (const item of dirs) {
    const result = await analizar(item, { modelo: online ? crearModelo() : null });
    console.log(`\n${path.basename(item)}\n${result.borrador}`);
    console.log(`Reporte: ${path.relative(config.root, result.salida).split(path.sep).join('/')}`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { construirGrafo, analizar, plantilla, numbers, pickExamples };
