const { VidaaDriver } = require('./vidaa');
const { AndroidTvDriver } = require('./androidtv');

// Contrato común de cada driver:
//   connect() / openPage() / close() / describe()
//   pressKey(nombre) / typeText(texto) / screenText()
//   screenshot({ format, quality }) -> { data: Buffer, ext }
//   keys: mapa de teclas soportadas
// VIDAA expone además page/cdp/browser (Playwright); Android TV expone readScreen(), appKind(),
// launch(), crashes(), jank(), playbackState() y setProxy().
const DRIVERS = {
  vidaa: VidaaDriver,
  hisense: VidaaDriver,
  androidtv: AndroidTvDriver,
  android: AndroidTvDriver
};

function platformName(value = process.env.PLATFORM) {
  return String(value || 'vidaa').toLowerCase().replace(/[^a-z]/g, '');
}

function createDriver(platform, options) {
  const name = platformName(platform);
  const Driver = DRIVERS[name];
  if (!Driver) throw new Error(`Plataforma desconocida "${platform}". Usa: vidaa, androidtv`);
  return new Driver(options);
}

module.exports = { createDriver, platformName };
