// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { MOVE_FLAGS } from '../net.js';
import { groundHeightAt } from '../physics.js';
import { Avatar } from '../avatar-rig.js';
import { createSilhouette } from '../avatar-silhouette.js';
import { INK, NEARER } from './marks.js';
import { MAX_STEPS, STEP_MS, unpackSteps } from '../../shared/notes.js';

/**
 * Whoever wrote the message nearest you, arriving to write it, over and over: a figure of light, and its footprints.
 * There is only ever one.
 */

const STEP = STEP_MS / 1000;
const FADE = 0.7;
/** They stand over their words a while before they go. */
const LINGER = 4.5;
const PAUSE = 1.4;
const STRIDE = 3.4;
const MAX_PRINTS = 64;
const OFF_GROUND = MOVE_FLAGS.AIRBORNE | MOVE_FLAGS.GLIDING | MOVE_FLAGS.SWIMMING | MOVE_FLAGS.BOARDING | MOVE_FLAGS.RIDING;

/** @type {THREE.Group} */
let group;
/** @type {Avatar} */
let avatar;
/** @type {(share: number) => void} */
let setFade;
/** @type {THREE.InstancedMesh} */
let prints;
/** When each foot came down. @type {THREE.InstancedBufferAttribute} */
let born;
const uniforms = { uAt: { value: 0 }, uFade: { value: 0 }, uNight: { value: 0 } };

/** @type {import('../../shared/notes.js').Step[]} */
let steps = [];
let playing = 0;
let t = 0;
/** 0 to 1, for coming and going when you do. */
let presence = 0;
let shownStep = -1;
const velocity = new THREE.Vector3();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

export function initGhost() {
  const figure = createSilhouette();
  setFade = figure.setFade;
  avatar = new Avatar(figure.model, {}, figure.tick);
  avatar.root.traverse((/** @type {THREE.Object3D} */ o) => { o.frustumCulled = false; });
  group = new THREE.Group();
  group.name = 'note-ghost';
  group.visible = false;
  group.add(avatar.root);

  const geo = new THREE.PlaneGeometry(0.62, 1.35).rotateX(-Math.PI / 2);
  born = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PRINTS), 1);
  geo.setAttribute('aBorn', born);
  prints = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
    ...INK, uniforms,
    vertexShader: /* glsl */ `
      attribute float aBorn;
      varying vec2 vUv; varying float vBorn;
      ${NEARER}
      void main() { vUv = uv * 2.0 - 1.0; vBorn = aBorn; gl_Position = nearer(viewMatrix * instanceMatrix * vec4(position + vec3(0.0, 0.12, 0.0), 1.0), 1.8); }`,
    fragmentShader: /* glsl */ `
      uniform float uAt, uFade, uNight;
      varying vec2 vUv; varying float vBorn;
      void main() {
        // Sole and heel.
        float sole = 1.0 - smoothstep(0.7, 1.0, length(vec2(vUv.x, (vUv.y - 0.32) * 1.55)));
        float heel = 1.0 - smoothstep(0.7, 1.0, length(vec2(vUv.x * 1.25, (vUv.y + 0.66) * 3.0)));
        float age = uAt - vBorn;
        // Faint before they pass, bright as the foot comes down.
        float lit = 0.3 + (age > 0.0 ? 0.9 * exp(-age * 0.55) : 0.0);
        float a = max(sole, heel) * lit * uFade;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * a * mix(1.0, 1.3, uNight), a * mix(0.7, 0.3, uNight));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), MAX_PRINTS);
  prints.name = 'note-prints';
  prints.count = 0;
  prints.visible = false;
  prints.frustumCulled = false; // one short path, always near the player
  prints.renderOrder = 3;
  state.scene?.add(group, prints);
}

/** Left, right, left: a foot every stride, wherever they were on the ground. */
function layPrints() {
  let n = 0;
  let gone = STRIDE / 2;
  for (let i = 1; i < steps.length && n < MAX_PRINTS; i++) {
    const a = steps[i - 1];
    const b = steps[i];
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    if ((a.flags | b.flags) & OFF_GROUND || long < 0.05) continue;
    const way = Math.atan2(b.x - a.x, b.z - a.z);
    for (; gone < long && n < MAX_PRINTS; gone += STRIDE, n++) {
      const k = gone / long;
      const side = n % 2 ? 0.55 : -0.55;
      const x = a.x + (b.x - a.x) * k + Math.cos(way) * side;
      const z = a.z + (b.z - a.z) * k - Math.sin(way) * side;
      const y = a.y + (b.y - a.y) * k;
      const h = groundHeightAt(x, z, y);
      prints.setMatrixAt(n, _m.makeRotationY(way + Math.PI).setPosition(x, Math.abs(h - y) < 2 ? h : y, z));
      born.setX(n, (i - 1 + k) * STEP);
    }
    gone -= long;
  }
  prints.count = n;
  prints.instanceMatrix.needsUpdate = true;
  born.needsUpdate = true;
}

/**
 * @param {{ id: number, steps: string, tpose: boolean }} note
 * @param {import('./marks.js').Mark} mark
 */
export function playGhost(note, mark) {
  if (playing === note.id) return;
  playing = note.id;
  steps = unpackSteps(note.steps, { x: mark.x, y: mark.y ?? 0, z: mark.z }).slice(-MAX_STEPS - 1);
  // The game's own messages don't know how high the ground is.
  if (mark.y === null) for (const s of steps) s.y = groundHeightAt(s.x, s.z, 60);
  avatar.tPoses = note.tpose;
  presence = 0;
  layPrints();
  restart();
}

function restart() {
  t = 0;
  shownStep = -1;
  velocity.set(0, 0, 0);
  avatar.stopEmote();
}

export function stopGhost() { playing = 0; }

const turnTo = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export function updateGhost(/** @type {number} */ delta) {
  presence = THREE.MathUtils.clamp(presence + (playing ? delta : -delta) / FADE, 0, 1);
  const shown = presence > 0 && steps.length > 0 && !env.staged;
  group.visible = prints.visible = shown;
  if (!shown) return;
  t += delta;
  const walk = (steps.length - 1) * STEP;
  const end = walk + LINGER;
  if (t > end + FADE + PAUSE) restart();
  const i = Math.min(steps.length - 1, Math.floor(t / STEP));
  const a = steps[i];
  const b = steps[Math.min(steps.length - 1, i + 1)];
  const k = Math.min(1, t / STEP - i);
  group.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
  group.rotation.y = turnTo(a.ry, b.ry, k);
  _v.set(b.x - a.x, b.y - a.y, b.z - a.z).divideScalar(STEP);
  velocity.lerp(_v, 1 - Math.exp(-14 * delta));
  const m = avatar.motion;
  m.speed = Math.hypot(velocity.x, velocity.z);
  m.vy = velocity.y;
  m.moving = m.speed > 1.5;
  m.flags = a.flags;
  if (i !== shownStep) {
    // A slow frame can pass over the step where they waved.
    for (let s = shownStep + 1; s <= i; s++) if (steps[s].emote && steps[s].emote !== 'rest') avatar.playEmote(steps[s].emote);
    shownStep = i;
  }
  if (avatar.emote && m.moving) avatar.stopEmote();
  avatar.update(delta);
  const fade = Math.min(1, t / FADE, Math.max(0, (end + FADE - t) / FADE));
  setFade(presence * fade * 0.6);
  avatar.root.visible = presence * fade > 0.01;
  uniforms.uAt.value = t;
  uniforms.uFade.value = presence;
  uniforms.uNight.value = env.night;
}
