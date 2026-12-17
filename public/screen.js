import { createScene } from './scene.js';
import { celebrate } from './celebration.js';
import { sheepArt } from './sheep-art.js';
const $ = id => document.getElementById(id);
const icon = name => `<svg aria-hidden="true"><use href="/art/icons.svg#${name}"/></svg>`;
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
  $('viewport').dataset.view = mode;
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
    $('sound').innerHTML = `${icon(soundOn ? 'volume' : 'mute')}<span>声音${soundOn ? '开启' : '关闭'}</span>`;
    $('sound').title = soundOn ? '关闭声音' : '开启声音';
    tone(660);
  } catch (error) { toast(`声音无法启用：${error.message}`); }
};
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch (error) { toast(`无法进入全屏：${error.message}`); }
};
document.addEventListener('fullscreenchange', () => {
  const full = Boolean(document.fullscreenElement);
  $('fullscreen').title = full ? '退出全屏' : '全屏';
  $('fullscreen').innerHTML = `${icon(full ? 'restore' : 'full')}<span>${$('fullscreen').title}</span>`;
});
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
const settings = $('settings');
document.addEventListener('click', event => {
  if (settings.open && !settings.contains(event.target)) settings.open = false;
});
document.addEventListener('keydown', event => {
  if (settings.open && event.key === 'Escape') {
    settings.open = false;
    settings.querySelector('summary').focus();
  }
});
function autoCamera() {
  if (!$('auto-camera').checked || !state) return;
  if (state.phase === 'countdown') { cameraCycle = -1; setCamera('start'); }
  else if (state.phase === 'racing') {
    const cycle = state.remaining <= 3 ? -2 : Math.floor(state.elapsed / 9);
    if (cycle !== cameraCycle) {
      cameraCycle = cycle;
      setCamera(cycle === -2 ? 'leader' : ['wide', 'leader', 'wide', 'side'][cycle % 4]);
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
function initTeams(teams) {
  $('ranking').innerHTML = teams.map(h => `
    <div class="ranking-row" id="row-${h.id}" style="--team:${h.color}">
      <b class="rank-number" id="rank-${h.id}"></b>
      <strong class="rank-name">${h.name}</strong>
      <span class="support">${icon('people')}<span id="support-${h.id}">0</span></span>
      <span class="rank-distance"><b id="distance-${h.id}">0.0</b> 米</span>
      <span class="energy">${icon('bolt')}<span id="energy-${h.id}">0%</span></span>
      <div class="rank-bar"><i id="meter-${h.id}"></i></div>
    </div>`).join('');
}

function updateRanking() {
  const max = Math.max(1, state.horses[state.ranking[0]].distance);
  state.ranking.forEach((id, rank) => {
    const h = state.horses[id];
    const row = $(`row-${id}`);
    row.style.order = rank;
    $(`rank-${id}`).textContent = rank + 1;
    $(`support-${id}`).textContent = h.supporters;
    $(`energy-${id}`).textContent = `${Math.round(h.energy)}%`;
    $(`distance-${id}`).textContent = h.distance.toFixed(1);
    $(`meter-${id}`).style.width = `${h.distance / max * 100}%`;
    row.title = `${h.name} · ${h.title} · ${h.supporters} 人助力 · 能量 ${Math.round(h.energy)}%`;
  });
}

function render(next) {
  state = next;
  const viewport = $('viewport');
  if (!scene && !viewport.dataset.attempted) {
    initTeams(state.horses);
    viewport.dataset.attempted = 'true';
    try { scene = createScene(viewport, state.horses); }
    catch (error) {
      console.error('3D renderer initialization failed:', error);
      viewport.dispatchEvent(new CustomEvent('scene-error', {detail:'请在 Chrome 或 Edge 中开启硬件加速以查看 3D 赛场。计分仍在同步。'}));
    }
  }
  viewport.dataset.phase = state.phase;
  scene?.update(state);
  if (state.phase !== previousPhase || state.phase === 'racing') autoCamera();
  const sprint = state.phase === 'racing' && state.remaining <= 3;
  viewport.classList.toggle('sprint', sprint);
  const phases = { lobby:'等待发令', countdown:'准备起跑', racing:sprint ? '最后冲刺' : '比赛中', finished:'已结束' };
  $('phase-badge').textContent = `${state.demo ? '演示 · ' : ''}${phases[state.phase]}`;
  $('online').textContent = state.online;
  const seconds = Math.ceil(state.remaining);
  $('timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  $('timer-label').textContent = state.phase === 'lobby' ? '比赛时长' : '剩余时间';
  $('countdown').classList.toggle('hidden', state.phase !== 'countdown');
  if (state.phase === 'countdown') {
    if (previousPhase === 'lobby') settings.open = false;
    const number = Math.ceil(state.countdown);
    if ($('countdown').dataset.number !== String(number)) {
      $('countdown').dataset.number = number;
      $('countdown').innerHTML = `<strong>${number}</strong><small class="ornament">准备起跑</small>`;
      tone(440);
    }
  } else $('countdown').dataset.number = '';
  $('progress-fill').style.width = `${state.elapsed / state.duration * 100}%`;
  const leader = state.horses[state.ranking[0]];
  $('scene-status').textContent = state.phase === 'racing' ? `${leader.name}领跑中` : '';
  const round = state.round + Number(state.phase === 'lobby');
  $('round-label').textContent = `第 ${String(round).padStart(2, '0')} 场`;
  updateRanking();
  $('duration').value = String(state.duration); $('demo').checked = state.demo;
  updateHostControls();
  $('results').classList.toggle('hidden', state.phase !== 'finished' || dismissedResultRound === state.round);
  if (state.phase === 'finished' && previousPhase !== 'finished') {
    tone(880, .8);
    $('results').innerHTML = `
      <canvas class="fireworks" aria-hidden="true"></canvas>
      <div class="ornament">金羊迎春 · ${state.demo ? '演示结果' : '第 ' + state.round + ' 场'}</div>
      <h2>恭喜${leader.name}夺冠</h2>
      <div class="podium">${state.ranking.slice(0, 3).map((id, i) => {
        const h = state.horses[id];
        return `<div class="podium-entry" style="--team:${h.color}">
          ${sheepArt(h)}<span>${['冠军','亚军','季军'][i]}</span>
          <strong>${h.name}</strong><small>${h.distance.toFixed(2)} 米 · ${h.boosts} 次助力</small>
        </div>`;
      }).join('')}</div>
      <div class="result-actions">
        <button id="export" class="primary">${icon('down')}导出战报</button>
        <button id="result-hide" class="secondary">查看赛场</button>
      </div>`;
    celebrate($('results').querySelector('canvas'));
    $('export').onclick = () => {
      const result = { round: state.round, demo: state.demo, duration: state.duration, ranking: state.ranking.map((id, i) => ({ rank: i + 1, ...state.horses[id] })) };
      const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = `lamb-rally-round-${state.round}.json`; link.click(); URL.revokeObjectURL(url);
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
  $('viewport').classList.add('fallback');
  $('lineup').innerHTML = state.horses.map(sheepArt).join('');
  $('render-error').textContent = event.detail; $('render-error').classList.remove('hidden');
});
function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  socket.onopen = () => { $('connection').textContent = '实时连接'; $('connection').classList.remove('offline'); };
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.type === 'state') render(message.state);
    else if (message.type === 'error') toast(message.message);
  };
  socket.onclose = () => {
    $('connection').textContent = '正在重连'; $('connection').classList.add('offline');
    ['start','reset','duration','demo'].forEach(id => $(id).disabled = true);
    clearTimeout(retry); retry = setTimeout(connect, 2000);
  };
  socket.onerror = () => { $('connection').textContent = '网络异常'; };
}
try {
  const response = await fetch('/api/info');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const info = await response.json();
  host = info.hostMode === true;
  $('join-link').href = info.joinUrl;
  $('join-link').title = `点击进入助力模式 · ${info.joinUrl}`;
  if (!host) toast('主持人模式暂不可用，请刷新重试');
  updateHostControls();
  connect();
} catch (error) {
  console.error('Initialization failed:', error);
  toast(`无法加载房间：${error.message}，请刷新重试`);
}
