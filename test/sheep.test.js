import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { HORSES } from '../game.js';
import { createSheep } from '../public/sheep.js';
import { lineupFraming, wideFraming } from '../public/scene.js';

function project(shot, aspect, bounds) {
  const camera = new PerspectiveCamera(shot.fov ?? 42, aspect, .13, 10000);
  camera.position.copy(shot.position);
  camera.lookAt(shot.target);
  camera.updateMatrixWorld();
  return bounds.clone().applyMatrix4(camera.projectionMatrix.multiply(camera.matrixWorldInverse));
}

test('six lambs have matching portraits, stay in their lanes and land during each stride', () => {
  assert.equal(HORSES.length, 6);
  for (const team of HORSES) {
    assert.ok(existsSync(new URL(`../public/art/lamb-${team.id}.webp`, import.meta.url)));
    const sheep = createSheep(team);
    const ground = [];
    for (let i = 0; i < 16; i++) {
      sheep.pose(i / 32, i * Math.PI / 8, 1);
      const box = new Box3().setFromObject(sheep.root, true);
      assert.ok(box.min.z >= -1.8 && box.max.z <= 1.8, team.name);
      ground.push(box.min.y);
    }
    assert.ok(Math.abs(Math.min(...ground)) < .05, team.name);
    assert.ok(Math.max(...ground) > .1, team.name);
  }
});

test('all lanes fit the opening shot and wide tracking shot', () => {
  for (const aspect of [.8, 1.4, 1.92, 2.4, 3.2]) {
    const start = project(lineupFraming(aspect), aspect,
      new Box3(new Vector3(-2, 0, -10.8), new Vector3(2.3, 4.1, 10.8)));
    assert.ok(start.min.x > -1 && start.max.x < 1);
    assert.ok(start.min.y > -.66 && start.max.y < .37, 'leave space for title and labels');
    for (const gap of [0, 12, 55, 500, 1170]) {
      const field = project(wideFraming(0, gap, aspect, true), aspect,
        new Box3(new Vector3(-2, 0, -10.8), new Vector3(gap + 2.3, 4.6, 10.8)));
      assert.ok(field.min.x > -1 && field.max.x < 1);
      assert.ok(field.min.y > -.9 && field.max.y < .9);
    }
  }
});
