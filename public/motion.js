// Start immediately where possible. Some browsers can restore an existing
// grant on load but require a user gesture to display a new permission prompt.
export function createMotion(onShake, onStatus) {
  let status, previous, timer, generation = 0;

  function update(next) {
    status = next;
    onStatus(next);
  }

  function hasVector(value) {
    return value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
  }

  function onMotion(event) {
    if (document.hidden) { previous = null; return; }
    const gravity = event.accelerationIncludingGravity;
    const a = hasVector(gravity) ? gravity : event.acceleration;
    if (!hasVector(a)) return;
    if (status !== 'active') {
      clearTimeout(timer);
      update('active');
    }
    if (previous && Math.hypot(a.x - previous.x, a.y - previous.y, a.z - previous.z) > 12) onShake();
    previous = a;
  }

  function stop() {
    generation++;
    clearTimeout(timer);
    window.removeEventListener('devicemotion', onMotion);
    previous = null;
    status = null;
  }

  async function start(gesture = false) {
    stop();
    if (!window.isSecureContext) return update('insecure');
    if (!window.DeviceMotionEvent) return update('unsupported');
    if (typeof window.DeviceMotionEvent.requestPermission === 'function') {
      const request = generation;
      update('requesting');
      try {
        const permission = await window.DeviceMotionEvent.requestPermission();
        if (request !== generation) return;
        if (permission !== 'granted') return update('denied');
      } catch {
        if (request === generation) update(gesture ? 'denied' : 'prompt');
        return;
      }
    }
    update('waiting');
    window.addEventListener('devicemotion', onMotion);
    timer = setTimeout(() => update('no-data'), 5000);
  }

  function onGesture() {
    if (status === 'prompt') return start(true);
  }

  return { start, stop, onGesture };
}
