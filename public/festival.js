import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

function texture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function radial(stops) {
  return texture(128, 128, ctx => {
    const fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [position, color] of stops) fade.addColorStop(position, color);
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 128, 128);
  });
}

// One lane of lacquered timber with inlaid brass, diamonds and fine woodgrain.
function lacquer(ctx, width, height) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  for (const [stop, color] of [[0, '#a52f28'], [.18, '#831925'], [.48, '#6d1425'], [.84, '#8b2026'], [1, '#ad3827']]) {
    gradient.addColorStop(stop, color);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 3900; i++) {
    ctx.fillStyle = i % 2 ? '#ffac750d' : '#28001b16';
    ctx.fillRect(Math.random() * width, Math.random() * height, Math.random() * 300, Math.random() * 2.5);
  }
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = '#42092199';
    ctx.fillRect(0, i * height / 6, width, 1);
    ctx.fillRect((i * 243) % width, i * height / 6, 1, height / 6);
  }
  for (const side of [0, height]) {
    for (const [w, color] of [[24, '#d15e2a'], [21, '#6f1520'], [7, '#ffc366'], [3, '#fff0af']]) {
      ctx.fillStyle = color;
      ctx.fillRect(0, side - w, width, w * 2);
    }
    for (let i = 1; i <= 4; i++) {
      ctx.save();
      ctx.translate((i - .5) * width / 4, side);
      ctx.rotate(Math.PI * .25);
      for (const [r, color] of [[22, '#ffcb6d'], [18, '#a42c14'], [10, '#ffe697']]) {
        ctx.fillStyle = color;
        ctx.fillRect(-r, -r, r * 2, r * 2);
      }
      ctx.restore();
    }
  }
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = i % 3 ? '#ffc85a62' : '#fff9b4be';
    ctx.fillRect(Math.random() * width, Math.random() * height, 1 + Math.random() * 8, 1 + Math.random() * 3);
  }
}

// The bridge stands above a canal. Small strips of light break up the
// reflections from the buildings, with a cooler pool of shadow at its base.
function fadeInDistance(material) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
      #include <fog_fragment>
      gl_FragColor *= 1. - smoothstep(fogNear + 6.,fogFar - 10.,vFogDepth);
    `);
  };
}

function makeCanal(scene) {
  const water = new THREE.Mesh(new THREE.PlaneGeometry(8000, 6000, 80, 60), new THREE.ShaderMaterial({
    uniforms: { time:{value:0}, focus:{value:0} },
    vertexShader: `
      varying vec3 world;
      varying float depth;
      void main() {
        world = (modelMatrix * vec4(position,1.)).xyz;
        vec4 view = modelViewMatrix * vec4(position,1.);
        depth = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform float time;
      uniform float focus;
      varying vec3 world;
      varying float depth;
      float hash(vec2 p) {
        vec3 q = fract(p.xyx*vec3(.1031,.103,.0973));
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),f.x), f.y);
      }
      void main() {
        vec2 p = world.xz;
        float wave = noise(p*vec2(1.25,8.) + time*.55)
                   + noise(p*vec2(3.,2.4) - time*.7);
        float light = noise(vec2(p.x*.42 + wave*.33,p.y*.046));
        float lamp = pow(max(cos(p.x*.873 + wave*.5), 0.),9.);
        float dusk = smoothstep(focus - 17.,focus + 45.,depth);
        vec3 c = mix(vec3(.015,.012,.063),vec3(.13,.059,.19),light*wave*.55);
        c += vec3(.97,.21,.02) * (pow(light,4.) + lamp*.32) * pow(wave*.74,3.);
        c += vec3(.93,.44,.09) * smoothstep(1.65,1.99,wave);
        c *= smoothstep(9.,15.,abs(p.y))*.84 + .16;
        c = mix(c,vec3(.56,.146,.154),dusk*dusk*.67);
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor *= 1.-smoothstep(focus+10.,focus+38.,depth);
      }`
  }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(1200,-1.8,0);
  scene.add(water);
  const trim = new THREE.BoxGeometry(4320,.7,.45,200);
  const wood = new THREE.MeshPhongMaterial({color:'#9a2121'});
  const braid = new THREE.MeshBasicMaterial({color:'#ffbd53'});
  fadeInDistance(wood);
  fadeInDistance(braid);
  for (const side of [-1,1]) {
    const beam = new THREE.Mesh(trim, wood);
    beam.position.set(1404,-.37, side*10.99);
    const edge = new THREE.Mesh(trim, braid);
    edge.scale.y = .07;
    edge.position.set(1404,0, side*10.99);
    scene.add(beam,edge);
  }
  return water;
}

function makeTrack(scene) {
  const map = texture(1536, 512, lacquer);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const shader = Reflector.ReflectorShader;
  const road = new Reflector(new THREE.PlaneGeometry(4320, 21.6, 200, 6), {
    textureWidth: 512, textureHeight: 288, multisample: 0,
    shader: {
      uniforms: { ...shader.uniforms, pavement: {value:null}, fade: {value:0}, shine: {value:1} },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        varying vec2 vRoad;
        varying float depth;
        void main(){
          vRoad = vec2(position.x/10.8,position.y/3.6);
          vUv = textureMatrix * vec4(position,1.);
          vec4 view = modelViewMatrix * vec4(position,1.);
          depth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D pavement;
        uniform float fade;
        uniform float shine;
        varying vec4 vUv;
        varying vec2 vRoad;
        varying float depth;
        void main(){
          vec3 base = texture2D(pavement,vRoad).rgb;
          vec2 st = vUv.xy/vUv.w;
          st.y += sin(vRoad.x*700.)*.003 + base.g*.012;
          vec3 reflection = texture2D(tDiffuse, st).rgb;
          reflection += texture2D(tDiffuse, st + vec2(.003,.012)).rgb;
          reflection += texture2D(tDiffuse, st - vec2(.003,.012)).rgb;
          float edge = abs(vRoad.y)/3.;
          float lantern = pow(.5+.5*cos(vRoad.x*9.424778),4.) * pow(edge,5.);
          float haze = smoothstep(fade + 9., fade + 75., depth);
          vec3 color = base + shine * reflection * vec3(.068,.041,.042);
          color += vec3(.51,.135,.018)*lantern;
          color = mix(color, vec3(.78,.213,.127), haze);
          gl_FragColor = vec4(color,1.);
          #include <colorspace_fragment>
          gl_FragColor *= 1.-smoothstep(fade+19.,fade+80.,depth);
        }`
    }
  });
  road.material.uniforms.pavement.value = map;
  road.rotation.x = -Math.PI / 2;
  road.position.x = 1404;
  scene.add(road);

  const check = texture(240, 2160, (ctx, w, h) => {
    ctx.fillStyle = '#ffcd73';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7a1620';
    ctx.fillRect(4, 0, w - 8, h);
    for (let i = 0; i < 48; i++) {
      ctx.fillStyle = '#ffe1a1';
      ctx.fillRect(i % 2 ? 120 : 12, i * 45, 108, 45);
    }
  });
  check.anisotropy = 8;
  const line = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 21.6), new THREE.MeshBasicMaterial({map:check}));
  fadeInDistance(line.material);
  line.rotation.x = -Math.PI / 2;
  line.position.set(3.07, .025, 0);
  scene.add(line);
  return road;
}

function makeRails(scene, side, flare) {
  const group = new THREE.Group();
  group.position.z = side * 11.22;
  scene.add(group);
  const bar = new THREE.BoxGeometry();
  const brass = new THREE.MeshPhongMaterial({color:'#ec9125', specular:'#fff5bc', shininess:45});
  const gold = new THREE.MeshBasicMaterial({ color:'#ffce71' });
  const red = new THREE.MeshPhongMaterial({color:'#ad1222'});
  const paper = new THREE.MeshBasicMaterial({
    map: texture(512, 256, (ctx, w, h) => {
      const light = ctx.createLinearGradient(0, 0, 0, h);
      for (const [x,c] of [[0,'#9a0916'],[.22,'#ee2312'],[.49,'#ffad4c'],[.8,'#fa2a0a'],[1,'#8e1010']]) light.addColorStop(x,c);
      ctx.fillStyle = light;
      ctx.fillRect(0,0,w,h);
      ctx.fillStyle = '#ffd0798a';
      for (let i = 0; i < 16; i++) ctx.fillRect(i*w/16,0,2,h);
    })
  });
  for (const material of [paper,brass,gold,red]) fadeInDistance(material);
  const count = 34;
  function row(geometry, material, y, sx, sy, sz, x = 0) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const matrix = new THREE.Matrix4().makeScale(sx, sy, sz);
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, matrix.setPosition((i-19)*7.2 + x,y,0));
    group.add(mesh);
    return mesh;
  }
  row(bar, red, .12, 7.2, .34, .87);
  row(bar, red, .77, 7.2, .24, .29);
  row(bar, gold, .905, 7.2, .045, .3);
  row(bar, gold, .31, 7.2, .05, .84);
  for (let i = 1; i < 6; i++) row(bar, brass, .48, .105, .48, .105, i * 1.2);
  row(bar, red, 1.06, .34, 2.12, .34);
  row(bar, brass, .35, .53, .6, .53);
  row(bar, brass, 1.23, .48, .22, .48);
  row(bar, gold, 1.8, .4, .12, .4);
  row(new THREE.SphereGeometry(1, 20, 12),paper, 2.7, .68, .71, .68);
  const cap = new THREE.CylinderGeometry(1,1,1,18);
  for (const y of [2.04,3.36]) row(cap,brass,y,.43,.14,.43);
  row(cap,gold,3.45,.24,.1,.24);
  row(new THREE.PlaneGeometry(), flare, 2.7, 4.3, 4.3, 1);
  const lights = new THREE.PlaneGeometry();
  lights.rotateY(Math.PI/2);
  row(lights, flare, 2.7, 1, 4.3, 4.3);
  return group;
}

function makeDust(scene, spark) {
  const count = 430;
  const dust = new THREE.InstancedMesh(new THREE.PlaneGeometry(), spark, count);
  const origin = new THREE.Vector3(), size = new THREE.Vector3(), matrix = new THREE.Matrix4();
  dust.frustumCulled = false;
  scene.add(dust);
  return function update(time, camera, center, racers, running) {
    for (let i = 0; i < count; i++) {
      const seed = i * 83.267;
      let radius;
      if (i < 150) {
        const r = racers[i % racers.length];
        const age = (time * 1.94 + i * .137) % 1;
        const strength = r.energy / 100;
        radius = running ? (.21 + strength * .28) * (1-age) : 0;
        origin.set(r.root.position.x - 1 - age * (4.8+strength*4),
          .12 + Math.sin(age * Math.PI) * (.49 + .43 * Math.sin(seed)),r.root.position.z + .76 * Math.cos(seed));
      } else {
        radius = (.16 + .098 * Math.sin(seed)) * (.69 + .31 * Math.cos(seed + time * 2));
        origin.set(((i*39.71 - center + 4096)%64) + center - 42, (i*3.17+time*.49)%13,
          Math.cos(seed) * 17 + Math.sin(seed+time*.55));
      }
      size.set(radius, radius, radius);
      dust.setMatrixAt(i, matrix.compose(origin, camera.quaternion, size));
    }
    dust.instanceMatrix.needsUpdate = true;
  };
}

export function createFestival(scene, racers) {
  const track = makeTrack(scene);
  const water = makeCanal(scene);
  const flareMap = radial([[0,'#fff7ae'],[.13,'#ff9a3dba'],[.32,'#ff65165c'],[1,'#fa370000']]);
  const flare = new THREE.MeshBasicMaterial({
    transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, map:flareMap, side:THREE.DoubleSide, fog:false
  });
  // The same distance fade must apply to the halos as to the lanterns.
  flare.fog = true;
  flare.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
      gl_FragColor.a *= 1. - smoothstep(fogNear + 2.,fogFar - 16.,vFogDepth);
    `);
  };
  const rails = [-1,1].map(s => makeRails(scene, s, flare));
  const spark = flare.clone();
  spark.fog = false;
  spark.map = radial([[0,'#ffffff'],[.16,'#ffeb9e'],[.25,'#ffb547b0'],[.46,'#ff932649'],[1,'#f9470000']]);
  const updateDust = makeDust(scene, spark);
  const shadow = new THREE.MeshBasicMaterial({
    map:radial([[0,'#180416f0'],[.37,'#260419ce'],[.7,'#29011351'],[1,'#38073900']]),
    transparent:true,depthWrite:false
  });
  const shade = new THREE.PlaneGeometry(4.9, 3.18);
  for (const {root} of racers) {
    const contact = new THREE.Mesh(shade, shadow);
    contact.rotation.x = -Math.PI / 2;
    contact.position.set(.05,.025,0);
    root.add(contact);
    for (const x of [-.75,.78]) for (const z of [-.5,.5]) {
      const foot = contact.clone();
      foot.scale.set(.23,.25,1);
      foot.position.set(x,.03,z);
      root.add(foot);
    }
  }
  const reflect = track.onBeforeRender;
  return {
    update(time,camera,focus,running,distance) {
      track.material.uniforms.fade.value = distance;
      water.material.uniforms.time.value = time;
      water.material.uniforms.focus.value = distance;
      for (const rail of rails) {
        rail.position.x = Math.round(focus / 7.2) * 7.2;
        // The near balustrade would occlude the tracking camera.
        rail.visible = camera.position.z * Math.sign(rail.position.z) < 10.8;
      }
      updateDust(time,camera,focus,racers,running);
    },
    reflections(enabled) {
      track.onBeforeRender = enabled ? reflect : () => {};
      track.material.uniforms.shine.value = enabled ? 1 : 0;
    },
    dispose() { track.material.uniforms.pavement.value.dispose(); track.dispose(); }
  };
}
