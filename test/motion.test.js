import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotion } from '../public/motion.js';

function phone(t, requestPermission) {
  globalThis.window = Object.assign(new EventTarget(), { isSecureContext: true, DeviceMotionEvent: { requestPermission } });
  globalThis.document = { hidden: false };
  const events = [];
  const motion = createMotion(() => events.push('shake'), status => events.push(status));
  t.after(() => {
    motion.stop();
    delete globalThis.window;
    delete globalThis.document;
  });
  function sample(x) {
    window.dispatchEvent(Object.assign(new Event('devicemotion'), {
      accelerationIncludingGravity: { x: null, y: null, z: null },
      acceleration: { x, y: 0, z: 1 },
    }));
  }
  return { motion, events, sample };
}

test('silent motion activation requires real samples and stops on leave', async t => {
  const { motion, events, sample } = phone(t);
  await motion.start();
  sample(null);
  assert.deepEqual(events, ['waiting']);
  sample(0); sample(1); sample(20);
  document.hidden = true;
  sample(0);
  document.hidden = false;
  motion.stop();
  sample(21); sample(0);
  assert.deepEqual(events, ['waiting', 'active', 'shake']);
});

test('gesture-only permission is retried on team selection and never re-prompted once active', async t => {
  let requests = 0;
  const { motion, events, sample } = phone(t, async () => {
    if (++requests === 1) throw new DOMException('Gesture required', 'NotAllowedError');
    return 'granted';
  });
  await motion.start();
  assert.equal(events.at(-1), 'prompt');
  await motion.onGesture();
  sample(0); sample(14);
  await motion.onGesture();
  assert.equal(requests, 2);
  assert.deepEqual(events.slice(-3), ['waiting', 'active', 'shake']);
});

test('a late permission response cannot restart motion after leaving', async t => {
  const { promise, resolve } = Promise.withResolvers();
  const { motion, events, sample } = phone(t, () => promise);
  const started = motion.start();
  motion.stop();
  resolve('granted');
  await started;
  sample(0); sample(25);
  assert.deepEqual(events, ['requesting']);
});

test('denial and unavailable sensors keep motion inactive', async t => {
  const { motion, events, sample } = phone(t, async () => 'denied');
  await motion.start();
  motion.onGesture();
  sample(0); sample(15);
  window.DeviceMotionEvent = undefined;
  await motion.start();
  window.isSecureContext = false;
  await motion.start();
  assert.deepEqual(events, ['requesting', 'denied', 'unsupported', 'insecure']);
});
