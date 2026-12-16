import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const materials = new Map();
function material(color, glow = false) {
  const key = `${color}-${glow}`;
  if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({
    color, roughness: .55, metalness: .08, ...(glow ? { emissive: color, emissiveIntensity: 1.7 } : {})
  }));
  return materials.get(key);
}
function shape(parent, geometry, color, position, scale = [1, 1, 1], glow = false) {
  const mesh = new THREE.Mesh(geometry, material(color, glow));
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.castShadow = !glow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const sphere = new THREE.SphereGeometry(1, 20, 14);
const box = new THREE.BoxGeometry(1, 1, 1);
const cone = new THREE.ConeGeometry(1, 1, 12);
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 12);
export function wideFraming(min, max, aspect) {
  const target = new THREE.Vector3((min + max) / 2, 3, 0);
  const direction = new THREE.Vector3(.8, .85, 1.1).normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const half = new THREE.Vector3((max - min) / 2 + 3, 3, 10.1);
  const extent = axis => Math.abs(axis.x) * half.x + Math.abs(axis.y) * half.y + Math.abs(axis.z) * half.z;
  const tangent = Math.tan(THREE.MathUtils.degToRad(42 / 2));
  const distance = extent(direction) + Math.max(extent(right) / (tangent * aspect * .84), extent(up) / (tangent * .66));
  return { target, position: direction.multiplyScalar(distance).add(target), distance };
}
function textSprite(text, color = '#e4dfff', width = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = 128;
  const context = canvas.getContext('2d');
  context.font = 'bold 58px sans-serif';
  context.textAlign = 'center';
  context.fillStyle = color;
  context.fillText(text, width / 2, 85);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
  sprite.scale.set(8, 2, 1);
  return sprite;
}

function createHorse(horse) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  shape(body, sphere, horse.color, [0, 1.8, 0], [1.5, .86, .65]);
  shape(body, sphere, horse.accent, [.2, 1.58, 0], [1.05, .53, .66]);
  const neck = shape(body, sphere, horse.color, [1, 2.5, 0], [.62, 1.14, .51]);
  neck.rotation.z = -.33;
  shape(body, sphere, horse.color, [1.62, 3.18, 0], [.85, .73, .57]);
  shape(body, sphere, horse.accent, [2.2, 2.95, 0], [.66, .43, .54]);
  for (const side of [-1, 1]) {
    const ear = shape(body, sphere, horse.color, [1.42, 3.92, side * .36], [.2, .48, .18]);
    ear.rotation.z = -.25;
    shape(body, sphere, horse.accent, [1.5, 3.96, side * .38], [.095, .28, .13]);
    shape(body, sphere, '#151b32', [1.87, 3.34, side * .53], [.16, .22, .09]);
    shape(body, sphere, '#ffffff', [1.93, 3.42, side * .58], [.055, .07, .03]);
    shape(body, sphere, '#ef96ad', [1.95, 3.02, side * .5], [.2, .1, .065]);
    shape(body, sphere, '#79617d', [2.5, 3.05, side * .3], [.07, .065, .08]);
  }
  for (let i = 0; i < 6; i++) {
    shape(body, sphere, horse.type === 'flame' ? '#ffcd68' : horse.accent,
      [.95 - i * .11, 3.55 - i * .23, 0], [.33, .25, .55]);
  }
  shape(body, sphere, horse.color, [-1.7, 2, 0], [.66, .31, .27]).rotation.z = .65;
  shape(body, sphere, horse.accent, [-2.03, 1.7, 0], [.35, .56, .29]).rotation.z = -.5;
  shape(body, box, '#2c2845', [-.15, 2.55, 0], [1.08, .14, 1.26]);
  const badge = textSprite(String(horse.id + 1), '#fff', 128);
  badge.scale.set(.7, .7, 1);
  badge.position.set(-.15, 2.12, .73);
  body.add(badge);
  const legs = [];
  for (const x of [-.95, .9]) for (const z of [-.42, .42]) {
    const leg = new THREE.Group();
    leg.position.set(x, 1.5, z);
    shape(leg, cylinder, horse.color, [0, -.51, 0], [.19, 1.02, .19]);
    shape(leg, sphere, horse.color, [0, -1.01, 0], [.22, .22, .22]);
    shape(leg, box, '#313044', [.08, -1.28, 0], [.48, .32, .42]);
    body.add(leg); legs.push(leg);
  }
  if (horse.type === 'unicorn') {
    const horn = shape(body, cone, '#ffeab0', [1.95, 4.1, 0], [.2, 1.05, .2], true);
    horn.rotation.z = -.3;
  } else if (horse.type === 'crown') {
    shape(body, cylinder, '#ffda5e', [1.5, 3.9, 0], [.57, .25, .5]);
    for (let i = 0; i < 5; i++) {
      const angle = i * Math.PI * 2 / 5;
      shape(body, cone, '#ffe591', [1.5 + Math.cos(angle) * .43, 4.2, Math.sin(angle) * .38], [.14, .6, .14], true);
    }
  } else if (horse.type === 'bow') {
    for (const z of [-.32, .32]) {
      shape(body, sphere, '#ff3988', [1.43, 3.99, z], [.34, .22, .3]);
    }
    shape(body, sphere, '#ffdeee', [1.5, 4, 0], [.2, .23, .18]);
  } else if (horse.type === 'space') {
    const visor = new THREE.Mesh(sphere, new THREE.MeshPhysicalMaterial({
      color: '#b8e8ff', transparent: true, opacity: .14, roughness: .1, metalness: .25, side: THREE.FrontSide
    }));
    visor.position.set(1.8, 3.2, 0); visor.scale.set(1.18, 1.02, .84); body.add(visor);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.73, .065, 8, 28), material('#c3efff', true));
    ring.rotation.x = Math.PI / 2; ring.position.set(1.6, 2.57, 0); body.add(ring);
  } else if (horse.type === 'bolt') {
    const bolt = shape(body, box, '#dcff8b', [1.1, 3.63, .57], [.6, .13, .1], true);
    bolt.rotation.z = .7;
  } else {
    for (let i = 0; i < 3; i++) shape(body, cone, '#ffb957', [1.05 + i * .2, 3.92, 0], [.17, .6 - i * .1, .24], true);
  }
  const label = textSprite(`${String(horse.id + 1).padStart(2, '0')}  ${horse.name}`, horse.accent);
  label.position.set(0, 5.15, 0); label.scale.set(4, 1, 1); group.add(label);
  const dust = new THREE.Group();
  const particles = [];
  for (let i = 0; i < 8; i++) particles.push(shape(dust, sphere, horse.color, [0, 0, 0], [.08, .08, .08], true));
  group.add(dust);
  return { group, body, legs, particles };
}

export function createScene(container, horses) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  container.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#252342');
  scene.fog = new THREE.FogExp2('#353258', .009);
  const camera = new THREE.PerspectiveCamera(42, 1, .1, 10000);
  camera.position.set(7, 28, 38);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .28, .5, .9);
  composer.addPass(bloom);
  scene.add(new THREE.HemisphereLight('#d9c8ff', '#3f5760', 2.1));
  const key = new THREE.DirectionalLight('#ffe8d9', 3);
  key.position.set(-15, 35, 18);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -45, right: 45, top: 35, bottom: -35 });
  key.shadow.bias = -.001;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#9c97ff', 2.7);
  rim.position.set(15, 15, -30); scene.add(rim);
  const track = new THREE.Group(); scene.add(track);
  shape(track, box, '#283346', [2400, -.42, 0], [5000, .65, 24]);
  shape(track, box, '#1b2838', [2400, -.8, 0], [5000, .2, 180]);
  for (let lane = 0; lane <= 6; lane++) {
    shape(track, box, lane === 0 || lane === 6 ? '#b69aff' : '#7d859d',
      [2400, -.075, (lane - 3) * 3.6], [5000, .04, .07], lane === 0 || lane === 6);
  }
  const dashes = new THREE.InstancedMesh(box, material('#667086'), 2000);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 2000; i++) {
    matrix.compose(new THREE.Vector3(Math.floor(i / 5) * 12 - 60, -.04, (i % 5 - 2) * 3.6),
      new THREE.Quaternion(), new THREE.Vector3(2, .03, .1));
    dashes.setMatrixAt(i, matrix);
  }
  scene.add(dashes);
  const startLine = new THREE.Group();
  for (let i = 0; i < 22; i++) for (let j = 0; j < 2; j++) {
    shape(startLine, box, (i + j) % 2 ? '#eee5f9' : '#3b375a', [j * .65 - 1.7, -.01, i - 10.5], [.65, .035, 1]);
  }
  scene.add(startLine);
  const environment = new THREE.Group(); scene.add(environment);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 18; i++) {
      const x = i * 12 - 100;
      shape(environment, box, '#5e5b80', [x, .9, side * 13], [.16, 2, .16]);
      shape(environment, box, '#b19eff', [x + 6, 1.7, side * 13], [12, .11, .11], true);
      shape(environment, box, '#73dccc', [x + 6, .8, side * 13], [12, .08, .08], true);
      if (i % 3 === 0 && side < 0) {
        shape(environment, cylinder, '#47455e', [x, 6, side * 17], [.18, 12, .18]);
        const lamp = shape(environment, box, '#e2cfff', [x, 12, side * 17], [2, .2, .7], true);
        lamp.rotation.z = side * .25;
      }
    }
    for (let i = 0; i < 12; i++) {
      const x = i * 18 - 90;
      const height = 5 + (i * 7 % 9);
      shape(environment, box, i % 2 ? '#363451' : '#45405e', [x, height / 2 - .8, side * (40 + i % 3 * 9)], [12, height, 10]);
      shape(environment, box, i % 2 ? '#a48af7' : '#69baab', [x, height - .8, side * (35 + i % 3 * 9)], [11.8, .15, .1], true);
      for (let j = 0; j < 4; j++) {
        shape(environment, box, '#9c8ac4', [x - 4 + j * 2.6, height * .55, side * (35 + i % 3 * 9)], [.65, 1.3, .1], true);
      }
      const tree = new THREE.Group();
      tree.position.set(x + 5, 0, side * 24);
      shape(tree, cylinder, '#5b526c', [0, 1.5, 0], [.22, 3, .22]);
      for (let j = 0; j < 3; j++) shape(tree, cone, i % 2 ? '#396776' : '#68527b', [0, 3 + j * 1.1, 0], [2.4 - j * .5, 3, 2.4 - j * .5]);
      environment.add(tree);
    }
  }
  const sign = new THREE.Group();
  shape(sign, box, '#161c32', [0, 10, -25], [23, 5, .6]);
  shape(sign, box, '#a783ff', [0, 12.5, -24.6], [23, .1, .1], true);
  shape(sign, box, '#a783ff', [0, 7.5, -24.6], [23, .1, .1], true);
  const signText = textSprite('NEON DERBY', '#ded1ff');
  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(21, 5),
    new THREE.MeshBasicMaterial({ map: signText.material.map, transparent: true }));
  signFace.position.set(0, 10, -24.6);
  sign.add(signFace);
  signText.material.dispose();
  environment.add(sign);
  const moon = shape(environment, sphere, '#d8c3e9', [-30, 42, -90], [5, 5, 5], true);
  moon.castShadow = false;
  const starsGeo = new THREE.BufferGeometry();
  const points = [];
  for (let i = 0; i < 180; i++) points.push(Math.sin(i * 137.5) * 130, 22 + (i * 13 % 60), -30 - (i * 7 % 120));
  starsGeo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  environment.add(new THREE.Points(starsGeo, new THREE.PointsMaterial({ color: '#d9d6ff', size: .22, transparent: true, opacity: .75 })));
  const racers = horses.map(createHorse);
  racers.forEach((r, i) => { r.group.position.set(0, 0, (i - 2.5) * 3.6); scene.add(r.group); });
  const target = new THREE.Vector3(0, 1, 0);
  const desired = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  let state, mode = 'wide', frame, previous = performance.now();
  function resize() {
    const { width, height } = container.getBoundingClientRect();
    renderer.setSize(width, height);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize); observer.observe(container); resize();
  function animate(now) {
    const dt = Math.min((now - previous) / 1000, .1); previous = now;
    const running = state?.phase === 'racing';
    const time = now / 1000;
    racers.forEach((r, i) => {
      const h = state?.horses[i];
      const x = h?.distance || 0;
      r.group.position.x += (x - r.group.position.x) * (1 - Math.exp(-dt * 12));
      r.body.position.y = running ? Math.abs(Math.sin(time * 9 + i)) * .24 : Math.sin(time * 2 + i) * .055;
      r.body.rotation.z = running ? Math.sin(time * 9 + i) * .035 : 0;
      r.legs.forEach((leg, j) => { leg.rotation.z = running ? Math.sin(time * (9 + (h?.energy || 0) * .02) + j * Math.PI / 2 + i) * .65 : 0; });
      r.particles.forEach((p, j) => {
        p.visible = running;
        const age = (time * 1.8 + j / 8) % 1;
        p.position.set(-1.5 - age * (3 + (h?.energy || 0) * .04), .3 + Math.sin(age * Math.PI) * .45, Math.sin(j * 8) * .5);
        p.scale.setScalar((1 - age) * .13);
      });
    });
    const xs = racers.map(r => r.group.position.x);
    const min = Math.min(...xs), max = Math.max(...xs), center = (min + max) / 2;
    const leader = racers[state?.ranking[0] ?? 0];
    // Wide camera fits the entire live field, not just the leading horse.
    if (mode === 'wide') {
      const framing = wideFraming(min, max, camera.aspect);
      desired.copy(framing.position);
      desiredTarget.copy(framing.target);
      scene.fog.density = Math.min(.009, .35 / framing.distance);
    } else if (mode === 'leader') {
      desired.copy(leader.group.position).add(new THREE.Vector3(8, 6, 11));
      desiredTarget.copy(leader.group.position).add(new THREE.Vector3(.5, 2, 0));
    } else if (mode === 'side') {
      desired.set(center + 1, 6, Math.max(29, (max - min + 14) / camera.aspect * 1.55));
      desiredTarget.set(center, 1.5, 0);
    } else {
      desired.set(min + 13, 7, 18);
      desiredTarget.set(min, 2.4, 0);
    }
    if (mode !== 'wide') scene.fog.density = .009;
    const blend = 1 - Math.exp(-dt * 2.5);
    camera.position.lerp(desired, blend); target.lerp(desiredTarget, blend); camera.lookAt(target);
    environment.position.x = center;
    key.position.x = center - 15; key.target.position.x = center;
    composer.render();
    frame = requestAnimationFrame(animate);
  }
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault(); cancelAnimationFrame(frame);
    container.dispatchEvent(new CustomEvent('scene-error', { detail: '图形上下文丢失，请刷新页面恢复赛场。' }));
  });
  frame = requestAnimationFrame(animate);
  return {
    update(next) { state = next; },
    camera(next) { mode = next; },
    dispose() { cancelAnimationFrame(frame); observer.disconnect(); renderer.dispose(); }
  };
}
