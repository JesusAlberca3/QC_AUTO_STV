const fs = require('fs/promises');

function slug(value) {
  const text = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return text;
}

function norm(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function screenIdFromHash(hash) {
  const raw = String(hash || '')
    .replace(/^#/, '')
    .replace(/^\//, '')
    .split(/[/?&#]/)[0];
  return slug(raw || 'root') || 'root';
}

async function loadCatalog(file) {
  const raw = await fs.readFile(file, 'utf8');
  return JSON.parse(raw);
}

async function saveCatalog(file, catalog) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(catalog, null, 2)}\n`);
  await fs.rename(tmp, file);
}

function landmarkSeen(landmark, elements) {
  return (elements || []).some((element) => {
    const textOk = !landmark.text || norm(element.text).includes(norm(landmark.text));
    const selectorOk = !landmark.selector || element.selector === landmark.selector;
    if (landmark.selector && landmark.text) return textOk && selectorOk;
    return textOk && selectorOk;
  });
}

function applyObservation(catalog, screenId, observation) {
  const screens = catalog.screens || (catalog.screens = {});
  const screen = screens[screenId] || {
    description: '',
    urlIncludes: catalog.pageUrlIncludes || 'clarovideo',
    hashIncludes: observation.hash || '',
    landmarks: {},
    observed: []
  };

  screen.lastUrl = observation.url;
  screen.lastHash = observation.hash;
  screen.lastTitle = observation.title;
  screen.updatedAt = observation.capturedAt;
  screen.observed = observation.elements || [];

  for (const landmark of Object.values(screen.landmarks || {})) {
    landmark.present = landmarkSeen(landmark, screen.observed);
    landmark.lastCheckedAt = observation.capturedAt;
  }

  screens[screenId] = screen;
  return screen;
}

function matchScreen(catalog, observation) {
  const hash = observation.hash || '';
  const found = Object.entries(catalog.screens || {}).find(([, screen]) =>
    screen.hashIncludes && hash.includes(screen.hashIncludes)
  );
  return found ? { id: found[0], screen: found[1] } : null;
}

function findLandmark(catalog, token, screenId) {
  const wanted = norm(token);
  const entries = screenId
    ? [[screenId, catalog.screens?.[screenId]]].filter(([, screen]) => screen)
    : Object.entries(catalog.screens || {});

  for (const [id, screen] of entries) {
    for (const [landmarkId, landmark] of Object.entries(screen.landmarks || {})) {
      const aliases = (landmark.aliases || []).map(norm);
      if (
        norm(landmarkId) === wanted
        || (landmark.text && norm(landmark.text) === wanted)
        || aliases.includes(wanted)
      ) {
        return { screenId: id, id: landmarkId, landmark };
      }
    }
  }

  return null;
}

function knownLandmarks(catalog) {
  const names = [];
  for (const [screenId, screen] of Object.entries(catalog.screens || {})) {
    for (const id of Object.keys(screen.landmarks || {})) {
      names.push(`${screenId}.${id}`);
    }
  }
  return names;
}

module.exports = {
  slug,
  norm,
  screenIdFromHash,
  loadCatalog,
  saveCatalog,
  applyObservation,
  matchScreen,
  findLandmark,
  knownLandmarks,
  landmarkSeen
};
