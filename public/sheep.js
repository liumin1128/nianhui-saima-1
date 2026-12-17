import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// X is forward along the lane, Y is up. Bake all rigid parts of a joint into
// one vertex-coloured mesh per finish, leaving only moving joints to animate.
const ball = new THREE.SphereGeometry(1, 16, 12);
const tuft = new THREE.SphereGeometry(1, 12, 8);
const smooth = new THREE.SphereGeometry(1, 36, 24);
const gold = '#ffb533', cream = '#ffefd8', brown = '#56262a';
const cloth = ['#ed2234', '#00a98e', '#8850ed', '#f43c89', '#ff970c', '#1686ed'];

function finish(shininess, specular, rim) {
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, shininess, specular });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.6);
      outgoingLight += vec3(1.0, .65, .33) * edge * ${rim.toFixed(2)} * max(0., normal.y + .38);
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'sheep-' + rim;
  return material;
}
const satin = finish(25, '#43302a', .23);
const enamel = finish(65, '#c88849', .44);
const wool = finish(12, '#352932', .55);
// Seeded fine-scale relief for the curls. Mipmaps keep it stable at a distance.
const fibers = new Uint8Array(128 * 64);
for (let i = 0; i < fibers.length; i++) fibers[i] = 127 + 126 * Math.sin(i * i * 133.17);
wool.bumpMap = new THREE.DataTexture(fibers, 128, 64, THREE.RedFormat);
wool.bumpMap.generateMipmaps = true;
wool.bumpMap.magFilter = THREE.LinearFilter;
wool.bumpMap.minFilter = THREE.LinearMipmapLinearFilter;
wool.bumpMap.needsUpdate = true;
wool.bumpScale = .24;
const shiny = finish(90, '#301d23', .07);

function joint(parent, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

function sculpt(parent, build) {
  const batches = new Map();
  function add(geo, color, x, y, z, sx, sy, sz, mat = satin, rx = 0, ry = 0, rz = 0) {
    const g = geo.clone();
    const pos = g.attributes.position;
    const paint = new THREE.Color(color);
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const v = pos.getY(i);
      // Soft occlusion at the underside of overlapping locks of fleece.
      const ao = mat === wool ? .87 + .13 * v + .035 * Math.sin(i * 74.36) : 1;
      colors[i * 3] = paint.r * ao;
      colors[i * 3 + 1] = paint.g * ao;
      colors[i * 3 + 2] = paint.b * ao;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.scale(sx, sy, sz);
    g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz);
    g.translate(x, y, z);
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(g);
  }
  function oval(...args) { add(ball, ...args); }
  function curl(...args) { add(tuft, ...args); }
  function line(points, radius, color, mat = satin) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(curve, 16, radius, 8), color, 0, 0, 0, 1, 1, 1, mat);
  }
  build({ add, oval, curl, line });
  for (const [mat, parts] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    parent.add(mesh);
  }
}

// Tapered, ridged ram horn, winding forwards from the temple to the cheek.
function spiral(side) {
  const path = [];
  const steps = 68;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = 2.64 - t * 6.76, radius = .525 - .43 * t;
    path.push(new THREE.Vector3(.18 + .64 * Math.sin(t * 1.7), .535 + Math.sin(a) * radius, side * (1.147 + Math.cos(a) * radius)));
  }
  const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), steps, 1, 12);
  const { position, normal } = tube.attributes;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = (.224 - .14 * t) * (1 - .095 * Math.cos(i * Math.PI / 2)) * Math.min(1, (steps - i) / 3);
    for (let j = 0; j <= 12; j++) {
      const k = 13 * i + j, p = path[i];
      position.setXYZ(k, p.x + r * normal.getX(k), p.y + r * normal.getY(k), p.z + r * normal.getZ(k));
    }
  }
  tube.computeVertexNormals();
  return tube;
}
const horns = [spiral(-1), spiral(1)];

function headdress({ oval, curl, line }, type, silk, color) {
  if (type === 'knot') {
    for (const s of [-1, 1]) {
      oval(silk, .29, 1.19, s * .29, .21, .22, .34, satin, -s * .38);
      oval('#ff693e', .47, 1.18, s * .27, .06, .065, .21, satin, -s * .38);
    }
    oval(gold, .51, 1.14, 0, .17, .18, .18, enamel);
    oval(silk, .65, 1.14, 0, .07, .1, .1, enamel);
  } else if (type === 'bamboo') {
    line([[.18, .93, 0], [.18, 1.23, -.02], [.17, 1.47, .08]], .041, '#578011');
    oval('#99d929', .17, 1.39, .22, .1, .145, .36, satin, -.52);
    oval('#47c04b', .17, 1.29, -.24, .1, .14, .32, satin, .32);
    oval(gold, .39, 1.04, 0, .11, .13, .14, enamel);
  } else if (type === 'star') {
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * .4;
      oval(gold, .59, 1.19 + Math.cos(a) * .18, Math.sin(a) * .18, .126, .25, .13, enamel, a);
    }
    oval('#fff195', .62, 1.19, 0, .155, .206, .206, enamel);
  } else if (type === 'blossom') {
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * .4;
      oval(silk, .697, .97 + Math.cos(a) * .225, -.50 + Math.sin(a) * .225, .126, .208, .176, satin, a);
    }
    oval(gold, .822, .97, -.50, .12, .16, .16, enamel);
  } else if (type === 'ingot') {
    oval(gold, .18, 1.07, 0, .34, .218, .52, enamel);
    oval('#ffe25b', .18, 1.22, 0, .26, .207, .33, enamel);
    for (const s of [-1, 1]) oval(gold, .18, 1.19, s * .42, .29, .27, .125, enamel, s * .61);
    oval('#ee3430', .51, 1.08, 0, .052, .1, .1, enamel);
  } else {
    oval(silk, .08, 1.08, 0, .43, .32, .55);
    for (let i = -2; i <= 2; i++) curl(color, .38, 1.03, i * .21, .158, .129, .174, wool);
    oval(cream, .07, 1.44, 0, .2, .2, .2, wool);
  }
}

export function createSheep(team) {
  const root = new THREE.Group();
  root.scale.z = .958;
  const body = joint(root, 0, 1.32);
  const head = joint(body, .86, 1.04);
  const eyes = joint(head, 0, -.085);
  const tail = joint(body, -1.18, .22);
  const scarf = joint(body, .52, .24, .57);
  const silk = cloth[team.id];
  const tint = new THREE.Color(team.accent).lerp(new THREE.Color(team.color), .24);
  sculpt(body, ({ add, oval, curl }) => {
    add(smooth, team.accent, -.12, 0, 0, 1.24, .90, .89, wool);
    for (let i = 0; i < 60; i++) {
      const a = i * 2.4, y = (i + .5) / 30 - 1, radius = Math.sqrt(1 - y * y);
      const size = .323 + .036 * Math.sin(i * 29);
      curl(i % 4 ? team.accent : tint, -.14 + Math.sin(a) * radius, y * .69, Math.cos(a) * radius * .69,
        size * 1.18, size, size, wool);
    }
    // Silk collar, gold braid and bell.
    oval(silk, .72, .18, 0, .88, .34, .925, satin, 0, 0, -.2);
    oval(gold, .72, .06, 0, .84, .25, .905, enamel, 0, 0, -.2);
    oval(silk, .73, .052, 0, .85, .274, .9, satin, 0, 0, -.2);
    oval(gold, 1.524, -.234, 0, .2, .223, .214, enamel);
    oval('#ffe385', 1.53, -.201, 0, .207, .037, .228, enamel);
    oval(brown, 1.718, -.27, 0, .02, .037, .032);
  });
  sculpt(tail, ({ oval }) => oval(cream, -.22, .17, 0, .35, .31, .3, wool));
  sculpt(scarf, ({ oval }) => {
    for (const s of [-1, 1]) {
      oval(silk, -.75, .14 + s * .13, .35, .89, .174, .091, satin, -.34, .19, -.25 - s * .16);
      oval(gold, -1.32, .32 + s * .22, .475, .052, .145, .078, enamel, -.34, .19, -.25 - s * .16);
    }
  });

  sculpt(head, parts => {
    const { add, oval, curl, line } = parts;
    add(smooth, tint, -.045, .1, 0, .98, 1, 1.15, wool);
    // A scalloped wool hood frames the cheeks.
    for (let i = 0; i < 18; i++) {
      const a = i * Math.PI / 9;
      curl(i % 3 ? team.accent : tint, .12, .086 + Math.cos(a) * .83, Math.sin(a) * .945, .6, .31, .33, wool);
    }
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      curl(team.accent, -.55, .1 + Math.cos(a) * .59, Math.sin(a) * .704, .385, .36, .39, wool);
    }
    add(smooth, '#ffd6ab', .595, -.104, 0, .641, .747, .908);
    oval('#ffe4be', 1.065, -.337, 0, .199, .26, .44);
    for (const s of [-1, 1]) {
      add(horns[(s + 1) / 2], '#d68739', 0, 0, 0, 1, 1, 1, enamel);
      oval('#ff847f', 1.063, -.277, s * .601, .045, .097, .163, satin, 0, -s * .7);
      line([[1.153, .192, s * .29], [1.105, .234, s * .399], [1.062, .202, s * .49]], .028, '#804133');
      line([[1.286, -.343, 0], [1.263, -.412, s * .092], [1.254, -.37, s * .171]], .022, brown);
    }
    oval(brown, 1.27, -.293, 0, .062, .072, .102);
    // Hairline and folded headband.
    oval(silk, .24, .597, 0, .72, .288, 1.013, satin, 0, 0, -.046);
    oval(gold, .24, .69, 0, .725, .174, .985, enamel);
    for (let i = -2; i <= 2; i++) {
      const u = Math.abs(i);
      curl(team.accent, .753 - u * u * .071, .524 + u * .025, .353 * i, .28, .24 + (u ? 0 : .039), .279, wool);
      curl(tint, .24, .824 - u * .06, .31 * i, .45, .299, .285, wool);
    }
    headdress(parts, team.type, silk, team.color);
  });
  const ears = [], legs = [];
  for (const s of [-1, 1]) {
    const ear = joint(head, .084, -.09, s * .93);
    sculpt(ear, ({ oval }) => {
      oval('#ffdcad', .023, -.121, s * .428, .165, .242, .474, satin, s * .38);
      oval('#ff9285', .166, -.121, s * .437, .065, .15, .36, satin, s * .38);
    });
    ears.push(ear);
  }
  sculpt(eyes, ({ oval }) => {
    for (const s of [-1, 1]) {
      const rot = -s * .32;
      oval('#4d211f', 1.15, .015, s * .406, .091, .205, .162, shiny, 0, rot);
      oval('#241426', 1.18, .039, s * .416, .088, .171, .147, shiny, 0, rot);
      oval('#b66a33', 1.204, -.114, s * .428, .019, .03, .077, shiny, 0, rot);
      oval('#ffffff', 1.25 - s * .014, .099, s * .425 + .045, .033, .059, .052, satin);
      oval('#fff5d9', 1.24 + s * .02, -.038, s * .425 - .057, .018, .026, .023, satin);
    }
  });
  for (const x of [-.78, .74]) for (const z of [-.495, .495]) {
    const hip = joint(body, x, -.32, z);
    const knee = joint(hip, 0, -.47);
    sculpt(hip, ({ oval }) => {
      oval(team.accent, 0, -.154, 0, .262, .39, .262, wool);
    });
    sculpt(knee, ({ oval }) => {
      oval('#ffdfb7', 0, -.14, 0, .164, .31, .164);
      oval(silk, 0, -.257, 0, .174, .094, .18);
      oval('#522734', .04, -.393, 0, .228, .155, .19);
    });
    legs.push({ hip, knee, front: x > 0, side: Math.sign(z) });
  }

  const phase = team.id * 2.39;
  function pose(time, stride, speed, ready = 0) {
    const t = time + phase;
    const wave = Math.sin(stride);
    body.rotation.z = -speed * Math.cos(stride) * .105 - ready * .055;
    head.position.y = 1.04 + .032 * Math.sin(2.32 * t) - ready * .07;
    head.rotation.x = .086 * Math.sin(t * 1.58) * (1 - speed);
    head.rotation.y = .139 * Math.sin(t * 1.25) * (1 - speed) + .025 * Math.cos(stride) * speed;
    head.rotation.z = .064 + .033 * Math.sin(t * 1.93) - speed * (.068 * Math.cos(stride + .46) + .067);
    eyes.scale.y = 1 - .96 * Math.max(0, 1 - Math.abs((t % 4.83) - 1.4) * 10);
    ears.forEach((ear, i) => {
      ear.rotation.x = (i ? 1 : -1) * (.107 * Math.cos(t * 3.3 + i) + speed * .23 * Math.cos(stride - .6));
    });
    tail.rotation.z = Math.sin(t * 6.2) * .24 + .212 * speed * wave;
    scarf.rotation.z = -.09 + .06 * Math.cos(t * 3.1) + speed * (.18 * wave - .22);
    // Keep a hoof planted on each landing. Follow the lowest hoof through
    // both hinges, then allow a short airborne arc as the legs reach out.
    const pitch = body.rotation.z;
    let floor = 0;
    for (const { hip, knee, front, side } of legs) {
      const a = stride + (front ? 0 : Math.PI + .38) + side * .35;
      const fold = Math.max(0, -Math.cos(a));
      hip.rotation.z = speed * (.78 * Math.sin(a) + (front ? .22 : -.24) * fold);
      knee.rotation.z = (front ? -1 : 1) * (speed * (.18 + .96 * fold) + ready * .64);
      const thigh = pitch + hip.rotation.z, shin = thigh + knee.rotation.z;
      const ankle = hip.position.x * Math.sin(pitch) + hip.position.y * Math.cos(pitch)
        + knee.position.y * Math.cos(thigh) + .04 * Math.sin(shin) - .393 * Math.cos(shin);
      floor = Math.max(floor, .155 - ankle);
    }
    body.position.y = Math.max(floor, 1.32 + speed * (.24 * wave * wave - .102) - ready * .1);
  }
  pose(0, 0, 0);
  return { root, head, pose };
}

export function lightSheep(scene) {
  const sky = new THREE.HemisphereLight('#fff1f7', '#ffb5a2', 1.39);
  const key = new THREE.DirectionalLight('#fff1d6', 1.97);
  key.position.set(8, 11, 6);
  const rim = new THREE.DirectionalLight('#ffb754', 3.2);
  rim.position.set(-6, 4, -5);
  const fill = new THREE.DirectionalLight('#b4d6ff', 1.13);
  fill.position.set(3, 4, -9);
  scene.add(sky, key, rim, fill);
}
