import express from 'express';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import QRCode from 'qrcode';
import { Game } from './game.js';

export const DEFAULT_HOST_PASSCODE = 'saima2026';
const PLAYER_STATE_EVERY_TICKS = 5;
const MAX_BUFFERED_BYTES = 8192;
const MAX_SCREEN_INTERVAL_MS = 250;

export function getPublicUrls({ publicUrl, scheme = 'http', port } = {}) {
  const base = (publicUrl || `${scheme}://localhost:${port}`).replace(/\/$/, '');
  return {
    appUrl: base,
    assistUrl: `${base}/play`,
  };
}

export function compactPlayerState(state) {
  return {
    p: state.phase,
    r: Number(state.remaining.toFixed(2)),
    c: Number(state.countdown.toFixed(2)),
    d: state.demo,
    n: state.round,
    o: state.online,
    h: state.horses.map(horse => [
      Number(horse.distance.toFixed(2)),
      Number(horse.energy.toFixed(1)),
      horse.supporters,
    ]),
    k: state.ranking,
  };
}

function matchesSecret(value, expected) {
  if (typeof value !== 'string') return false;
  const actual = Buffer.from(value);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createApp({ publicUrl, hostPasscode = DEFAULT_HOST_PASSCODE, loadTestToken, tls } = {}) {
  if (typeof hostPasscode !== 'string' || hostPasscode.length === 0) throw new TypeError('比赛口令不能为空');
  if (loadTestToken !== undefined && (typeof loadTestToken !== 'string' || loadTestToken.length < 16)) {
    throw new TypeError('压测令牌至少需要 16 个字符');
  }
  const app = express();
  const server = tls ? createSecureServer(tls, app) : createServer(app);
  const game = new Game();
  const sockets = new Map();
  let screenDelayed = false;
  const publicOrigin = publicUrl && new URL(publicUrl).origin;
  const root = path.dirname(fileURLToPath(import.meta.url));
  const expectedPasscode = Buffer.from(hostPasscode);
  const expectedLoadTestToken = loadTestToken === undefined ? null : Buffer.from(loadTestToken);
  app.disable('x-powered-by');
  app.get('/api/info', (req, res) => {
    const address = server.address();
    const { assistUrl } = getPublicUrls({ publicUrl, port: address.port });
    res.json({ joinUrl: assistUrl, hostMode: true });
  });
  app.get('/api/qr', async (req, res, next) => {
    try {
      const address = server.address();
      const { assistUrl } = getPublicUrls({ publicUrl, port: address.port });
      res.type('png').send(await QRCode.toBuffer(assistUrl, { width: 320, margin: 2 }));
    } catch (error) { next(error); }
  });
  app.get('/play', (req, res) => res.sendFile(path.join(root, 'public/player.html')));
  app.use(express.static(path.join(root, 'public')));
  app.use((error, req, res, next) => {
    console.error('HTTP request failed:', error);
    res.status(500).json({ error: '服务器异常，请联系主持人' });
  });
  const wss = new WebSocketServer({ server, maxPayload: 2048 });
  wss.on('connection', (ws, req) => {
    // Accept native clients without Origin for operational tests; browser requests must be same-origin.
    const { origin, host } = req.headers;
    // A proxy can terminate TLS for the configured public HTTPS address.
    const fromProxy = origin === publicOrigin && origin === `https://${host}`;
    if (origin && !fromProxy && origin !== `${tls ? 'https' : 'http'}://${host}`) {
      ws.close(1008, 'Origin not allowed');
      return;
    }
    const token = req.headers['x-derby-load-test-token'];
    if (token !== undefined && (!expectedLoadTestToken || !matchesSecret(token, expectedLoadTestToken))) {
      ws.close(1008, '未启用压测或令牌无效');
      return;
    }
    let playerId;
    let messages = 0;
    let windowStart = Date.now();
    ws.isPlayer = false;
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    const send = data => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); };
    function disconnect(leave = false) {
      if (!playerId || sockets.get(playerId) !== ws) return;
      game.disconnect(playerId, { leave });
      sockets.delete(playerId);
    }
    if (token !== undefined) send({ type: 'load-test-ready' });
    send({ type: 'state', state: game.snapshot() });
    ws.on('message', raw => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        const now = Date.now();
        if (now - windowStart >= 1000) { messages = 0; windowStart = now; }
        if (++messages > 35) { ws.close(1008, '发送过于频繁'); return; }
        const message = JSON.parse(raw.toString());
        if (!message || typeof message !== 'object') throw new Error('无效消息');
        if (message.type === 'join') {
          if (playerId) throw new Error('已经加入房间');
          if (typeof message.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(message.id)) throw new Error('无效的玩家编号');
          const old = sockets.get(message.id);
          // Only defer new players when the host's 100 ms updates fall behind.
          // Screens and existing sessions can still reconnect and control the race.
          if (screenDelayed && !old && !game.disconnected.has(message.id)) {
            ws.close(1013, '赛场繁忙，请稍后重试');
            return;
          }
          if (old && old !== ws) old.close(1000, '已在其他页面连接');
          const player = game.connect(message.id);
          playerId = message.id;
          ws.isPlayer = true;
          sockets.set(playerId, ws);
          send({ type: 'joined', horse: player.horse });
        } else if (message.type === 'leave') {
          disconnect(true);
          ws.close(1000, '已离开比赛');
        } else if (message.type === 'select') {
          game.select(playerId, message.horse);
          send({ type: 'selected', horse: message.horse });
        } else if (message.type === 'boost') {
          if (game.boost(playerId, now)) send({ type: 'boosted' });
        } else if (message.type === 'control') {
          if (!matchesSecret(message.passcode, expectedPasscode)) throw new Error('比赛口令错误');
          if (message.action === 'start') game.start();
          else if (message.action === 'reset') game.reset();
          else if (message.action === 'configure') game.configure(message.duration, message.demo);
          else throw new Error('无效的主持人操作');
          broadcast(true);
        } else throw new Error('未知消息类型');
      } catch (error) { send({ type: 'error', message: error.message }); }
    });
    ws.on('close', () => disconnect());
    ws.on('error', error => console.error('WebSocket connection error:', error.message));
  });
  function broadcast(sendPlayers = false) {
    const snapshot = game.snapshot();
    const screenMessage = JSON.stringify({ type: 'state', state: snapshot });
    for (const ws of wss.clients) {
      if (!ws.isPlayer && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < MAX_BUFFERED_BYTES) {
        ws.send(screenMessage);
      }
    }
    if (sendPlayers) {
      const playerMessage = JSON.stringify({ type: 'player-state', state: compactPlayerState(snapshot) });
      for (const ws of sockets.values()) {
        if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < MAX_BUFFERED_BYTES) {
          ws.send(playerMessage);
        }
      }
    }
  }
  let last = performance.now();
  let broadcastTick = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    screenDelayed = now - last > MAX_SCREEN_INTERVAL_MS;
    game.tick((now - last) / 1000);
    last = now;
    broadcast(++broadcastTick % PLAYER_STATE_EVERY_TICKS === 0);
  }, 100);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else { ws.alive = false; ws.ping(); }
    }
  }, 15000);
  async function close() {
    clearInterval(timer);
    clearInterval(heartbeat);
    for (const ws of wss.clients) ws.terminate();
    await new Promise(resolve => wss.close(resolve));
    await new Promise(resolve => server.close(resolve));
  }
  return { server, game, close };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3108);
  const addresses = Object.entries(networkInterfaces())
    .filter(([name]) => !/utun|bridge|docker/.test(name))
    .flatMap(([, entries]) => entries)
    .filter(entry => entry.family === 'IPv4' && !entry.internal);
  const ip = addresses[0]?.address || 'localhost';
  const tls = process.env.TLS_CERT && process.env.TLS_KEY
    ? { cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) } : undefined;
  const scheme = tls ? 'https' : 'http';
  const publicUrl = process.env.PUBLIC_URL || `${scheme}://${ip}:${port}`;
  const hostPasscode = process.env.MATCH_PASSCODE || DEFAULT_HOST_PASSCODE;
  const instance = createApp({ publicUrl, tls, hostPasscode, loadTestToken: process.env.DERBY_LOAD_TEST_TOKEN });
  instance.server.listen(port, '0.0.0.0', () => {
    const { appUrl, assistUrl } = getPublicUrls({ publicUrl, scheme, port });
    console.log(`\n小羊快跑 · 金羊迎春\n主持人模式入口: ${appUrl}\n助力模式入口（二维码）: ${assistUrl}\n`);
    if (!tls) console.log('HTTP 模式：手机点击助力可用；摇动传感器通常需要可信 HTTPS。');
  });
  instance.server.on('error', error => { console.error('无法启动服务器:', error.message); process.exitCode = 1; instance.close(); });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => instance.close().then(() => process.exit(0)));
}
