const { VidaaDriver } = require('./vidaa');
const { AndroidTvDriver } = require('./androidtv');
const { WebOsDriver } = require('./webos');

// Contrato común de cada driver:
//   connect() / openPage() / close() / describe()
//   pressKey(nombre) / typeText(texto) / screenText()
//   screenshot({ format, quality }) -> { data: Buffer, ext }
//   keys: mapa de teclas soportadas
// VIDAA y webOS exponen page/cdp/browser (Playwright sobre CDP).
// Android TV expone readScreen(), appKind(), launch(), crashes(), jank(), playbackState() y setProxy().
const DRIVERS = {
  vidaa: VidaaDriver,
  hisense: VidaaDriver,
  androidtv: AndroidTvDriver,
  android: AndroidTvDriver,
  webos: WebOsDriver,
  lg: WebOsDriver
};

function platformName(value = process.env.PLATFORM) {
  const name = String(value || 'vidaa').toLowerCase().replace(/[^a-z]/g, '');
  if (name === 'hisense') return 'vidaa';
  if (name === 'android') return 'androidtv';
  if (name === 'lg' || name === 'lgwebos') return 'webos';
  return name || 'vidaa';
}

function createDriver(platform, options) {
  const name = platformName(platform);
  const Driver = DRIVERS[name];
  if (!Driver) throw new Error(`Plataforma desconocida "${platform}". Usa: vidaa, androidtv, webos`);
  return new Driver(options);
}

module.exports = { createDriver, platformName };
