// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { serverNow } from './net.js';
import { loadUniforms, setPatch, setUnload } from './load-field.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, sing, strike } from './audio-synth.js';
import { RING, RING_MS, slotAngle } from '../shared/wonder.js';
import { seen } from './wonder.js';

export const name = 'ring';
const NEAR = 75;
const ISLAND = 30;
const WORLD = 950;

SFX.joined = {
  seconds: 4, gain: 0.2, send: 0.8,
  make(o) {
    sing(o, { f: 'A4', gain: 0.5, attack: 0.25, hold: 0.7, decay: 0.55, harmonics: [1, 0.25, 0.08], vibrato: 0.06, vibratoHz: 4 });
    strike(o, { f: 'A5', gain: 0.18, decay: 0.5 });
  },
};
SFX.letgo = {
  seconds: 7, gain: 0.32, send: 0.9,
  make(o) {
    hiss(o, { f: 300, to: 2600, q: 0.7, gain: 0.35, attack: 1.6, hold: 0.2, decay: 0.7, sweep: 2.6 });
    for (const [i, f] of ['A2', 'E3', 'A3', 'B3', 'E4'].entries()) sing(o, { f, at: i * 0.12, gain: 0.3 / (1 + i * 0.3), attack: 1.4, hold: 1.4, decay: 0.7, vibrato: 0.04, vibratoHz: 3 + i * 0.3 });
  },
};
SFX.comeback = {
  seconds: 5, gain: 0.3, send: 0.7,
  make(o) {
    hiss(o, { f: 3000, to: 260, q: 0.7, gain: 0.4, attack: 1.2, hold: 0.1, decay: 0.5, sweep: 2 });
    for (const [i, f] of ['D3', 'A3', 'F#4', 'A4'].entries()) sing(o, { f, at: 1.3 + i * 0.05, gain: 0.3 / (1 + i * 0.3), attack: 0.5, hold: 0.7, decay: 0.55 });
  },
};

const uniforms = { uShow: { value: new Array(RING.slots).fill(0) }, uTime: { value: 0 }, uBright: { value: 1 } };

/** @type {THREE.Mesh} */
let figures;
const show = /** @type {number[]} */ (uniforms.uShow.value);
let sounded = new Set();
let phase = '';
/** How far the world has let go, and how far it has come back: 0..1. */
let away = 0;
const patch = loadUniforms().uPatch.value;
const patchBefore = patch.clone();

/** Somebody ten units tall with their arms out. */
function body() {
  const parts = [
    new THREE.SphereGeometry(0.62, 12, 9).scale(0.92, 1.2, 1).translate(0, 9.25, 0),
    new THREE.CylinderGeometry(0.3, 0.36, 0.8, 9, 1, true).translate(0, 8.4, 0),
    new THREE.CylinderGeometry(1.12, 0.78, 3.1, 14, 6, true).scale(1, 1, 0.58).translate(0, 6.55, 0),
    new THREE.CylinderGeometry(0.78, 0.92, 0.9, 14, 2, true).scale(1, 1, 0.62).translate(0, 4.6, 0),
  ];
  for (const s of [-1, 1]) {
    parts.push(
      new THREE.CylinderGeometry(0.44, 0.3, 4.3, 10, 5, true).translate(s * 0.46, 2.1, 0),
      new THREE.SphereGeometry(0.34, 8, 6).scale(0.9, 0.5, 1.9).translate(s * 0.46, 0.16, 0.24),
      new THREE.CylinderGeometry(0.34, 0.21, 3.1, 9, 5, true).rotateZ(s * Math.PI / 2).translate(s * 2.45, 7.95, 0),
      new THREE.SphereGeometry(0.3, 8, 6).scale(1.9, 0.5, 0.95).translate(s * 4.4, 7.95, 0),
      new THREE.SphereGeometry(0.44, 8, 6).translate(s * 1.0, 7.86, 0),
    );
  }
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts));
}

export function init() {
  const base = body();
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('normal', base.attributes.normal);
  g.setAttribute('aSlot', new THREE.InstancedBufferAttribute(Float32Array.from({ length: RING.slots }, (_, i) => i), 1));
  g.instanceCount = RING.slots;
  figures = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'Ring', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aSlot;
      uniform float uShow[${RING.slots}];
      uniform float uTime;
      varying float vShow, vRim;
      varying vec3 vP;
      void main() {
        float a = aSlot / ${RING.slots.toFixed(1)} * 6.2831853;
        vShow = uShow[int(aSlot + 0.5)];
        vP = position;
        vec3 p = position;
        p.y += sin(uTime * 1.3 + aSlot * 2.1) * 0.05 * smoothstep(4.0, 8.0, p.y);
        // Facing out, like the prints.
        vec2 f = vec2(cos(a), sin(a));
        mat3 turn = mat3(f.y, 0.0, -f.x, 0.0, 1.0, 0.0, f.x, 0.0, f.y);
        vec3 w = vec3(${RING.x.toFixed(1)}, 0.25, ${RING.z.toFixed(1)}) + vec3(f.x, 0.0, f.y) * ${RING.r.toFixed(1)} + turn * p;
        vRim = 1.0 - abs(dot(normalize(cameraPosition - w), normalize(turn * normal)));
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uBright;
      varying float vShow, vRim;
      varying vec3 vP;
      float line(float v) { float d = abs(fract(v) - 0.5); float w = fwidth(v) * 0.8; return smoothstep(0.5 - w - 0.06, 0.5 - 0.02, d) * (1.0 - smoothstep(0.35, 0.9, w)); }
      void main() {
        // Drawn from the fingertips in.
        float drawn = smoothstep(0.0, 0.18, vShow * 1.3 - (1.0 - abs(vP.x) / 5.0) * 0.75 - (1.0 - vP.y / 10.0) * 0.3);
        if (drawn <= 0.0) discard;
        float arm = step(1.25, abs(vP.x));
        float l = max(line(vP.y * 2.6) * (1.0 - arm), line(vP.x * 2.6) * arm);
        float edge = pow(vRim, 2.6);
        vec3 c = vec3(0.42, 0.72, 0.86) * (l * 0.5 + edge * 0.75 + 0.035);
        c += vec3(1.0, 0.6, 0.28) * smoothstep(4.1, 4.9, abs(vP.x)) * 0.8;
        gl_FragColor = vec4(c * drawn * uBright, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  figures.name = 'ring';
  figures.frustumCulled = false; // ten instances around one spot
  figures.visible = false;
  state.scene?.add(figures);
  return figures;
}

const SLOTS = Array.from({ length: RING.slots }, (_, i) => new THREE.Vector3(RING.x + Math.cos(slotAngle(i)) * RING.r, 2, RING.z + Math.sin(slotAngle(i)) * RING.r));
const steps = (/** @type {number} */ a, /** @type {number} */ b) => { const d = Math.abs(a - b) % RING.slots; return Math.min(d, RING.slots - d); };
const ease = (/** @type {number} */ k) => k * k * (3 - 2 * k);

function taken(/** @type {number} */ i, /** @type {THREE.Vector3} */ p) {
  if (SLOTS[i].distanceToSquared(p) < 25) return true;
  for (const r of state.remotePlayers.values()) if (SLOTS[i].distanceToSquared(r.group.position) < 25) return true;
  return false;
}

export function update(/** @type {number} */ delta) {
  const p = state.player?.position;
  const { ring } = seen;
  if (!p || (!ring && !figures.visible && !away)) return;
  const close = Math.hypot(p.x - RING.x, p.z - RING.z) < NEAR;
  const live = ring && close ? ring : null;
  const t = serverNow();

  // Who's there: next to anyone who asks; then, if there are two, everyone.
  const closing = live?.closeAt ? THREE.MathUtils.clamp((t - live.closeAt) / RING_MS.close, 0, 1) : 0;
  const leaving = Boolean(!live || live.back);
  let any = false;
  for (let i = 0; i < RING.slots; i++) {
    let goal = 0;
    if (live && !leaving && !taken(i, p)) {
      const d = Math.min(...live.held.map((h) => steps(h, i)));
      if (d === 1) goal = 1;
      else if (d <= 1 + closing * 4.6) goal = live.closeAt ? 1 : 0;
      if (live.fall) goal = 1;
    }
    show[i] += THREE.MathUtils.clamp(goal - show[i], -delta / 1.4, delta / 1.7);
    if (show[i] > 0.001) any = true;
    if (goal && !sounded.has(i)) {
      sounded.add(i);
      playSfx('joined', { pitch: 2 ** ([0, 7, 14, 16, 19, 4, 11, 12, 7, 16][sounded.size % 10] / 12 - 1), volume: 0.6 });
    } else if (!goal && show[i] <= 0.001) sounded.delete(i);
  }
  figures.visible = any;
  uniforms.uTime.value = (t / 1000) % 1000;
  uniforms.uBright.value = 0.95 - 0.6 * Math.max(env.night, env.unloaded);

  // And then it doesn't need the rest of the world.
  const falling = Boolean(live?.fall && !live.back);
  const now = falling ? 'fall' : away ? 'back' : '';
  if (now !== phase) {
    if (now === 'fall') playSfx('letgo');
    if (now === 'back') playSfx('comeback');
    phase = now;
  }
  const before = away;
  away = THREE.MathUtils.clamp(away + (falling ? delta / 5.5 : -delta / (close ? 7 : 1.2)), 0, 1);
  if (away > 0) {
    if (!before) patchBefore.copy(patch);
    // The front stays legible close by, then outruns you.
    setPatch(RING.x, RING.z, ISLAND);
    setUnload(RING.x, RING.z, ISLAND - 4 + away ** 2.6 * WORLD);
    env.unloaded = Math.max(env.unloaded, ease(Math.min(1, away * 1.35)));
  } else if (before > 0) {
    patch.copy(patchBefore);
    setUnload(0, 0, 0);
  }
}
