const fs = require('fs');
const path = require('path');
const config = require('./config');

const DIR = path.join(config.root, 'knowledge', 'journal');

function today() {
  return new Date().toISOString().slice(0, 10);
}

class Journal {
  constructor() {
    this.file = path.join(DIR, `${today()}.jsonl`);
    this.pending = null;
    this.scenario = null;
    this.step = null;
    fs.mkdirSync(DIR, { recursive: true });
  }

  write(entry) {
    fs.appendFileSync(this.file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  }

  setScenario(name) {
    this.scenario = name;
  }

  setStep(text) {
    this.step = text;
  }

  async keyBefore(session, key) {
    await this.flush(session);
    this.pending = {
      type: 'key',
      key,
      scenario: this.scenario,
      step: this.step,
      from: await snapshot(session),
      startedAt: Date.now()
    };
  }

  async flush(session) {
    if (!this.pending) return;
    const entry = this.pending;
    this.pending = null;
    entry.to = await snapshot(session);
    entry.ms = Date.now() - entry.startedAt;
    delete entry.startedAt;
    this.write(entry);
  }

  async stepDone(session, { text, keyword, status, ms, error }) {
    await this.flush(session);
    this.write({
      type: 'step',
      scenario: this.scenario,
      keyword,
      text,
      status,
      ms,
      error: error || null,
      at_screen: await snapshot(session)
    });
  }
}

async function snapshot(session) {
  if (session.screens) return session.screens.snapshot();
  if (!session.page) return null;
  try {
    return await session.page.evaluate(() => {
      const el = document.activeElement;
      const text = el && el !== document.body
        ? String(el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60)
        : '';
      return {
        hash: location.hash.split('?')[0],
        focus: el && el !== document.body
          ? `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className || '').trim().split(/\s+/).filter((c) => !/^(focusable|focus|visible|enabled)$/.test(c))[0] || ''}`
          : 'body',
        text
      };
    });
  } catch {
    return null;
  }
}

module.exports = {
  Journal,
  snapshot,
  JOURNAL_DIR: DIR
};
