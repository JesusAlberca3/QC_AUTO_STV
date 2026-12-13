const fs = require('fs/promises');
const path = require('path');
const config = require('./config');
const { TvSession } = require('./session');
const { screenIdFromHash } = require('./knowledge');

function relative(file) {
  return file ? path.relative(config.root, file) : null;
}

async function main() {
  const session = await TvSession.open();
  let finished = null;

  try {
    await session.connect();
    await session.openPage();
    const preview = await session.capture();
    const screenId = process.argv[2] || screenIdFromHash(preview.hash);
    await session.beginScenario(`aprender-${screenId}`);
    await session.startTrace();
    await session.waitSeconds(1);
    const screen = await session.updateScreen(screenId);

    const landmarks = Object.entries(screen.landmarks || {});
    console.log(`\nPantalla ${screenId}`);
    if (screen.hashIncludes) console.log(`Ruta ${screen.hashIncludes}`);
    for (const [id, landmark] of landmarks) {
      const mark = landmark.present ? 'visible' : 'no está en el recorte';
      console.log(`  ${id} · ${mark} · ${landmark.selector || 'sin selector'} · "${landmark.text || ''}"`);
    }

    const known = new Set(
      landmarks.map(([, landmark]) => (landmark.text || '').toLowerCase())
    );
    const fresh = (screen.observed || [])
      .map((item) => item.text)
      .filter((text) => text && !known.has(text.toLowerCase()))
      .slice(0, 12);
    if (fresh.length) {
      console.log('Textos observados todavía sin punto:');
      for (const text of fresh) console.log(`  "${text}"`);
    }

    finished = await session.finishScenario({
      status: 'passed',
      error: null,
      steps: [{ keyword: 'Aprender', text: screenId, status: 'passed' }]
    });
  } catch (error) {
    console.error(error.message);
    if (session.dir) {
      finished = await session.finishScenario({
        status: 'failed',
        error,
        steps: []
      });
    }
    process.exitCode = 1;
  } finally {
    await session.disconnect();
  }

  if (finished) {
    await fs.mkdir(config.artifactsDir, { recursive: true });
    await fs.writeFile(
      path.join(config.artifactsDir, 'latest.json'),
      `${JSON.stringify({
        kind: 'learn',
        finishedAt: new Date().toISOString(),
        trace: relative(finished.tracePath),
        screenshot: relative(finished.screenshot),
        events: finished.events,
        status: finished.status
      }, null, 2)}\n`
    );
    if (finished.tracePath) {
      console.log(`\nTraza ${relative(finished.tracePath)} · ${finished.events} eventos`);
      console.log('Ábrela en chrome://tracing o en https://ui.perfetto.dev');
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
