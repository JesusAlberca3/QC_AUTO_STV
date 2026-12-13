const fs = require('fs/promises');
const path = require('path');
const config = require('./config');

const LIMITS = {
  ficha: Number(process.env.REPEAT_FICHA || 3),
  stuckKey: Number(process.env.REPEAT_KEY || 4),
  screen: Number(process.env.REPEAT_SCREEN || 8)
};

function slug(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
}

function stateKey(state) {
  return state ? `${state.hash} | ${state.focus} | ${state.text}` : 'sin pantalla';
}

class RepeatWatch {
  constructor() {
    this.dir = path.join(config.artifactsDir, 'repeticiones');
    this.fichas = new Map();
    this.screens = new Map();
    this.stuck = { key: null, state: null, count: 0 };
    this.findings = [];
    this.flagged = new Set();
  }

  beginScenario(name) {
    this.scenario = name;
    this.screens.clear();
    this.stuck = { key: null, state: null, count: 0 };
  }

  async keyResult(session, key, from, to) {
    const same = stateKey(from) === stateKey(to);
    if (same && this.stuck.key === key && this.stuck.state === stateKey(to)) {
      this.stuck.count += 1;
    } else {
      this.stuck = { key, state: stateKey(to), count: same ? 1 : 0 };
    }
    if (this.stuck.count >= LIMITS.stuckKey) {
      await this.flag(session, 'tecla-sin-efecto', `${key} ${stateKey(to)}`,
        `La tecla ${key} se pulsó ${this.stuck.count} veces seguidas sin cambiar la pantalla ni el foco (${stateKey(to)})`);
    }
    if (!same && to) {
      const visits = (this.screens.get(stateKey(to)) || 0) + 1;
      this.screens.set(stateKey(to), visits);
      if (visits >= LIMITS.screen) {
        await this.flag(session, 'pantalla-repetida', stateKey(to),
          `Se volvió ${visits} veces al mismo punto (${stateKey(to)}) en el escenario`);
      }
    }
  }

  async fichaOpened(session, title) {
    if (!title) return;
    const seen = this.fichas.get(title) || [];
    seen.push(this.scenario);
    this.fichas.set(title, seen);
    if (seen.length >= LIMITS.ficha) {
      await this.flag(session, 'ficha-repetida', title,
        `La ficha "${title}" se abrió ${seen.length} veces en esta corrida (${[...new Set(seen)].join('; ')})`);
    }
  }

  async flag(session, kind, id, message) {
    const marker = `${kind}:${id}`;
    if (this.flagged.has(marker)) return;
    this.flagged.add(marker);
    let screenshot = null;
    try {
      await fs.mkdir(this.dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const shot = await session.driver.screenshot({ format: 'jpeg', quality: 70 });
      const file = path.join(this.dir, `${stamp}-${kind}-${slug(id)}.${shot.ext}`);
      await fs.writeFile(file, shot.data);
      screenshot = path.relative(config.root, file);
    } catch {}
    const finding = {
      at: new Date().toISOString(),
      kind,
      scenario: this.scenario,
      step: session.journal?.step || null,
      message,
      hash: session.screens ? session.screens.snapshot()?.hash || null : (session.page ? session.hash() : null),
      screenshot
    };
    this.findings.push(finding);
    if (session.journal) session.journal.write({ type: 'repeat', ...finding });
    console.log(`      ⚠ repetición: ${message}${screenshot ? ` · ${screenshot}` : ''}`);
  }

  async writeReport(stamp) {
    if (!this.findings.length) return null;
    const file = path.join(config.artifactsDir, `repeticiones-${stamp}.md`);
    const lines = [`Repeticiones detectadas: ${this.findings.length}`, ''];
    for (const item of this.findings) {
      lines.push(`${item.kind} · ${item.scenario || ''}`);
      if (item.step) lines.push(`Paso: ${item.step}`);
      lines.push(item.message);
      if (item.screenshot) lines.push(`Captura: ${item.screenshot}`);
      lines.push('');
    }
    const counts = [...this.fichas.entries()].filter(([, seen]) => seen.length > 1);
    if (counts.length) {
      lines.push('Fichas abiertas más de una vez:');
      for (const [title, seen] of counts) lines.push(`- ${title}: ${seen.length} veces`);
    }
    await fs.writeFile(file, `${lines.join('\n')}\n`);
    return file;
  }
}

module.exports = { RepeatWatch, LIMITS };
