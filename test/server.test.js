import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createApp, getPublicUrls } from '../server.js';

function inbox(ws) {
  const queue = [], waiters = [];
  ws.on('message', raw => {
    const message = JSON.parse(raw);
    const index = waiters.findIndex(w => w.predicate(message));
    if (index >= 0) {
      const waiter = waiters.splice(index, 1)[0];
      clearTimeout(waiter.timer); waiter.resolve(message);
    } else {
      queue.push(message);
      if (queue.length > 50) queue.shift();
    }
  });
  return predicate => {
    const index = queue.findIndex(predicate);
    if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, timer: setTimeout(() => {
        waiters.splice(waiters.indexOf(waiter), 1); reject(new Error('Message timeout'));
      }, 5000) };
      waiters.push(waiter);
    });
  };
}

test('deployment URLs expose the public host address and assist-mode entry', () => {
  assert.deepEqual(getPublicUrls({
    publicUrl: 'https://nianhuisaima1.react.mobi/',
    adminKey: '0123456789abcdef',
  }), {
    hostUrl: 'https://nianhuisaima1.react.mobi/?host=0123456789abcdef',
    assistUrl: 'https://nianhuisaima1.react.mobi/play',
  });
});

test('LAN QR, host authorization and 200 simultaneous player connections', { timeout: 25000 }, async t => {
  const instance = createApp({ publicUrl: 'http://192.168.1.8:3000' });
  await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
  t.after(() => instance.close());
  const port = instance.server.address().port, base = `http://127.0.0.1:${port}`;
  const info = await (await fetch(`${base}/api/info`)).json();
  assert.equal(info.joinUrl, 'http://192.168.1.8:3000/play'); assert.equal(info.host, false);
  assert.match(await (await fetch(`${base}/`)).text(), /助力模式入口/);
  assert.match(await (await fetch(`${base}/play`)).text(), /进入助力模式/);
  const qr = await fetch(`${base}/api/qr`);
  assert.equal(qr.headers.get('content-type'), 'image/png'); assert.ok((await qr.arrayBuffer()).byteLength > 1000);
  const auth = await fetch(`${base}/?host=${instance.adminKey}`, { redirect: 'manual' });
  assert.equal(auth.status, 302);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const host = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Cookie: cookie } }), hostInbox = inbox(host);
  await once(host, 'open');
  const players = await Promise.all(Array.from({ length: 200 }, async (_, i) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`), receive = inbox(ws);
    await once(ws, 'open');
    ws.send(JSON.stringify({ type: 'join', id: randomUUID() }));
    await receive(m => m.type === 'joined');
    ws.send(JSON.stringify({ type: 'select', horse: i % 6 }));
    await receive(m => m.type === 'selected');
    return { ws, receive };
  }));
  assert.equal(instance.game.snapshot().online, 200);
  assert.equal(instance.game.snapshot().horses.reduce((sum, h) => sum + h.supporters, 0), 200);
  players[0].ws.send(JSON.stringify({ type: 'control', action: 'start' }));
  assert.match((await players[0].receive(m => m.type === 'error')).message, /主持人/);
  host.send(JSON.stringify({ type: 'control', action: 'configure', duration: 10, demo: false }));
  await hostInbox(m => m.type === 'state' && m.state.duration === 10);
  host.send(JSON.stringify({ type: 'control', action: 'start' }));
  await hostInbox(m => m.type === 'state' && m.state.phase === 'countdown');
  instance.game.tick(5);
  for (let pulse = 0; pulse < 8; pulse++) {
    await Promise.all(players.map(async ({ ws, receive }) => {
      ws.send(JSON.stringify({ type: 'boost' }));
      await receive(m => m.type === 'boosted');
    }));
    if (pulse < 7) await new Promise(resolve => setTimeout(resolve, 140));
  }
  assert.equal(instance.game.horses.reduce((sum, h) => sum + h.boosts, 0), 1600);
  assert.ok(instance.game.horses.every(h => h.energy <= 100));
  instance.game.tick(10);
  await hostInbox(m => m.type === 'state' && m.state.phase === 'finished');
  const snapshot = instance.game.snapshot();
  assert.equal(snapshot.remaining, 0);
  for (let i = 1; i < 6; i++) assert.ok(snapshot.horses[snapshot.ranking[i - 1]].distance >= snapshot.horses[snapshot.ranking[i]].distance);
});
