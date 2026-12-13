const fs = require('fs/promises');
const path = require('path');
const config = require('./config');
const { TvSession } = require('./session');
const content = require('./content');
const { norm } = require('./knowledge');

const NODES = (process.env.NODOS || 'Inicio,Películas,Series,Kids').split(',').map((item) => item.trim()).filter(Boolean);
const MAX_ADDONS = Number(process.env.MAX_ADDONS || 12);
const EVIDENCE_ALL = process.env.EVIDENCE === 'todo';
const PROBADOS = path.join(config.root, 'knowledge', 'probados.json');
const CARRUSELES = path.join(config.root, 'knowledge', 'carruseles.json');
const NEVER_PRESS = /cerrar sesi[oó]n|logout/i;
const CRASH = /target crashed|target closed|has been closed|browser has been closed|websocket.*closed/i;
const ONLY = process.env.PRUEBAS ? new RegExp(process.env.PRUEBAS, 'i') : null;
const LIVE_CHANNEL = process.env.CANAL || '105';
const MODE = process.env.MODO === 'regresion' ? 'regresion' : 'exploracion';
const { load: loadRegression, FILE: REGRESSION_FILE } = require('./regresion');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function collectRails() {
  const text = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const rails = {};
  for (const el of document.querySelectorAll('button.focusable[id]')) {
    const match = el.id.match(/^(index\d+|carousel_id)-(\d+)$/);
    if (!match) continue;
    const railId = match[1];
    if (!rails[railId]) {
      let title = '';
      let box = el.parentElement;
      for (let i = 0; i < 7 && box && !title; i += 1, box = box.parentElement) {
        const head = box.querySelector('.railTitle, .vertrailTitle, .railTitleTop, .premium-carousel-Title, [class*="rail-title"], [class*="railTitle"]');
        if (head && !head.querySelector('button')) title = text(head.textContent);
      }
      rails[railId] = { id: railId, title, kind: String(el.className).split(' ')[0], cards: [] };
    }
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.rental-badges, .rental-badge-text').forEach((badge) => badge.remove());
    const icon = el.querySelector('img.premium-icon, img.paramount-image, .provider-icon img');
    const provider = icon ? (icon.getAttribute('src') || '').split('/').pop().split('?')[0].replace(/(_icon)?(_mx)?\.(png|svg|jpg)$/i, '') : '';
    rails[railId].cards.push({
      id: el.id,
      title: text(clone.textContent).replace(/\.\.\.$/, ''),
      provider,
      rental: Boolean(el.querySelector('.rental-badge-text, .rental-badge-image'))
    });
  }
  return Object.values(rails);
}

async function loadProbados() {
  try {
    return JSON.parse(await fs.readFile(PROBADOS, 'utf8'));
  } catch {
    return { titles: {} };
  }
}

async function saveProbados(store) {
  store.updatedAt = new Date().toISOString();
  await fs.writeFile(`${PROBADOS}.tmp`, `${JSON.stringify(store, null, 2)}\n`);
  await fs.rename(`${PROBADOS}.tmp`, PROBADOS);
}

class Explorer {
  constructor(session) {
    this.session = session;
    this.stamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.results = [];
    this.nodes = [];
    this.aborted = null;
  }

  get page() {
    return this.session.page;
  }

  async appAlive() {
    try {
      const response = await fetch(`${config.resolveCdp()}/json/list`, { signal: AbortSignal.timeout(5000) });
      const targets = await response.json();
      return targets.some((target) => target.type === 'page' && /clarovideo/i.test(target.url));
    } catch {
      return false;
    }
  }

  async ensureApp() {
    const s = this.session;
    if (!(await this.appAlive())) {
      throw Object.assign(new Error('La app de Claro Video se cerró en la TV (DevTools ya no muestra su página)'), { crash: true });
    }
    let healthy = false;
    if (s.page && !s.page.isClosed()) {
      healthy = await Promise.race([
        s.page.evaluate(() => true).catch(() => false),
        sleep(8000).then(() => false)
      ]);
    }
    if (healthy) return;
    console.log('      la página de Claro Video no responde; intento reconectar');
    await s.disconnect().catch(() => {});
    s.page = null;
    s.cdp = null;
    s.har = null;
    s.trace = null;
    await sleep(5000);
    await s.connect();
    await s.openPage();
  }

  async recover() {
    const s = this.session;
    try {
      await this.ensureApp();
      for (let round = 0; round < 2 && !s.hash().startsWith('#/home'); round += 1) {
        await s.goHome().catch(() => {});
      }
    } catch (error) {
      this.aborted = `La app no respondió al recuperarme: ${error.message}`;
    }
  }

  async check(group, name, fn, { video = false } = {}) {
    if (this.aborted) return null;
    const s = this.session;
    const label = `${group} · ${name}`;
    if (ONLY && !ONLY.test(label)) return null;
    console.log(`\n  ${label}`);
    const started = Date.now();
    const item = { group, name, status: 'ok', details: null, error: null, evidence: null, ms: 0 };
    try {
      await this.ensureApp();
      await s.beginScenario(label);
      if (s.journal) s.journal.setScenario(`exploración / ${label}`);
      await s.startTrace();
      if (video) await s.startRecording().catch(() => {});
      item.details = await fn(item);
      if (item.status === 'ok') console.log(`    ✓ ${item.summary || 'correcto'}`);
      else console.log(`    ${item.status === 'fallo' ? '✗' : '○'} ${item.summary || item.error || ''}`);
    } catch (error) {
      item.status = 'fallo';
      item.error = error.message;
      console.log(`    ✗ ${error.message}`);
      if (error.noData) {
        item.status = 'sin datos';
        item.summary = error.message;
      } else if (error.crash || CRASH.test(error.message) || !(await this.appAlive())) {
        item.status = 'fallo';
        item.error = `La app se cerró o su página se cayó durante esta prueba: ${error.message}`;
        item.crash = true;
        this.aborted = `La app se cerró durante "${label}". Últimas teclas en knowledge/journal; reabre la app y repite con PRUEBAS=...`;
      } else if (s.cdp) {
        await s.stepShot(1, `fallo-${name}`).catch(() => {});
      }
    }
    const finished = await Promise.race([
      s.finishScenario({ status: item.status === 'fallo' ? 'failed' : 'passed', error: item.error ? new Error(item.error) : null, steps: [] }),
      sleep(45000).then(() => ({ dir: s.dir, error: new Error('cerrar la evidencia tardó más de 45 s') }))
    ]).catch((error) => ({ dir: s.dir, error }));
    item.ms = Date.now() - started;
    if (item.status === 'fallo' || EVIDENCE_ALL) {
      item.evidence = finished.dir ? path.relative(config.root, finished.dir) : null;
      if (finished.dir && item.details) {
        await fs.writeFile(path.join(finished.dir, 'detalle.json'), `${JSON.stringify(item, null, 2)}\n`).catch(() => {});
      }
      if (item.evidence) console.log(`      evidencia ${item.evidence}`);
    } else if (finished.dir) {
      await fs.rm(finished.dir, { recursive: true, force: true });
    }
    this.results.push(item);
    await this.writeReport().catch(() => {});
    if (!this.aborted) await this.recover();
    return item;
  }

  fail(item, summary) {
    item.status = 'fallo';
    item.error = summary;
    item.summary = summary;
  }

  observe(item, summary) {
    if (item.status === 'ok') item.status = 'observación';
    item.summary = summary;
  }

  async focusId(id, waitMs = 0) {
    const attempt = () => this.page.evaluate((target) => {
      const el = document.getElementById(target);
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.focus();
      return document.activeElement === el;
    }, id);
    if (!waitMs) return attempt();
    return this.session.waitFor(attempt, waitMs, `el elemento ${id}`).then(() => true, () => false);
  }

  async focusSearchResult(position) {
    const s = this.session;
    const where = () => this.page.evaluate(() => {
      const items = [...document.querySelectorAll('.result-container')].filter((el) => el.getBoundingClientRect().width > 1);
      return items.findIndex((item) => item.contains(document.activeElement));
    });
    let index = await where();
    for (let i = 0; i < 16 && index < 0; i += 1) {
      await s.pressKey('ArrowRight');
      await sleep(700);
      index = await where();
    }
    for (let i = 0; i < position + 4 && index >= 0 && index !== position; i += 1) {
      await s.pressKey(index < position ? 'ArrowDown' : 'ArrowUp');
      await sleep(700);
      index = await where();
    }
    if (index !== position) return false;
    const onMoreInfo = () => this.page.evaluate(() => /moreinfo/i.test(document.activeElement?.className || ''));
    for (let i = 0; i < 2 && !(await onMoreInfo()); i += 1) {
      await s.pressKey('ArrowRight');
      await sleep(700);
    }
    return (await where()) === position;
  }

  async activeId() {
    return this.page.evaluate(() => `${location.hash}|${document.activeElement?.id || document.activeElement?.className || ''}`);
  }

  async menu(item) {
    const s = this.session;
    const nav = await this.page.evaluate(() => ({
      nodes: [...document.querySelectorAll('button.navfocus')].map((el) => String(el.innerText || '').trim() || el.querySelector('img')?.alt || ''),
      search: Boolean(document.querySelector('button.search-Icon')),
      profile: Boolean(document.querySelector('button.profile-item'))
    }));
    const expected = ['Inicio', 'Claro TV', 'Películas', 'Series', 'Kids'];
    const missing = expected.filter((label) => !nav.nodes.some((node) => norm(node) === norm(label)));
    if (!nav.search) missing.push('Buscador');
    if (!nav.profile) missing.push('Perfil');
    item.summary = `Nodos: ${nav.nodes.join(', ')}${nav.search ? ', Buscador' : ''}${nav.profile ? ', Perfil' : ''}`;
    if (missing.length) this.fail(item, `Faltan nodos: ${missing.join(', ')}. ${item.summary}`);
    if (!nav.nodes.some((node) => /mis contenidos/i.test(node))) {
      item.notes = ['No aparece el nodo "Mis contenidos" (defecto ya reportado)'];
    }
    await s.namedShot('menu');
    return nav;
  }

  async walkNode(item, node) {
    const s = this.session;
    await s.goToMenu(node);
    await sleep(3000);
    const rails = new Map();
    const merge = (list) => {
      for (const rail of list) {
        const known = rails.get(rail.id);
        if (!known || rail.cards.length > known.cards.length) rails.set(rail.id, { ...rail, focused: known?.focused || false });
      }
    };
    const startHash = s.hash();
    merge(await this.page.evaluate(collectRails));
    let stuck = 0;
    let moves = 0;
    let leftNode = null;
    const focusedRails = [];
    while (moves < 70 && stuck < 3) {
      const before = await this.activeId();
      await s.pressKey('ArrowDown');
      await sleep(1100);
      moves += 1;
      if (s.hash() !== startHash) {
        leftNode = s.hash();
        break;
      }
      const after = await this.activeId();
      stuck = before === after ? stuck + 1 : 0;
      merge(await this.page.evaluate(collectRails));
      const railId = (after.split('|')[1] || '').replace(/-\d+$/, '');
      if (rails.has(railId)) {
        rails.get(railId).focused = true;
        if (focusedRails[focusedRails.length - 1] !== railId) focusedRails.push(railId);
      }
    }
    const bottomShot = await s.namedShot(`${node}-fondo`);

    let horizontal = null;
    const lastRail = focusedRails[focusedRails.length - 1];
    if (lastRail && !leftNode) {
      let rightStuck = 0;
      let rights = 0;
      while (rights < 45 && rightStuck < 2) {
        const before = await this.activeId();
        await s.pressKey('ArrowRight');
        await sleep(700);
        rights += 1;
        rightStuck = before === await this.activeId() ? rightStuck + 1 : 0;
      }
      await sleep(1500);
      const images = await this.page.evaluate(content.readImages);
      horizontal = { rail: lastRail, rights, reachedEnd: rightStuck >= 2, emptyCards: images.emptyCards.length, broken: images.broken.length };
      await s.namedShot(`${node}-fin-carrusel`);
    }

    const texts = await this.page.evaluate(content.readTexts);
    const broken = texts.map((t) => ({ ...t, reasons: content.brokenReasons(t.text) })).filter((t) => t.reasons.length);
    const list = [...rails.values()];
    const summary = {
      node,
      hash: startHash,
      rails: list.map((rail) => ({
        id: rail.id,
        title: rail.title,
        kind: rail.kind,
        cards: rail.cards.length,
        focused: rail.focused,
        rentals: rail.cards.filter((card) => card.rental).length,
        providers: [...new Set(rail.cards.map((card) => card.provider).filter(Boolean))]
      })),
      cards: list.flatMap((rail) => rail.cards.map((card) => ({ ...card, rail: rail.id, railTitle: rail.title, kind: rail.kind, node }))),
      moves,
      bottomReached: stuck >= 3,
      leftNode,
      horizontal,
      brokenTexts: broken.slice(0, 10),
      bottomShot
    };
    this.nodes.push(summary);
    const providers = [...new Set(summary.cards.map((card) => card.provider || 'claro video'))];
    item.summary = `${list.length} carruseles, ${summary.cards.length} tarjetas, addons: ${providers.join(', ')}; bajé ${moves} veces${summary.bottomReached ? ' hasta el fondo' : ''}`;
    const problems = [];
    if (leftNode) problems.push(`al bajar la app salió del nodo a ${leftNode}`);
    if (!list.length) problems.push('no hay carruseles');
    const empty = list.filter((rail) => !rail.cards.length);
    if (empty.length) problems.push(`carruseles vacíos: ${empty.map((rail) => rail.title || rail.id).join(', ')}`);
    if (broken.length) problems.push(`${broken.length} textos rotos (${broken.slice(0, 3).map((t) => `"${t.text.slice(0, 40)}"`).join(', ')})`);
    if (horizontal && horizontal.emptyCards) problems.push(`${horizontal.emptyCards} tarjetas sin imagen al final del carrusel ${horizontal.rail}`);
    if (horizontal && horizontal.broken) problems.push(`${horizontal.broken} imágenes rotas al final del carrusel ${horizontal.rail}`);
    const unreached = list.filter((rail) => !rail.focused && rail.cards.length && !/carousel_id|index[0-2]$/.test(rail.id));
    if (unreached.length && summary.bottomReached) {
      item.notes = [`Carruseles que el foco no visitó al bajar: ${unreached.map((rail) => rail.title || rail.id).join(', ')}`];
    }
    const PROVIDERS = /crunchyroll|universal|atresplayer|edye|mgm|picardia|stingray|rtve|paramount|hbo|max|star|disney|qello/i;
    const unbadged = list.filter((rail) => {
      const named = (rail.title || '').match(PROVIDERS);
      if (!named || !rail.cards.length) return false;
      const withIcon = rail.cards.filter((card) => card.provider && card.provider.toLowerCase().includes(named[0].toLowerCase())).length;
      return withIcon < rail.cards.length / 2;
    });
    if (unbadged.length) {
      problems.push(`carruseles de un addon cuyas tarjetas no tienen su chapita: ${unbadged.map((rail) => `"${rail.title}" (${rail.cards.filter((c) => c.provider).length} de ${rail.cards.length} con ícono)`).join(', ')}`);
    }
    const foreign = [...new Set(summary.cards.map((card) => card.provider).filter((p) => /peru|_pe$|_co$|_cl$|_gt$|_hn$/i.test(p)))];
    if (foreign.length) {
      item.notes = [...(item.notes || []), `Íconos de otro país en este ambiente: ${foreign.join(', ')} (${summary.cards.filter((c) => foreign.includes(c.provider)).map((c) => c.railTitle || c.rail).filter((v, i, a) => a.indexOf(v) === i).join(', ')})`];
    }
    if (problems.length) this.fail(item, `${problems.join('; ')}. ${item.summary}`);
    return summary;
  }

  pickAddonSamples(probados) {
    const byProvider = new Map();
    for (const node of this.nodes) {
      for (const card of node.cards) {
        if (card.rental || !/rail_block|vertical_block|series_block/.test(card.kind || '')) continue;
        const provider = card.provider || 'claro video';
        if (!byProvider.has(provider)) byProvider.set(provider, []);
        byProvider.get(provider).push(card);
      }
    }
    const samples = [];
    for (const [provider, cards] of byProvider) {
      const fresh = cards.filter((card) => !card.title || !probados.titles[norm(card.title)]);
      const ordered = [...fresh, ...cards.filter((card) => !fresh.includes(card))];
      const seen = new Set();
      const unique = ordered.filter((card) => {
        const key = card.title ? norm(card.title) : card.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      samples.push({ provider, candidates: unique.slice(0, 3), total: cards.length });
    }
    return samples.slice(0, MAX_ADDONS);
  }

  async openBySearch(title, year = '') {
    const s = this.session;
    const query = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 4).join(' ');
    const state = await s.search(query);
    const wanted = norm(title);
    const ranked = state.results.map((result, index) => {
      const shown = norm(result.title);
      const cut = shown.replace(/\.\.\.$/, '').trim();
      let score = 0;
      if (shown === wanted) score = 1000;
      else if (shown.endsWith('...') && wanted.startsWith(cut)) score = 100 + cut.length;
      else if (shown.includes(wanted)) score = 10;
      if (score && year && result.year) score += result.year === year ? 50 : -500;
      return { index, title: result.title, score };
    }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
    if (!ranked.length) {
      throw Object.assign(new Error(`La búsqueda "${query}" no trae "${title}". Trae: ${state.results.map((r) => r.title).slice(0, 6).join(', ') || 'nada'}`), { noData: true });
    }
    const opened = [];
    for (const candidate of ranked.slice(0, 3)) {
      if (!(await this.focusSearchResult(candidate.index))) throw new Error(`No pude llevar el foco al resultado "${candidate.title}" con las flechas`);
      await s.openFocusedTitle();
      await s.waitFor(async () => (await this.page.evaluate(content.readFicha)).buttons.length > 0, 8000, 'los botones de la ficha').catch(() => {});
      const ficha = await s.readFicha();
      if (norm(ficha.title) === wanted && (!year || !ficha.year || ficha.year === year)) return ficha;
      opened.push(`${ficha.title} ${ficha.year}`.trim());
      const back = s.hash();
      await s.pressKey('Back');
      await s.waitFor(() => s.hash() !== back, 8000, 'volver al buscador').catch(() => {});
      await sleep(1500);
    }
    throw Object.assign(new Error(`La búsqueda "${query}" no lleva a "${title}": abrí ${opened.join(', ')}`), { noData: true });
  }

  async openCard(card) {
    const s = this.session;
    if (card.search) return this.openBySearch(card.title, card.year);
    if (card.node && card.node !== 'busqueda') await s.goToMenu(card.node);
    await sleep(2000);
    let moves = 0;
    while (!(await this.page.evaluate((id) => Boolean(document.getElementById(id)), card.id)) && moves < 40) {
      await s.pressKey('ArrowDown');
      await sleep(900);
      moves += 1;
    }
    if (!(await this.focusId(card.id))) throw new Error(`No pude enfocar la tarjeta ${card.id} (${card.title || 'sin título'}) en ${card.node}`);
    await sleep(500);
    try {
      await s.openFocusedTitle();
    } catch (error) {
      if (s.hash().startsWith('#/livePlayer')) return { live: true, title: card.railTitle || card.title || card.id, buttons: [], prices: [] };
      throw error;
    }
    await s.waitFor(async () => (await this.page.evaluate(content.readFicha)).buttons.length > 0, 8000, 'los botones de la ficha').catch(() => {});
    return s.readFicha();
  }

  async leavePlayer() {
    const s = this.session;
    for (let i = 0; i < 3 && /^#\/(vodPlayer|livePlayer)/.test(s.hash()); i += 1) {
      await s.pressKey('Back');
      await sleep(2000);
    }
  }

  async addon(item, sample, probados) {
    const s = this.session;
    let ficha = null;
    let card = null;
    const attempts = [];
    for (const candidate of sample.candidates) {
      if (s.wasTested(candidate.title, 'addon')) continue;
      try {
        ficha = await this.openCard(candidate);
        card = candidate;
        break;
      } catch (error) {
        attempts.push(`${candidate.title || candidate.id}: ${error.message}`);
        await this.recover();
      }
    }
    if (!ficha) throw new Error(`No pude abrir ningún título de ${sample.provider}. ${attempts.join(' | ')}`);
    if (ficha.live) {
      await sleep(4000);
      const report = await s.checkPlayback(8);
      const errors = (report.network?.playerErrors || []).map((e) => `${e.errorCode || ''} ${e.msg || ''}`.trim()).filter(Boolean);
      item.summary = `La tarjeta "${ficha.title}" (${card.node}) abre un canal en vivo: ${report.verdict}${errors.length ? ` · ${[...new Set(errors)].join(', ')}` : ''}`;
      if (report.verdict !== 'reproduce') this.fail(item, `${item.summary}: ${report.reasons.slice(0, 2).join('; ')}`);
      await this.leavePlayer();
      return { provider: sample.provider, live: true, verdict: report.verdict, errors };
    }
    s.markTested(ficha.title, 'addon');
    const problems = s.fichaProblems(ficha);
    const result = { provider: sample.provider, node: card.node, rail: card.railTitle || card.rail, cardId: card.id, title: ficha.title, buttons: ficha.buttons, prices: ficha.prices, fichaProblems: problems };
    await s.namedShot(`ficha-${sample.provider}`);
    const playButton = ficha.buttons.find((label) => /reproducir|continuar|ver ahora|ver gratis/i.test(label));
    if (playButton) {
      await s.play();
      await sleep(5000);
      const report = await s.checkPlayback(8);
      result.playback = report.verdict;
      result.playbackReasons = report.reasons;
      result.playerErrors = (report.network?.playerErrors || []).filter((error) => error.errorCode || error.msg).map((error) => `${error.errorCode || ''} ${error.msg || ''}`.trim());
      await this.leavePlayer();
    } else {
      result.playback = 'sin acceso';
      result.access = ficha.buttons.join(', ');
    }
    if (this.mode !== 'regresion') {
      probados.titles[norm(ficha.title)] = { title: ficha.title, year: ficha.year, provider: sample.provider, node: card.node, playback: result.playback, at: new Date().toISOString() };
      await saveProbados(probados);
    }

    item.summary = `"${ficha.title}" (${card.node} / ${card.railTitle || card.rail}): ${result.playback}${result.playerErrors?.length ? ` · ${[...new Set(result.playerErrors)].join(', ')}` : ''}`;
    const issues = [];
    if (problems.length) issues.push(`ficha incompleta: ${problems.join(', ')}`);
    if (playButton && result.playback !== 'reproduce') issues.push(`no reproduce (${result.playback}): ${(result.playbackReasons || []).slice(0, 2).join('; ')}`);
    if (issues.length) this.fail(item, `"${ficha.title}" de ${sample.provider}: ${issues.join(' | ')}`);
    else if (!playButton) this.observe(item, `"${ficha.title}" de ${sample.provider} no se puede reproducir con esta cuenta (${result.access || 'sin botones'})`);
    return result;
  }

  async myList(item, fixed) {
    const s = this.session;
    const candidates = this.nodes.flatMap((node) => node.cards).filter((card) => !card.rental && card.title && !s.wasTested(card.title, 'milista'));
    const card = fixed
      ? { search: true, title: fixed.titulo, node: 'busqueda' }
      : candidates.find((c) => c.node === 'Películas') || candidates[0];
    if (!card) throw new Error('No hay títulos para probar Mi lista');
    const ficha = await this.openCard(card);
    s.markTested(ficha.title, 'milista');
    const label = ficha.buttons.find((b) => /mi lista/i.test(b));
    if (!label) throw new Error(`La ficha de "${ficha.title}" no tiene botón de Mi lista. Botones: ${ficha.buttons.join(', ')}`);
    const adding = /agregar/i.test(label);
    await s.clickButtonText(adding ? /agregar a mi lista/i : /quitar de mi lista/i);
    const toggled = await s.waitFor(async () => {
      const now = await this.page.evaluate(content.readFicha);
      return now.buttons.find((b) => (adding ? /quitar de mi lista/i : /agregar a mi lista/i).test(b));
    }, 10000, 'que cambie el botón de Mi lista').catch(() => null);
    await s.namedShot('mi-lista-cambio');
    let restored = null;
    if (toggled) {
      await s.clickButtonText(adding ? /quitar de mi lista/i : /agregar a mi lista/i);
      restored = await s.waitFor(async () => {
        const now = await this.page.evaluate(content.readFicha);
        return now.buttons.find((b) => (adding ? /agregar a mi lista/i : /quitar de mi lista/i).test(b));
      }, 10000, 'que vuelva el botón de Mi lista').catch(() => null);
    }
    item.summary = `"${ficha.title}": "${label}" → "${toggled || 'sin cambio'}" → "${restored || 'sin cambio'}"`;
    if (!toggled) this.fail(item, `Al pulsar "${label}" en "${ficha.title}" el botón no cambió en 10 s`);
    else if (!restored) this.fail(item, `"${ficha.title}" quedó en "${toggled}": al pulsarlo otra vez no volvió a "${label}"`);
    return { title: ficha.title, from: label, toggled, restored };
  }

  async search(item, query, expectation) {
    const s = this.session;
    const state = await s.search(query);
    const titles = state.results.map((r) => r.title);
    item.summary = `"${query}": ${titles.length} resultados${titles.length ? ` (${titles.slice(0, 4).join(', ')})` : ''}`;
    if (expectation === 'vacio' && titles.length) this.fail(item, `"${query}" debía venir vacía y trajo ${titles.length} resultados`);
    if (expectation === 'resultados' && !titles.length) this.fail(item, `"${query}" no trajo resultados`);
    if (typeof expectation === 'string' && !['vacio', 'resultados'].includes(expectation)
      && !titles.some((t) => norm(t).includes(norm(expectation)))) {
      this.fail(item, `"${query}" no trae "${expectation}". Trae: ${titles.slice(0, 6).join(', ') || 'nada'}`);
    }
    if (expectation === 'vacio' && state.noMatches) item.summary += '; la app muestra "No encontramos coincidencias" y búsquedas populares';
    if (titles.length && expectation !== 'vacio') {
      const exact = titles.findIndex((t) => norm(t) === norm(expectation));
      const target = Math.max(0, exact >= 0 ? exact : titles.findIndex((t) => norm(t).includes(norm(expectation))));
      const opened = await this.focusSearchResult(target);
      if (!opened) this.fail(item, `${item.summary}; no pude llevar el foco a los resultados con las flechas`);
      if (opened) {
        const resultTitle = titles[target];
        await s.pressKey('Enter');
        const landed = await s.waitFor(async () => {
          const read = await this.page.evaluate(content.readFicha);
          if (read.title) return { ficha: read };
          if (!s.hash().startsWith('#/search')) return { hash: s.hash() };
          return null;
        }, 12000, `que "${resultTitle}" abra algo`).catch(() => null);
        if (!landed) {
          this.fail(item, `${item.summary}; el resultado "${resultTitle}" no abrió nada en 12 s`);
        } else if (landed.ficha) {
          item.summary += `; "${resultTitle}" abre su ficha`;
        } else {
          await sleep(2000);
          const info = await this.screenInfo();
          await s.namedShot(`resultado-${resultTitle}`);
          item.summary += `; "${resultTitle}" abre ${landed.hash}: ${info.texts.slice(0, 2).join(' / ')}`;
          const broken = await this.brokenOnScreen();
          if (broken.length) {
            this.fail(item, `${item.summary}. Textos rotos en esa pantalla: ${broken.slice(0, 3).map((t) => `"${t.text.slice(0, 50)}" (${t.reasons.join(', ')})`).join('; ')}`);
          }
        }
      }
    }
    return { query, titles };
  }

  async liveTv(item) {
    const s = this.session;
    await s.goToMenu('Claro TV');
    await s.waitFor(() => s.hash().startsWith('#/livePlayer'), 15000, 'el reproductor en vivo');
    await sleep(4000);
    const first = await s.checkPlayback(8);
    const channelText = await this.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 200));
    const result = { verdict: first.verdict, reasons: first.reasons, errors: (first.network?.playerErrors || []).map((e) => `${e.errorCode || ''} ${e.msg || ''}`.trim()).filter(Boolean), channelText };
    item.summary = `Canal inicial: ${first.verdict}`;
    if (first.verdict !== 'reproduce') this.fail(item, `Claro TV no reproduce (${first.verdict}): ${first.reasons.slice(0, 2).join('; ')}`);
    return result;
  }

  async liveZapping(item) {
    const s = this.session;
    await s.goToMenu('Claro TV');
    await s.waitFor(() => s.hash().startsWith('#/livePlayer'), 15000, 'el reproductor en vivo');
    await sleep(3000);
    const screen = () => this.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 300));
    const before = await screen();
    await s.pressKey('Enter');
    await sleep(2500);
    const overlay = await screen();
    await s.namedShot('claro-tv-ok');
    await s.pressKey('ArrowDown');
    await sleep(2500);
    const afterDown = await screen();
    await s.namedShot('claro-tv-abajo');
    const channel = this.channel || LIVE_CHANNEL;
    let tuned = null;
    try {
      await s.tuneChannel(channel);
      tuned = channel;
    } catch (error) {
      tuned = `falló: ${error.message}`;
    }
    await sleep(3000);
    const after = await screen();
    await s.namedShot(`claro-tv-canal-${channel}`);
    item.summary = `OK muestra ${overlay !== before ? 'información/guía' : 'nada nuevo'}; abajo ${afterDown !== overlay ? 'abre la información del programa' : 'sin cambio'}; sintonizar ${channel}: ${tuned}`;
    if (/falló/.test(tuned)) this.fail(item, `No pude sintonizar el canal ${channel}: ${tuned}`);
    return { before, overlay, afterDown, after, tuned };
  }

  async openSettings() {
    const s = this.session;
    await this.page.evaluate(() => {
      const el = document.querySelector('button.profile-item');
      el.scrollIntoView({ block: 'center' });
      el.focus();
    });
    await s.pressKey('Enter');
    await s.waitFor(() => s.hash().startsWith('#/settings'), 10000, 'la pantalla de perfil');
    await sleep(1500);
  }

  async screenInfo() {
    return this.page.evaluate(() => {
      const t = (v) => String(v || '').replace(/\s+/g, ' ').trim();
      const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.top < innerHeight && r.bottom > 0; };
      return {
        hash: location.hash,
        focused: t(document.activeElement?.innerText).slice(0, 60),
        buttons: [...document.querySelectorAll('button.focusable, .focusable')].filter(shown).map((el) => t(el.innerText).slice(0, 50)).filter(Boolean).slice(0, 30),
        texts: [...document.querySelectorAll('body *')].filter((el) => !el.children.length && shown(el) && t(el.textContent)).map((el) => t(el.textContent).slice(0, 80)).slice(0, 40)
      };
    });
  }

  async brokenOnScreen() {
    const texts = await this.page.evaluate(content.readTexts);
    return texts.map((t) => ({ ...t, reasons: content.brokenReasons(t.text) })).filter((t) => t.reasons.length);
  }

  async settingsMenu(item) {
    await this.openSettings();
    const info = await this.screenInfo();
    await this.session.namedShot('perfil');
    const expected = ['Administrar perfiles', 'Ajustes de perfil', 'Mis dispositivos', 'Cerrar sesión'];
    const missing = expected.filter((label) => !info.buttons.some((b) => norm(b) === norm(label)));
    const profiles = await this.page.evaluate(() => [...document.querySelectorAll('button.img-button')].map((el) => el.innerText.trim()));
    item.summary = `Opciones: ${info.buttons.filter((b) => expected.some((e) => norm(e) === norm(b))).join(', ')}; perfiles: ${profiles.join(', ')}`;
    if (missing.length) this.fail(item, `Faltan opciones en el perfil: ${missing.join(', ')}`);
    const broken = await this.brokenOnScreen();
    if (broken.length) this.fail(item, `${broken.length} textos rotos en Perfil`);
    return { ...info, profiles };
  }

  async settingsOption(item, buttonId, label, explore) {
    const s = this.session;
    await this.openSettings();
    if (!(await this.focusId(buttonId, 8000))) throw new Error(`No encontré la opción "${label}"`);
    await s.pressKey('Enter');
    await sleep(3000);
    const info = await this.screenInfo();
    await s.namedShot(label);
    const extra = explore ? await explore(info) : null;
    const broken = await this.brokenOnScreen();
    item.summary = `${label} abre ${info.hash}; botones: ${info.buttons.filter((b) => !/^(inicio|claro tv|películas|series)$/i.test(b)).slice(0, 8).join(', ')}`;
    if (broken.length) this.fail(item, `${broken.length} textos rotos en ${label}: ${broken.slice(0, 3).map((t) => `"${t.text.slice(0, 40)}"`).join(', ')}`);
    return { ...info, extra };
  }

  async profileTabs(info) {
    const s = this.session;
    const tabs = [];
    for (const id of ['idiomaButton', 'recordatoriosButton', 'parentalControlButton']) {
      if (!(await this.focusId(id))) {
        tabs.push({ id, error: 'no existe' });
        continue;
      }
      await s.pressKey('Enter');
      await sleep(2500);
      const tab = await this.screenInfo();
      const pin = await this.page.evaluate(() => Boolean(document.querySelector('input[type="password"], input[type="tel"], [class*="pin" i] input, [id*="pin" i]')));
      tabs.push({ id, hash: tab.hash, pin, texts: tab.texts.slice(0, 15) });
      await s.namedShot(`ajustes-${id}`);
      if (!tab.hash.startsWith('#/settings/profile-settings')) {
        await s.pressKey('Back');
        await sleep(1500);
      }
    }
    return { start: info.hash, tabs };
  }

  async rental(item) {
    const s = this.session;
    await s.goToMenu('Inicio');
    await sleep(2000);
    const ficha = await s.openRentalTitle();
    await s.rent();
    item.summary = `Rentado "${ficha.title}" por ${ficha.prices.join(', ')}`;
    await s.play();
    await sleep(5000);
    const report = await s.checkPlayback(8);
    const errors = (report.network?.playerErrors || []).map((e) => `${e.errorCode || ''} ${e.msg || ''}`.trim()).filter(Boolean);
    item.summary += `; reproducción: ${report.verdict}${errors.length ? ` · ${[...new Set(errors)].join(', ')}` : ''}`;
    if (report.verdict !== 'reproduce') this.fail(item, `Se rentó "${ficha.title}" (${ficha.prices.join(', ')}) pero no reproduce (${report.verdict}): ${report.reasons.slice(0, 2).join('; ')}`);
    await this.leavePlayer();
    return { title: ficha.title, prices: ficha.prices, verdict: report.verdict, errors, rental: s.rental };
  }

  async writeReport() {
    const repeatsFile = await this.session.repeats.writeReport(this.stamp);
    const counts = this.results.reduce((acc, item) => ({ ...acc, [item.status]: (acc[item.status] || 0) + 1 }), {});
    const lines = [
      `${this.mode === 'regresion' ? 'Regresión' : 'Exploración'} funcional ${new Date().toLocaleString('es-MX')}`,
      `Pruebas: ${this.results.length}. Correctas: ${counts.ok || 0}. Fallos: ${counts.fallo || 0}. Observaciones: ${counts['observación'] || 0}. Sin datos: ${counts['sin datos'] || 0}.`,
      this.aborted ? `Interrumpida: ${this.aborted}` : '',
      ''
    ];
    let group = null;
    for (const item of this.results) {
      if (item.group !== group) {
        group = item.group;
        lines.push(`== ${group}`);
      }
      const mark = { ok: 'OK', fallo: 'FALLO', 'sin datos': 'SIN DATOS' }[item.status] || 'OBS';
      lines.push(`[${mark}] ${item.name}: ${item.summary || item.error || ''}`);
      for (const note of item.notes || []) lines.push(`  nota: ${note}`);
      if (item.evidence) lines.push(`  evidencia: ${item.evidence}`);
    }
    lines.push('');
    lines.push('== Carruseles por nodo');
    for (const node of this.nodes) {
      lines.push(`${node.node}: ${node.rails.length} carruseles, ${node.cards.length} tarjetas, fondo ${node.bottomReached ? 'alcanzado' : 'no alcanzado'}`);
      for (const rail of node.rails) {
        lines.push(`  ${rail.id} ${rail.title || '(sin título)'} · ${rail.cards} tarjetas${rail.rentals ? `, ${rail.rentals} de renta` : ''}${rail.providers.length ? ` · ${rail.providers.join(', ')}` : ''}${rail.focused ? '' : ' · no visitado'}`);
      }
    }
    if (repeatsFile) lines.push('', `Repeticiones: ${path.relative(config.root, repeatsFile)}`);
    const file = path.join(config.artifactsDir, `${this.mode === 'regresion' ? 'regresion' : 'exploracion'}-${this.stamp}.md`);
    await fs.mkdir(config.artifactsDir, { recursive: true });
    await fs.writeFile(file, `${lines.filter((line, i) => line !== '' || lines[i - 1] !== '').join('\n')}\n`);
    await fs.writeFile(file.replace(/\.md$/, '.json'), `${JSON.stringify({ results: this.results, nodes: this.nodes.map(({ cards, ...rest }) => rest), aborted: this.aborted }, null, 2)}\n`);
    return file;
  }
}

async function main() {
  const session = await TvSession.open();
  await session.connect();
  await session.openPage();
  const ex = new Explorer(session);
  const probados = await loadProbados();
  const regression = MODE === 'regresion' ? loadRegression() : null;
  if (MODE === 'regresion' && !regression) {
    throw new Error(`Modo regresión sin ${path.relative(config.root, REGRESSION_FILE)}. Créalo con: node smoke/regresion.js congelar`);
  }
  ex.mode = MODE;
  ex.channel = regression?.canal || LIVE_CHANNEL;
  console.log(`Modo ${MODE}${regression ? ` · ${regression.addons.length} addons fijos` : ''}`);
  await ex.recover();

  await ex.check('Menú', 'Nodos del menú principal', (item) => ex.menu(item));
  for (const node of NODES) {
    await ex.check('Carruseles', `${node} hasta el fondo`, (item) => ex.walkNode(item, node));
  }
  if (ex.nodes.length) {
    await fs.writeFile(CARRUSELES, `${JSON.stringify({ at: new Date().toISOString(), nodes: ex.nodes }, null, 2)}\n`);
  } else {
    try {
      ex.nodes = JSON.parse(await fs.readFile(CARRUSELES, 'utf8')).nodes;
      console.log(`\n  Uso los carruseles guardados en ${path.relative(config.root, CARRUSELES)} (${ex.nodes.length} nodos)`);
    } catch {}
  }

  const samples = regression
    ? regression.addons.map((entry) => ({ provider: entry.addon, total: 1, candidates: [{ search: true, title: entry.titulo, year: entry.anio || '', node: 'busqueda' }] }))
    : ex.pickAddonSamples(probados);
  console.log(`\n  Addons: ${samples.map((sample) => `${sample.provider} (${regression ? sample.candidates[0].title : sample.total})`).join(', ')}`);
  for (const sample of samples) {
    await ex.check('Addons', `Ficha y reproducción de ${sample.provider}`, (item) => ex.addon(item, sample, probados), { video: true });
  }

  await ex.check('Funciones', 'Agregar y quitar de Mi lista', (item) => ex.myList(item, regression?.milista));
  const searches = regression?.busquedas || [{ query: 'rocky', espera: 'Rocky' }, { query: 'zxqwv', espera: 'vacio' }];
  for (const entry of searches) {
    const label = entry.espera === 'vacio' ? `Búsqueda sin resultados ("${entry.query}")` : `Búsqueda de "${entry.query}"`;
    await ex.check('Buscador', label, (item) => ex.search(item, entry.query, entry.espera));
  }
  await ex.check('Claro TV', 'Reproducción del canal inicial', (item) => ex.liveTv(item), { video: true });
  await ex.check('Claro TV', 'Información, navegación y cambio de canal', (item) => ex.liveZapping(item), { video: true });
  await ex.check('Perfil', 'Opciones del perfil', (item) => ex.settingsMenu(item));
  await ex.check('Perfil', 'Administrar perfiles', (item) => ex.settingsOption(item, 'administratorProfiles', 'Administrar perfiles'));
  await ex.check('Perfil', 'Ajustes de perfil (Idioma, Recordatorios, Control Parental)', (item) => ex.settingsOption(item, 'adjustingProfiles', 'Ajustes de perfil', (info) => ex.profileTabs(info)));
  await ex.check('Perfil', 'Mis dispositivos', async (item) => {
    const info = await ex.settingsOption(item, 'myDevices', 'Mis dispositivos');
    if (NEVER_PRESS.test(info.focused)) item.notes = [`Al entrar, el foco queda en "${info.focused}": un OK accidental cierra la sesión en todos los dispositivos`];
    if (!info.texts.some((t) => /hisense|vidaa|smart tv|dispositivo \d|android|web/i.test(t))) {
      ex.observe(item, 'Mis dispositivos no muestra la lista de dispositivos: solo ofrece cerrar sesión en todos');
    }
    return info;
  });
  if (process.env.RENTA !== '0' && process.env.TV_PAGO !== '0' && regression?.renta !== false) {
    await ex.check('Transacciones', 'Rentar un título nuevo y reproducirlo', (item) => ex.rental(item), { video: true });
  }

  const file = await ex.writeReport();
  await session.goHome().catch(() => {});
  await session.disconnect();
  const failed = ex.results.filter((item) => item.status === 'fallo').length;
  console.log(`\n${ex.results.length} pruebas, ${failed} fallos`);
  console.log(`Reporte: ${path.relative(config.root, file)}`);
  if (session.repeats.findings.length) console.log(`Repeticiones detectadas: ${session.repeats.findings.length}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = { Explorer, collectRails };
