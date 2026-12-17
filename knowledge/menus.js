// Nombres de menú unificados: el Gherkin puede decir "TV en vivo", "Claro TV" o "Canales"
// y el robot elige el que exista en la barra de esa región/plataforma.
const path = require('path');
const fs = require('fs');

function norm(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Alias globales (todas las regiones). El primero de cada grupo es el canónico en features.
const GLOBAL = {
  live: ['Claro TV', 'TV en vivo', 'Canales', 'En vivo', 'Live'],
  home: ['Inicio', 'Catálogo', 'Home'],
  movies: ['Películas', 'Peliculas'],
  series: ['Series'],
  rental: ['Alquiler', 'Renta'],
  my: ['Mis contenidos', 'Mi lista'],
  premium: ['Premium'],
  search: ['Buscar', 'Buscador']
};

function loadRegionAliases(region, platform) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'regiones.json'), 'utf8'));
    const block = data.regiones?.[String(region || '').toUpperCase()]?.plataformas?.[platform || 'androidtv'];
    const aliases = block?.aliases || {};
    const menus = block?.menus || [];
    return { aliases, menus };
  } catch {
    return { aliases: {}, menus: [] };
  }
}

function allAliasLists(region, platform) {
  const { aliases } = loadRegionAliases(region, platform);
  const merged = { ...GLOBAL };
  for (const [key, list] of Object.entries(aliases)) {
    merged[key] = [...(list || []), ...(merged[key] || [])];
  }
  return merged;
}

// Devuelve el texto real del menú en pantalla, o null si ninguno coincide.
function resolveMenuName(requested, available, { region, platform } = {}) {
  const labels = (available || []).filter(Boolean);
  const wanted = norm(requested);
  const exact = labels.find((label) => norm(label) === wanted);
  if (exact) return exact;

  const groups = allAliasLists(region, platform);
  for (const list of Object.values(groups)) {
    const norms = list.map(norm);
    if (!norms.includes(wanted)) continue;
    const hit = labels.find((label) => norms.includes(norm(label)));
    if (hit) return hit;
  }
  return null;
}

function menuHint(requested, available, options) {
  const resolved = resolveMenuName(requested, available, options);
  if (resolved && norm(resolved) !== norm(requested)) {
    return `"${requested}" → "${resolved}" en esta TV/región`;
  }
  return null;
}

module.exports = { norm, GLOBAL, resolveMenuName, menuHint, loadRegionAliases, allAliasLists };
