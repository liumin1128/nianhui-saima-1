import { sheepArt } from './sheep-art.js';
const $ = id => document.getElementById(id);
let socket, state, selected = null, count = 0, lastBoost = 0, retry, motionEnabled = false, lastAcceleration, lastMotion = 0, toastTimer, previousRound, initialized = false, choosing = true;
let playerId;
const BOOST_INTERVAL = 250;
function toast(message) {
  $('toast').textContent = message; $('toast').classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 4500);
}
try {
  playerId = localStorage.getItem('neon-player');
  if (!/^[0-9a-f-]{36}$/i.test(playerId || '')) {
    // crypto.randomUUID is not available on all HTTP LAN origins.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
    playerId = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
    localStorage.setItem('neon-player', playerId);
  }
} catch (error) {
  console.error('Player identity could not be stored:', error);
  toast('无法保存玩家身份，请关闭隐私限制后刷新页面');
}
function send(message) {
  if (socket?.readyState !== WebSocket.OPEN) { toast('网络已断开，正在重新连接'); return false; }
  socket.send(JSON.stringify(message)); return true;
}
function boost() {
  const now = performance.now();
  if (state?.phase !== 'racing' || selected === null || now - lastBoost < BOOST_INTERVAL) return;
  if (!send({ type: 'boost' })) return;
  lastBoost = now;
}
$('boost-button').onpointerdown = event => { event.preventDefault(); boost(); };
$('boost-button').onkeydown = event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); boost(); } };
$('change-horse').onclick = () => { choosing = true; render(); };
function onMotion(event) {
  if (document.hidden || state?.phase !== 'racing') return;
  const acceleration = event.accelerationIncludingGravity;
  if (!acceleration || acceleration.x === null || acceleration.y === null || acceleration.z === null) return;
  const now = performance.now();
  lastMotion = now;
  if (lastAcceleration) {
    const difference = Math.hypot(acceleration.x - lastAcceleration.x, acceleration.y - lastAcceleration.y, acceleration.z - lastAcceleration.z);
    if (difference > 12) boost();
  }
  lastAcceleration = acceleration;
}
$('motion-button').onclick = async () => {
  if (motionEnabled) return;
  if (!isSecureContext) {
    $('motion-note').textContent = '当前为 HTTP 局域网：浏览器限制摇动传感器，请点击助力。摇一摇需要手机信任的 HTTPS。';
    toast('此地址不支持传感器，请点击加速按钮助力'); return;
  }
  if (typeof DeviceMotionEvent === 'undefined') { toast('这台设备不支持摇动传感器，请点击助力'); return; }
  try {
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      const permission = await DeviceMotionEvent.requestPermission();
      if (permission !== 'granted') { toast('未获得摇动权限，请点击助力'); return; }
    }
    window.addEventListener('devicemotion', onMotion);
    motionEnabled = true; $('motion-button').textContent = '✓ 摇一摇已开启';
    $('motion-note').textContent = '握稳手机，轻轻来回摇动，也可以点击助力。';
    setTimeout(() => {
      if (!lastMotion && state?.phase === 'racing') $('motion-note').textContent = '暂未收到传感器数据，请检查浏览器权限或点击助力。';
    }, 5000);
  } catch (error) {
    console.error('Motion permission failed:', error); toast(`无法开启摇一摇：${error.message}，请点击助力`);
  }
};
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
  const canChoose = ['lobby', 'finished'].includes(state.phase);
  const showChoices = selected === null || (choosing && canChoose);
  $('player-horses').classList.toggle('hidden', !showChoices);
  $('boost-panel').classList.toggle('hidden', showChoices);
  let subtitle = '为你的小羊加油';
  if (selected === null && !canChoose) subtitle = '本轮已开始，下一轮可以选小羊参赛';
  else if (showChoices) subtitle = '选一只小羊，摇一摇或点击为它加速';
  $('player-subtitle').textContent = subtitle;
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
      button.onclick = () => send({ type: 'select', horse: Number(button.dataset.id) });
    });
    initialized = true;
  }
  state.horses.forEach(h => {
    $(`pick-support-${h.id}`).textContent = h.supporters;
    const button = document.querySelector(`.pick-team[data-id="${h.id}"]`);
    button.disabled = !canChoose || socket?.readyState !== WebSocket.OPEN;
    button.classList.toggle('selected', selected === h.id);
  });
  if (selected !== null) {
    const horse = state.horses[selected];
    if ($('selected-horse').dataset.id !== String(selected)) {
      $('selected-horse').innerHTML = sheepArt(horse); $('selected-horse').dataset.id = selected;
    }
    $('boost-panel').style.setProperty('--team', horse.color);
    $('team-name').textContent = horse.name;
    $('boost-hint').textContent = {
      lobby:'比赛开始后，摇一摇或连续点击这里', countdown:'准备好为小羊助力', racing:'摇一摇或连续点击这里', finished:'等待主持人开启下一场'
    }[state.phase];
    $('team-place').textContent = state.phase === 'lobby' || state.phase === 'countdown'
      ? `${horse.supporters} 人已加入`
      : `第 ${state.ranking.indexOf(selected) + 1} 名 · ${horse.distance.toFixed(1)} 米`;
    $('team-energy').style.width = `${horse.energy}%`;
    $('boost-button').disabled = state.phase !== 'racing' || socket?.readyState !== WebSocket.OPEN;
    $('boost-label').textContent = { lobby: '等待发令', countdown: `准备！${Math.ceil(state.countdown)}`, racing: '为它加速！', finished: '感谢每一份助力' }[state.phase];
    $('change-horse').classList.toggle('hidden', !canChoose);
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
    $('player-connection').textContent = '已连接'; $('player-connection').classList.remove('offline');
    send({ type: 'join', id: playerId });
  };
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.type === 'state') { state = message.state; render(); }
    else if (message.type === 'player-state') mergePlayerState(message.state);
    else if (message.type === 'joined' || message.type === 'selected') {
      selected = message.horse; choosing = selected === null; render();
    } else if (message.type === 'boosted') {
      count++; $('my-boosts').textContent = count; $('my-status').textContent = '✓ 已计入';
      $('boost-button').classList.add('pulse'); setTimeout(() => $('boost-button').classList.remove('pulse'), 90);
      if (navigator.vibrate) navigator.vibrate(15);
    } else if (message.type === 'error') toast(message.message);
  };
  socket.onclose = event => {
    $('player-connection').textContent = '已断开'; $('player-connection').classList.add('offline');
    render();
    if (event.code === 1000 || event.code === 1008 || event.code === 1013) {
      toast(event.reason || '连接已关闭，请刷新后重试'); return;
    }
    clearTimeout(retry); retry = setTimeout(connect, 2000);
  };
  socket.onerror = () => { $('player-connection').textContent = '网络异常'; };
}
if (playerId) connect();
