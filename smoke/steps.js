const { loginEmail } = require('./account');

// Plataformas donde el paso funciona. Sin "on", el paso lee el DOM (VIDAA / webOS).
const DOM = ['vidaa', 'webos', 'tizen'];
const BOTH = ['vidaa', 'androidtv', 'webos', 'tizen'];
const ANDROID = ['androidtv'];
const CDP_OR_ANDROID_FIRST_PROFILE = ['androidtv', 'vidaa', 'webos', 'tizen'];

const steps = [
  {
    pattern: /^(?:que )?el DevTools de la TV está disponible(?: en el puerto (\d+))?$/i,
    run: (session, port) => session.connect(port ? Number(port) : undefined)
  },
  {
    pattern: /^la página de Claro Video está abierta$/i,
    run: (session) => session.openPage()
  },
  {
    pattern: /^(?:que )?el dispositivo Android TV está conectado$/i,
    on: ANDROID,
    run: (session) => {
      if (session.platform !== 'androidtv') throw new Error('Este feature es de Android TV: ejecútalo con PLATFORM=androidtv (npm run android:smoke)');
      return session.connect();
    }
  },
  {
    pattern: /^la app de Claro Video está abierta$/i,
    on: ANDROID,
    run: (session) => session.openApp()
  },
  {
    pattern: /^el menú "([^"]*)" carga en menos de (\d+) segundos?$/i,
    on: ANDROID,
    run: (session, name, seconds) => session.assertMenuLoad(name, Number(seconds))
  },
  {
    pattern: /^la app no se cerró ni se reinició$/i,
    on: ANDROID,
    run: (session) => session.assertAppAlive()
  },
  {
    pattern: /^no aparece la pantalla de error$/i,
    on: ANDROID,
    run: (session) => session.assertNoErrorScreen()
  },
  {
    pattern: /^la pantalla actual es "([^"]*)"$/i,
    on: ANDROID,
    run: (session, name) => session.assertCurrentScreen(name)
  },
  {
    pattern: /^inicio la traza(?: de DevTools)?$/i,
    on: BOTH,
    run: (session) => session.startTrace()
  },
  {
    pattern: /^la página tiene título$/i,
    run: (session) => session.assertTitle()
  },
  {
    pattern: /^la dirección contiene "([^"]*)"$/i,
    run: (session, fragment) => session.assertUrlIncludes(fragment)
  },
  {
    pattern: /^la ruta contiene "([^"]*)"$/i,
    run: (session, fragment) => session.assertUrlIncludes(fragment)
  },
  {
    pattern: /^veo el texto "([^"]*)"$/i,
    on: BOTH,
    run: (session, text) => session.assertText(text)
  },
  {
    pattern: /^el punto de conocimiento "([^"]*)" es visible$/i,
    run: (session, token) => session.assertLandmark(token)
  },
  {
    pattern: /^actualizo el conocimiento de la pantalla "([^"]*)"$/i,
    run: (session, screenId) => session.updateScreen(screenId)
  },
  {
    pattern: /^la pantalla "([^"]*)" está presente$/i,
    run: (session, screenId) => session.assertScreen(screenId)
  },
  {
    pattern: /^el texto "([^"]*)" queda como punto "([^"]*)"$/i,
    run: (session, text, id) => session.remember(text, id)
  },
  {
    pattern: /^pulso el punto de conocimiento "([^"]*)"$/i,
    run: (session, token) => session.pressLandmark(token)
  },
  {
    pattern: /^pulso la tecla "([^"]*)"$/i,
    on: BOTH,
    run: (session, key) => session.pressKey(key)
  },
  {
    pattern: /^espero (\d+) segundos?$/i,
    on: BOTH,
    run: (session, seconds) => session.waitSeconds(Number(seconds))
  },
  {
    pattern: /^grabo (?:video de )?la pantalla$/i,
    on: BOTH,
    run: (session) => session.startRecording()
  },
  {
    pattern: /^tomo una captura "([^"]*)"$/i,
    on: BOTH,
    run: (session, name) => session.namedShot(name)
  },
  {
    pattern: /^(?:estoy en|vuelvo a) la home$/i,
    on: BOTH,
    run: (session) => session.goHome()
  },
  {
    pattern: /^navego al menú "([^"]*)"$/i,
    on: BOTH,
    run: (session, name) => session.goToMenu(name)
  },
  {
    pattern: /^sintonizo el canal "?(\d+)"?$/i,
    run: (session, number) => session.tuneChannel(number)
  },
  {
    pattern: /^la reproducción avanza durante (\d+) segundos?$/i,
    run: (session, seconds) => session.assertPlayback(Number(seconds))
  },
  {
    pattern: /^analizo la reproducción durante (\d+) segundos?$/i,
    run: (session, seconds) => session.checkPlayback(Number(seconds))
  },
  {
    pattern: /^abro el primer título de la sección$/i,
    run: (session) => session.openFirstTitle()
  },
  {
    pattern: /^abro el título "([^"]*)"$/i,
    run: (session, name) => session.openTitle(name)
  },
  {
    pattern: /^la ficha tiene título, año, duración, clasificación y sinopsis$/i,
    run: (session) => session.assertFichaComplete()
  },
  {
    pattern: /^la ficha muestra un precio$/i,
    run: (session) => session.assertFichaHasPrice()
  },
  {
    pattern: /^el precio de la ficha es "([^"]*)"$/i,
    run: (session, price) => session.assertFichaPrice(price)
  },
  {
    pattern: /^la ficha tiene el botón "([^"]*)"$/i,
    run: (session, label) => session.assertFichaButton(label)
  },
  {
    pattern: /^reviso las fichas de los primeros (\d+) títulos$/i,
    run: (session, count) => session.reviewTitles(Number(count))
  },
  {
    pattern: /^la pantalla no tiene textos rotos$/i,
    run: (session) => session.assertNoBrokenText()
  },
  {
    pattern: /^las imágenes de la pantalla cargaron$/i,
    run: (session) => session.assertImagesLoaded()
  },
  {
    pattern: /^reproduzco el título$/i,
    run: (session) => session.play()
  },
  {
    pattern: /^abro el buscador$/i,
    run: (session) => session.goToSearch()
  },
  {
    pattern: /^busco "([^"]*)"$/i,
    run: (session, query) => session.search(query)
  },
  {
    pattern: /^la búsqueda trae al menos (\d+) resultados?$/i,
    run: (session, count) => session.assertSearchResults(Number(count))
  },
  {
    pattern: /^la búsqueda trae "([^"]*)"$/i,
    run: (session, title) => session.assertSearchContains(title)
  },
  {
    pattern: /^la búsqueda no trae resultados$/i,
    run: (session) => session.assertSearchEmpty()
  },
  {
    pattern: /^inicio sesión con "([^"]*)"$/i,
    on: BOTH,
    run: (session, email) => session.login(loginEmail(email))
  },
  {
    pattern: /^inicio sesión con "([^"]*)" y una contraseña inválida$/i,
    on: BOTH,
    run: (session, email) => session.assertLoginRejected(loginEmail(email), 'Invalida999')
  },
  {
    pattern: /^entro con el perfil "([^"]*)"$/i,
    on: BOTH,
    run: (session, name) => session.chooseProfile(name)
  },
  {
    pattern: /^entro con el primer perfil$/i,
    on: CDP_OR_ANDROID_FIRST_PROFILE,
    run: (session) => session.chooseProfile(null)
  },
  {
    pattern: /^paso el tutorial si aparece$/i,
    on: BOTH,
    run: (session) => session.passTutorial()
  },
  {
    pattern: /^el tutorial muestra su video$/i,
    on: BOTH,
    run: (session) => session.assertTutorialVideo()
  },
  {
    pattern: /^el menú principal tiene "([^"]*)"$/i,
    on: BOTH,
    run: (session, label) => session.assertMenu(label)
  },
  {
    pattern: /^estoy en la pantalla de entrada$/i,
    on: BOTH,
    run: (session) => session.requireLoggedOut()
  },
  {
    pattern: /^abro un título incluido$/i,
    run: (session) => session.openIncludedTitle()
  },
  {
    pattern: /^abro un título de renta$/i,
    run: (session) => session.openRentalTitle()
  },
  {
    pattern: /^rento el título$/i,
    run: (session) => session.rent()
  }
];

function stepFor(text) {
  return steps.find((step) => step.pattern.test(text)) || null;
}

function defined(text) {
  return Boolean(stepFor(text));
}

function platformsOf(step) {
  return step.on || DOM;
}

// null si el paso funciona en la plataforma; si no, el motivo para el reporte.
function missingOn(text, platform) {
  const step = stepFor(text);
  if (!step) return 'el robot todavía no tiene este paso';
  if (!platformsOf(step).includes(platform)) return `existe para ${platformsOf(step).join(', ')}, todavía no para ${platform}`;
  return null;
}

// Pasos de conexión exclusivos de una plataforma. DevTools es compartido VIDAA/webOS → null.
const PLATFORM_STEPS = {
  androidtv: [/el dispositivo Android TV está conectado/i]
};
const CDP_CONNECT = [/DevTools de la TV está disponible/i, /la página de Claro Video está abierta/i];

function platformOfStep(text) {
  if (CDP_CONNECT.some((re) => re.test(text))) return null;
  return Object.keys(PLATFORM_STEPS).find((platform) => PLATFORM_STEPS[platform].some((re) => re.test(text))) || null;
}

function hasConnectStep(steps, platform) {
  if (platform === 'androidtv') {
    return steps.some((step) => /dispositivo Android TV está conectado/i.test(step.text));
  }
  if (platform === 'vidaa' || platform === 'webos' || platform === 'tizen') {
    return steps.some((step) => /DevTools de la TV está disponible/i.test(step.text));
  }
  return false;
}

async function runStep(session, text) {
  const step = stepFor(text);
  if (!step) throw Object.assign(new Error(`Paso sin definición: ${text}`), { pending: true });
  const match = text.match(step.pattern);
  await step.run(session, ...match.slice(1));
}

module.exports = {
  steps,
  defined,
  missingOn,
  platformOfStep,
  hasConnectStep,
  runStep
};
