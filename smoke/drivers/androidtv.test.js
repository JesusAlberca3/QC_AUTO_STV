const test = require('node:test');
const assert = require('node:assert');
const {
  KEYS,
  redactPasswords,
  parseHierarchy,
  classifyApp,
  parseGfxinfo,
  parseMediaSessions,
  parseAudioPlayers,
  parseAmStart,
  parsePackageInfo,
  parseDevtoolsSockets,
  escapeInputText
} = require('./androidtv');
const { createDriver, platformName } = require('./index');

const NATIVE_XML = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.dla.android" content-desc="" focusable="false" focused="false" selected="false" bounds="[0,0][1920,1080]">
<node index="0" text="Pel&#237;culas" resource-id="com.dla.android:id/menu_item" class="android.widget.TextView" package="com.dla.android" content-desc="" focusable="true" focused="true" selected="false" bounds="[100,40][300,90]" />
<node index="1" text="" resource-id="com.dla.android:id/card" class="android.widget.ImageView" package="com.dla.android" content-desc="Duna: Parte Dos &amp; m&#225;s" focusable="true" focused="false" selected="false" bounds="[100,200][400,600]" />
</node></hierarchy>`;

const WEBVIEW_XML = `<hierarchy rotation="0">
<node text="" resource-id="" class="android.widget.FrameLayout" package="com.claro.tv" content-desc="" focusable="false" focused="false" bounds="[0,0][1920,1080]">
<node text="" resource-id="" class="android.webkit.WebView" package="com.claro.tv" content-desc="Claro video" focusable="true" focused="true" bounds="[0,0][1920,1080]" />
</node></hierarchy>`;

test('parseHierarchy lee texto, foco, id y límites decodificando entidades', () => {
  const nodes = parseHierarchy(NATIVE_XML);
  assert.strictEqual(nodes.length, 3);
  assert.strictEqual(nodes[1].text, 'Películas');
  assert.strictEqual(nodes[1].focused, true);
  assert.strictEqual(nodes[1].id, 'com.dla.android:id/menu_item');
  assert.deepStrictEqual(nodes[1].bounds, [100, 40, 300, 90]);
  assert.strictEqual(nodes[2].desc, 'Duna: Parte Dos & más');
});

test('redactPasswords oculta el texto de campos de contraseña', () => {
  const xml = '<node text="Secreta9" resource-id="com.amx.atv:id/passwordtext" class="android.widget.TextView" password="true" />'
    + '<node text="secreto" resource-id="com.amx.atv:id/password_register" class="android.widget.EditText" password="false" />'
    + '<node text="qc@outlook.com" resource-id="com.amx.atv:id/emailIdText" class="android.widget.TextView" password="false" />'
    + '<node text="¿Olvidaste tu contraseña?" resource-id="com.amx.atv:id/forgot_password" class="android.widget.Button" password="false" />'
    + '<node text="La contraseña no es válida, verifícala." resource-id="com.amx.atv:id/password_tooltip_textBox" class="android.widget.TextView" password="false" />';
  const nodes = parseHierarchy(redactPasswords(xml));
  assert.strictEqual(nodes[0].text, '••••••••');
  assert.strictEqual(nodes[1].text, '•••••••');
  assert.strictEqual(nodes[2].text, 'qc@outlook.com');
  assert.strictEqual(nodes[3].text, '¿Olvidaste tu contraseña?');
  assert.strictEqual(nodes[4].text, 'La contraseña no es válida, verifícala.');
});

test('classifyApp distingue app nativa de WebView a pantalla completa', () => {
  assert.strictEqual(classifyApp(parseHierarchy(NATIVE_XML), 'com.dla.android').kind, 'native');
  const web = classifyApp(parseHierarchy(WEBVIEW_XML), 'com.claro.tv');
  assert.strictEqual(web.kind, 'webview');
  assert.strictEqual(web.webviewShare, 1);
  assert.strictEqual(classifyApp(parseHierarchy(NATIVE_XML), 'otro.paquete').kind, 'unknown');
});

test('parseGfxinfo extrae frames lentos y percentiles', () => {
  const out = `Stats since: 123ns
Total frames rendered: 1520
Janky frames: 312 (20.53%)
50th percentile: 9ms
90th percentile: 31ms
95th percentile: 48ms
99th percentile: 121ms`;
  assert.deepStrictEqual(parseGfxinfo(out), {
    frames: 1520, janky: 312, jankyPercent: 20.53, p50: 9, p90: 31, p95: 48, p99: 121
  });
});

test('parseMediaSessions reporta estado del reproductor por paquete', () => {
  const out = `Sessions Stack - have 2 sessions:
    ExoPlayer com.dla.android/ExoPlayer (userId=0)
      ownerPid=4242, ownerUid=10123, userId=0
      package=com.dla.android
      active=true
      state=PlaybackState {state=3, position=125000, buffered position=0, speed=1.0}
    Otro com.google.android.youtube.tv/yt (userId=0)
      package=com.google.android.youtube.tv
      active=false
      state=PlaybackState {state=2, position=0, buffered position=0, speed=0.0}`;
  const sessions = parseMediaSessions(out);
  assert.strictEqual(sessions.length, 2);
  assert.deepStrictEqual(sessions[0], { package: 'com.dla.android', active: true, state: 'playing', code: 3, positionMs: 125000 });
  assert.strictEqual(sessions[1].state, 'paused');
});

test('parseAudioPlayers lee qué procesos reproducen audio', () => {
  const out = `  players:
(not logged)  AudioPlaybackConfiguration piid:87 deviceIds:[] type:android.media.SoundPool u/pid:1000/643 state:idle attr:x
  AudioPlaybackConfiguration piid:535 deviceIds:[2] type:android.media.AudioTrack u/pid:10093/9779 state:started attr:x

  ducked players piids:`;
  assert.deepStrictEqual(parseAudioPlayers(out), [
    { type: 'android.media.SoundPool', uid: 1000, pid: 643, state: 'idle' },
    { type: 'android.media.AudioTrack', uid: 10093, pid: 9779, state: 'started' }
  ]);
});

test('parseAmStart lee el tiempo de arranque', () => {
  const out = `Starting: Intent { cmp=com.dla.android/.MainActivity }
Status: ok
LaunchState: COLD
Activity: com.dla.android/.MainActivity
TotalTime: 2841
WaitTime: 2860
Complete`;
  assert.deepStrictEqual(parseAmStart(out), { status: 'ok', launchState: 'COLD', totalMs: 2841, waitMs: 2860 });
});

test('parsePackageInfo lee versión y si el build es depurable', () => {
  const info = parsePackageInfo(`    versionCode=31100 minSdk=21 targetSdk=34
    versionName=3.11.0
    flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA DEBUGGABLE ]
    firstInstallTime=2026-12-11 10:00:00
    lastUpdateTime=2026-12-11 10:05:00`);
  assert.strictEqual(info.versionName, '3.11.0');
  assert.strictEqual(info.versionCode, '31100');
  assert.strictEqual(info.debuggable, true);
  assert.strictEqual(info.firstInstall, '2026-12-11 10:00:00');
});

test('parseDevtoolsSockets encuentra WebViews depurables', () => {
  const out = `Num       RefCount Protocol Flags    Type St Inode Path
0000000000000000: 00000002 00000000 00010000 0001 01 51234 @webview_devtools_remote_4242
0000000000000000: 00000002 00000000 00010000 0001 01 51235 @chrome_devtools_remote
0000000000000000: 00000002 00000000 00010000 0001 01 51236 @jdwp-control`;
  assert.deepStrictEqual(parseDevtoolsSockets(out), ['webview_devtools_remote_4242', 'chrome_devtools_remote']);
});

test('escapeInputText protege espacios y caracteres del shell', () => {
  assert.strictEqual(escapeInputText('Duna parte 2'), 'Duna%sparte%s2');
  assert.strictEqual(escapeInputText("a&b's"), "a\\&b\\'s");
});

test('las teclas de Android incluyen las del control de VIDAA y las de canal', () => {
  for (const name of ['Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Back', 'Backspace', '0', '9']) {
    assert.ok(KEYS[name] !== undefined, name);
  }
  assert.strictEqual(KEYS.ChannelDown, 167);
  assert.strictEqual(KEYS['5'], 12);
});

test('createDriver elige plataforma por nombre', () => {
  assert.strictEqual(platformName('Android-TV'), 'androidtv');
  assert.strictEqual(createDriver('androidtv').platform, 'androidtv');
  assert.strictEqual(createDriver('hisense').platform, 'vidaa');
  assert.strictEqual(createDriver('webos').platform, 'webos');
  assert.strictEqual(createDriver('lg').platform, 'webos');
  assert.strictEqual(createDriver().platform, 'vidaa');
  assert.throws(() => createDriver('roku'), /Plataforma desconocida/);
});
