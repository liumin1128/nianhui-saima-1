// Keep the existing horse/horses keys on the wire for connected clients and reports.
export const HORSES = [
  { id: 0, name: '赤焰羊', title: '红绸迎风，开门见喜', color: '#ff6651', accent: '#fff0d9', type: 'knot' },
  { id: 1, name: '青团羊', title: '竹报平安，节节高升', color: '#42e2b2', accent: '#d9fff0', type: 'bamboo' },
  { id: 2, name: '星愿羊', title: '星光引路，心愿成真', color: '#bd92ff', accent: '#f3e4ff', type: 'star' },
  { id: 3, name: '桃桃羊', title: '桃花朵朵，好运连连', color: '#ff87bc', accent: '#ffe3ed', type: 'blossom' },
  { id: 4, name: '元宝羊', title: '金玉满堂，财气滚滚', color: '#ffcb4b', accent: '#fff1bf', type: 'ingot' },
  { id: 5, name: '飞云羊', title: '脚踏祥云，扶摇直上', color: '#62c6ff', accent: '#dbf4ff', type: 'cloud' }
];

// Only disconnected players need an eviction policy. A busy room can keep
// accepting new players without scanning everyone who ever visited.
const RECONNECT_CACHE_SIZE = 1000;

export class Game {
  constructor() {
    this.players = new Map();
    this.disconnected = new Map();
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
    const player = this.players.get(id) ?? this.disconnected.get(id) ?? { horse: null, lastBoost: -Infinity };
    this.disconnected.delete(id);
    this.players.set(id, player);
    return player;
  }

  disconnect(id, { leave = false } = {}) {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    if (leave) player.horse = null;
    this.disconnected.set(id, player);
    if (this.disconnected.size > RECONNECT_CACHE_SIZE) {
      this.disconnected.delete(this.disconnected.keys().next().value);
    }
  }

  select(id, horse) {
    if (!Number.isInteger(horse) || !this.horses[horse]) throw new Error('请选择一只小羊');
    const player = this.players.get(id);
    if (!player) throw new Error('连接已失效，请重新连接');
    player.horse = horse;
  }

  boost(id, now) {
    const player = this.players.get(id);
    if (this.phase !== 'racing' || !player || player.horse === null) return false;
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
    for (const player of this.players.values()) {
      if (player.horse !== null) supporters[player.horse]++;
    }
    return {
      phase: this.phase, duration: this.duration, remaining: this.remaining,
      countdown: this.countdown, elapsed: this.elapsed, demo: this.demo,
      round: this.round, online: this.players.size,
      horses: this.horses.map(h => ({ ...h, supporters: supporters[h.id] })),
      ranking: [...this.horses].sort((a, b) => b.distance - a.distance || a.id - b.id).map(h => h.id)
    };
  }
}
