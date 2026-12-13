const { PNG } = require('pngjs');

const ZONES = [
  { id: 'centro', x: 0.44, y: 0.44, w: 0.12, h: 0.12 },
  { id: 'arriba-izquierda', x: 0.19, y: 0.24, w: 0.12, h: 0.12 },
  { id: 'arriba-derecha', x: 0.69, y: 0.24, w: 0.12, h: 0.12 },
  { id: 'abajo-izquierda', x: 0.19, y: 0.64, w: 0.12, h: 0.12 },
  { id: 'abajo-derecha', x: 0.69, y: 0.64, w: 0.12, h: 0.12 }
];

const CHANGE_THRESHOLD = 2;
const FLAT_STDDEV = 3;
const DARK_MEAN = 24;

function zoneStats(png, zone) {
  const x0 = Math.floor(zone.x * png.width);
  const y0 = Math.floor(zone.y * png.height);
  const x1 = Math.min(png.width, Math.ceil((zone.x + zone.w) * png.width));
  const y1 = Math.min(png.height, Math.ceil((zone.y + zone.h) * png.height));
  const values = [];
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = (y * png.width + x) * 4;
      values.push(0.299 * png.data[i] + 0.587 * png.data[i + 1] + 0.114 * png.data[i + 2]);
    }
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length);
  return { values, mean, stddev: Math.sqrt(variance) };
}

function zoneDiff(a, b) {
  const n = Math.min(a.values.length, b.values.length);
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += Math.abs(a.values[i] - b.values[i]);
  return sum / n;
}

function analyzeFrames(buffers, zones = ZONES) {
  const images = buffers.map((buffer) => PNG.sync.read(buffer));
  return zones.map((zone) => {
    const stats = images.map((png) => zoneStats(png, zone));
    const diffs = [];
    for (let i = 1; i < stats.length; i += 1) diffs.push(zoneDiff(stats[i - 1], stats[i]));
    const maxDiff = diffs.length ? Math.max(...diffs) : 0;
    const mean = stats.reduce((sum, item) => sum + item.mean, 0) / Math.max(1, stats.length);
    const stddev = stats.reduce((sum, item) => sum + item.stddev, 0) / Math.max(1, stats.length);
    return {
      id: zone.id,
      changed: maxDiff > CHANGE_THRESHOLD,
      flatDark: mean < DARK_MEAN && stddev < FLAT_STDDEV,
      maxDiff: Number(maxDiff.toFixed(2)),
      mean: Number(mean.toFixed(1)),
      stddev: Number(stddev.toFixed(1))
    };
  });
}

function mainVideo(list) {
  const videos = [...(list || [])];
  return videos.sort((a, b) => b.width * b.height - a.width * a.height)[0] || null;
}

function judgePlayback({ seconds, first, last, zones, network, screenText }) {
  const reasons = [];
  const before = mainVideo(first);
  const after = mainVideo(last);
  const media = network?.media || { requested: 0, ok: 0, failed: 0 };

  if (media.failed > 0) {
    const sample = media.sample?.[0];
    const why = sample ? ` (${sample.error || `HTTP ${sample.status}`})` : '';
    reasons.push(`${media.failed} de ${media.requested} segmentos de video o audio fallaron${why}`);
  }
  for (const report of (network?.playerErrors || []).slice(0, 2)) {
    const code = report.errorCode ?? report.errorcode ?? report.error_code ?? '';
    const message = report.msg || report.errorMsg || report.errorMessage || report.errormessage || report.raw || '';
    reasons.push(`el reproductor reportó a ${report.source} el error ${code} ${message}`.trim());
  }
  if (screenText) reasons.push(`la pantalla muestra: "${screenText}"`);

  if (!before || !after) {
    reasons.push('no hay elemento de video en la página');
    return { verdict: 'sin-video', playing: false, reasons };
  }

  const advanced = after.currentTime - before.currentTime;
  const frames = (after.frames ?? 0) - (before.frames ?? 0);
  const expected = Math.max(0.5, seconds * 0.5);
  const timeMoves = advanced >= expected;
  const framesMove = frames > 0;
  const changed = zones.filter((zone) => zone.changed).length;
  const allDark = zones.length > 0 && zones.every((zone) => zone.flatDark);
  const details = {
    advancedSeconds: Number(advanced.toFixed(2)),
    decodedFrames: frames,
    readyState: after.readyState,
    paused: after.paused,
    error: after.error,
    zonesChanged: changed,
    zonesTotal: zones.length,
    pixelsUnreadable: allDark
  };

  if (after.error) reasons.push(`el video reporta error ${after.error}`);

  if (!timeMoves && !framesMove) {
    if (before.currentTime === 0 && after.currentTime === 0 && after.readyState === 0) {
      reasons.push('el video nunca arrancó: tiempo en 0 y sin datos');
      return { verdict: 'no-arranca', playing: false, reasons, details };
    }
    if (after.paused) reasons.push('el video está en pausa');
    reasons.push(`el tiempo avanzó ${details.advancedSeconds} s en ${seconds} s y no se decodificaron cuadros`);
    return { verdict: 'congelado', playing: false, reasons, details };
  }

  if (allDark) {
    reasons.push('las 5 zonas salen negras en la captura: la TV dibuja el video en una capa que DevTools no ve, así que el veredicto sale del reproductor');
    return { verdict: 'reproduce', playing: true, reasons, details };
  }

  if (changed === 0) {
    reasons.push(`el reproductor avanza, pero ninguna de las ${zones.length} zonas cambió de píxeles`);
    return { verdict: 'imagen-congelada', playing: false, reasons, details };
  }

  return { verdict: 'reproduce', playing: true, reasons, details };
}

module.exports = {
  ZONES,
  analyzeFrames,
  judgePlayback
};
