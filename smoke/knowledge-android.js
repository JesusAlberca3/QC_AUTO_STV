const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const FILE = path.join(config.root, 'knowledge', 'androidtv.json');
const MAX_TEXTS = 5;

function shortId(id) {
  return String(id || '').split(':id/')[1] || '';
}

function signature(nodes, pkg) {
  const ids = [...new Set(nodes.filter((node) => !pkg || node.pkg === pkg).map((node) => shortId(node.id)).filter(Boolean))].sort();
  return { ids, hash: crypto.createHash('sha1').update(ids.join('|')).digest('hex').slice(0, 8) };
}

function screenKey(screen, nodes, pkg) {
  if (screen && !['unknown', 'loading'].includes(screen)) return screen;
  const { ids, hash } = signature(nodes, pkg);
  return ids.length ? `auto-${hash}` : 'loading';
}

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return { platform: 'androidtv', package: null, versions: [], screens: {}, updatedAt: null };
  }
}

class AndroidKnowledge {
  constructor() {
    this.data = load();
    this.dirty = false;
  }

  observe({ screen, nodes, focused }, { pkg, version, step } = {}) {
    if (!nodes?.length) return null;
    const key = screenKey(screen, nodes, pkg);
    if (key === 'loading') return key;
    const now = new Date().toISOString();
    const entry = this.data.screens[key] || (this.data.screens[key] = {
      nombre: key.startsWith('auto-') ? null : key,
      conocida: !key.startsWith('auto-'),
      visitas: 0,
      primeraVez: now,
      ids: {},
      focos: {},
      pasos: []
    });
    if (key !== this.lastKey) entry.visitas += 1;
    this.lastKey = key;
    entry.ultimaVez = now;
    if (version && !this.data.versions.includes(version)) this.data.versions.push(version);
    if (pkg) this.data.package = pkg;
    for (const node of nodes) {
      if (pkg && node.pkg !== pkg) continue;
      const id = shortId(node.id);
      if (!id) continue;
      const slot = entry.ids[id] || (entry.ids[id] = { clase: node.cls.split('.').pop(), textos: [], enfocable: false, vecesVisto: 0 });
      slot.vecesVisto += 1;
      slot.enfocable = slot.enfocable || node.focusable;
      const label = (node.text || node.desc || '').trim();
      if (label && !label.startsWith('•') && !slot.textos.includes(label) && slot.textos.length < MAX_TEXTS) slot.textos.push(label.slice(0, 80));
    }
    const focus = focused ? shortId(focused.id) || focused.cls.split('.').pop() : null;
    if (focus) entry.focos[focus] = (entry.focos[focus] || 0) + 1;
    if (step && !entry.pasos.includes(step) && entry.pasos.length < 20) entry.pasos.push(step);
    this.data.updatedAt = now;
    this.dirty = true;
    return key;
  }

  save() {
    if (!this.dirty) return;
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, `${JSON.stringify(this.data, null, 2)}\n`);
    this.dirty = false;
  }
}

module.exports = { AndroidKnowledge, screenKey, signature, shortId, ANDROID_KB_FILE: FILE };
