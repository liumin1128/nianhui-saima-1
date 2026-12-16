import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { wideFraming } from '../public/scene.js';

test('wide camera keeps the entire field inside the frame across aspect ratios and large gaps', () => {
  for (const aspect of [.8, 1.5, 2.4]) for (const [min, max] of [[0, 0], [100, 600], [1500, 2670]]) {
    const framing = wideFraming(min, max, aspect);
    const camera = new PerspectiveCamera(42, aspect, .1, 10000);
    camera.position.copy(framing.position);
    camera.lookAt(framing.target); camera.updateMatrixWorld();
    for (const x of [min - 3, max + 3]) for (const y of [0, 6]) for (const z of [-10.1, 10.1]) {
      const point = new Vector3(x, y, z).project(camera);
      assert.ok(Math.abs(point.x) <= .84 + 1e-6, `horizontal clipping at aspect ${aspect}`);
      assert.ok(Math.abs(point.y) <= .66 + 1e-6, `vertical clipping at aspect ${aspect}`);
      assert.ok(point.z < 1 && point.z > -1, 'field must remain within camera depth');
    }
  }
});
