const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PRICE, brokenReasons } = require('./content');
const { playerErrors } = require('./har');

test('reconoce precios con moneda', () => {
  assert.equal('ALQUILAR $ 99'.match(PRICE)[0], '$ 99');
  assert.equal('Comprar ARS 1.299,00'.match(PRICE)[0], 'ARS 1.299,00');
  assert.equal('US$4.99 por 48 h'.match(PRICE)[0], 'US$4.99');
  assert.equal('Reproducir'.match(PRICE), null);
});

test('detecta textos rotos', () => {
  assert.deepEqual(brokenReasons('Título undefined'), ['undefined']);
  assert.deepEqual(brokenReasons('Duración NaN min'), ['NaN']);
  assert.deepEqual(brokenReasons('[object Object]'), ['objeto']);
  assert.deepEqual(brokenReasons('El próximo partido será el día @nextMatch'), ['plantilla']);
  assert.deepEqual(brokenReasons('PelÃ­culas'), ['codificacion']);
  assert.deepEqual(brokenReasons('search_default_placeHolder_textfield'.toLowerCase()), ['clave-sin-traducir']);
});

test('no marca textos sanos', () => {
  for (const text of ['Películas', 'Guerra de Novias', '+7 Años', '1 h 25 min', '@hotmail.com', 'ACCIÓN Y AVENTURA', 'null_island'.toUpperCase()]) {
    assert.deepEqual(brokenReasons(text), [], text);
  }
});

test('saca el código de error de Youbora y Bitmovin', () => {
  const entries = [
    {
      startedDateTime: '2026-12-02T00:00:00.000Z',
      request: {
        url: 'https://c40.youboranqs01.com/error?errorCode=3011&msg=DRM_FAILED&player=bitmovin',
        queryString: [
          { name: 'errorCode', value: '3011' },
          { name: 'msg', value: 'DRM_FAILED' },
          { name: 'player', value: 'bitmovin' }
        ]
      }
    },
    {
      startedDateTime: '2026-12-02T00:00:01.000Z',
      request: {
        url: 'https://analytics-ingress-global.bitmovin.com/analytics/error',
        queryString: [],
        postData: { text: JSON.stringify({ errorCode: 3011, errorMessage: 'DRM key failed', impressionId: 'x' }) }
      }
    }
  ];
  const reports = playerErrors(entries);
  assert.equal(reports.length, 2);
  assert.equal(reports[0].errorCode, '3011');
  assert.equal(reports[0].msg, 'DRM_FAILED');
  assert.equal(reports[1].errorCode, 3011);
  assert.equal(reports[1].errorMessage, 'DRM key failed');
  assert.equal(reports[1].impressionId, undefined);
});
