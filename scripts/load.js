// Run only against an explicitly authorized isolated instance.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { WebSocket } from 'ws';

const RATE = 3;
const INTERVAL = 1000 / RATE;
const MIN_SEND_GAP = 250;
const ENTRY_TIMEOUT = 15000;
const BOOST = JSON.stringify({ type: 'boost' });

function options() {
  const { values } = parseArgs({
    options: {
      url: { type: 'string' },
      players: { type: 'string', default: '200' },
      seconds: { type: 'string', default: '60' },
      rounds: { type: 'string', default: '1' },
    },
  });
  if (!values.url) throw new Error('请用 --url 指定已启用压测的隔离实例根地址');
  const url = new URL(values.url);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('--url 必须是 HTTPS 根地址（本机回环地址可用 HTTP），不要附带路径、参数或凭据');
  }
  const { DERBY_LOAD_TEST_TOKEN: token, MATCH_PASSCODE: passcode } = process.env;
  if (!token || token.length < 16 || !passcode) {
    throw new Error('请设置隔离实例的 DERBY_LOAD_TEST_TOKEN（至少 16 个字符）和 MATCH_PASSCODE');
  }
  function integer(name, min, max) {
    const value = Number(values[name]);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`--${name} 必须是 ${min}–${max} 的整数`);
    }
    return value;
  }
  const origin = url.origin;
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    url, origin, token, passcode,
    count: integer('players', 1, 300),
    seconds: integer('seconds', 5, 60),
    rounds: integer('rounds', 1, 3),
  };
}

function p95(samples) {
  if (!samples.length) return null;
  return [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1];
}

async function run({ url, origin, token, passcode, count, seconds, rounds }) {
  const abort = new AbortController();
  const { signal } = abort;
  const sockets = [];
  const players = [];
  const probeCount = Math.min(5, count);
  let state, requireFullRoom = false, activeWindow;
  const latencies = [];
  const interrupt = () => abort.abort(new Error('压测已中止'));
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);

  function connect(label, receive) {
    const socket = new WebSocket(url, {
      origin, headers: { 'x-derby-load-test-token': token }, handshakeTimeout: 5000, maxPayload: 16384,
    });
    sockets.push(socket);
    let authorized = false;
    const fail = message => abort.abort(new Error(`${label}：${message}`));
    socket.on('error', error => fail(error.message));
    socket.once('close', (code, reason) => fail(`连接关闭 (${code}) ${reason.toString()}`));
    socket.on('message', raw => {
      if (signal.aborted) return;
      try {
        const message = JSON.parse(raw);
        if (message.type === 'load-test-ready') { authorized = true; return; }
        if (!authorized) throw new Error('目标未确认启用压测，未发送测试操作');
        if (message.type === 'error') throw new Error(message.message);
        receive(message, socket);
      } catch (error) { fail(error.message); }
    });
    return socket;
  }

  async function waitFor(predicate, message, timeout = 5000) {
    const deadline = performance.now() + timeout;
    for (;;) {
      signal.throwIfAborted();
      if (predicate()) return;
      if (performance.now() >= deadline) throw new Error(message);
      await delay(25, undefined, { signal });
    }
  }

  function send(socket, data) {
    signal.throwIfAborted();
    if (socket.readyState !== WebSocket.OPEN) throw new Error('连接不可用，无法继续发送');
    socket.send(data);
  }

  try {
    const host = connect('监测连接', message => {
      if (message.type !== 'state') return;
      state = message.state;
      if (requireFullRoom && state.online !== count) throw new Error(`在线人数为 ${state.online}，预期 ${count}`);
      if (activeWindow) {
        if (state.round !== activeWindow.round || state.phase !== 'racing') throw new Error('发压期间比赛被提前结束或重置');
        const now = performance.now();
        if (activeWindow.lastStateAt !== null) activeWindow.gaps.push(now - activeWindow.lastStateAt);
        activeWindow.lastStateAt = now;
      }
    });
    const control = (action, settings) => send(host, JSON.stringify({ type: 'control', action, ...settings, passcode }));
    await waitFor(() => state, '未收到压测确认及房间状态');
    if (state.phase !== 'lobby' || state.online !== 0) throw new Error('只允许在空闲且无人在线的隔离房间压测');
    const duration = seconds + 10;
    control('configure', { duration, demo: false });
    await waitFor(() => state.duration === duration && !state.demo, '未能设置比赛时长');

    console.log(`正在连接 ${count} 名模拟玩家；每人每秒 ${RATE} 次助力，${rounds} 轮，每轮发压 ${seconds} 秒`);
    for (let start = 0; start < count; start += 20) {
      const batch = [];
      for (let index = start; index < Math.min(start + 20, count); index++) {
        const player = {
          index, probe: index < probeCount, joining: false, selected: false, finishedRound: null,
          startedAt: performance.now(), entryLatency: null,
        };
        const handleState = (phase, round, socket) => {
          if (!player.joining) {
            if (phase !== 'lobby') throw new Error('入场期间比赛已开始');
            player.joining = true;
            send(socket, JSON.stringify({ type: 'join', id: randomUUID() }));
          }
          if (phase === 'finished') player.finishedRound = round;
        };
        player.socket = connect(`玩家 ${index + 1}`, (message, socket) => {
          if (message.type === 'state') {
            handleState(message.state.phase, message.state.round, socket);
          } else if (message.type === 'player-state') {
            handleState(message.state.p, message.state.n, socket);
          } else if (message.type === 'joined') {
            send(socket, JSON.stringify({ type: 'select', horse: index % 6 }));
          } else if (message.type === 'selected') {
            player.selected = true;
            player.entryLatency = performance.now() - player.startedAt;
          } else if (message.type === 'boosted') {
            player.acks++;
            if (player.probe && player.pending !== null) {
              latencies.push(performance.now() - player.pending);
              player.pending = null;
            }
          }
        });
        batch.push(player);
        players.push(player);
      }
      try {
        await waitFor(() => batch.every(player => player.selected), `第 ${start + 1}–${start + batch.length} 名玩家入场或选马超时`, ENTRY_TIMEOUT);
      } catch (error) {
        const pending = batch.filter(player => !player.selected).map(player =>
          `玩家 ${player.index + 1}（${player.joining ? '已加入，等待选马确认' : '等待入场状态'}）`).join('、');
        throw new Error(`${error.message}；未完成：${pending}`);
      }
      if (start + batch.length < count) await delay(100, undefined, { signal });
    }
    await waitFor(() => state.online === count, `服务端未确认 ${count} 名玩家同时在线`);
    requireFullRoom = true;
    const entryLatency = p95(players.map(player => player.entryLatency).filter(value => value !== null));
    const slowestEntry = Math.max(...players.map(player => player.entryLatency ?? 0));
    console.log(`全员入场完成：入场耗时 P95 ${entryLatency.toFixed(1)} ms，最长 ${slowestEntry.toFixed(1)} ms`);

    for (let index = 1; index <= rounds; index++) {
      if (index > 1) {
        control('reset');
        await waitFor(() => state.phase === 'lobby', '重置比赛超时');
      }
      const round = state.round + 1;
      control('start');
      await waitFor(() => state.round === round && state.phase === 'racing' && state.elapsed >= 2, '未进入比赛发压阶段', 12000);
      if (state.remaining <= seconds + 2) throw new Error('剩余比赛时间不足，未开始发压');
      console.log(`第 ${index}/${rounds} 轮：${state.online} 人在线，开始计时`);

      latencies.length = 0;
      const start = performance.now();
      const end = start + seconds * 1000;
      const timing = { round, gaps: [], lastStateAt: null };
      activeWindow = timing;
      players.forEach((player, offset) => {
        player.nextBoost = start + INTERVAL * offset / count;
        player.lastSentAt = -Infinity;
        player.sent = 0;
        player.acks = 0;
        player.pending = null;
      });
      let lastPoll = start, maxPollGap = 0;
      for (;;) {
        const pollAt = performance.now();
        maxPollGap = Math.max(maxPollGap, pollAt - lastPoll);
        if (pollAt >= end) break;
        lastPoll = pollAt;
        for (const player of players) {
          const now = performance.now();
          if (now >= end) break;
          if (now < player.nextBoost) continue;
          // Skip missed slots so a stalled load generator never catches up in a burst.
          player.nextBoost += (Math.floor((now - player.nextBoost) / INTERVAL) + 1) * INTERVAL;
          if (now - player.lastSentAt < MIN_SEND_GAP || player.socket.bufferedAmount > 0 ||
              (player.probe && player.pending !== null)) continue;
          if (player.probe) player.pending = now;
          send(player.socket, BOOST);
          player.lastSentAt = performance.now();
          player.sent++;
        }
        await delay(10, undefined, { signal });
      }
      activeWindow = null;
      await waitFor(() => state.round === round && state.phase === 'finished' &&
        players.every(player => player.finishedRound === round), '未收到所有连接的比赛结束状态', 16000);

      const planned = count * RATE * seconds;
      const sent = players.reduce((sum, player) => sum + player.sent, 0);
      const acks = players.reduce((sum, player) => sum + player.acks, 0);
      const scored = state.horses.reduce((sum, horse) => sum + horse.boosts, 0);
      const latency = p95(latencies);
      const pushGap = p95(timing.gaps);
      console.table({
        '计划助力': planned, '实际发送': sent, '收到回执': acks, '服务器计分': scored,
        '助力回执 P95 (ms)': latency?.toFixed(1), '状态推送间隔 P95 (ms)': pushGap?.toFixed(1),
        '回执延迟样本数': latencies.length, '压测端调度最大间隔 (ms)': maxPollGap.toFixed(1),
      });
      const failures = [
        sent < planned * .99 && '实际发送量不足计划的 99%',
        acks < sent * .999 && '回执率低于 99.9%',
        scored !== acks && '服务器计分与回执数不一致',
        (latencies.length < probeCount * RATE * seconds * .95 || latency === null || latency > 200) && '回执延迟样本不足或 P95 超过 200 ms',
        (timing.gaps.length < seconds * 4 - 1 || pushGap === null || pushGap > 250) && '状态推送样本不足或推送间隔 P95 超过 250 ms',
      ].filter(Boolean);
      if (failures.length) throw new Error(`第 ${index} 轮未通过：${failures.join('；')}`);
    }
    console.log(`通过：${count} 人同时在线，${rounds} 轮均达到验收阈值。`);
  } catch (error) {
    throw signal.reason ?? error;
  } finally {
    abort.abort();
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    for (const socket of sockets) socket.terminate();
  }
}

try {
  await run(options());
} catch (error) {
  console.error(`压测失败：${error.message}`);
  process.exitCode = 1;
}
