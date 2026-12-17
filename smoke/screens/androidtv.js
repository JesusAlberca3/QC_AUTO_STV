const { norm } = require('../knowledge');
const { AndroidKnowledge, shortId } = require('../knowledge-android');
const { rememberedLogin, rememberLogin, isAdminProfile } = require('../account');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SCREENS = [
  ['error', ['atv_error_title']],
  ['exitDialog', ['exit_confirm_txt']],
  ['tutorial', ['btnVerTutorial', 'btnAccept']],
  ['profiles', ['profile_title']],
  ['home', ['home_tabs_layout']],
  ['password', ['password_register']],
  ['email', ['please_enter_email_text']],
  ['loginForm', ['login_btn']],
  ['landing', ['signIn_bt']]
];

const PLAYER_VIEW = /SurfaceView|TextureView|PlayerView/;
const LOGIN_ERROR = /incorrect|inválid|invalid|no es válid|no coincide|no es correct|error|intenta de nuevo|verifica/i;

function idIs(node, name) {
  return node.id.endsWith(`:id/${name}`);
}

function find(nodes, name) {
  return nodes.find((node) => idIs(node, name)) || null;
}

function screenOf(nodes) {
  for (const [screen, ids] of SCREENS) {
    if (ids.some((name) => find(nodes, name))) return screen;
  }
  return nodes.length ? 'unknown' : 'loading';
}

function center(node) {
  const [x1, y1, x2, y2] = node.bounds;
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

function contains(outer, inner) {
  if (!outer?.bounds || !inner?.bounds) return false;
  const point = center(inner);
  return point.x >= outer.bounds[0] && point.x <= outer.bounds[2] && point.y >= outer.bounds[1] && point.y <= outer.bounds[3];
}

function tabs(nodes) {
  const containers = nodes.filter((node) => /:id\/home_tabs_top_menu_\d+$/.test(node.id) && node.bounds);
  return containers
    .map((container) => ({
      container,
      label: nodes.filter((node) => idIs(node, 'custom_tab_text') && contains(container, node)).map((node) => node.text).join(' ')
    }))
    .sort((a, b) => a.container.bounds[0] - b.container.bounds[0]);
}

class AndroidTvScreens {
  constructor(session) {
    this.session = session;
    this.driver = session.driver;
    this.knowledge = new AndroidKnowledge();
    this.last = null;
    this.version = null;
  }

  async state() {
    const read = await this.driver.readScreen();
    const state = { ...read, screen: screenOf(read.nodes) };
    const key = this.knowledge.observe(state, {
      pkg: this.driver.package,
      version: this.version,
      step: this.session.journal?.step || null
    });
    const focused = state.focused;
    this.last = {
      hash: `android/${key}`,
      focus: focused ? shortId(focused.id) || focused.cls.split('.').pop() : 'ninguno',
      text: focused ? (focused.text || focused.desc || '').slice(0, 60) : ''
    };
    return { ...state, key };
  }

  snapshot() {
    return this.last;
  }

  async waitScreen(names, timeoutMs, label) {
    const started = Date.now();
    let last = null;
    while (Date.now() - started < timeoutMs) {
      last = await this.state().catch(() => null);
      if (last && names.includes(last.screen)) return last;
      if (last?.screen === 'error') {
        const title = find(last.nodes, 'atv_error_title')?.text || '';
        const subtitle = find(last.nodes, 'atv_error_subtitle')?.text || '';
        throw new Error(`La app mostró un error esperando ${label}: ${`${title}. ${subtitle}`.replace(/\s+/g, ' ').trim()}`);
      }
      await sleep(700);
    }
    throw new Error(`Tiempo agotado esperando ${label} (pantalla actual: ${last?.screen || 'desconocida'})`);
  }

  async key(name, times = 1) {
    for (let i = 0; i < times; i += 1) {
      if (this.session.journal) await this.session.journal.keyBefore(this.session, name);
      await this.driver.pressKey(name);
      await sleep(Number(process.env.KEY_DELAY_MS || 450));
    }
  }

  async focusNode(match, label, maxMoves = 12) {
    for (let moves = 0; moves <= maxMoves; moves += 1) {
      const { nodes, focused } = await this.state();
      const target = nodes.find(match);
      if (!target) throw new Error(`No encuentro ${label} en pantalla`);
      if (focused && (focused === target || contains(focused, target) || contains(target, focused))) return target;
      if (!focused?.bounds) {
        await this.key('ArrowDown');
        continue;
      }
      const from = center(focused);
      const to = center(target);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      if (Math.abs(dy) > Math.abs(dx)) await this.key(dy > 0 ? 'ArrowDown' : 'ArrowUp');
      else await this.key(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
    }
    throw new Error(`No pude llevar el foco a ${label}`);
  }

  async inForeground() {
    const pkg = await this.driver.findPackage();
    const { nodes } = await this.driver.readScreen().catch(() => ({ nodes: [] }));
    return nodes.some((node) => node.pkg === pkg);
  }

  async openApp() {
    await this.driver.openPage();
    if (!this.version) this.version = (await this.driver.appInfo().catch(() => null))?.versionName || null;
    if (!(await this.inForeground())) await this.driver.launch({ cold: false });
    const ready = ['landing', 'loginForm', 'profiles', 'tutorial', 'home', 'exitDialog', 'unknown'];
    const { screen } = await this.state().catch(() => ({ screen: 'loading' }));
    if (screen === 'error') {
      this.session.appRestarted = true;
      await this.driver.launch({ cold: true });
    }
    let state = await this.waitScreen(ready, 45000, 'que cargue la app');
    if (state.screen === 'exitDialog') state = await this.backToHome();
    await this.rememberProcess();
    return state;
  }

  async deviceKey() {
    return `${this.driver.serial || 'adb'}|${await this.driver.findPackage()}`;
  }

  // Tras "pm clear" Android puede volver a cerrar la app un instante después y el arranque queda
  // detrás del launcher; si la app no está al frente, se relanza una vez.
  async resetToLanding() {
    const pkg = await this.driver.findPackage();
    await this.driver.shell(`pm clear ${pkg}`);
    rememberLogin(await this.deviceKey(), null);
    await sleep(1500);
    for (let attempt = 1; ; attempt += 1) {
      await this.driver.launch({ cold: true });
      try {
        const state = await this.waitScreen(['landing'], attempt === 1 ? 25000 : 45000, 'la pantalla de bienvenida');
        await this.rememberProcess();
        return state;
      } catch (error) {
        if (attempt >= 2 || (await this.inForeground())) throw error;
      }
    }
  }

  async requireLoggedOut() {
    const { screen } = await this.state();
    if (screen === 'landing' || screen === 'loginForm') return;
    await this.resetToLanding();
  }

  async login(email, password) {
    const device = await this.deviceKey();
    const current = rememberedLogin(device);
    const sameAccount = Boolean(current) && norm(current) === norm(email);
    let screen;
    if (current && !sameAccount) {
      screen = 'other-account';
    } else {
      screen = await this.waitScreen(['landing', 'loginForm', 'profiles', 'tutorial', 'home'], 45000, 'la pantalla de entrada')
        .then((state) => state.screen)
        .catch((error) => {
          if (/Tiempo agotado/.test(error.message)) return 'stuck';
          throw error;
        });
    }
    if (['profiles', 'tutorial', 'home'].includes(screen) && sameAccount) {
      this.session.loginSkipped = true;
      return;
    }
    if (['profiles', 'tutorial', 'home', 'other-account', 'stuck'].includes(screen)) {
      this.session.loginSwitched = current || 'desconocida';
      await this.resetToLanding();
      screen = 'landing';
    }
    const secret = password ?? process.env.TV_PASSWORD;
    if (!secret) throw new Error('Falta la contraseña: define la cuenta de prueba en el panel o TV_PASSWORD');
    if (screen === 'landing') {
      await this.focusNode((node) => idIs(node, 'signIn_bt'), 'el botón Inicia sesión');
      await this.key('Enter');
      ({ screen } = await this.waitScreen(['loginForm'], 20000, 'el formulario de inicio de sesión'));
    }

    await this.focusNode((node) => idIs(node, 'emailIdText'), 'el campo de correo');
    await this.key('Enter');
    await this.waitScreen(['email'], 15000, 'la pantalla de correo');
    await this.driver.fill(email);
    await this.focusNode((node) => idIs(node, 'next'), 'el botón Siguiente del correo');
    await this.key('Enter');

    const afterEmail = await this.waitScreen(['password', 'loginForm'], 15000, 'la pantalla de contraseña');
    if (afterEmail.screen === 'loginForm') {
      await this.focusNode((node) => idIs(node, 'passwordtext'), 'el campo de contraseña');
      await this.key('Enter');
      await this.waitScreen(['password'], 15000, 'la pantalla de contraseña');
    }
    await this.driver.fill(secret);
    await this.focusNode((node) => idIs(node, 'register'), 'el botón Siguiente de la contraseña');
    await this.key('Enter');

    await this.waitScreen(['loginForm'], 15000, 'el formulario con los datos cargados');
    await this.focusNode((node) => idIs(node, 'login_btn'), 'el botón Siguiente del formulario');
    await this.key('Enter');

    const started = Date.now();
    while (Date.now() - started < 40000) {
      const state = await this.state().catch(() => null);
      if (state && ['profiles', 'tutorial', 'home'].includes(state.screen)) {
        if (password === undefined) rememberLogin(device, email);
        return;
      }
      const message = state?.nodes.map((node) => node.text).find((text) => LOGIN_ERROR.test(text));
      if (message) {
        this.session.loginRejection = message;
        throw new Error(`La app rechazó el inicio de sesión: ${message}`);
      }
      if (state && state.screen === 'loginForm' && Date.now() - started > 15000) {
        this.session.loginRejection = null;
        throw new Error('La app rechazó el inicio de sesión: sigue en el formulario tras 15 s sin mensaje de error');
      }
      await sleep(1000);
    }
    throw new Error('Tiempo agotado esperando la pantalla de perfiles tras iniciar sesión');
  }

  async assertLoginRejected(email, password) {
    await this.requireLoggedOut();
    try {
      await this.login(email, password);
    } catch (error) {
      if (/rechazó el inicio de sesión/.test(error.message)) return;
      throw error;
    }
    throw new Error('La app aceptó una contraseña inválida');
  }

  async chooseProfile(name) {
    const { screen, nodes } = await this.waitScreen(['profiles', 'tutorial', 'home'], 30000, 'la pantalla de perfiles');
    if (screen !== 'profiles') return;
    const names = nodes.filter((node) => idIs(node, 'profile_name')).map((node) => node.text);
    let label;
    if (name == null || isAdminProfile(name)) {
      label = names.find((item) => !/agregar|añadir|nuevo perfil/i.test(item));
      if (!label) throw new Error(`La cuenta no tiene perfiles para elegir (${names.join(', ') || 'ninguno'})`);
    } else {
      const wanted = norm(name);
      label = names.find((item) => norm(item) === wanted) || names.find((item) => norm(item).includes(wanted));
      if (!label) throw new Error(`No existe el perfil "${name}". Perfiles: ${names.join(', ')}`);
    }
    this.session.profile = label;
    await this.focusNode((node) => idIs(node, 'profile_name') && node.text === label, `el perfil ${label}`);
    await this.key('Enter');
    await this.waitScreen(['tutorial', 'home'], 40000, 'la home o el tutorial');
  }

  async passTutorial() {
    const started = Date.now();
    let state = await this.waitScreen(['tutorial', 'home'], 40000, 'la home o el tutorial');
    if (state.screen === 'home') return { shown: false };

    const tutorial = { shown: true, playerView: false, playing: false, audio: false, waitedMs: 0 };
    tutorial.audioBefore = await this.driver.audioPlaying().catch(() => false);
    if (find(state.nodes, 'btnVerTutorial')) {
      await this.focusNode((node) => idIs(node, 'btnVerTutorial'), 'el botón Reproducir tutorial');
      await this.key('Enter');
    }
    const watchStarted = Date.now();
    const watchMs = Number(process.env.TUTORIAL_WAIT_MS || 20000);
    while (Date.now() - watchStarted < watchMs) {
      state = await this.state().catch(() => state);
      tutorial.playerView = tutorial.playerView || state.nodes.some((node) => PLAYER_VIEW.test(node.cls));
      const sessions = await this.driver.playbackState().catch(() => []);
      tutorial.playing = tutorial.playing || sessions.some((item) => item.state === 'playing');
      if (!tutorial.audioBefore) tutorial.audio = tutorial.audio || await this.driver.audioPlaying().catch(() => false);
      if (state.screen === 'home' || state.screen === 'error' || tutorial.playing || tutorial.audio) break;
      await sleep(1500);
    }
    tutorial.waitedMs = Date.now() - watchStarted;
    this.session.tutorial = tutorial;

    if (tutorial.audio || tutorial.playing) {
      const endBy = Date.now() + Number(process.env.TUTORIAL_MAX_MS || 120000);
      while (Date.now() < endBy) {
        await sleep(2000);
        state = await this.state().catch(() => state);
        if (state.screen !== 'tutorial') break;
        const audio = await this.driver.audioPlaying().catch(() => false);
        const sessions = await this.driver.playbackState().catch(() => []);
        if (!audio && !sessions.some((item) => item.state === 'playing')) break;
      }
      tutorial.durationMs = Date.now() - watchStarted;
    }

    if (state.screen !== 'home') {
      await this.focusNode((node) => idIs(node, 'btnAccept'), 'el botón Aceptar del tutorial').catch(() => {});
      await this.key('Enter');
      await this.waitScreen(['home'], 30000, 'la home después del tutorial');
    }
    return { ...tutorial, ms: Date.now() - started };
  }

  assertTutorialVideo() {
    const tutorial = this.session.tutorial;
    if (!tutorial) {
      const error = new Error('El tutorial no se mostró en esta sesión (la app ya estaba en la home)');
      error.skip = true;
      throw error;
    }
    if (!tutorial.playing && !tutorial.audio) {
      throw new Error(`El video del tutorial no se reprodujo en ${Math.round(tutorial.waitedMs / 1000)} s: la pantalla queda en carga con el botón Aceptar (invisible pero con foco)`);
    }
  }

  async goHome() {
    if (!(await this.inForeground())) await this.driver.launch({ cold: false });
    for (let i = 0; i < 6; i += 1) {
      const { screen } = await this.waitScreen(['landing', 'loginForm', 'email', 'password', 'profiles', 'tutorial', 'home', 'exitDialog', 'unknown', 'loading'], 30000, 'la app');
      if (screen === 'home') break;
      if (screen === 'exitDialog' || screen === 'loading') {
        await this.backToHome();
        break;
      }
      if (['landing', 'loginForm', 'email', 'password'].includes(screen)) {
        throw new Error(`No hay sesión iniciada (pantalla ${screen}); inicia sesión antes de ir a la home`);
      }
      if (screen === 'profiles' || screen === 'tutorial') {
        throw new Error(`La app está en ${screen === 'profiles' ? 'la selección de perfil' : 'el tutorial'}, no en la home`);
      }
      if (!(await this.inForeground())) throw new Error('La tecla Atrás sacó a la app del primer plano');
      await this.key('Back');
      await sleep(800);
    }
    // El menú cambia por región: MX empieza en "Inicio", PE en "Catálogo".
    const labels = tabs((await this.waitScreen(['home'], 20000, 'la home')).nodes).map((tab) => tab.label).filter(Boolean);
    await this.goToMenu(labels.find((label) => norm(label) === 'inicio') || labels[0] || 'Inicio');
  }

  // Desde el reproductor (Canales abre la TV en vivo a pantalla completa) una tecla Atrás vuelve a la home;
  // otra más abre "¿Seguro que quieres salir?" con SALIR enfocado, por eso se cancela y nunca se pulsa OK ahí.
  async backToHome(maxBacks = 4) {
    for (let i = 0; i <= maxBacks; i += 1) {
      const state = await this.state().catch(() => null);
      if (state?.screen === 'home') return state;
      if (state?.screen === 'exitDialog') {
        await this.focusNode((node) => idIs(node, 'cancel_btn'), 'el botón Cancelar del diálogo de salida');
        await this.key('Enter');
        await sleep(800);
        continue;
      }
      if (i === maxBacks) break;
      if (!(await this.inForeground())) throw new Error('La tecla Atrás sacó a la app del primer plano');
      await this.key('Back');
      await sleep(1500);
    }
    return this.waitScreen(['home'], 15000, 'la home');
  }

  async goToMenu(name) {
    const { resolveMenuName } = require('../../knowledge/menus');
    let state = await this.waitScreen(['home'], 5000, 'la home').catch(() => null);
    if (!state) state = await this.backToHome();
    for (let i = 0; i < 10 && !/home_tabs_top_menu_\d+$/.test(state.focused?.id || ''); i += 1) {
      await this.key('ArrowUp');
      state = await this.state();
    }
    const region = process.env.REGION || null;
    const matchLabel = (label) => {
      const resolved = resolveMenuName(name, [label, ...tabs(state.nodes).map((tab) => tab.label)], { region, platform: 'androidtv' });
      return resolved && norm(label) === norm(resolved);
    };
    let list = tabs(state.nodes);
    let target = list.find((tab) => matchLabel(tab.label));
    // La barra de pestañas se desplaza: las que no caben no están en la jerarquía hasta llegar a ellas.
    const seen = new Set(list.map((tab) => tab.label).filter(Boolean));
    for (const direction of ['ArrowRight', 'ArrowLeft']) {
      for (let i = 0; !target && i < 16; i += 1) {
        const before = state.focused?.id;
        await this.key(direction);
        state = await this.state();
        if (!/home_tabs_top_menu_\d+$/.test(state.focused?.id || '') || state.focused?.id === before) break;
        list = tabs(state.nodes);
        list.forEach((tab) => tab.label && seen.add(tab.label));
        const resolved = resolveMenuName(name, [...seen], { region, platform: 'androidtv' });
        target = resolved ? list.find((tab) => norm(tab.label) === norm(resolved)) : null;
      }
    }
    if (!target) {
      const unnamed = list.length - list.filter((tab) => tab.label).length;
      throw new Error(`El menú no tiene "${name}" (ni un alias: Claro TV / TV en vivo / Canales…). Con texto: ${[...seen].join(', ')}${unnamed ? `; pestañas solo con imagen (sin descripción accesible)` : ''}`);
    }
    await this.focusNode((node) => node.id === target.container.id, `la pestaña ${target.label}`);
    const started = Date.now();
    await this.key('Enter');
    const loadMs = await this.waitMenuContent(target.container.bounds[3]);
    this.session.menuTimes = { ...(this.session.menuTimes || {}), [target.label]: loadMs };
    return loadMs ?? Date.now() - started;
  }

  async waitMenuContent(tabsBottom, timeoutMs = Number(process.env.MENU_WAIT_MS || 20000)) {
    const started = Date.now();
    await sleep(600);
    while (Date.now() - started < timeoutMs) {
      const { nodes } = await this.state().catch(() => ({ nodes: [] }));
      const content = nodes.filter((node) => node.bounds && node.bounds[1] > tabsBottom && (node.text || node.focusable));
      if (content.length >= 2) return Date.now() - started;
      await sleep(500);
    }
    return null;
  }

  async assertMenuLoad(name, seconds) {
    const loadMs = await this.goToMenu(name);
    const limitMs = Number(seconds) * 1000;
    if (loadMs == null || loadMs > limitMs) {
      throw new Error(`El menú "${name}" tardó ${loadMs == null ? 'más de 20' : (loadMs / 1000).toFixed(1)} s en mostrar contenido (límite ${seconds} s)`);
    }
  }

  async rememberProcess() {
    const pkg = await this.driver.findPackage();
    this.pid = (await this.driver.shell(`pidof ${pkg}`).catch(() => '')).trim() || null;
  }

  async assertAppAlive() {
    const pkg = await this.driver.findPackage();
    const pid = (await this.driver.shell(`pidof ${pkg}`).catch(() => '')).trim() || null;
    const crashes = await this.driver.crashes();
    const problems = [];
    if (!pid) problems.push('la app ya no está corriendo');
    else if (this.pid && pid !== this.pid) problems.push(`la app se reinició (proceso ${this.pid} → ${pid})`);
    if (crashes.fatal.length) problems.push(`crash: ${crashes.fatal[0].trim().slice(0, 160)}`);
    if (crashes.anr.length) problems.push(`la app dejó de responder (ANR): ${crashes.anr[0].trim().slice(0, 160)}`);
    if (problems.length) throw new Error(`La app se cerró o se reinició: ${problems.join('; ')}`);
  }

  async assertNoErrorScreen() {
    const { screen, nodes } = await this.state();
    if (screen === 'error') {
      const title = find(nodes, 'atv_error_title')?.text || '';
      const subtitle = find(nodes, 'atv_error_subtitle')?.text || '';
      throw new Error(`La app muestra la pantalla de error: ${`${title}. ${subtitle}`.replace(/\s+/g, ' ').trim()}`);
    }
  }

  async menuLabels() {
    const { nodes } = await this.waitScreen(['home'], 20000, 'la home');
    return tabs(nodes).map((tab) => tab.label).filter(Boolean);
  }

  async assertMenu(label) {
    const { resolveMenuName } = require('../../knowledge/menus');
    const labels = await this.menuLabels();
    const resolved = resolveMenuName(label, labels, { region: process.env.REGION, platform: 'androidtv' });
    if (!resolved) {
      throw new Error(`El menú principal no tiene "${label}". Tiene: ${labels.join(', ')}`);
    }
  }

  async assertText(text) {
    const screenText = await this.driver.screenText();
    if (!norm(screenText).includes(norm(text))) {
      throw new Error(`No veo "${text}" en pantalla. Textos: ${screenText.slice(0, 200)}`);
    }
  }

  async assertCurrentScreen(name) {
    const { screen } = await this.state();
    if (norm(screen) !== norm(name)) throw new Error(`Se esperaba la pantalla "${name}" y está en "${screen}"`);
  }
}

module.exports = { AndroidTvScreens, screenOf, tabs };
