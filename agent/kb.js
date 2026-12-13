const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'knowledge', 'kb.jsonl');

function tokens(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9#/]+/)
    .filter((word) => word.length > 1);
}

class KnowledgeBase {
  constructor(file = FILE) {
    this.file = file;
    this.docs = [];
    this.df = new Map();
    this.load();
  }

  load() {
    if (!fs.existsSync(this.file)) return;
    this.docs = fs.readFileSync(this.file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .map((doc) => ({ ...doc, words: tokens(`${doc.titulo} ${doc.texto}`) }));
    for (const doc of this.docs) {
      for (const word of new Set(doc.words)) this.df.set(word, (this.df.get(word) || 0) + 1);
    }
  }

  search(query, { limit = 5, tipo } = {}) {
    const wanted = tokens(query);
    if (!wanted.length) return [];
    const total = this.docs.length || 1;
    const scored = [];
    for (const doc of this.docs) {
      if (tipo && doc.tipo !== tipo) continue;
      const counts = new Map();
      for (const word of doc.words) counts.set(word, (counts.get(word) || 0) + 1);
      let score = 0;
      for (const word of wanted) {
        const tf = counts.get(word);
        if (!tf) continue;
        const idf = Math.log(1 + total / (this.df.get(word) || 1));
        score += (tf / (tf + 1.2)) * idf;
      }
      if (score > 0) scored.push({ doc, score });
    }
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ doc, score }) => ({ id: doc.id, tipo: doc.tipo, titulo: doc.titulo, texto: doc.texto, score: Number(score.toFixed(2)) }));
  }
}

module.exports = {
  KnowledgeBase,
  tokens
};
