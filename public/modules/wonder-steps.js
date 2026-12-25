// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { serverNow } from './net.js';
import { palette } from './sky.js';
import { weather } from './weather.js';
import { groundHeightAt } from './physics.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss } from './audio-synth.js';
import { RING, WALK, walkAt } from '../shared/wonder.js';

export const name = 'steps';
const uniforms = { uNow: { value: 0 }, uSky: { value: palette.horizon }, uPower: { value: 1 } };

SFX.barefoot = {
  seconds: 0.3, gain: 0.13, send: 0.2, jitter: 0.12,
  make(o) {
    hiss(o, { f: 900, to: 380, q: 0.9, gain: 0.8, decay: 0.022 });
    hiss(o, { f: 2600, q: 1.4, at: 0.03, gain: 0.25, decay: 0.018 });
  },
};

/** @type {{ x: number, z: number }[]} */
const prints = [];
/** @type {THREE.Mesh} */
let mesh;
let heard = -1;

/** Up the bank, along the stones, and in. */
function route() {
  const bend = (/** @type {number[]} */ a, /** @type {number[]} */ b, /** @type {number[]} */ c) => (/** @type {number} */ k) => [0, 1].map((i) => a[i] * (1 - k) ** 2 + 2 * b[i] * k * (1 - k) + c[i] * k * k);
  const path = bend([-113, 94], [-66, 58], [-22, 54]);
  const pts = [];
  for (let i = 0; i <= 200; i++) pts.push(path(i / 200));
  for (let i = 1; i <= 60; i++) pts.push(bend([-22, 54], [-12, 53], [RING.x, RING.z])(i / 60));
  return pts;
}

export function init() {
  const at = [];
  let along = 0;
  let last = route()[0];
  for (const p of route()) {
    const dx = p[0] - last[0];
    const dz = p[1] - last[1];
    const d = Math.hypot(dx, dz);
    along += d;
    last = p;
    if (along < WALK.stride) continue;
    along = 0;
    const side = prints.length % 2 ? 1 : -1;
    const x = p[0] - (dz / d) * side * 0.62;
    const z = p[1] + (dx / d) * side * 0.62;
    at.push([x, z, Math.atan2(dx, dz) + side * -0.1, side]);
    prints.push({ x, z });
  }
  // Then both feet together.
  const [, , ry] = at[at.length - 1];
  for (const side of at.length % 2 ? [1, -1] : [-1, 1]) {
    const x = RING.x + Math.cos(ry) * side * -0.55;
    const z = RING.z + Math.sin(ry) * side * 0.55;
    at.push([x, z, ry, side]);
    prints.push({ x, z });
  }
  const base = new THREE.PlaneGeometry(1.3, 2.7).rotateX(-Math.PI / 2);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(new Float32Array(at.flat()), 4));
  g.setAttribute('aStep', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap(([x, z], i) => [i * WALK.stepMs / 1000, groundHeightAt(x, z, 6)])), 2));
  g.instanceCount = at.length;
  mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'Wet', uniforms, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
    vertexShader: /* glsl */ `
      attribute vec4 aFoot;
      attribute vec2 aStep;
      uniform float uNow;
      varying vec2 vP;
      varying float vWet;
      varying vec3 vWorld;
      void main() {
        float age = uNow - aStep.x;
        vWet = step(0.0, age) * (1.0 - smoothstep(${(WALK.dryMs / 1000 * 0.45).toFixed(1)}, ${(WALK.dryMs / 1000).toFixed(1)}, age));
        // Inside edge of the foot is always -x.
        vP = vec2(position.x * -aFoot.w, position.z);
        float c = cos(aFoot.z), s = sin(aFoot.z);
        vec3 at = position * 0.8;
        vWorld = vec3(aFoot.x + at.x * c + at.z * s, aStep.y + 0.07, aFoot.y + at.z * c - at.x * s);
        gl_Position = vWet > 0.0 ? projectionMatrix * viewMatrix * vec4(vWorld, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSky;
      uniform float uPower;
      varying vec2 vP;
      varying float vWet;
      varying vec3 vWorld;
      float blob(vec2 c, vec2 r) { return length((vP - c) / r) - 1.0; }
      void main() {
        // Heel, outside edge and ball run together; five toes don't.
        float d = -log(exp(-6.0 * blob(vec2(0.03, -0.82), vec2(0.3, 0.38))) + exp(-6.0 * blob(vec2(0.15, -0.12), vec2(0.2, 0.7))) + exp(-6.0 * blob(vec2(0.0, 0.42), vec2(0.43, 0.36)))) / 6.0;
        d = min(d, blob(vec2(-0.27, 0.98), vec2(0.13, 0.18)));
        for (int i = 0; i < 4; i++) { float n = float(i); d = min(d, blob(vec2(-0.05 + n * 0.14, 1.03 - n * (0.03 + n * 0.03)), vec2(0.075 - n * 0.006, 0.105))); }
        // Dries from the edges in.
        float dry = 1.0 - vWet;
        float a = smoothstep(0.1, -0.12, d + dry * 0.9);
        if (a < 0.01) discard;
        vec3 v = normalize(cameraPosition - vWorld);
        float sheen = 0.12 + 0.88 * pow(1.0 - max(v.y, 0.0), 3.0);
        vec3 c = vec3(0.012, 0.016, 0.022) + uSky * 0.8 * sheen * smoothstep(-0.1, -0.9, d);
        gl_FragColor = vec4(c, a * 0.62 * uPower);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.name = 'wet';
  mesh.frustumCulled = false; // spread along the path
  mesh.visible = false;
  state.scene?.add(mesh);
  return mesh;
}

export function update() {
  const t = walkAt(serverNow());
  const whole = (prints.length * WALK.stepMs + WALK.dryMs) / 1000;
  const p = state.player?.position;
  mesh.visible = t >= 0 && t < whole && weather.rain < 0.05 && env.unloaded < 0.5 && !!p && Math.hypot(p.x + 50, p.z - 60) < 220;
  if (!mesh.visible) {
    heard = -1;
    return;
  }
  uniforms.uNow.value = t;
  const n = Math.min(prints.length - 1, Math.floor((t * 1000) / WALK.stepMs));
  if (n === heard) return;
  // Not the ones that came before you did.
  if (heard >= 0 && t * 1000 < prints.length * WALK.stepMs) playSfx('barefoot', { position: { x: prints[n].x, y: 0, z: prints[n].z } });
  heard = n;
}
