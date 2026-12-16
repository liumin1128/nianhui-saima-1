import { createScene } from './scene.js';
import { horseArt } from './horse-art.js';
const $ = id => document.getElementById(id);
const cameraNames = { wide: '01 / 全景追踪', leader: '02 / 领跑特写', side: '03 / 侧面疾驰', start: '04 / 起跑聚焦' };
let socket, state, scene, host = false, retry, previousPhase, cameraCycle = -1, audio, soundOn = false, toastTimer, dismissedResultRound = -1;
function toast(message) {
  $('toast').textContent = message; $('toast').classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 4500);
}
function send(message) {
  if (socket?.readyState !== WebSocket.OPEN) { toast('连接已断开，请等待重新连接'); return; }
  socket.send(JSON.stringify(message));
}
function sendControl(action, values = {}) {
  const passcode = $('host-passcode').value.trim();
  if (!passcode) {
    toast('请先输入比赛口令'); $('host-passcode').focus(); return;
  }
  send({ type: 'control', action, passcode, ...values });
}
function setCamera(mode) {
  scene?.camera(mode);
  $('camera-label').textContent = cameraNames[mode];
  document.querySelectorAll('.camera').forEach(button => button.classList.toggle('active', button.dataset.camera === mode));
}
function configure() {
  sendControl('configure', { duration: Number($('duration').value), demo: $('demo').checked });
}
function tone(frequency, duration = .12, volume = .07) {
  if (!soundOn || !audio) return;
  const oscillator = audio.createOscillator(), gain = audio.createGain();
  oscillator.connect(gain); gain.connect(audio.destination);
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + duration);
  oscillator.start(); oscillator.stop(audio.currentTime + duration);
}
$('sound').onclick = async () => {
  try {
    audio ||= new AudioContext();
    await audio.resume(); soundOn = !soundOn;
    $('sound').innerHTML = `♫ <span>声音${soundOn ? '开启' : '关闭'}</span>`;
    tone(660);
  } catch (error) { toast(`声音无法启用：${error.message}`); }
};
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch (error) { toast(`无法进入全屏：${error.message}`); }
};
document.querySelectorAll('.camera').forEach(button => {
  button.onclick = () => { $('auto-camera').checked = false; setCamera(button.dataset.camera); };
});
$('auto-camera').onchange = () => { cameraCycle = -1; if (!$('auto-camera').checked) return; autoCamera(); };
$('start').onclick = () => sendControl('start');
$('reset').onclick = () => {
  if (state?.phase === 'racing' || state?.phase === 'countdown') {
    if (!confirm('比赛正在进行，确定终止并重置？')) return;
  }
  sendControl('reset');
};
$('duration').onchange = configure; $('demo').onchange = configure;
$('host-passcode').addEventListener('input', updateHostControls);
function autoCamera() {
  if (!$('auto-camera').checked || !state) return;
  if (state.phase === 'countdown') setCamera('start');
  else if (state.phase === 'racing') {
    const cycle = Math.floor(state.elapsed / 9);
    if (cycle !== cameraCycle) {
      cameraCycle = cycle; setCamera(['wide', 'leader', 'wide', 'side'][cycle % 4]);
    }
  } else setCamera('wide');
}
function updateHostControls() {
  const connected = socket?.readyState === WebSocket.OPEN;
  const ready = host && connected && Boolean($('host-passcode').value.trim()) && Boolean(state);
  $('start').disabled = !ready || state.phase !== 'lobby';
  $('reset').disabled = !ready;
  $('duration').disabled = !ready || state.phase !== 'lobby';
  $('demo').disabled = $('duration').disabled;
}
function render(next) {
  state = next;
  if (!scene && !$('viewport').dataset.attempted) {
    $('viewport').dataset.attempted = 'true';
    try { scene = createScene($('viewport'), state.horses); }
    catch (error) {
      console.error('3D renderer initialization failed:', error);
      $('render-error').textContent = '3D 赛场无法启动：请使用支持 WebGL 的 Chrome / Edge 并开启硬件加速。实时计分仍可使用。';
      $('render-error').classList.remove('hidden');
    }
    $('horse-cards').innerHTML = state.horses.map(h => `<article class="horse-card" id="card-${h.id}" style="--horse:${h.color}"><div class="horse-card-top"><span class="horse-number">NO. 0${h.id + 1}</span><span class="horse-tag">${['热情派','速度派','梦幻派','甜心派','王者派','探索派'][h.id]}</span></div><div class="horse-art">${horseArt(h, 'card')}</div><h3>${h.name}</h3><p>${h.title}</p><div class="horse-card-bottom"><span>♧ <span id="support-${h.id}">0</span> 位助力</span><strong id="energy-${h.id}">能量 0%</strong></div><div class="energy-meter"><i id="meter-${h.id}"></i></div></article>`).join('');
  }
  scene?.update(state); autoCamera();
  const phases = { lobby: '等待发令', countdown: '起跑倒计时', racing: '比赛进行中', finished: '比赛已结束' };
  $('phase-badge').textContent = `${state.demo ? '演示 · ' : ''}${phases[state.phase]}`;
  $('phase-badge').classList.toggle('demo-banner', state.demo);
  $('online').textContent = state.online;
  const seconds = Math.ceil(state.remaining);
  $('timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  $('timer-label').textContent = state.phase === 'lobby' ? 'RACE DURATION' : 'TIME REMAINING';
  $('intro').classList.toggle('hidden', state.phase !== 'lobby');
  $('countdown').classList.toggle('hidden', state.phase !== 'countdown');
  if (state.phase === 'countdown') {
    const number = Math.ceil(state.countdown);
    if ($('countdown').dataset.number !== String(number)) {
      $('countdown').dataset.number = number; $('countdown').innerHTML = `${number}<small>准备好，为热爱加速</small>`; tone(440);
    }
  } else $('countdown').dataset.number = '';
  $('progress-label').textContent = { lobby: '赛前集结', countdown: '准备起跑', racing: '全力冲刺', finished: '荣耀时刻' }[state.phase];
  $('progress-fill').style.width = `${state.elapsed / state.duration * 100}%`;
  $('progress-end').textContent = `${state.duration}s`;
  $('scene-status').textContent = {
    lobby: '赛马已就位，等待你的加入', countdown: '即将发令，握紧手机准备助力',
    racing: `${state.horses[state.ranking[0]].name} 正在领跑 · 摇一摇为战队加速`,
    finished: '每一份热爱，都值得被喝彩'
  }[state.phase];
  $('round-label').textContent = `${state.phase === 'lobby' ? '热身集结' : '年度大奖赛'} · 第 ${String(Math.max(1, state.round)).padStart(2, '0')} 场`;
  $('demo-notice').textContent = state.demo ? '演示模式 · 含模拟能量，不代表真实参赛结果' : '真实助力 · 实时同步 · 限时竞速';
  const max = Math.max(1, ...state.horses.map(h => h.distance));
  $('ranking').innerHTML = state.ranking.map((id, rank) => {
    const h = state.horses[id];
    return `<div class="ranking-row"><span class="rank-number">${rank + 1}</span><div class="rank-avatar" style="background:${h.color}22">${horseArt(h, `rank-${rank}`)}</div><div class="rank-details"><div class="rank-name">${h.name}</div><div class="rank-bar"><i style="width:${h.distance / max * 100}%;background:${h.color}"></i></div></div><span class="rank-distance">${h.distance.toFixed(1)}<small>m</small></span></div>`;
  }).join('');
  state.horses.forEach(h => {
    $(`support-${h.id}`).textContent = h.supporters;
    $(`energy-${h.id}`).textContent = `能量 ${Math.round(h.energy)}%`;
    $(`meter-${h.id}`).style.width = `${h.energy}%`;
    $(`card-${h.id}`).classList.toggle('leading', state.phase !== 'lobby' && state.ranking[0] === h.id);
  });
  $('duration').value = String(state.duration); $('demo').checked = state.demo;
  updateHostControls();
  $('results').classList.toggle('hidden', state.phase !== 'finished' || dismissedResultRound === state.round);
  if (state.phase === 'finished' && previousPhase !== 'finished') {
    tone(880, .8);
    $('results').innerHTML = `<div class="eyebrow">THE WINNERS CIRCLE ${state.demo ? '· 演示结果' : ''}</div><h2>荣耀冲线，全场喝彩！</h2><div class="podium">${state.ranking.slice(0, 3).map((id, i) => {
      const h = state.horses[id];
      return `<div class="podium-entry ${i === 0 ? 'winner' : ''}"><span>${['♛ CHAMPION', '02 RUNNER-UP', '03 THIRD'][i]}</span>${horseArt(h, 'podium')}<strong>${h.name}</strong><small>${h.distance.toFixed(2)} m · ${h.boosts} 次助力</small></div>`;
    }).join('')}</div><div class="result-actions"><button id="export" class="secondary">↓ 导出战报</button><button id="result-hide" class="secondary">查看赛场</button></div>`;
    $('export').onclick = () => {
      const result = { round: state.round, demo: state.demo, duration: state.duration, ranking: state.ranking.map((id, i) => ({ rank: i + 1, ...state.horses[id] })) };
      const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = `neon-derby-round-${state.round}.json`; link.click(); URL.revokeObjectURL(url);
    };
    $('result-hide').onclick = () => {
      dismissedResultRound = state.round;
      $('results').classList.add('hidden');
    };
  }
  if (state.phase === 'racing' && previousPhase !== 'racing') tone(740, .5);
  previousPhase = state.phase;
}
$('viewport').addEventListener('scene-error', event => {
  $('render-error').textContent = event.detail; $('render-error').classList.remove('hidden');
});
function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  socket.onopen = () => { $('connection').textContent = '● 实时连接'; $('connection').classList.remove('offline'); };
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.type === 'state') render(message.state);
    else if (message.type === 'error') toast(message.message);
  };
  socket.onclose = () => {
    $('connection').textContent = '● 正在重连'; $('connection').classList.add('offline');
    ['start','reset','duration','demo'].forEach(id => $(id).disabled = true);
    clearTimeout(retry); retry = setTimeout(connect, 2000);
  };
  socket.onerror = () => { $('connection').textContent = '网络异常'; };
}
try {
  const response = await fetch('/api/info');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const info = await response.json();
  host = info.hostMode === true; $('join-link').href = info.joinUrl; $('join-link').textContent = `助力模式入口：${info.joinUrl}`;
  $('host-description').textContent = host ? '主持人模式 · 输入比赛口令即可开始一次比赛' : '主持人模式暂不可用，请刷新重试';
  updateHostControls();
  connect();
} catch (error) {
  console.error('Initialization failed:', error);
  toast(`无法加载房间：${error.message}，请刷新重试`);
}
