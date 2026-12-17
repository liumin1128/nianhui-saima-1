import { sheepArt } from './sheep-art.js';
import { createMotion } from './motion.js';

const $ = id => document.getElementById(id);
let socket, state, retry, toastTimer, previousRound;
let selected = null, count = 0, lastBoost = -Infinity, joined = false, initialized = false, choosing = true;
const BOOST_INTERVAL = 250;
function toast(message) {
  $('toast').textContent = message; $('toast').classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 4500);
}
function getPlayerId() {
  let saved;
  try { saved = localStorage.getItem('neon-player'); } catch { /* Use a temporary identity. */ }
  if (/^[0-9a-f-]{36}$/i.test(saved || '')) return saved;

  // crypto.randomUUID is not available on all HTTP LAN origins.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  const id = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  try { localStorage.setItem('neon-player', id); } catch { /* Still usable until reload. */ }
  return id;
}
const playerId = getPlayerId();

function send(message) {
  if (socket?.readyState !== WebSocket.OPEN) { toast('网络已断开，正在重新连接'); return false; }
  socket.send(JSON.stringify(message)); return true;
}
function boost() {
  const now = performance.now();
  if (!joined || choosing || state?.phase !== 'racing' || selected === null || now - lastBoost < BOOST_INTERVAL) return;
  if (!send({ type: 'boost' })) return;
  lastBoost = now;
}
$('boost-button').onpointerdown = event => { event.preventDefault(); boost(); };
$('boost-button').onkeydown = event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); boost(); } };
$('change-horse').onclick = () => { choosing = true; render(); };

const motionLabels = {
  prompt: ['点击授权摇一摇', '也可以直接选队，在弹窗中点“允许”'],
  requesting: ['正在申请摇一摇权限', '如有弹窗，请点“允许”'],
  waiting: ['正在检测摇一摇', '轻轻摇动手机试一试'],
  active: ['摇一摇已就绪', '比赛中握稳手机，来回摇动即可加速'],
  denied: ['重新授权摇一摇', '请在浏览器中允许访问运动传感器，也可点击助力'],
  'no-data': ['重新检测摇一摇', '暂未收到运动信号，可检查权限或点击助力'],
  insecure: ['摇一摇需要 HTTPS', '当前地址是 HTTP，选队后可点击助力'],
  unsupported: ['当前浏览器不支持摇一摇', '选队后可点击助力'],
};
const motion = createMotion(boost, status => {
  const [title, note] = motionLabels[status];
  $('motion-label').textContent = title;
  $('motion-note').textContent = note;
  $('motion-button').dataset.status = status;
  $('motion-button').disabled = !['prompt', 'denied', 'no-data'].includes(status);
  updateBoostHint();
});
$('motion-button').onclick = () => motion.start(true);
$('boost-button').onclick = motion.onGesture;

function updateBoostHint() {
  const action = $('motion-button').dataset.status === 'active' ? '摇一摇或连续点击这里' : '连续点击这里为小羊加速';
  $('boost-hint').textContent = {
    lobby: `比赛开始后，${action}`, countdown: '准备好为小羊助力', racing: action, finished: '等待主持人开启下一场'
  }[state?.phase] ?? '';
}

function mergePlayerState(next) {
  if (!state) return;
  state = {
    ...state,
    phase: next.p, remaining: next.r, countdown: next.c, demo: next.d, round: next.n, online: next.o,
    ranking: next.k,
    horses: state.horses.map((horse, index) => {
      const values = next.h[index] || [];
      return {
        ...horse,
        distance: values[0] ?? horse.distance,
        energy: values[1] ?? horse.energy,
        supporters: values[2] ?? horse.supporters,
      };
    }),
  };
  render();
}
function render() {
  if (!state) return;
  if (previousRound !== state.round || state.phase === 'lobby') {
    count = 0; $('my-boosts').textContent = '0'; $('my-status').textContent = ''; previousRound = state.round;
  }
  $('player-online').textContent = state.online;
  $('player-time').textContent = `${Math.ceil(state.remaining)}s`;
  $('player-phase').textContent = `${state.demo ? '演示 · ' : ''}${{ lobby: '战队集结中', countdown: `起跑倒计时 ${Math.ceil(state.countdown)}`, racing: '全力冲刺中', finished: '比赛结束' }[state.phase]}`;
  const showChoices = selected === null || choosing;
  $('player-horses').classList.toggle('hidden', !showChoices);
  $('boost-panel').classList.toggle('hidden', showChoices);
  $('player-subtitle').textContent = selected !== null ? '选择要助力的小羊，之前的助力保留在原队'
    : state.phase === 'racing' ? '比赛进行中，选一只小羊马上助力' : '选一只小羊，摇一摇或点击为它加速';
  document.body.classList.toggle('has-team', !showChoices);
  if (!initialized) {
    $('player-horses').innerHTML = state.horses.map(h => `
      <button class="pick-team" data-id="${h.id}" style="--team:${h.color}">
        <span class="pick-number">0${h.id + 1}</span>
        ${sheepArt(h)}
        <strong>${h.name}</strong><small>${h.title}</small>
        <span class="pick-support"><span><span id="pick-support-${h.id}">0</span> 人加入</span><b>选它 ›</b></span>
      </button>`).join('');
    document.querySelectorAll('.pick-team').forEach(button => {
      button.onclick = () => {
        motion.onGesture();
        send({ type: 'select', horse: Number(button.dataset.id) });
      };
    });
    initialized = true;
  }
  state.horses.forEach(h => {
    $(`pick-support-${h.id}`).textContent = h.supporters;
    const button = document.querySelector(`.pick-team[data-id="${h.id}"]`);
    button.disabled = !joined;
    button.classList.toggle('selected', selected === h.id);
  });
  if (selected !== null) {
    const horse = state.horses[selected];
    if ($('selected-horse').dataset.id !== String(selected)) {
      $('selected-horse').innerHTML = sheepArt(horse); $('selected-horse').dataset.id = selected;
    }
    $('boost-panel').style.setProperty('--team', horse.color);
    $('team-name').textContent = horse.name;
    updateBoostHint();
    $('team-place').textContent = state.phase === 'lobby' || state.phase === 'countdown'
      ? `${horse.supporters} 人已加入`
      : `第 ${state.ranking.indexOf(selected) + 1} 名 · ${horse.distance.toFixed(1)} 米`;
    $('team-energy').style.width = `${horse.energy}%`;
    $('boost-button').disabled = state.phase !== 'racing' || !joined;
    $('boost-label').textContent = { lobby: '等待发令', countdown: `准备！${Math.ceil(state.countdown)}`, racing: '为它加速！', finished: '感谢每一份助力' }[state.phase];
  }
  $('player-result').classList.toggle('hidden', state.phase !== 'finished');
  if (state.phase === 'finished') {
    const winner = state.horses[state.ranking[0]];
    $('player-result').innerHTML = `<h2><svg><use href="/art/icons.svg#trophy"/></svg>${state.demo ? '演示 · ' : ''}${winner.name}夺冠</h2><p>冲刺距离 ${winner.distance.toFixed(2)} 米${selected !== null ? `<br>你的战队获得第 ${state.ranking.indexOf(selected) + 1} 名，感谢你的全力以赴！` : ''}</p>`;
  }
}
function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  socket.onopen = () => {
    send({ type: 'join', id: playerId });
  };
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.type === 'state') { state = message.state; render(); }
    else if (message.type === 'player-state') mergePlayerState(message.state);
    else if (message.type === 'joined' || message.type === 'selected') {
      joined = true;
      $('player-connection').textContent = '已连接'; $('player-connection').classList.remove('offline');
      selected = message.horse; choosing = selected === null; render();
    } else if (message.type === 'boosted') {
      count++; $('my-boosts').textContent = count; $('my-status').textContent = '✓ 已计入';
      $('boost-button').classList.add('pulse'); setTimeout(() => $('boost-button').classList.remove('pulse'), 90);
      if (navigator.vibrate) navigator.vibrate(15);
    } else if (message.type === 'error') toast(message.message);
  };
  socket.onclose = event => {
    joined = false;
    $('player-connection').textContent = '重连中'; $('player-connection').classList.add('offline');
    render();
    if (event.code === 1000 || event.code === 1008) {
      showLeft(event.reason || '连接已关闭'); return;
    }
    if (event.code === 1013) toast('连接繁忙，正在重试');
    clearTimeout(retry); retry = setTimeout(connect, 1500 + Math.random() * 1000);
  };
  socket.onerror = () => { $('player-connection').textContent = '网络异常'; };
}

function showLeft(reason) {
  clearTimeout(retry);
  motion.stop();
  joined = false;
  selected = null;
  choosing = true;
  $('player-connection').textContent = '已断开';
  $('player-connection').classList.add('offline');
  $('leave-button').classList.add('hidden');
  $('player-game').classList.add('hidden');
  $('leave-reason').textContent = reason;
  $('left-panel').classList.remove('hidden');
}

$('leave-button').onclick = () => {
  socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
  if (socket.readyState === WebSocket.OPEN) send({ type: 'leave' });
  socket.close();
  showLeft('已离开比赛');
};
$('rejoin-button').onclick = () => {
  $('player-connection').textContent = '连接中';
  $('leave-button').classList.remove('hidden');
  $('left-panel').classList.add('hidden');
  $('player-game').classList.remove('hidden');
  render();
  motion.start(true);
  connect();
};
motion.start();
connect();
