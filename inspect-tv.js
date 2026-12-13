
const WebSocket = require('ws');

const endpoint =
  'ws://192.168.2.7:9226/devtools/browser/4eb3d428-f78c-4ff5-ab66-eed25d1a57e4';

const ws = new WebSocket(endpoint);
let nextId = 1;

ws.on('open', () => {
  console.log('Conectado al CDP de VIDAA');

  ws.send(JSON.stringify({
    id: nextId++,
    method: 'Target.getTargets'
  }));
});

ws.on('message', (raw) => {
  const message = JSON.parse(raw.toString());

  if (message.error) {
    console.error('Error CDP:', message.error);
    return;
  }

  if (message.result?.targetInfos) {
    console.log('Objetivos encontrados:');

    for (const target of message.result.targetInfos) {
      console.log({
        type: target.type,
        title: target.title,
        url: target.url,
        targetId: target.targetId
      });
    }
  }
});

ws.on('error', (error) => {
  console.error('Error WebSocket:', error.message);
});
