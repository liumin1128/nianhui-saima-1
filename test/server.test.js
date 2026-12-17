import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { Game } from '../game.js';
import { compactPlayerState, createApp, getPublicUrls } from '../server.js';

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

test('deployment URLs expose the host screen and assist-mode entry', () => {
  assert.deepEqual(getPublicUrls({
    publicUrl: 'https://nianhuisaima1.react.mobi/',
  }), {
    appUrl: 'https://nianhuisaima1.react.mobi',
    assistUrl: 'https://nianhuisaima1.react.mobi/play',
  });
});

test('compact player state keeps only dynamic fields', () => {
  const game = new Game();
  for (let index = 0; index < 300; index++) game.connect(randomUUID());
  game.start();
  game.tick(6);
  const full = JSON.stringify({ type: 'state', state: game.snapshot() });
  const compact = JSON.stringify({ type: 'player-state', state: compactPlayerState(game.snapshot()) });
  assert.ok(Buffer.byteLength(compact) < Buffer.byteLength(full) * .5);
  assert.deepEqual(Object.keys(compactPlayerState(game.snapshot())).sort(), ['c', 'd', 'h', 'k', 'n', 'o', 'p', 'r']);
});

test('proxied HTTPS clients must use the configured public origin and matching host', async t => {
  const publicUrl = 'https://race.example.com';
  const instance = createApp({ publicUrl });
  await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
  t.after(() => instance.close());
  const url = `ws://127.0.0.1:${instance.server.address().port}`;
  const ws = new WebSocket(url, { origin: publicUrl, headers: { Host: 'race.example.com' } });
  const [message] = await once(ws, 'message');
  assert.equal(JSON.parse(message).type, 'state');
  for (const [origin, Host] of [[publicUrl, 'elsewhere.example.com'], ['https://elsewhere.example.com', 'race.example.com']]) {
    const rejected = new WebSocket(url, { origin, headers: { Host } });
    assert.equal((await once(rejected, 'close'))[0], 1008);
  }
});

test('screen receives full 10Hz state while players receive compact throttled state', { timeout: 5000 }, async t => {
  const instance = createApp({ hostPasscode: 'test-passcode' });
  await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
  t.after(() => instance.close());
  const port = instance.server.address().port;
  const screen = new WebSocket(`ws://127.0.0.1:${port}`);
  const player = new WebSocket(`ws://127.0.0.1:${port}`), playerInbox = inbox(player);
  const screenMessages = [], playerMessages = [];
  screen.on('message', raw => screenMessages.push(JSON.parse(raw)));
  player.on('message', raw => playerMessages.push({ type: JSON.parse(raw).type, bytes: raw.length }));
  await Promise.all([once(screen, 'open'), once(player, 'open')]);
  player.send(JSON.stringify({ type: 'join', id: randomUUID() }));
  await playerInbox(message => message.type === 'joined');
  await new Promise(resolve => setTimeout(resolve, 350));
  screenMessages.length = 0; playerMessages.length = 0;
  await new Promise(resolve => setTimeout(resolve, 850));
  const screenStates = screenMessages.filter(message => message.type === 'state');
  const playerStates = playerMessages.filter(message => message.type === 'player-state');
  assert.ok(screenStates.length >= 3);
  assert.ok(playerStates.length >= 1 && playerStates.length <= 4);
  assert.equal(playerMessages.filter(message => message.type === 'state').length, 0);
});

test('load test opt-in requires the configured token and preserves ordinary connections', { timeout: 5000 }, async t => {
  const token = randomUUID();
  for (const [loadTestToken, header, expected] of [
    [undefined, token, 'rejected'],
    [token, randomUUID(), 'rejected'],
    [token, token, 'load-test-ready'],
    [token, undefined, 'state'],
  ]) {
    const instance = createApp({ loadTestToken });
    await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
    t.after(() => instance.close());
    const headers = header === undefined ? {} : { 'x-derby-load-test-token': header };
    const ws = new WebSocket(`ws://127.0.0.1:${instance.server.address().port}`, { headers });
    if (expected === 'rejected') {
      const [code] = await once(ws, 'close');
      assert.equal(code, 1008);
    } else {
      const [message] = await once(ws, 'message');
      assert.equal(JSON.parse(message).type, expected);
    }
  }
});

test('mid-race join, team change, reconnect and voluntary leave keep the host running', { timeout: 10000 }, async t => {
  const passcode = 'test-passcode';
  const instance = createApp({ hostPasscode: passcode });
  await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
  t.after(() => instance.close());
  const url = `ws://127.0.0.1:${instance.server.address().port}`;
  const host = new WebSocket(url), hostInbox = inbox(host);
  await once(host, 'open');
  host.send(JSON.stringify({ type: 'control', action: 'start', passcode }));
  await hostInbox(m => m.state?.phase === 'countdown');
  instance.game.tick(6);
  const id = randomUUID();
  async function join(expectedHorse) {
    const ws = new WebSocket(url), receive = inbox(ws);
    await once(ws, 'open');
    ws.send(JSON.stringify({ type: 'join', id }));
    assert.equal((await receive(m => m.type === 'joined')).horse, expectedHorse);
    return { ws, receive };
  }
  const { ws, receive } = await join(null);
  ws.send(JSON.stringify({ type: 'select', horse: 1 }));
  await receive(m => m.type === 'selected' && m.horse === 1);
  ws.send(JSON.stringify({ type: 'boost' }));
  await receive(m => m.type === 'boosted');
  ws.send(JSON.stringify({ type: 'select', horse: 4 }));
  await receive(m => m.type === 'selected' && m.horse === 4);
  const before = await hostInbox(m => m.state?.horses[4].supporters === 1);
  assert.equal(before.state.horses[1].supporters, 0);
  ws.close();
  await once(ws, 'close');
  const reconnected = await join(4);
  reconnected.ws.send(JSON.stringify({ type: 'leave' }));
  assert.equal((await once(reconnected.ws, 'close'))[0], 1000);
  const after = await hostInbox(m => m.state?.online === 0 && m.state.elapsed > before.state.elapsed);
  assert.equal(after.state.phase, 'racing');
  assert.equal(after.state.horses[1].boosts, 1);
  assert.equal(after.state.horses[4].supporters, 0);
  await join(null);
  host.send(JSON.stringify({ type: 'control', action: 'reset', passcode }));
  await hostInbox(m => m.state?.phase === 'lobby' && m.state.round === 1);
});

test('LAN QR, passcode-protected controls and 200 simultaneous player connections', { timeout: 25000 }, async t => {
  const instance = createApp({ publicUrl: 'http://192.168.1.8:3000', hostPasscode: 'test-passcode' });
  await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
  t.after(() => instance.close());
  const port = instance.server.address().port, base = `http://127.0.0.1:${port}`;
  const info = await (await fetch(`${base}/api/info`)).json();
  assert.equal(info.joinUrl, 'http://192.168.1.8:3000/play'); assert.equal(info.hostMode, true);
  assert.match(await (await fetch(`${base}/`)).text(), /助力模式入口/);
  assert.match(await (await fetch(`${base}/`)).text(), /host-passcode/);
  assert.match(await (await fetch(`${base}/play`)).text(), /进入助力模式/);
  const qr = await fetch(`${base}/api/qr`);
  assert.equal(qr.headers.get('content-type'), 'image/png'); assert.ok((await qr.arrayBuffer()).byteLength > 1000);
  const host = new WebSocket(`ws://127.0.0.1:${port}`), hostInbox = inbox(host);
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
  players[0].ws.send(JSON.stringify({ type: 'control', action: 'start', passcode: 'wrong-passcode' }));
  assert.match((await players[0].receive(m => m.type === 'error')).message, /口令/);
  assert.equal(instance.game.snapshot().phase, 'lobby');
  host.send(JSON.stringify({ type: 'control', action: 'configure', duration: 10, demo: false, passcode: 'test-passcode' }));
  await hostInbox(m => m.type === 'state' && m.state.duration === 10);
  host.send(JSON.stringify({ type: 'control', action: 'start', passcode: 'test-passcode' }));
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
