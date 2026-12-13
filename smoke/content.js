const PRICE = /(?:US\$|USD|ARS|Q|\$|S\/|€)\s?\d[\d.,]*/i;

const BROKEN = [
  { id: 'undefined', test: (text) => /\bundefined\b/.test(text) },
  { id: 'null', test: (text) => /(^|\s)null(\s|$)/.test(text) },
  { id: 'NaN', test: (text) => /(^|\s)NaN(\s|$)/.test(text) },
  { id: 'objeto', test: (text) => text.includes('[object Object]') },
  { id: 'plantilla', test: (text) => /\{\{|\}\}|@[a-z]+[A-Z][A-Za-z]*/.test(text) },
  { id: 'llaves', test: (text) => /\{\s*[^{}]{1,40}?\s*\}/.test(text) },
  { id: 'codificacion', test: (text) => /\uFFFD|Ã[\u0080-\u00BF¡-¿]|Â[\u0080-\u00BF¡-¿]/.test(text) },
  { id: 'clave-sin-traducir', test: (text) => /^[a-z][a-z0-9]*(_[a-z0-9]+){2,}$/.test(text) }
];

function brokenReasons(text) {
  return BROKEN.filter((rule) => rule.test(text)).map((rule) => rule.id);
}

function readFicha() {
  const shown = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
  };
  const text = (selector) => {
    const el = [...document.querySelectorAll(selector)].find((item) => shown(item) && String(item.innerText || '').trim());
    return el ? String(el.innerText || '').replace(/\s+/g, ' ').trim() : '';
  };
  const all = (selector) => [...document.querySelectorAll(selector)]
    .filter(shown)
    .map((el) => String(el.innerText || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const prices = [...document.querySelectorAll('.price-css')].filter(shown).map((el) => {
    const parent = el.closest('.pricing-info, .price-info') || el.parentElement;
    const currency = parent?.querySelector('.price-type')?.innerText || '';
    return `${currency} ${el.innerText}`.replace(/\s+/g, ' ').trim();
  });

  return {
    hash: location.hash,
    title: text('.content-title, .content-seriestitle'),
    originalTitle: text('.content-name, .seriescontent-name'),
    genre: text('.vod-genero, .seriesvod-genero'),
    year: text('.vod-duration-year, .seriesvod-duration-year'),
    rating: text('.vod-duration-ano, .seriesvod-duration-ano'),
    duration: text('.duracion-ano-copy, .seriesduration-ano-copy'),
    description: text('.vod-description, .seriesvod-description'),
    episode: text('.EpisodeDetails'),
    buttons: all('button.button-icons, button.button-subscription-icons'),
    prices,
    priceTexts: all('.price-info, .pricing-info, .premium-price-label, .sub-price-css, .subscription-price-alone, .subscription-price-detail'),
    badges: all('.rental-badge-text')
  };
}

function readTexts() {
  const shown = (el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && rect.width > 1
      && rect.height > 1
      && rect.bottom > 0
      && rect.right > 0
      && rect.top < innerHeight
      && rect.left < innerWidth;
  };
  const texts = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length || !shown(el)) continue;
    const value = String(el.innerText || '').replace(/\s+/g, ' ').trim();
    if (value) texts.push({ tag: el.tagName.toLowerCase(), className: String(el.className || '').slice(0, 60), text: value.slice(0, 160) });
    if (texts.length >= 400) break;
  }
  const placeholders = [...document.querySelectorAll('input[placeholder]')]
    .map((el) => ({ tag: 'input', className: String(el.className || '').slice(0, 60), text: el.placeholder }));
  return [...texts, ...placeholders];
}

function readImages() {
  const inView = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && rect.width > 1
      && rect.height > 1
      && rect.bottom > 0
      && rect.right > 0
      && rect.top < innerHeight
      && rect.left < innerWidth;
  };
  const images = [...document.images].filter(inView);
  const broken = images
    .filter((img) => img.complete && img.naturalWidth === 0 && (img.currentSrc || img.getAttribute('src')))
    .map((img) => ({ src: String(img.currentSrc || img.getAttribute('src')).slice(0, 200), alt: img.alt }));
  const pending = images.filter((img) => !img.complete).length;
  const cards = [...document.querySelectorAll('button.rail_block, button.vertical_block, .result-container button')]
    .filter(inView);
  const empty = cards.filter((card) => {
    if (card.querySelector('img')) return false;
    return !/url\(/.test(getComputedStyle(card).backgroundImage);
  }).map((card) => String(card.innerText || card.className).replace(/\s+/g, ' ').trim().slice(0, 60));
  return { total: images.length, broken, pending, cards: cards.length, emptyCards: empty };
}

function readSearch() {
  const shown = (el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
  };
  const input = document.querySelector('input.search-input, #searchInput input, input#searchInput');
  const results = [...document.querySelectorAll('.result-container')].filter(shown).map((item) => {
    const img = item.querySelector('img');
    const title = item.querySelector('.result-content-title')?.innerText
      || (img && img.alt && img.alt !== 'content' ? img.alt : '')
      || item.innerText;
    return {
      title: String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      year: String(item.querySelector('.result-content-year')?.innerText || '').trim()
    };
  });
  const loading = [...document.querySelectorAll('.search-container-loader, .talent-search-loader')].some(shown);
  const noMatches = /no encontramos coincidencias/i.test(document.body.innerText);
  return {
    hash: location.hash,
    query: input ? input.value.replace(/\|$/, '') : null,
    loading,
    noMatches,
    suggestions: noMatches ? results : [],
    results: noMatches ? [] : results,
    text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)
  };
}

function typeOnKeyboard(char) {
  const shown = (el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
  };
  const keys = [...document.querySelectorAll('button.search-keyboard-button, button.search-numerical-keyboard-button')]
    .filter(shown);
  const wanted = char.toLowerCase();
  let key;
  if (char === ' ') {
    key = keys.find((el) => /sp|space|espacio/i.test(el.id) || /espacio|space/i.test(el.innerText) || el.querySelector('img[alt*="space" i]'));
  } else {
    key = keys.find((el) => String(el.innerText || '').trim().toLowerCase() === wanted);
  }
  if (!key) {
    return { ok: false, keys: keys.map((el) => String(el.innerText || el.id).trim()).filter(Boolean).slice(0, 60) };
  }
  key.click();
  return { ok: true };
}

module.exports = {
  PRICE,
  brokenReasons,
  readFicha,
  readTexts,
  readImages,
  readSearch,
  typeOnKeyboard
};
