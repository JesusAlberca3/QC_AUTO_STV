const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { analyzeFrames, judgePlayback, ZONES } = require('./playback');

function frame(paint) {
  const png = new PNG({ width: 160, height: 90 });
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const i = (y * png.width + x) * 4;
      const value = paint(x, y);
      png.data[i] = value;
      png.data[i + 1] = value;
      png.data[i + 2] = value;
      png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

function video(currentTime, frames, extra = {}) {
  return [{ width: 1920, height: 1080, currentTime, frames, readyState: 4, paused: false, error: null, ...extra }];
}

const moving = ZONES.map((zone) => ({ id: zone.id, changed: true, flatDark: false }));
const still = ZONES.map((zone) => ({ id: zone.id, changed: false, flatDark: false }));
const black = ZONES.map((zone) => ({ id: zone.id, changed: false, flatDark: true }));

test('las 5 zonas detectan movimiento entre cuadros', () => {
  const zones = analyzeFrames([
    frame((x, y) => (x * 3 + y) % 255),
    frame((x, y) => (x * 3 + y + 60) % 255)
  ]);
  assert.equal(zones.length, 5);
  assert.ok(zones.every((zone) => zone.changed));
});

test('una imagen quieta no cambia en ninguna zona', () => {
  const same = frame((x, y) => (x + y) % 255);
  const zones = analyzeFrames([same, same, same]);
  assert.ok(zones.every((zone) => !zone.changed && !zone.flatDark));
});

test('una pantalla negra queda marcada como zona plana y oscura', () => {
  const dark = frame(() => 5);
  const zones = analyzeFrames([dark, dark]);
  assert.ok(zones.every((zone) => zone.flatDark));
});

test('reproduce cuando avanza el tiempo y cambian las zonas', () => {
  const result = judgePlayback({ seconds: 8, first: video(10, 100), last: video(18, 300), zones: moving });
  assert.equal(result.verdict, 'reproduce');
  assert.equal(result.playing, true);
});

test('sin elemento de video no hay reproducción', () => {
  const result = judgePlayback({
    seconds: 8,
    first: [],
    last: [],
    zones: black,
    screenText: 'El canal ENCUENTRO 34 no está disponible por ahora'
  });
  assert.equal(result.verdict, 'sin-video');
  assert.match(result.reasons.join(' '), /no está disponible/);
});

test('un video en cero y sin datos no arrancó, y se explica con la red', () => {
  const result = judgePlayback({
    seconds: 8,
    first: video(0, 0, { readyState: 0 }),
    last: video(0, 0, { readyState: 0 }),
    zones: black,
    network: {
      media: {
        requested: 12,
        ok: 0,
        failed: 12,
        sample: [{ url: 'x.m4v', status: 0, error: 'MissingAllowOriginHeader' }]
      }
    }
  });
  assert.equal(result.verdict, 'no-arranca');
  assert.match(result.reasons[0], /12 de 12 segmentos.*MissingAllowOriginHeader/);
});

test('un video de VOD en 0x0, pausado y sin datos cuenta como que no arrancó', () => {
  const zero = [{ width: 0, height: 0, currentTime: 0, frames: 0, readyState: 0, paused: true, error: null }];
  const result = judgePlayback({
    seconds: 8,
    first: zero,
    last: zero,
    zones: black,
    network: {
      media: { requested: 5, ok: 5, failed: 0 },
      playerErrors: [{ source: 'bitmovin', errorCode: 3011, errorMessage: 'DRM' }]
    }
  });
  assert.equal(result.verdict, 'no-arranca');
  assert.match(result.reasons.join(' '), /bitmovin el error 3011 DRM/);
});

test('si el tiempo se detiene a mitad, el video está congelado', () => {
  const result = judgePlayback({ seconds: 8, first: video(42, 900), last: video(42, 900), zones: still });
  assert.equal(result.verdict, 'congelado');
});

test('si el reproductor avanza pero las 5 zonas no cambian, la imagen está congelada', () => {
  const result = judgePlayback({ seconds: 8, first: video(10, 100), last: video(18, 300), zones: still });
  assert.equal(result.verdict, 'imagen-congelada');
  assert.equal(result.playing, false);
});

test('si la captura sale negra, decide el reproductor y lo deja escrito', () => {
  const result = judgePlayback({ seconds: 8, first: video(10, 100), last: video(18, 300), zones: black });
  assert.equal(result.verdict, 'reproduce');
  assert.equal(result.details.pixelsUnreadable, true);
});
