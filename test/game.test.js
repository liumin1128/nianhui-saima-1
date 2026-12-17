import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../game.js';

test('countdown is separate and race clamps distance at the configured deadline', () => {
  const game = new Game();
  game.configure(10, false); game.start();
  game.tick(4); assert.equal(game.phase, 'countdown'); assert.equal(game.elapsed, 0);
  game.tick(3); assert.equal(game.phase, 'racing'); assert.equal(game.elapsed, 2);
  game.tick(20); assert.equal(game.phase, 'finished'); assert.equal(game.remaining, 0); assert.equal(game.elapsed, 10);
  const distances = game.horses.map(h => h.distance);
  game.tick(5); assert.deepEqual(game.horses.map(h => h.distance), distances);
});

test('players can join and switch during countdown and racing without moving earlier boosts', () => {
  const game = new Game(); game.start();
  game.connect('p'); game.select('p', 1);
  assert.equal(game.boost('p', 0), false);
  game.tick(5);
  assert.equal(game.boost('p', 1000), true);
  game.select('p', 2);
  assert.deepEqual(game.snapshot().horses.map(h => h.supporters), [0, 0, 1, 0, 0, 0]);
  assert.equal(game.boost('p', 1100), false);
  assert.equal(game.boost('p', 1125), true);
  assert.equal(game.horses[1].boosts, 1);
  assert.equal(game.horses[2].boosts, 1);
  game.disconnect('p'); assert.equal(game.boost('p', 1300), false);
  assert.throws(() => game.select('p', 0), /连接/);
  game.connect('p'); assert.equal(game.snapshot().horses[2].supporters, 1);
  game.reset(); assert.equal(game.horses[2].boosts, 0); assert.equal(game.players.get('p').horse, 2);
});

test('past visitors never fill the room or displace online players', () => {
  const game = new Game();
  game.connect('active'); game.select('active', 0);
  for (let i = 0; i < 1500; i++) {
    game.connect(i); game.select(i, 1); game.disconnect(i);
  }
  assert.equal(game.connect('new').horse, null);
  assert.equal(game.connect(1499).horse, 1);
  assert.equal(game.snapshot().online, 3);
  assert.equal(game.snapshot().horses[0].supporters, 1);
});

test('200 participants accelerate their selected horse with energy capped and final ranking sorted', () => {
  const game = new Game(); game.configure(10, false);
  for (let i = 0; i < 200; i++) { game.connect(`p-${i}`); game.select(`p-${i}`, 0); }
  game.start(); game.tick(5);
  for (let step = 0; step < 100; step++) {
    for (let i = 0; i < 200; i++) game.boost(`p-${i}`, step * 140);
    assert.ok(game.horses[0].energy <= 100);
    game.tick(.1);
  }
  game.tick(.01);
  assert.equal(game.phase, 'finished');
  assert.equal(game.snapshot().ranking[0], 0);
  assert.equal(game.snapshot().online, 200);
  assert.ok(game.horses[0].distance > game.horses[1].distance + 40);
});

test('configuration validates duration, horse ids and phase', () => {
  const game = new Game(); game.connect('p');
  for (const duration of [0, 181, 10.5, '60', NaN]) assert.throws(() => game.configure(duration, false));
  for (const horse of [-1, 6, '1', NaN]) assert.throws(() => game.select('p', horse));
  game.start(); assert.throws(() => game.configure(30, false));
});
