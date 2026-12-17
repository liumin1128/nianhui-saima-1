import * as THREE from 'three';
import { createSheep, lightSheep } from './sheep.js';
import { createFestival } from './festival.js';

const { clamp, lerp, degToRad, radToDeg } = THREE.MathUtils;
const vec = (x, y, z) => new THREE.Vector3(x, y, z);

// Size the shot from the projection of all eight corners of the field.
// Turn toward the side as gaps open, so the leader doesn't hide the pack.
export function wideFraming(min, max, aspect, live = false) {
  const gap = max - min;
  const angle = .25 + Math.min(1, gap / 38) * 1.22;
  const direction = vec(Math.cos(angle), .165 + .16 * Math.sin(angle), Math.sin(angle)).normalize();
  const right = vec(direction.z, 0, -direction.x).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const half = live ? vec(gap / 2 + 2.35, 2.38, 10.86) : vec(gap / 2 + 3, 3, 10.1);
  const target = vec((min + max) / 2, half.y, 0);
  const tangent = Math.tan(degToRad(21));
  let distance = 0;
  for (const x of [-half.x, half.x]) for (const y of [-half.y, half.y]) for (const z of [-half.z, half.z]) {
    const p = vec(x, y, z);
    distance = Math.max(distance, direction.dot(p) + Math.max(
      Math.abs(p.dot(right)) / (tangent * aspect * (live ? .947 : .84)),
      Math.abs(p.dot(up)) / (tangent * (live ? .77 : .66))
    ));
  }
  return { target, position: direction.multiplyScalar(distance).add(target), distance };
}

// In the opening shot all six faces and the title share the frame. Keep
// horizontal coverage constant across projector and laptop proportions.
export function lineupFraming(aspect) {
  const width = Math.max(24.9, 11.5 * aspect);
  const height = width / aspect;
  const distance = 24.8;
  return {
    target: vec(0, height * .222, 0), position: vec(distance, height * .30, 0),
    fov: radToDeg(2 * Math.atan(height / (2 * distance)))
  };
}

function framing(mode, phase, aspect, racers, leader, time) {
  const xs = racers.map(r => r.root.position.x);
  const min = Math.min(...xs), max = Math.max(...xs);
  if (mode === 'wide') return phase === 'lobby' ? lineupFraming(aspect) : wideFraming(min, max, aspect, true);
  if (mode === 'start') {
    const shot = lineupFraming(aspect);
    shot.position.y *= .72;
    shot.target.y *= .8;
    shot.position.x += max;
    shot.target.x += max;
    return shot;
  }
  const focus = leader.root.position;
  const side = mode === 'side';
  const angle = side ? .97 + .1 * Math.sin(time * .64) : .41 + .13 * Math.sin(time * .56);
  const depth = (side ? 12.7 : 9.9) / Math.min(1, aspect);
  return {
    position: vec(depth * Math.cos(angle), side ? 4.73 : 3.2, depth * Math.sin(angle)).add(focus),
    target: vec(side ? 1.31 : .61, 1.94, 0).add(focus),
    fov: side ? 37 : 34
  };
}

export function createScene(container, teams) {
  const renderer = new THREE.WebGLRenderer({ alpha:true, antialias:true, powerPreference:'high-performance' });
  container.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, .13, 10000);
  const target = vec(0,0,0);
  const sky = container.querySelector('.sky');
  scene.fog = new THREE.Fog('#e27f64', 38, 124);
  lightSheep(scene);
  const racers = teams.map((team, index) => {
    const sheep = createSheep(team);
    sheep.root.position.z = (2.5 - index) * 3.6;
    scene.add(sheep.root);
    return { ...sheep, stride:index*1.762, energy:0, from:0, to:0 };
  });
  const festival = createFestival(scene, racers);
  const marks = teams.map(team => {
    const label = document.createElement('span');
    label.className = 'race-mark';
    label.style.setProperty('--team', team.color);
    label.textContent = team.name;
    container.append(label);
    return label;
  });

  // Project the bibs from world space. Suppress a trailing label when two
  // overlap, or when the camera is already close enough for a portrait.
  const projected = racers.map(() => vec(0,0,0));
  function placeMarks() {
    const shown = [];
    for (const id of state.ranking) {
      const label = marks[id];
      label.hidden = true;
      if (state.phase !== 'racing' || mode !== 'wide') continue;
      const p = projected[id].copy(racers[id].root.position);
      p.x += .86;
      p.y = 4.65;
      p.project(camera);
      if (p.y > .78 || Math.abs(p.x) > .92 || shown.some(q =>
        Math.abs(q.x - p.x) < .153 && Math.abs(q.y - p.y) < .12)) continue;
      label.style.transform = `translate3d(${(p.x+1)*width/2}px,${(1-p.y)*height/2}px,0) translate(-50%,-100%)`;
      label.hidden = false;
      shown.push(p);
    }
  }
  let state, mode = 'wide', frame, previous, lastSnapshot, snap = true;
  let speed = 0, ready = 0, frames = 0, seconds = 0, quality = 2;
  let width, height;

  function resize() {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    const limit = Math.sqrt(2400000 / (width * height));
    renderer.setPixelRatio(Math.min(devicePixelRatio, [1,1.22,1.75][quality], limit));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    snap = true;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  function animate(now) {
    const delta = (now - (previous ?? now)) / 1000;
    const dt = clamp(delta, 0, .1);
    previous = now;
    const running = state.phase === 'racing', time = now / 1000;
    const fraction = clamp((now - lastSnapshot) / 100, 0, 1);
    speed = lerp(speed, Number(running), 1 - Math.exp(-dt * 7));
    ready = lerp(ready, Number(state.phase === 'countdown'), 1 - Math.exp(-dt * 6));
    const leader = racers[state.ranking[0]];
    const lastX = leader.root.position.x;
    for (const r of racers) {
      const x = lerp(r.from,r.to,fraction);
      const dx = x - r.root.position.x;
      r.stride += Math.max(0, dx) * 1.58;
      r.root.position.x = x;
      r.pose(time, r.stride, speed, ready);
    }
    const shot = framing(mode, state.phase, camera.aspect, racers, leader, time);
    const blend = snap ? 1 : 1 - Math.exp(-dt * 4.1);
    // Carry the dolly with the runners between network snapshots.
    camera.position.x += leader.root.position.x - lastX;
    target.x += leader.root.position.x - lastX;
    camera.position.lerp(shot.position, blend);
    target.lerp(shot.target, blend);
    camera.fov = lerp(camera.fov, shot.fov ?? 42, blend);
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    snap = false;
    const distance = camera.position.distanceTo(target);
    const pitch = (camera.position.y - target.y) / Math.max(.1, Math.hypot(camera.position.x-target.x,camera.position.z-target.z));
    const horizon = .5 - pitch / (2 * Math.tan(degToRad(camera.fov / 2)));
    const bank = (camera.position.y + 1.8) / ((distance + 27) * 2 * Math.tan(degToRad(camera.fov / 2)));
    sky.style.height = Math.round(height * clamp(horizon + bank,.3,.61)) + 'px';
    scene.fog.near = distance + 7;
    scene.fog.far = distance + 81;
    festival.update(time, camera, target.x, running, distance);
    renderer.render(scene, camera);
    placeMarks();

    // Prefer smooth motion to supersampling and a second reflection pass on slower GPUs.
    if (quality && delta > 0 && delta < .5 && !document.hidden) {
      frames++; seconds += delta;
      if (seconds >= 2.5) {
        if (frames / seconds < 30) {
          quality--;
          festival.reflections(false);
          resize();
        }
        seconds = 0; frames = 0;
      }
    }
    frame = requestAnimationFrame(animate);
  }

  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    container.dispatchEvent(new CustomEvent('scene-error', {detail:'图形连接已中断，刷新页面可以恢复赛场。'}));
  });
  return {
    update(next) {
      const reset = !state || (state.phase !== next.phase && next.phase === 'lobby');
      lastSnapshot = performance.now();
      for (let i = 0; i < racers.length; i++) {
        const r = racers[i], team = next.horses[i];
        r.energy = team.energy;
        r.from = reset ? team.distance : r.to;
        r.to = team.distance;
        if (reset) r.root.position.x = r.from;
      }
      if (!state) frame = requestAnimationFrame(animate);
      state = next;
      if (reset) snap = true;
    },
    camera(next) { mode = next; },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      festival.dispose();
      scene.traverse(object => {
        object.geometry?.dispose();
        object.material?.map?.dispose();
        object.material?.bumpMap?.dispose();
        object.material?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
      marks.forEach(label => label.remove());
    }
  };
}
