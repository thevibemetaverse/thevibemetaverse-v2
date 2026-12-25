// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { on } from './bus.js';
import { serverNow } from './net.js';
import { palette } from './sky.js';
import { weather } from './weather.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, sing } from './audio-synth.js';
import { LOAD_GLSL, loadUniforms } from './load-field.js';
import { seededRandom } from './utils.js';

export const name = 'flash';

/** Radius of the first street, how far to the next, and how many. */
const FIRST = 338;
const STEP = 128;
const RINGS = 9;
const STREET = 36;
const FAR = FIRST + STEP * RINGS;
const WHEEL = { x: -560, z: 170, r: 104 };

const uniforms = {
  ...loadUniforms(),
  uFlash: { value: 0 },
  uNow: { value: 0 },
  uSky: { value: palette.horizon },
  uPixels: { value: 600 },
};

const COMMON = /* glsl */ `
  uniform float uFlash, uNow;
  uniform vec3 uSky;
  float riseAt(vec2 xz) { float r = length(xz); return max(r - 400.0, 0.0) * 0.105 + sin(atan(xz.y, xz.x) * 5.0) * 9.0 * smoothstep(420.0, 700.0, r); }
`;
const LIGHT = /* glsl */ `
  varying vec3 vWorld;
  float pick(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  /** Cold light from low in the north, and air that catches it. */
  vec3 lit(vec3 albedo, vec3 n) {
    float side = max(dot(n, normalize(vec3(0.25, 0.62, -0.74))), 0.0);
    return albedo * (vec3(0.62, 0.74, 1.0) * (side * 0.62 + 0.075 + 0.05 * n.y)) * uFlash;
  }
  vec3 through(vec3 c) {
    float d = distance(vWorld, cameraPosition);
    return mix(uSky + vec3(0.06, 0.085, 0.14) * uFlash, c, exp(-d * 0.0011));
  }
  void grain() {
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (n > uFlash * 5.0) discard;
  }
`;

SFX.thunder ??= {
  seconds: 6, gain: 0.2, send: 0.5, jitter: 0.12,
  make(o) {
    for (let i = 0; i < 7; i++) hiss(o, { f: 130 - i * 9, to: 48, q: 0.5, mode: 'low', at: i * 0.37 + ((i * 0.618) % 1) * 0.3, gain: 1 / (1 + i * 0.45), attack: 0.1 + i * 0.05, hold: 0.1, decay: 0.4 });
    sing(o, { f: 41, to: 34, glide: 3, gain: 0.25, attack: 0.5, hold: 1, decay: 0.7 });
  },
};

/** @type {THREE.Group} */
let town;
/** @type {THREE.Mesh} */
let wheel;

const shader = (/** @type {string} */ id, /** @type {string} */ vertexShader, /** @type {string} */ fragmentShader, more = {}) => new THREE.ShaderMaterial({ name: id, uniforms, vertexShader, fragmentShader, ...more });
const TAIL = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

/** Walls one unit each way; the roof is kept apart (aRoof) so each can be as steep as it likes. */
function houseGeometry() {
  const p = [];
  const n = [];
  const roof = [];
  const quad = (/** @type {number[][]} */ q, /** @type {number[]} */ normal, /** @type {number[]} */ up) => {
    for (const i of [0, 1, 2, 0, 2, 3]) { p.push(...q[i]); n.push(...normal); roof.push(up[i]); }
  };
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const a = [x * 0.5 - z * 0.5, z * 0.5 + x * 0.5];
    const b = [x * 0.5 + z * 0.5, z * 0.5 - x * 0.5];
    quad([[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], 1, b[1]], [a[0], 1, a[1]]], [x, 0, z], [0, 0, 0, 0]);
  }
  // Slopes face front and back, eaves a little proud of the wall; gables close the sides.
  for (const s of [1, -1]) {
    quad([[-0.5 * s, 1, 0.54 * s], [0.5 * s, 1, 0.54 * s], [0.5 * s, 1, 0], [-0.5 * s, 1, 0]], [0, 0.7, 0.7 * s], [0, 0, 1, 1]);
    p.push(0.5 * s, 1, 0.5, 0.5 * s, 1, -0.5, 0.5 * s, 1, 0);
    n.push(s, 0, 0, s, 0, 0, s, 0, 0);
    roof.push(0, 0, 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('aRoof', new THREE.Float32BufferAttribute(roof, 1));
  return g;
}

function houses() {
  const rand = seededRandom(1140);
  const place = [];
  const size = [];
  const add = (/** @type {number} */ r, /** @type {number} */ a, /** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ top, /** @type {number} */ d, out = 1, hip = 0) => {
    place.push(Math.cos(a) * r, Math.sin(a) * r, Math.atan2(Math.cos(a) * out, Math.sin(a) * out), rand() * 0.999 + hip);
    size.push(w, h, top, d);
  };
  for (let k = 0; k < RINGS; k++) {
    const near = FIRST + k * STEP;
    for (const [r, out] of [[near + STREET / 2 + 21, -1], [near + STEP - STREET / 2 - 21, 1]]) {
      const wide = 30 + k * 4;
      const n = Math.floor((r * Math.PI * 2) / wide);
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * Math.PI * 2;
        // Avenues run straight out, and here and there a house is missing its neighbor.
        if (Math.abs(((a / (Math.PI * 2)) * 14) % 1 - 0.5) > 0.5 - (17 * 14) / (r * Math.PI * 2) || rand() < 0.05) continue;
        const floors = 2 + Math.floor(rand() * 2.4 + (rand() < 0.16 ? 1.4 : 0));
        add(r, a, wide * (0.94 + rand() * 0.05), floors * 17 + 4 + rand() * 5, 13 + rand() * 17, 36 + rand() * 8, out);
        if (rand() < 0.3 && k < 6) add(r + rand() * 12 - 6, a + (rand() - 0.5) * 0.03, 4, floors * 17 + 30 + rand() * 10, 0.5, 5, out);
      }
    }
  }
  // Steeples, water towers, one chimney that never stopped.
  for (const [r, a, w, h, top] of [[610, 0.62, 25, 118, 105], [690, 1.42, 22, 120, 84], [560, 2.02, 30, 104, 128], [830, 2.75, 26, 150, 90], [650, 3.7, 20, 108, 92], [900, 0.2, 28, 160, 120], [760, 5.75, 24, 140, 96], [1000, 1.8, 30, 170, 130], [720, 2.36, 13, 214, 1], [742, 2.4, 11, 188, 1], [940, 3.2, 30, 150, 140]]) add(r, a, w, h, top, w, 1, 1);
  const g = houseGeometry();
  g.setAttribute('aPlace', new THREE.InstancedBufferAttribute(new Float32Array(place), 4));
  g.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(size), 4));
  g.instanceCount = place.length / 4;
  return new THREE.Mesh(g, shader('Town', /* glsl */ `
    attribute float aRoof;
    attribute vec4 aPlace, aSize;
    ${LOAD_GLSL}
    ${COMMON}
    varying vec3 vWorld, vN;
    varying vec3 vAt;
    varying vec3 vKind;
    void main() {
      if (loadedAt(aPlace.xy) > -0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      float hip = step(1.0, aPlace.w);
      vec3 p = vec3(position.x * aSize.x * (1.0 - hip * aRoof), position.y * aSize.y + aRoof * aSize.z, position.z * aSize.w);
      float c = cos(aPlace.z), s = sin(aPlace.z);
      vN = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
      vec3 w = vec3(aPlace.x + p.x * c + p.z * s, p.y + riseAt(aPlace.xy) - (position.y < 0.5 ? 40.0 : 0.0), aPlace.y + p.z * c - p.x * s);
      vWorld = w;
      // Along the wall, up it, and how high the eaves are.
      vAt = vec3(abs(normal.x) > 0.5 ? p.z : p.x, w.y - riseAt(aPlace.xy), aSize.y);
      vKind = vec3(fract(aPlace.w), abs(normal.x) > 0.5 ? aSize.w : aSize.x, normal.y > 0.1 ? 1.0 : 0.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
    }`, /* glsl */ `
    ${COMMON}
    ${LIGHT}
    varying vec3 vN, vAt, vKind;
    void main() {
      grain();
      vec3 tone = mix(mix(vec3(0.34, 0.2, 0.15), vec3(0.42, 0.37, 0.29), step(0.4, vKind.x)), vec3(0.22, 0.25, 0.27), step(0.78, vKind.x)) * (0.8 + 0.4 * fract(vKind.x * 7.0));
      vec3 glow = vec3(0.0);
      if (vKind.z > 0.5) tone = vec3(0.13, 0.14, 0.17) * (0.8 + 0.4 * fract(vKind.x * 11.0));
      else if (vKind.y > 12.0 && vAt.y < floor(vAt.z / 17.0) * 17.0) {
        float bays = max(2.0, floor(vKind.y / 9.0));
        vec2 g = vec2((vAt.x / vKind.y + 0.5) * bays, vAt.y / 17.0);
        vec2 f = abs(fract(g) - vec2(0.5, 0.55)) - vec2(0.2, 0.26);
        float soft = fwidth(g.x) + 0.02;
        float pane = 1.0 - smoothstep(-soft, soft, max(f.x, f.y));
        float who = pick(floor(g) + floor(vKind.x * 971.0));
        // Shops at the bottom, somebody still up at the top.
        float on = step(floor(g.y) < 0.5 ? 0.35 : 0.52, who);
        float bars = step(0.03, abs(fract(g.x) - 0.5)) * step(0.035, abs(fract(g.y) - 0.6));
        vec3 warm = mix(vec3(1.0, 0.55, 0.2), vec3(1.0, 0.78, 0.46), fract(who * 9.0));
        glow = warm * pane * on * bars * (0.7 + fract(who * 31.0)) * 2.3;
        float sill = 1.0 - smoothstep(-soft, soft, max(abs(fract(g.x) - 0.5) - 0.25, abs(fract(g.y) - 0.26) - 0.022));
        float lintel = 1.0 - smoothstep(-soft, soft, max(abs(fract(g.x) - 0.5) - 0.24, abs(fract(g.y) - 0.845) - 0.03));
        tone = mix(tone, vec3(0.05, 0.065, 0.09), pane);
        tone = mix(tone, vec3(0.5, 0.48, 0.44), max(sill, lintel) * 0.7);
      }
      if (vKind.z < 0.5) {
        // Courses of brick close to, soot under the eaves, a band between the shops and the rest.
        float course = smoothstep(0.1, 0.25, abs(fract(vAt.y / 0.9) - 0.5)) * (1.0 - smoothstep(0.2, 0.7, fwidth(vAt.y)));
        tone *= 1.0 - 0.16 * course;
        tone *= 0.62 + 0.38 * smoothstep(0.0, 14.0, vAt.z - vAt.y);
        tone *= 1.0 + 0.7 * smoothstep(0.7, 0.4, abs(vAt.y - 17.0)) + 0.7 * smoothstep(1.3, 0.9, abs(vAt.y - vAt.z + 1.2));
        glow += tone * vec3(1.0, 0.58, 0.26) * exp(-abs(vAt.y - 15.0) * 0.09) * 0.5;
      }
      gl_FragColor = vec4(through(lit(tone, normalize(vN)) + glow * min(1.0, uFlash * 2.4)), 1.0);
      ${TAIL}
    }`, { side: THREE.DoubleSide }));
}

/** What they stand on. */
function streets() {
  const g = new THREE.RingGeometry(300, FAR + 40, 140, 18).rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, shader('Streets', /* glsl */ `
    ${COMMON}
    varying vec3 vWorld;
    void main() {
      vWorld = position + vec3(0.0, riseAt(position.xz) + 0.12, 0.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, /* glsl */ `
    ${LOAD_GLSL}
    ${COMMON}
    ${LIGHT}
    void main() {
      grain();
      if (loadedAt(vWorld.xz) > 0.0) discard;
      float r = length(vWorld.xz);
      float a = atan(vWorld.z, vWorld.x);
      float off = abs(fract((r - ${FIRST.toFixed(1)}) / ${STEP.toFixed(1)} + 0.5) - 0.5) * ${STEP.toFixed(1)};
      float along = a * r;
      float setts = 0.82 + 0.18 * pick(floor(vec2(along / 2.2, r / 1.5))) * (1.0 - smoothstep(0.4, 1.6, fwidth(r)));
      float kerb = smoothstep(11.5, 12.2, off);
      vec3 tone = mix(vec3(0.075, 0.077, 0.085) * setts, vec3(0.12, 0.115, 0.108), kerb);
      tone *= 1.0 - 0.6 * smoothstep(0.7, 0.3, abs(off - 3.4)) * step(r, ${(FIRST + 20).toFixed(1)}); // rails
      float n = floor(r / ${STEP.toFixed(1)} + 0.36);
      float ring = ${FIRST.toFixed(1)} + n * ${STEP.toFixed(1)} - ${STEP.toFixed(1)} * 2.0;
      float gap = abs(fract(along / 44.0) - 0.5) * 44.0;
      float pool = exp(-(gap * gap + (off - 13.0) * (off - 13.0)) * 0.006);
      vec3 c = lit(tone, vec3(0.0, 1.0, 0.0)) + vec3(1.0, 0.6, 0.27) * tone * pool * 1.5 * min(1.0, uFlash * 2.4);
      gl_FragColor = vec4(through(c), 1.0);
      ${TAIL}
    }`, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
}

/** Out for the evening. Wherever they've got to since the last time. */
function people() {
  const leg = (/** @type {number} */ x) => new THREE.CapsuleGeometry(0.42, 4, 2, 6).translate(x, 2.4, 0);
  const parts = [leg(-0.55), leg(0.55), new THREE.CylinderGeometry(1.0, 1.35, 4.6, 9, 1).scale(1, 1, 0.7).translate(0, 5.9, 0), new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 0.7).translate(0, 8.2, 0), new THREE.SphereGeometry(0.66, 8, 6).scale(1, 1.2, 1).translate(0, 9.4, 0)];
  const base = mergeGeometries(parts);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('normal', base.attributes.normal);
  const rand = seededRandom(39);
  const walk = [];
  for (let i = 0; i < 170; i++) {
    const row = i < 110 ? 0 : 1;
    const a = rand() * Math.PI * 2;
    const r = FIRST + row * STEP + (rand() < 0.5 ? -1 : 1) * (12 + rand() * 4);
    const speed = (rand() < 0.5 ? -1 : 1) * (rand() < 0.2 ? 0 : 5.5 + rand() * 3);
    walk.push(r, a, speed, rand());
    // Some of them are with someone.
    if (rand() < 0.45) { walk.push(r + 2.9, a + 0.001, speed, rand()); i++; }
  }
  g.setAttribute('aWalk', new THREE.InstancedBufferAttribute(new Float32Array(walk), 4));
  g.instanceCount = walk.length / 4;
  return new THREE.Mesh(g, shader('Passers-by', /* glsl */ `
    attribute vec4 aWalk;
    ${LOAD_GLSL}
    ${COMMON}
    varying vec3 vWorld, vN;
    varying float vTone;
    void main() {
      float a = aWalk.y + aWalk.z * uNow / aWalk.x;
      vec2 at = vec2(cos(a), sin(a)) * aWalk.x;
      if (loadedAt(at) > -0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec3 p = position * (0.9 + aWalk.w * 0.16);
      float low = clamp(1.0 - p.y / 4.8, 0.0, 1.0);
      p.z += sign(position.x) * low * sin(uNow * 5.0 + aWalk.w * 40.0) * 2.0 * step(0.1, abs(aWalk.z)) * step(position.y, 4.9);
      // Which way they're going, or, if nowhere, in at a window.
      float turn = abs(aWalk.z) > 0.1 ? -a + (aWalk.z > 0.0 ? 0.0 : 3.14159) : -a + 1.5708;
      float c = cos(turn), s = sin(turn);
      vN = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
      vWorld = vec3(at.x + p.x * c + p.z * s, p.y + riseAt(at), at.y + p.z * c - p.x * s);
      vTone = position.y > 8.4 ? 2.0 : aWalk.w;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, /* glsl */ `
    ${COMMON}
    ${LIGHT}
    varying vec3 vN;
    varying float vTone;
    void main() {
      grain();
      vec3 tone = vTone > 1.5 ? vec3(0.07, 0.05, 0.042) : mix(vec3(0.018, 0.021, 0.03), vec3(0.05, 0.028, 0.024), step(0.7, vTone));
      gl_FragColor = vec4(through(lit(tone, normalize(vN)) + tone * vec3(1.0, 0.6, 0.3) * 0.22 * uFlash), 1.0);
      ${TAIL}
    }`));
}

/** Elms down both sides of the first streets. */
function elms() {
  const trunk = new THREE.CylinderGeometry(0.5, 0.9, 15, 5, 1, true).translate(0, 7.5, 0);
  const crown = [[0, 21, 0, 7], [4, 18, 2, 5], [-4, 19, -2, 5.4], [1, 26, -1, 5]].map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 1).scale(1, 0.8, 1).translate(x, y, z));
  const base = mergeGeometries([trunk.toNonIndexed(), ...crown]);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('normal', base.attributes.normal);
  const rand = seededRandom(7);
  const at = [];
  for (let k = 0; k < 4; k++) {
    const r = FIRST + k * STEP;
    for (let along = 0; along < r * Math.PI * 2; along += 44) if (rand() < 0.72) at.push(r + (rand() < 0.5 ? 14 : -14), along / r, 0.8 + rand() * 0.45, rand());
  }
  g.setAttribute('aTree', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  g.instanceCount = at.length / 4;
  return new THREE.Mesh(g, shader('Elms', /* glsl */ `
    attribute vec4 aTree;
    ${LOAD_GLSL}
    ${COMMON}
    varying vec3 vWorld, vN;
    varying float vUp;
    void main() {
      vec2 at = vec2(cos(aTree.y), sin(aTree.y)) * aTree.x;
      if (loadedAt(at) > -0.1) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      float c = cos(aTree.w * 6.28), s = sin(aTree.w * 6.28);
      vec3 p = position * aTree.z;
      p.xz = vec2(p.x * c + p.z * s, p.z * c - p.x * s);
      vN = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
      vUp = position.y;
      vWorld = vec3(at.x, riseAt(at), at.y) + p;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, /* glsl */ `
    ${COMMON}
    ${LIGHT}
    varying vec3 vN;
    varying float vUp;
    void main() {
      grain();
      vec3 cell = floor(vWorld * 1.1);
      if (vUp > 12.0 && pick(cell.xz + cell.y * 17.0) < 0.42) discard;
      vec3 tone = vUp > 12.0 ? vec3(0.045, 0.07, 0.034) : vec3(0.045, 0.036, 0.03);
      gl_FragColor = vec4(through(lit(tone, normalize(vN)) + tone * vec3(1.0, 0.6, 0.27) * smoothstep(26.0, 15.0, vUp) * 0.5 * uFlash), 1.0);
      ${TAIL}
    }`, { side: THREE.DoubleSide }));
}

/** Street lamps, as far as you can see. */
function lights() {
  const at = [];
  for (let k = 0; k < RINGS; k++) {
    const r = FIRST + k * STEP;
    for (let along = 22; along < r * Math.PI * 2; along += 44 * (k > 4 ? 2 : 1)) {
      const a = along / r;
      at.push(Math.cos(a) * (r + (Math.round(along / 44) % 2 ? 13 : -13)), 19, Math.sin(a) * (r + (Math.round(along / 44) % 2 ? 13 : -13)));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  return new THREE.Points(g, shader('Lamps', /* glsl */ `
    uniform float uPixels;
    ${LOAD_GLSL}
    ${COMMON}
    varying float vPower;
    void main() {
      if (loadedAt(position.xz) > -0.1) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec4 mv = viewMatrix * vec4(position.x, position.y + riseAt(position.xz), position.z, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(9.0 * uPixels / -mv.z, 3.0, 90.0);
      vPower = min(1.0, uFlash * 2.4) * exp(mv.z * 0.0006);
    }`, /* glsl */ `
    varying float vPower;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      gl_FragColor = vec4(vec3(1.0, 0.64, 0.3) * (exp(-d * d * 60.0) * 5.0 + exp(-d * 5.0) * 0.6) * (1.0 - smoothstep(0.7, 1.0, d)) * vPower, 1.0);
      ${TAIL}
    }`, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
}

const BASIC_VERTEX = /* glsl */ `
  ${LOAD_GLSL}
  ${COMMON}
  varying vec3 vWorld, vN;
  varying float vGlow;
  attribute float aGlow;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    if (loadedAt(modelMatrix[3].xz) > -0.1) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vWorld = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vGlow = aGlow;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const BASIC_FRAGMENT = /* glsl */ `
  ${COMMON}
  ${LIGHT}
  varying vec3 vN;
  varying float vGlow;
  void main() {
    grain();
    vec3 c = lit(vec3(0.3, 0.31, 0.33), normalize(vN)) + mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.36, 0.26), step(1.5, vGlow)) * step(0.5, vGlow) * 3.4 * min(1.0, uFlash * 2.4);
    gl_FragColor = vec4(through(c), 1.0);
    ${TAIL}
  }`;

const glowing = (/** @type {THREE.BufferGeometry} */ g, /** @type {number} */ k) => {
  const f = g.index ? g.toNonIndexed() : g;
  f.deleteAttribute('uv');
  f.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Float32Array(f.attributes.position.count).fill(k), 1));
  return f;
};

function bigWheel() {
  const { r } = WHEEL;
  const parts = [];
  for (const z of [-7, 7]) parts.push(glowing(new THREE.TorusGeometry(r, 0.9, 5, 48).translate(0, 0, z), 0), glowing(new THREE.TorusGeometry(r * 0.72, 0.5, 4, 40).translate(0, 0, z), 0));
  parts.push(glowing(new THREE.CylinderGeometry(4, 4, 20, 10).rotateX(Math.PI / 2), 0));
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    for (const z of [-7, 7]) {
      parts.push(glowing(new THREE.CylinderGeometry(0.35, 0.35, r, 4).translate(0, r / 2, 0).rotateZ(a).translate(0, 0, z), 0));
      for (let j = 0; j < 5; j++) parts.push(glowing(new THREE.OctahedronGeometry(1.3).translate(0, r * (0.36 + j * 0.16), 0).rotateZ(a).translate(0, 0, z * 1.1), j % 2 ? 2 : 1));
    }
    parts.push(glowing(new THREE.BoxGeometry(9, 9, 10).translate(-Math.sin(a) * (r + 1), Math.cos(a) * (r + 1) - 6, 0), 0));
  }
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(parts)), shader('Wheel', BASIC_VERTEX, BASIC_FRAGMENT));
  const y = (Math.hypot(WHEEL.x, WHEEL.z) - 400) * 0.105 + r + 26;
  mesh.position.set(WHEEL.x, y, WHEEL.z);
  // Side on to whoever stands in the middle of the lawn.
  mesh.rotation.y = Math.atan2(-WHEEL.x, -WHEEL.z);
  mesh.rotation.order = 'YXZ';
  return mesh;
}

export function init() {
  town = new THREE.Group();
  town.name = 'far';
  wheel = bigWheel();
  town.add(houses(), streets(), people(), elms(), lights(), wheel);
  for (const o of town.children) o.frustumCulled = false; // all the way round
  town.visible = false;
  state.scene?.add(town);
  on('weather:thunder', ({ delay, power }) => setTimeout(() => playSfx('thunder', { volume: 0.4 + power }), delay * 1000));
  return town;
}

export function update() {
  // Dry lightning only, and only after dark.
  const open = env.night > 0.6 && env.gloom < 0.3 && weather.rain < 0.05;
  uniforms.uFlash.value = open ? weather.flash : 0;
  town.visible = uniforms.uFlash.value > 0.012;
  if (!town.visible) return;
  const t = serverNow() / 1000;
  uniforms.uNow.value = t % 7200;
  uniforms.uPixels.value = window.innerHeight * (state.renderer?.getPixelRatio() ?? 1);
  wheel.rotation.z = (t * 0.045) % (Math.PI * 2);
}
