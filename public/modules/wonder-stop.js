// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { serverNow } from './net.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, sing, strike } from './audio-synth.js';
import { lateBy } from '../shared/wonder.js';

export const name = 'stop';
const STOP = { x: 104, y: 1.5, z: 96, rails: 106.5 };
const NEAR = 170;
/** Seconds: first sound, standing here, gone. */
const FIRST = -15;
const STAYS = 11;
const LAST = STAYS + 15;

SFX.railsong = {
  seconds: 9, gain: 0.26, send: 0.5,
  make(o) {
    sing(o, { f: 61, to: 48, glide: 8, gain: 0.55, attack: 6, hold: 1, decay: 0.3, harmonics: [1, 0.5, 0.3, 0.12], vibrato: 0.1, vibratoHz: 7 });
    hiss(o, { f: 2400, to: 900, q: 6, gain: 0.12, attack: 6.5, hold: 0.8, decay: 0.2, sweep: 8 });
    for (let i = 0; i < 9; i++) hiss(o, { f: 240, q: 1, at: 2 + i * (0.72 - i * 0.01), gain: 0.05 + i * 0.03, decay: 0.05 });
  },
};
SFX.twobells = {
  seconds: 5, gain: 0.32, send: 0.6,
  make(o) {
    for (const at of [0, 0.62]) strike(o, { f: 932, at, gain: 0.6, decay: 0.75, partials: [[1, 1, 1], [2.41, 0.5, 0.55], [3.9, 0.28, 0.35], [5.4, 0.12, 0.2]] });
  },
};
SFX.doors = {
  seconds: 1.8, gain: 0.2, send: 0.35,
  make(o) {
    hiss(o, { f: 3200, to: 1500, q: 0.7, gain: 0.5, attack: 0.03, hold: 0.25, decay: 0.1 });
    strike(o, { f: 150, at: 0.62, gain: 0.7, decay: 0.05 });
    strike(o, { f: 210, at: 0.68, gain: 0.4, decay: 0.04 });
  },
};

const uniforms = {
  /** Its middle, along the rails. */
  uAt: { value: 0 },
  uPower: { value: 0 },
  uDoor: { value: 0 },
  /** People on the platform: x, z, and how solid. */
  uPeople: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
};
/** @type {THREE.Mesh} */
let light;

/** The surfaces it shines on: deck, step, the road beyond, the shelter's back wall, and the rails themselves. */
function surfaces() {
  const g = new THREE.BufferGeometry();
  /** @type {number[]} */
  const p = [];
  /** @type {number[]} */
  const kind = [];
  const quad = (/** @type {number[][]} */ q, /** @type {number} */ k) => { for (const i of [0, 1, 2, 0, 2, 3]) { p.push(...q[i]); kind.push(k); } };
  const flat = (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ z0, /** @type {number} */ z1, /** @type {number} */ y, k = 0) => quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], k);
  flat(STOP.x - 19, STOP.x + 19, STOP.z - 6, STOP.z + 6.08, STOP.y + 0.07);
  flat(STOP.x - 60, STOP.x + 60, STOP.z + 6.1, STOP.rails + 34, 0.12, 0.25);
  flat(STOP.x - 60, STOP.x - 19, STOP.z - 14, STOP.z + 6.1, 0.12, 0.25);
  flat(STOP.x + 22.5, STOP.x + 60, STOP.z - 14, STOP.z + 6.1, 0.12, 0.25);
  const back = STOP.z - 4.86;
  quad([[STOP.x - 14.6, STOP.y + 1.6, back], [STOP.x - 3.4, STOP.y + 1.6, back], [STOP.x - 3.4, STOP.y + 9, back], [STOP.x - 14.6, STOP.y + 9, back]], 1);
  for (const z of [STOP.rails - 2.52, STOP.rails + 2.52]) flat(STOP.x - 34, STOP.x + 38, z - 0.18, z + 0.18, 0.78, 2);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  return g;
}

export function init() {
  light = new THREE.Mesh(surfaces(), new THREE.ShaderMaterial({
    name: 'Late', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    vertexShader: /* glsl */ `
      attribute float aKind;
      varying vec3 vP;
      varying float vKind;
      void main() { vP = position; vKind = aKind; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uAt, uPower, uDoor;
      uniform vec3 uPeople[6];
      varying vec3 vP;
      varying float vKind;
      const float LAMP = 13.5;
      float box(float v, float c, float h, float soft) { return smoothstep(h + soft, h - soft, abs(v - c)); }
      void main() {
        float side = vP.z < ${STOP.rails.toFixed(1)} ? -1.0 : 1.0;
        float z = abs(vP.z - ${STOP.rails.toFixed(1)});
        float x = vP.x - uAt;
        float c = 0.0;
        if (vKind > 1.5) {
          // Steel sees it first, a long way down the line.
          float d = abs(x) - 24.0;
          c = d < 0.0 ? 0.25 : exp(-d * 0.03) * 1.5 * (0.7 + 0.3 * sin(vP.x * 0.8 + uAt * 0.7));
        } else {
          // Straight on from the ceiling lamps through the glass at 4.2 out, to here.
          float t = 4.2 / max(z, 0.01);
          float y = LAMP + (vP.y - LAMP) * t;
          float soft = 0.12 + z * 0.012;
          float up = box(y, 7.9, 2.3, soft);
          float bay = x / 7.6;
          float along = box(fract(bay) * 7.6, 3.8, 3.15, soft + 0.1) * box(x, 0.0, 22.8, soft);
          // Doors, front and back of the middle, all the way down.
          float door = max(box(x, -3.8, 1.7, soft), box(x, 11.4, 1.7, soft)) * box(y, 5.2, 4.6, soft) * uDoor * step(side, 0.0);
          c = max(up * along, door) * step(4.2, z) * 1.5 / (1.0 + z * 0.075);
          c += 0.09 * box(x, 0.0, 24.0, 7.0) * exp(-z * 0.07);
          float dark = 0.0;
          for (int i = 0; i < 6; i++) {
            // Between the glass and here. They get wider and softer as they go back.
            float from = ${STOP.rails.toFixed(1)} - uPeople[i].y;
            float back = z - from;
            float s = 1.05 + max(back, 0.0) * 0.07;
            dark = max(dark, uPeople[i].z * step(side, 0.0) * smoothstep(-0.7, 0.4, back) * smoothstep(s, s * 0.45, abs(vP.x - uPeople[i].x)));
          }
          c *= 1.0 - dark * 0.92;
          if (vKind > 0.5) c *= 1.3;
          else if (vKind > 0.1) c *= 0.22;
        }
        gl_FragColor = vec4(vec3(1.0, 0.69, 0.36) * c * uPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  light.name = 'late';
  light.visible = false;
  light.renderOrder = 2;
  state.scene?.add(light);
  return light;
}

let said = 0;
const cue = (/** @type {number} */ n, /** @type {string} */ id, /** @type {number} */ x, volume = 1) => {
  if (said >= n) return;
  said = n;
  playSfx(id, { position: { x, y: 5, z: STOP.rails }, volume });
};

export function update() {
  const p = state.player?.position;
  const t = lateBy(serverNow());
  if (!p || t < FIRST || t > LAST || Math.hypot(p.x - STOP.x, p.z - STOP.z) > NEAR) {
    light.visible = false;
    said = 0;
    return;
  }
  if (t < -8.5) cue(1, 'railsong', STOP.x - 40);
  if (t > -5 && t < 0) cue(2, 'twobells', STOP.x - 60);
  if (t > 0.9 && t < 4) cue(3, 'doors', STOP.x, 0.8);
  if (t > STAYS - 1.6 && t < STAYS) cue(4, 'doors', STOP.x, 0.7);
  if (t > STAYS - 0.6 && t < STAYS + 1) cue(5, 'twobells', STOP.x);
  if (t > STAYS + 0.4) cue(6, 'railsong', STOP.x + 40, 0.5);

  uniforms.uAt.value = STOP.x + (t < 0 ? -1.5 * t * t : t > STAYS ? 1.3 * (t - STAYS) ** 2 : 0);
  uniforms.uPower.value = THREE.MathUtils.smoothstep(t, FIRST, FIRST + 4) * (1 - THREE.MathUtils.smoothstep(t, LAST - 5, LAST)) * (0.3 + 0.3 * Math.max(env.night, env.golden * 0.5));
  uniforms.uDoor.value = THREE.MathUtils.smoothstep(t, 1, 1.8) * (1 - THREE.MathUtils.smoothstep(t, STAYS - 1.6, STAYS - 0.9));

  const people = uniforms.uPeople.value;
  let n = 0;
  const stands = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ solid) => { if (n < people.length) people[n++].set(x, z, solid); };
  // One gets off. They know the way.
  const out = t - 3;
  if (out > 0 && out < 9) {
    const x = STOP.x + 11.4 + Math.max(0, out - 1.3) * 3.4;
    stands(x, 101.8 - Math.min(out, 1.6) * 3.2, THREE.MathUtils.smoothstep(out, 0, 0.7));
  }
  if (Math.abs(p.x - STOP.x) < 40 && Math.abs(p.z - STOP.z) < 16) stands(p.x, p.z, 1);
  for (const r of state.remotePlayers.values()) {
    const q = r.group.position;
    if (Math.abs(q.x - STOP.x) < 40 && Math.abs(q.z - STOP.z) < 16) stands(q.x, q.z, 1);
  }
  while (n < people.length) people[n++].z = 0;
  light.visible = true;
}
