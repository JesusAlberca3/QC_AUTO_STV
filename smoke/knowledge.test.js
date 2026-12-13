const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  slug,
  screenIdFromHash,
  applyObservation,
  matchScreen,
  findLandmark
} = require('./knowledge');

function catalog() {
  return {
    pageUrlIncludes: 'clarovideo',
    screens: {
      home: {
        hashIncludes: '#/home',
        urlIncludes: 'clarovideo',
        landmarks: {
          inicio: {
            text: 'Inicio',
            selector: 'button.navfocus',
            required: true
          }
        },
        observed: []
      },
      ficha: {
        urlIncludes: 'clarovideo',
        landmarks: {
          'ver-gratis': {
            text: 'VER GRATIS',
            selector: 'button.Watch-name',
            required: true
          }
        },
        observed: []
      }
    }
  };
}

test('normaliza la pantalla y el id', () => {
  assert.equal(slug('Películas'), 'peliculas');
  assert.equal(screenIdFromHash('#/home'), 'home');
  assert.equal(screenIdFromHash('#/movies/12'), 'movies');
});

test('la observación de home no pisa la ficha', () => {
  const knowledge = catalog();
  const observation = {
    capturedAt: '2026-12-02T00:00:00.000Z',
    url: 'http://tv/index.html#/home',
    hash: '#/home',
    title: 'Claro Video',
    elements: [
      { selector: 'button.navfocus', text: 'Inicio', tag: 'button', focused: true }
    ]
  };

  applyObservation(knowledge, 'home', observation);

  assert.equal(knowledge.screens.home.landmarks.inicio.present, true);
  assert.equal(knowledge.screens.home.observed.length, 1);
  assert.equal(knowledge.screens.ficha.landmarks['ver-gratis'].present, undefined);
  assert.equal(matchScreen(knowledge, observation).id, 'home');
  assert.equal(findLandmark(knowledge, 'Películas'), null);
  assert.equal(findLandmark(knowledge, 'inicio').screenId, 'home');
  assert.equal(findLandmark(knowledge, 'VER GRATIS').id, 'ver-gratis');
});
