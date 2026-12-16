const test = require('node:test');
const assert = require('node:assert/strict');
const { parseList, suggest } = require('./vpn');

const SCUTIL = `Available network connection services in the current set (*=enabled):
* (Disconnected)   5700168A-3F17-44F0-B87D-9B69610E9A5B PPP --> L2TP       "SV_OPE"                         [PPP:L2TP]
* (Connected)      2A97274E-09E7-4388-9013-88FB54775F6C PPP --> L2TP       "PE_PROD"                        [PPP:L2TP]
* (Disconnected)   9E8537A2-CEE4-4057-B635-5E9134F1D6E0 PPP --> L2TP       "PE_IPTV"                        [PPP:L2TP]
* (Disconnected)   E05D4456-2F2E-445E-9A1A-42EDAC93AA24 PPP --> L2TP       "GT _PROD"                       [PPP:L2TP]
* (Disconnected)   B3950B27-0EC7-4958-800D-83B0EAEBD8B9 PPP --> MT65xx Preloader "MT65xx Preloader"               [PPP:Modem]
* (Disconnected)   01B46A69-5C58-4997-A90E-80EAB4680F94 PPP --> L2TP       "AUP_UAT_BERC"                   [PPP:L2TP]
* (Disconnected)   11B46A69-5C58-4997-A90E-80EAB4680F94 PPP --> L2TP       "Chile IPTV"                     [PPP:L2TP]
`;

test('parseList lee las VPN de scutil con región, ambiente y estado, sin módems', () => {
  const vpns = parseList(SCUTIL);
  assert.deepEqual(vpns.map((vpn) => vpn.nombre), ['Chile IPTV', 'GT _PROD', 'PE_IPTV', 'PE_PROD', 'SV_OPE', 'AUP_UAT_BERC']);
  assert.equal(vpns[0].region, 'CL');
  assert.equal(vpns[0].ambiente, 'IPTV');
  const pe = vpns.find((vpn) => vpn.nombre === 'PE_PROD');
  assert.equal(pe.region, 'PE');
  assert.equal(pe.ambiente, 'PROD');
  assert.equal(pe.conectada, true);
  assert.equal(pe.estado, 'conectada');
  assert.equal(vpns.find((vpn) => vpn.nombre === 'GT _PROD').ambiente, 'PROD');
  assert.equal(vpns.find((vpn) => vpn.nombre === 'AUP_UAT_BERC').region, null);
});

test('suggest elige la VPN por región y ambiente del Gherkin', () => {
  const vpns = parseList(SCUTIL);
  assert.equal(suggest(vpns, 'PE', 'PROD').nombre, 'PE_PROD');
  assert.equal(suggest(vpns, 'PE', 'IPTV').nombre, 'PE_IPTV');
  assert.equal(suggest(vpns, 'SV', null).nombre, 'SV_OPE');
  assert.equal(suggest(vpns, 'NI', 'PROD'), null);
});

test('vpnKey / findIn igualan guiones, espacios y espacios finales', () => {
  const { vpnKey, findIn, parseList: parse } = require('./vpn');
  assert.equal(vpnKey('ECUADOR_BERC '), vpnKey('ECUADOR BERC'));
  assert.equal(vpnKey('ECUADOR_BERC'), vpnKey('ecuador-berc'));
  const vpns = parse(`* (Connected)      5E9BE8C3-B2EE-4D1F-813E-821000C4F5A4 PPP --> L2TP       "ECUADOR_BERC "                 [PPP:L2TP]
`);
  assert.equal(vpns[0].region, 'EC');
  assert.equal(vpns[0].ambiente, 'BERC');
  assert.equal(findIn(vpns, 'ECUADOR BERC').nombre, 'ECUADOR_BERC ');
  assert.equal(findIn(vpns, 'ECUADOR_BERC').nombre, 'ECUADOR_BERC ');
});

test('parsePppdStart lee la hora de arranque del pppd de esa VPN', () => {
  const { parsePppdStart } = require('./vpn');
  const ps = [
    '  100 Sat Dec 12 18:00:00 2026     /usr/sbin/cfprefsd',
    '42770 Sat Dec 12 20:50:13 2026     pppd serviceid 2A97274E-09E7-4388-9013-88FB54775F6C controlled'
  ].join('\n');
  const date = parsePppdStart(ps, '2A97274E-09E7-4388-9013-88FB54775F6C');
  assert.equal(date.getFullYear(), 2026);
  assert.equal(date.getHours(), 20);
  assert.equal(date.getMinutes(), 50);
  assert.equal(parsePppdStart(ps, 'OTRA'), null);
});
