export const HORSES = [
  { id: 0, name: '烈焰橘', title: '热情的冲锋手', color: '#ff8b45', accent: '#ffe1ac', type: 'flame' },
  { id: 1, name: '薄荷闪电', title: '风一样的少年', color: '#59e5c4', accent: '#dbfff2', type: 'bolt' },
  { id: 2, name: '星际独角', title: '来自银河的幸运', color: '#ad8aff', accent: '#f4ddff', type: 'unicorn' },
  { id: 3, name: '樱桃甜心', title: '可爱也是超能力', color: '#ff78ad', accent: '#ffe0ee', type: 'bow' },
  { id: 4, name: '黄金队长', title: '天生的冠军气场', color: '#ffd15b', accent: '#fff5cb', type: 'crown' },
  { id: 5, name: '蓝莓宇航员', title: '向着终点起飞', color: '#65b3ff', accent: '#def2ff', type: 'space' }
];

export class Game {
  constructor() {
    this.players = new Map();
    this.duration = 60;
    this.demo = false;
    this.round = 0;
    this.reset();
  }

  reset() {
    this.phase = 'lobby';
    this.remaining = this.duration;
    this.countdown = 0;
    this.elapsed = 0;
    this.horses = HORSES.map(h => ({ ...h, distance: 0, energy: 0, boosts: 0 }));
  }

  connect(id) {
    let player = this.players.get(id);
    if (!player) {
      if (this.players.size >= 1000) throw new Error('房间已满，请联系主持人重开房间');
      player = { horse: null, connected: false, lastBoost: -Infinity };
      this.players.set(id, player);
    }
    player.connected = true;
    return player;
  }

  disconnect(id) {
    const player = this.players.get(id);
    if (player) player.connected = false;
  }

  select(id, horse) {
    if (!['lobby', 'finished'].includes(this.phase)) throw new Error('本轮已开始，下轮可以更换战队');
    if (!Number.isInteger(horse) || !this.horses[horse]) throw new Error('请选择有效赛马');
    const player = this.players.get(id);
    if (!player) throw new Error('连接已失效，请重新连接');
    player.horse = horse;
  }

  boost(id, now) {
    const player = this.players.get(id);
    if (this.phase !== 'racing' || !player?.connected || player.horse === null) return false;
    if (now - player.lastBoost < 125) return false;
    player.lastBoost = now;
    const horse = this.horses[player.horse];
    horse.energy = Math.min(100, horse.energy + 1.8);
    horse.boosts++;
    return true;
  }

  configure(duration, demo) {
    if (this.phase !== 'lobby') throw new Error('请先重置比赛，再修改设置');
    if (!Number.isInteger(duration) || duration < 10 || duration > 180) throw new Error('比赛时长需为 10–180 秒的整数');
    if (typeof demo !== 'boolean') throw new Error('无效的演示设置');
    this.duration = duration;
    this.demo = demo;
    this.remaining = duration;
  }

  start() {
    if (this.phase !== 'lobby') throw new Error('请先重置比赛');
    this.round++;
    this.phase = 'countdown';
    this.countdown = 5;
  }

  tick(dt) {
    if (this.phase === 'countdown') {
      const used = Math.min(dt, this.countdown);
      this.countdown -= used;
      dt -= used;
      if (this.countdown <= 0) this.phase = 'racing';
    }
    if (this.phase !== 'racing') return;
    const step = Math.min(dt, this.duration - this.elapsed);
    this.elapsed += step;
    this.remaining = Math.max(0, this.duration - this.elapsed);
    for (const horse of this.horses) {
      if (this.demo) {
        horse.energy = Math.min(100, horse.energy + step * (12 + 8 * Math.sin(this.elapsed * .7 + horse.id * 2)));
      }
      const speed = 8 + horse.energy * .065 + .25 * Math.sin(this.elapsed * .8 + horse.id);
      horse.distance += speed * step;
      horse.energy *= Math.exp(-step * .75);
    }
    if (this.remaining <= 0) this.phase = 'finished';
  }

  snapshot() {
    const supporters = this.horses.map(() => 0);
    let online = 0;
    for (const player of this.players.values()) {
      if (player.connected) {
        online++;
        if (player.horse !== null) supporters[player.horse]++;
      }
    }
    return {
      phase: this.phase, duration: this.duration, remaining: this.remaining,
      countdown: this.countdown, elapsed: this.elapsed, demo: this.demo,
      round: this.round, online,
      horses: this.horses.map(h => ({ ...h, supporters: supporters[h.id] })),
      ranking: [...this.horses].sort((a, b) => b.distance - a.distance || a.id - b.id).map(h => h.id)
    };
  }
}
