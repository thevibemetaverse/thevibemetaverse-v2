// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { env } from './env.js';
import { serverNow } from './net.js';
import { weather } from './weather.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { sing, strike } from './audio-synth.js';
import { POLE, starAngle } from '../shared/wonder.js';
import { seen } from './wonder.js';

export const name = 'stars';
const FAR = 3800;
/** Seconds between one and the next, the first time. */
const EACH = 0.7;

SFX.kindle = {
  seconds: 5, gain: 0.2, send: 0.95,
  make(o) {
    strike(o, { f: 'E5', gain: 0.5, attack: 0.02, decay: 0.9, partials: [[1, 1, 1], [2.01, 0.3, 0.7], [3.9, 0.1, 0.4]] });
    sing(o, { f: 'E4', gain: 0.25, attack: 0.5, hold: 0.4, decay: 0.5 });
  },
};

const uniforms = { uTime: { value: 0 }, uPower: { value: 0 }, uPixels: { value: 1 } };
const axis = new THREE.Vector3(...POLE);
/** @type {THREE.Points} */
let points;
/** @type {THREE.LineSegments} */
let lines;
const group = new THREE.Group();
/** Which ones we've already drawn. @type {Set<number> | null} */
let known = null;
let stale = true;

const POWER = /* glsl */ `
  uniform float uTime, uPower;
  attribute float aBorn;
  varying float vPower;
  /** Up out of the murk near the ground. */
  float rise(vec4 world) { return smoothstep(0.03, 0.16, normalize(world.xyz - cameraPosition).y); }
`;

export function init() {
  points = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    name: 'Named stars', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${POWER}
      uniform float uPixels;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        float age = uTime - aBorn;
        float on = aBorn < 0.0 ? 1.0 : smoothstep(0.0, 1.2, age);
        float fresh = aBorn < 0.0 ? 0.0 : on * exp(-max(age - 1.2, 0.0) * 0.12);
        vPower = uPower * rise(w) * on * (0.8 + 0.2 * sin(uTime * 1.7 + position.x)) * (1.0 + fresh * 1.6);
        gl_Position = projectionMatrix * viewMatrix * w;
        gl_PointSize = uPixels * (0.034 + 0.02 * fresh);
      }`,
    fragmentShader: /* glsl */ `
      varying float vPower;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = length(p);
        float s = exp(-d * d * 90.0) * 5.0 + exp(-d * 7.0) * 0.45 + exp(-abs(p.x * p.y) * 300.0 - d * 5.0) * 0.25;
        gl_FragColor = vec4(mix(vec3(0.72, 0.86, 1.0), vec3(1.0, 0.9, 0.74), 0.35) * s * (1.0 - smoothstep(0.7, 1.0, d)) * vPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    name: 'Star lines', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${POWER}
      attribute float aAlong;
      varying float vAlong, vDrawn;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vAlong = aAlong;
        vDrawn = aBorn < 0.0 ? 1.0 : clamp((uTime - aBorn) / ${EACH.toFixed(2)}, 0.0, 1.0);
        vPower = uPower * rise(w);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying float vPower, vAlong, vDrawn;
      void main() {
        if (vAlong > vDrawn) discard;
        // Stops short of the stars.
        gl_FragColor = vec4(vec3(0.5, 0.68, 0.85) * 0.42 * smoothstep(0.06, 0.2, min(vAlong, 1.0 - vAlong)) * vPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = lines.frustumCulled = false; // all over the sky
  group.add(points, lines);
  group.visible = false;
  group.name = 'named stars';
  state.scene?.add(group);
  on('wonder:stars', () => { stale = true; });
  rebuild();
  return group;
}

function rebuild() {
  stale = false;
  const at = [];
  const born = [];
  const path = [];
  const pathBorn = [];
  const along = [];
  const now = uniforms.uTime.value;
  for (const star of seen.stars) {
    const fresh = known && !known.has(star.at);
    star.p.forEach(([x, y, z], i) => {
      const t = fresh ? now + i * EACH : -1;
      at.push(x * FAR, y * FAR, z * FAR);
      born.push(t);
      if (fresh && i < 8) setTimeout(() => playSfx('kindle', { pitch: 2 ** ([0, 7, 4, 12, 9, 16, 14, 19][i] / 12), volume: 0.7 }), i * EACH * 1000);
      if (!i) return;
      const [a, b, c] = star.p[i - 1];
      path.push(a * FAR, b * FAR, c * FAR, x * FAR, y * FAR, z * FAR);
      pathBorn.push(t, t);
      along.push(0, 1);
    });
  }
  known = new Set(seen.stars.map((s) => s.at));
  const attr = (/** @type {number[]} */ list, /** @type {number} */ n) => new THREE.Float32BufferAttribute(list, n);
  points.geometry.dispose();
  lines.geometry.dispose();
  points.geometry = new THREE.BufferGeometry().setAttribute('position', attr(at, 3)).setAttribute('aBorn', attr(born, 1));
  lines.geometry = new THREE.BufferGeometry().setAttribute('position', attr(path, 3)).setAttribute('aBorn', attr(pathBorn, 1)).setAttribute('aAlong', attr(along, 1));
}

export function update(/** @type {number} */ delta) {
  uniforms.uTime.value += delta;
  if (stale) rebuild();
  const power = Math.max(env.night, env.unloaded * 0.85) * (1 - env.gloom) * (1 - weather.rain);
  group.visible = power > 0.05 && seen.stars.length > 0;
  if (!group.visible || !state.camera) return;
  uniforms.uPower.value = power * power;
  uniforms.uPixels.value = window.innerHeight * (state.renderer?.getPixelRatio() ?? 1);
  group.position.copy(state.camera.position);
  group.quaternion.setFromAxisAngle(axis, -starAngle(serverNow()));
}
