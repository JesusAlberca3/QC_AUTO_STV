const { TvSession, KEYS } = require('../smoke/session');
const { steps, defined, runStep } = require('../smoke/steps');
const { KnowledgeBase } = require('./kb');

const DEFINITIONS = [
  {
    name: 'tv_pantalla',
    description: 'Describe la pantalla actual de Claro Video en la TV: ruta, elemento con foco, textos visibles y elementos navegables. Úsala antes de decidir qué tecla pulsar.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'tv_tecla',
    description: `Pulsa una tecla del control remoto de la TV. Teclas: ${Object.keys(KEYS).join(', ')}. "Back" es la tecla Atrás; pulsarla en la home cierra la app.`,
    inputSchema: {
      type: 'object',
      properties: {
        tecla: { type: 'string', enum: Object.keys(KEYS) },
        veces: { type: 'integer', minimum: 1, maximum: 10, default: 1 }
      },
      required: ['tecla'],
      additionalProperties: false
    }
  },
  {
    name: 'tv_paso',
    description: 'Ejecuta un paso Gherkin de la biblioteca (por ejemplo: navego al menú "Películas"). Solo acepta pasos definidos; usa tv_pasos para ver cuáles hay.',
    inputSchema: {
      type: 'object',
      properties: { texto: { type: 'string' } },
      required: ['texto'],
      additionalProperties: false
    }
  },
  {
    name: 'tv_pasos',
    description: 'Lista las plantillas de pasos Gherkin que la suite sabe ejecutar.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'tv_captura',
    description: 'Guarda una captura de pantalla de la TV como evidencia y devuelve la ruta del archivo.',
    inputSchema: {
      type: 'object',
      properties: { nombre: { type: 'string' } },
      required: ['nombre'],
      additionalProperties: false
    }
  },
  {
    name: 'kb_buscar',
    description: 'Busca en la base de conocimiento de la app: pasos, pantallas y su navegación, fallas reportadas, casos de la matriz y fichas de contenido.',
    inputSchema: {
      type: 'object',
      properties: {
        consulta: { type: 'string' },
        tipo: { type: 'string', enum: ['paso', 'pantalla', 'escenario', 'falla', 'caso', 'ficha', 'tecla'] },
        limite: { type: 'integer', minimum: 1, maximum: 10, default: 5 }
      },
      required: ['consulta'],
      additionalProperties: false
    }
  }
];

function stepTemplates() {
  return steps.map((step) => step.pattern.source
    .replace(/^\^|\$$/g, '')
    .replace(/\(\?:que \)\?/g, '')
    .replace(/"\?\(\\d\+\)"\?/g, '"<número>"')
    .replace(/"\(\[\^"\]\*\)"/g, '"<texto>"')
    .replace(/\(\\d\+\)/g, '<número>')
    .replace(/\(\?:([^()|]+)\|[^()]+\)/g, '$1')
    .replace(/\(\?:[^)]*\)\?/g, '')
    .replace(/\\/g, '')
    .replace(/s\?/g, 's')
    .replace(/\s+/g, ' ')
    .trim());
}

class TvTools {
  constructor() {
    this.session = null;
    this.kb = new KnowledgeBase();
  }

  async ensure() {
    if (this.session && this.session.page) return this.session;
    this.session = await TvSession.open();
    await this.session.connect();
    await this.session.openPage();
    if (!this.session.dir) await this.session.beginScenario('agente');
    return this.session;
  }

  async screen() {
    const session = await this.ensure();
    return session.page.evaluate(() => {
      const shown = (el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1
          && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
      };
      const label = (el) => String(el.innerText || el.value || el.getAttribute('aria-label') || el.querySelector('img')?.alt || '').replace(/\s+/g, ' ').trim().slice(0, 50);
      const active = document.activeElement;
      const texts = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.children.length || !shown(el)) continue;
        const text = String(el.innerText || '').replace(/\s+/g, ' ').trim();
        if (text && !texts.includes(text)) texts.push(text.slice(0, 80));
        if (texts.length >= 40) break;
      }
      const focusables = [...document.querySelectorAll('button, input, .focusable')]
        .filter(shown)
        .slice(0, 30)
        .map((el) => ({
          id: el.id || null,
          clase: String(el.className || '').trim().split(/\s+/).filter((c) => !/^(focusable|focus)$/.test(c))[0] || el.tagName.toLowerCase(),
          texto: label(el),
          foco: el === active
        }));
      return {
        ruta: location.hash,
        foco: active && active !== document.body ? { id: active.id || null, clase: String(active.className || '').trim(), texto: label(active) } : null,
        textos: texts,
        navegables: focusables
      };
    });
  }

  async call(name, args = {}) {
    switch (name) {
      case 'tv_pantalla':
        return this.screen();
      case 'tv_tecla': {
        const session = await this.ensure();
        const times = Math.min(10, Math.max(1, args.veces || 1));
        for (let i = 0; i < times; i += 1) {
          await session.pressKey(args.tecla);
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
        if (session.journal) await session.journal.flush(session);
        return this.screen();
      }
      case 'tv_paso': {
        const session = await this.ensure();
        if (!defined(args.texto)) {
          return { ok: false, error: `No existe un paso que diga "${args.texto}". Usa tv_pasos para ver las plantillas.` };
        }
        if (session.journal) session.journal.setStep(args.texto);
        const started = Date.now();
        try {
          await runStep(session, args.texto);
          if (session.journal) await session.journal.stepDone(session, { text: args.texto, keyword: 'Agente', status: 'passed', ms: Date.now() - started });
          return { ok: true, ruta: session.hash(), ms: Date.now() - started };
        } catch (error) {
          if (session.journal) await session.journal.stepDone(session, { text: args.texto, keyword: 'Agente', status: 'failed', ms: Date.now() - started, error: error.message });
          return { ok: false, error: error.message, ruta: session.hash() };
        }
      }
      case 'tv_pasos':
        return stepTemplates();
      case 'tv_captura': {
        const session = await this.ensure();
        const file = await session.namedShot(args.nombre || 'captura');
        return { archivo: `${session.dir}/${file}` };
      }
      case 'kb_buscar':
        return this.kb.search(args.consulta, { limit: args.limite || 5, tipo: args.tipo });
      default:
        throw new Error(`Herramienta desconocida: ${name}`);
    }
  }

  async close() {
    if (this.session) await this.session.disconnect();
    this.session = null;
  }
}

module.exports = {
  TvTools,
  DEFINITIONS,
  stepTemplates
};
