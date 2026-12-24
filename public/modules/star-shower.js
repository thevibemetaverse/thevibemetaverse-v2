// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { emit } from './bus.js';
import { burst } from './fx.js';
import { playSfx } from './audio.js';
import { groundHeightAt } from './physics.js';
import { onNet, sendNet } from './net.js';
import { STAR_COUNT, STAR_SHOWER_S, starField, starGoal } from '../shared/events.js';

/**
 * The star shower: meteors across the sky, stars that land where the shared
 * schedule says, a beam of light over each, and catching them. Three instanced
 * draw calls; everything that moves is animated in shaders from the shower clock.
 */

const CATCH_RADIUS = 7.5;
const CATCH_HEIGHT = 13;
/** Ask the server again if it hasn't confirmed a catch by then. */
const CATCH_RETRY_S = 1.2;
/** Stars land on the ground and on low roofs, never up on the islands. */
const GROUND_PROBE_Y = 40;
const FALL_S = 1.5;
const METEORS = 46;
const NEVER = 1e6;
const GOLD = [0xffe9a8, 0xffd977, 0xffffff, 0xffb45e];

/** What the HUD shows. `n` and `goal` are the whole island's, `mine` is yours. */
export const starScore = { index: -1, n: 0, goal: 0, mine: 0 };

/** @type {{ x: number, y: number, z: number, landS: number, landed: boolean, caught: boolean, retryS: number }[]} */
let stars = [];
let fieldIndex = -1;
let wasActive = false;

const group = new THREE.Group();
const uniforms = {
  uT: { value: 0 },
  uTime: { value: 0 },
  uNight: { value: 0 },
};
const home = new THREE.InstancedBufferAttribute(new Float32Array(STAR_COUNT * 4), 4); // xyz + landing time
const caughtAt = new THREE.InstancedBufferAttribute(new Float32Array(STAR_COUNT).fill(NEVER), 1);

/** Radiant: every streak falls along this line, as in a real shower. */
const FALL_DIR = new THREE.Vector3(0.42, -1, 0.3).normalize();

const SHOWER_GLSL = /* glsl */ `
  uniform float uT, uTime, uNight;
  attribute vec4 aHome;
  attribute float aCaught;
  // 0 before landing, pops to 1, back to 0 when caught or when the shower ends.
  float presence() {
    float t = uT - aHome.w;
    float pop = t < 0.0 ? 0.0 : 1.0 - exp(-7.0 * t) * cos(14.0 * t);
    return pop * (1.0 - smoothstep(0.0, 0.35, uT - aCaught)) * (1.0 - smoothstep(${(STAR_SHOWER_S - 2).toFixed(1)}, ${STAR_SHOWER_S.toFixed(1)}, uT));
  }
`;

/** Premultiplied glow: covers what's behind by day, mostly adds at night, so it reads against both skies. */
const GLOW_BLEND = {
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
};
const GLOW_OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * mix(0.85, 0.5, uNight));
`;

function instanced(/** @type {THREE.BufferGeometry} */ base, /** @type {number} */ count) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const name of Object.keys(base.attributes)) geo.setAttribute(name, base.attributes[name]);
  geo.instanceCount = count;
  return geo;
}

function addMesh(/** @type {THREE.BufferGeometry} */ geo, /** @type {THREE.ShaderMaterialParameters} */ params, order = 0) {
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms, ...params }));
  // Spread over the whole island: something is nearly always in view.
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  group.add(mesh);
}

/** Plump five-pointed star. */
function starGeometry() {
  const pos = [];
  for (let i = 0; i < 10; i++) {
    const rim = (/** @type {number} */ k) => {
      const a = (k / 10) * Math.PI * 2;
      const r = k % 2 ? 0.52 : 1;
      return [Math.sin(a) * r, Math.cos(a) * r, 0];
    };
    pos.push(0, 0, 0.42, ...rim(i + 1), ...rim(i), 0, 0, -0.42, ...rim(i), ...rim(i + 1));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function addStars() {
  const geo = instanced(starGeometry(), STAR_COUNT);
  geo.setAttribute('aHome', home);
  geo.setAttribute('aCaught', caughtAt);
  addMesh(geo, {
    vertexShader: /* glsl */ `
      ${SHOWER_GLSL}
      varying vec3 vNormalW;
      varying float vCore;
      void main() {
        float a = uTime * 1.6 + aHome.x;
        mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
        vec3 p = position * 3.3 * presence();
        vec3 n = normal;
        p.xz = turn * p.xz;
        n.xz = turn * n.xz;
        p += aHome.xyz;
        p.y += 5.2 + sin(uTime * 2.0 + aHome.z) * 0.5 + 14.0 * smoothstep(0.0, 0.35, uT - aCaught);
        vNormalW = n;
        vCore = 1.0 - length(position.xy);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec3 vNormalW;
      varying float vCore;
      void main() {
        float facet = 0.62 + 0.38 * dot(normalize(vNormalW), vec3(0.4, 0.75, 0.53));
        vec3 color = mix(vec3(1.0, 0.3, 0.015), vec3(1.7, 0.85, 0.09), clamp(vCore * 1.4, 0.0, 1.0)) * facet * (0.95 + 0.5 * uNight);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
  });
}

/** Upright beam that turns to face the camera, plus a pool of light on the ground. */
function addBeams() {
  const beam = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const pool = new THREE.PlaneGeometry(1, 1);
  const base = new THREE.BufferGeometry();
  const join = (/** @type {string} */ name, /** @type {number} */ size) =>
    base.setAttribute(name, new THREE.Float32BufferAttribute([...beam.attributes[name].array, ...pool.attributes[name].array], size));
  join('position', 3);
  join('uv', 2);
  base.setAttribute('aPool', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1));
  base.setIndex([...beam.index.array, ...Array.from(pool.index.array, (i) => i + 4)]);
  const geo = instanced(base, STAR_COUNT);
  geo.setAttribute('aHome', home);
  geo.setAttribute('aCaught', caughtAt);
  addMesh(geo, {
    vertexShader: /* glsl */ `
      ${SHOWER_GLSL}
      attribute float aPool;
      varying vec2 vUv;
      varying float vPool, vPresence;
      void main() {
        vUv = uv;
        vPool = aPool;
        vPresence = min(1.0, presence());
        vec3 p = aHome.xyz;
        if (aPool > 0.5) {
          p += vec3(position.x, 0.0, position.y) * 22.0;
          p.y += 0.7;
        } else {
          vec2 toEye = normalize(cameraPosition.xz - p.xz);
          float far = distance(cameraPosition.xz, p.xz);
          // Widens with distance so it never drops below a pixel or two.
          float width = 5.0 + far * 0.012;
          p.xz += vec2(toEye.y, -toEye.x) * position.x * width;
          p.y += position.y * 150.0 * vPresence;
        }
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying vec2 vUv;
      varying float vPool, vPresence;
      void main() {
        float a;
        float core = 0.0;
        if (vPool > 0.5) {
          float d = max(0.0, 1.0 - length(vUv - 0.5) * 2.0);
          a = d * d * 0.6;
        } else {
          float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
          core = pow(across, 6.0);
          float drift = 0.85 + 0.15 * sin(vUv.y * 30.0 - uTime * 4.0);
          a = (across * across * 0.35 + core * 0.65) * pow(1.0 - vUv.y, 1.5) * smoothstep(0.0, 0.02, vUv.y) * drift;
        }
        a *= vPresence * mix(0.95, 0.8, uNight);
        gl_FragColor = vec4(mix(vec3(1.2, 0.45, 0.04), vec3(1.9, 1.35, 0.55), core), 1.0);
        ${GLOW_OUT}
      }
    `,
    ...GLOW_BLEND,
  }, 3);
}

/** One quad per streak: the first STAR_COUNT end at a star, the rest cross the high sky on a loop. */
function addStreaks() {
  const count = STAR_COUNT + METEORS;
  const geo = instanced(new THREE.PlaneGeometry(1, 1), count);
  const target = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const seed = new THREE.InstancedBufferAttribute(new Float32Array(count), 1); // 0 → a landing star
  for (let i = 0; i < METEORS; i++) seed.array[STAR_COUNT + i] = 0.05 + (0.95 * i) / METEORS;
  geo.setAttribute('aTarget', target);
  geo.setAttribute('aSeed', seed);
  streakTargets = target;
  addMesh(geo, {
    vertexShader: /* glsl */ `
      uniform float uT, uTime;
      attribute vec4 aTarget;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vAlpha;
      const vec3 DIR = vec3(${FALL_DIR.toArray().map((v) => v.toFixed(4)).join(', ')});
      float rnd(float n) { return fract(sin(n * 91.345 + aSeed * 47.13) * 43758.5453); }
      void main() {
        vUv = uv;
        vec3 head;
        float len, width;
        vec3 dir = DIR;
        if (aSeed == 0.0) {
          float u = (uT - aTarget.w) / ${FALL_S.toFixed(1)} + 1.0;
          vAlpha = u < 0.0 ? 0.0 : 1.0 - smoothstep(1.0, 1.25, u);
          head = aTarget.xyz + vec3(0.0, 4.0, 0.0) - DIR * 460.0 * (1.0 - min(u, 1.0));
          len = 95.0 * (1.0 - smoothstep(1.0, 1.2, u));
          width = 5.0;
        } else {
          float period = 3.2 + 3.0 * aSeed;
          float cycle = uT / period + aSeed * 7.0;
          float n = floor(cycle);
          float u = fract(cycle) * period / 1.25;
          float a = rnd(n) * 6.28318;
          float r = 420.0 + 620.0 * rnd(n + 0.31);
          dir = normalize(DIR + vec3(0.9, 0.55, 0.5));
          head = vec3(cos(a) * r, 330.0 + 330.0 * rnd(n + 0.67), sin(a) * r) + dir * 520.0 * u;
          vAlpha = u > 1.0 ? 0.0 : sin(u * 3.14159) * (0.45 + 0.55 * rnd(n + 0.9)) * smoothstep(0.0, 2.0, uT) * (1.0 - smoothstep(${(STAR_SHOWER_S - 6).toFixed(1)}, ${(STAR_SHOWER_S - 1).toFixed(1)}, uT));
          len = 230.0;
          width = 8.0;
        }
        vec3 p = head - dir * len * (1.0 - uv.x);
        vec3 across = normalize(cross(dir, cameraPosition - p));
        p += across * position.y * width;
        gl_Position = vAlpha <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float head = pow(vUv.x, 14.0);
        // Thin tail, bright round head.
        float a = pow(across, mix(3.5, 1.2, head)) * (pow(vUv.x, 2.2) * 0.7 + head) * (1.0 - smoothstep(0.985, 1.0, vUv.x)) * vAlpha;
        a = min(1.0, a);
        gl_FragColor = vec4(mix(vec3(0.75, 1.0, 1.6), vec3(2.0, 1.8, 1.3), pow(vUv.x, 4.0)), 1.0);
        ${GLOW_OUT}
      }
    `,
    ...GLOW_BLEND,
  }, 3);
}

/** @type {THREE.InstancedBufferAttribute} */
let streakTargets;

export function initStarShower() {
  group.name = 'star-shower';
  group.visible = false;
  addStars();
  addBeams();
  addStreaks();
  state.scene?.add(group);

  onNet('star_progress', applyScore);
  onNet('star_finale', applyScore);
  onNet('star_caught', (msg) => {
    if (msg.index !== fieldIndex || !stars[msg.i]) return;
    starScore.mine = Number(msg.mine) || starScore.mine;
    collect(msg.i);
  });
  onNet('welcome', (msg) => {
    if (!msg.starShower) return;
    applyScore(msg.starShower);
    starScore.mine = msg.starShower.mine.length;
    alreadyMine = { index: msg.starShower.index, ids: msg.starShower.mine };
  });
}

/** Stars this player caught before a reload, removed quietly once the field is laid out. */
let alreadyMine = { index: -1, ids: /** @type {number[]} */ ([]) };

function applyScore(/** @type {{ index: number, n: number, goal: number }} */ { index, n, goal }) {
  if (index !== starScore.index) starScore.mine = 0;
  Object.assign(starScore, { index, n: Number(n) || 0, goal: Number(goal) || 0 });
}

function layOut(/** @type {number} */ index) {
  fieldIndex = index;
  stars = starField(index).map(({ x, z, landS }) => ({
    x, z, landS, y: groundHeightAt(x, z, GROUND_PROBE_Y), landed: false, caught: false, retryS: 0,
  }));
  stars.forEach((s, i) => {
    home.setXYZW(i, s.x, s.y, s.z, s.landS);
    streakTargets.setXYZW(i, s.x, s.y, s.z, s.landS);
  });
  caughtAt.array.fill(NEVER);
  home.needsUpdate = streakTargets.needsUpdate = caughtAt.needsUpdate = true;
  if (starScore.index !== index) applyScore({ index, n: 0, goal: starGoal(state.remotePlayers.size + 1) });
}

function hideAlreadyMine() {
  if (alreadyMine.index !== fieldIndex || !alreadyMine.ids.length) return;
  for (const i of alreadyMine.ids) {
    if (!stars[i]) continue;
    stars[i].caught = true;
    caughtAt.array[i] = -1;
  }
  caughtAt.needsUpdate = true;
  alreadyMine.ids = [];
}

function collect(/** @type {number} */ i) {
  const star = stars[i];
  if (star.caught) return;
  star.caught = true;
  caughtAt.setX(i, uniforms.uT.value);
  caughtAt.needsUpdate = true;
  burst({ position: { x: star.x, y: star.y + 5, z: star.z }, count: 34, color: GOLD, speed: 24, size: 1, life: 0.9, gravity: 12 });
  emit('quest', { id: 'star', n: starScore.mine });
}

function land(/** @type {number} */ i) {
  const star = stars[i];
  star.landed = true;
  if (star.caught) return;
  const position = { x: star.x, y: star.y + 2, z: star.z };
  burst({ position, count: 26, color: GOLD, speed: 30, size: 1.3, life: 0.9, gravity: 26, velocity: { x: 0, y: 9, z: 0 } });
  playSfx('star', { position, volume: 0.6, pitch: 0.9 + (i % 5) * 0.06 });
}

/** @param {import('../shared/events.js').StarShower} shower */
export function updateStarShower(shower) {
  if (shower.active !== wasActive) {
    wasActive = shower.active;
    group.visible = shower.active;
    emit(shower.active ? 'event:start' : 'event:end', { id: 'stars' });
  }
  if (!shower.active) return;
  if (shower.index !== fieldIndex) {
    layOut(shower.index);
    // Joined midway: what already fell is simply there.
    for (const s of stars) s.landed = s.landS < shower.s - 0.5;
  }
  hideAlreadyMine();
  uniforms.uT.value = shower.s;
  uniforms.uTime.value = env.shaderTime;
  uniforms.uNight.value = env.night;

  const p = state.player?.position;
  if (!p) return;
  for (let i = 0; i < stars.length; i++) {
    const star = stars[i];
    if (star.caught || shower.s < star.landS) continue;
    if (!star.landed) land(i);
    if (Math.abs(p.y - star.y) > CATCH_HEIGHT || Math.hypot(p.x - star.x, p.z - star.z) > CATCH_RADIUS) continue;
    if (shower.s < star.retryS) continue;
    star.retryS = shower.s + CATCH_RETRY_S;
    sendNet({ type: 'star', index: fieldIndex, i });
  }
}
