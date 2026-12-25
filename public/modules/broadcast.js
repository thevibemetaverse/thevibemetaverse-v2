// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { sendNet } from './net.js';
import { isTyping } from './ui.js';
import { carrying } from './carry.js';
import { speaking } from './say.js';
import { ring } from './movement-fx.js';
import { initHoldPrompt, patchPrompt } from './interact.js';
import { BROADCAST_SECONDS, FINGERTIP_REACH } from './constants.js';

/**
 * The T-pose. Hold T and you are a signal mast; what you point it at loads in.
 * Two people whose fingertips meet broadcast together.
 *
 * Bus: `broadcast:start` · `broadcast:done {x, z, linked}` · `broadcast:stop`
 *
 * @typedef {{ position: { x: number, y: number, z: number }, radius: number, label: string, enabled: () => boolean, onDone: () => void, last?: boolean }} Target - last: only when nothing else is in reach
 */

/** @type {Set<Target>} */
const targets = new Set();
/** @type {Target | null} */
let aim = null;
let held = 0;
let active = false;
let finished = false;
let sinceRing = 0;
export const touchBroadcast = { down: false };

/** @typedef {{ points: THREE.Points, uniforms: Record<string, THREE.IUniform> }} Tips */
/** @type {Tips} */
let tips;
/** Everyone else's hands. @type {Map<string, Tips>} */
const otherTips = new Map();

/** @param {Target} t @returns {() => void} unregister */
export function addBroadcastTarget(t) {
  targets.add(t);
  return () => targets.delete(t);
}

/** Everyone whose fingertips touch yours right now, arms out. */
export function linkedPlayers() {
  const out = [];
  const p = state.player?.position;
  if (!p) return out;
  for (const r of state.remotePlayers.values()) {
    if (r.avatar?.emote?.id !== 'broadcast') continue;
    if (r.group.position.distanceTo(p) < FINGERTIP_REACH) out.push(r);
  }
  return out;
}

/** Light at both hands: two points, one draw call. @param {THREE.Object3D} body @returns {Tips} */
function createTips(body) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([4.75, 8.15, 0, -4.75, 8.15, 0], 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uPower: { value: 0 }, uScale: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uPower, uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uScale * (0.6 + uPower * 2.4) / -mv.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = exp(-d * d * 30.0) * 3.0 + exp(-d * 5.0) * 0.8;
        gl_FragColor = vec4(vec3(0.55, 0.9, 1.0) * core * uPower * (1.0 - smoothstep(0.7, 1.0, d)), 1.0);
      }`,
  });
  const points = new THREE.Points(geo, material);
  points.visible = false;
  points.frustumCulled = false;
  body.add(points);
  return { points, uniforms: material.uniforms };
}

function glow(/** @type {Tips} */ t, /** @type {number} */ goal, /** @type {number} */ delta) {
  t.uniforms.uPower.value += (goal - t.uniforms.uPower.value) * (1 - Math.exp(-delta * 7));
  t.uniforms.uScale.value = window.innerHeight * (state.renderer?.getPixelRatio() ?? 1);
  t.points.visible = t.uniforms.uPower.value > 0.01;
}

export function initBroadcast() {
  if (state.player) tips = createTips(state.player);
  on('remote:remove', ({ id }) => {
    const t = otherTips.get(id);
    if (!t) return;
    t.points.geometry.dispose();
    /** @type {THREE.Material} */ (t.points.material).dispose();
    otherTips.delete(id);
  });
  initHoldPrompt((down) => { touchBroadcast.down = down; });
  on('emote', ({ target, id }) => {
    if (target !== 'local' && id === 'broadcast') ring(target.group.position, { radius: 9, strength: 0.6, color: 0x7fdcff });
  });
}

function start() {
  active = true;
  finished = false;
  held = 0;
  sinceRing = 0;
  state.avatar?.kick(2.2);
  state.avatar?.playEmote('broadcast');
  sendNet({ type: 'emote', id: 'broadcast' });
  sendNet({ type: 'signal', on: true });
  emit('broadcast:start');
}

function stop() {
  active = false;
  if (state.avatar?.emote?.id === 'broadcast') state.avatar.stopEmote();
  sendNet({ type: 'emote', id: 'rest' });
  sendNet({ type: 'signal', on: false });
  emit('broadcast:stop');
}

function findTarget() {
  const p = /** @type {THREE.Group} */ (state.player).position;
  let best = null;
  let near = Infinity;
  for (const t of targets) {
    const away = Math.hypot(t.position.x - p.x, t.position.z - p.z);
    const d = t.last ? 1e6 : away;
    if (away > t.radius || d >= near || !t.enabled()) continue;
    near = d;
    best = t;
  }
  return best;
}

export function updateBroadcast(/** @type {number} */ delta) {
  if (!state.player) return;
  aim = findTarget();
  patchPrompt(aim && !speaking() && !(active && !touchBroadcast.down) ? aim.label : '');
  const want = (state.keys.KeyT && !isTyping()) || touchBroadcast.down;
  const free = state.gameState === 'EXPLORING' && state.grounded && !state.buildMode && !state.localPlayerMoving;
  if (want && free && !active) start();
  else if (active && (!want || !free)) stop();

  if (active) {
    held += delta;
    sinceRing += delta;
    const k = Math.min(1, held / BROADCAST_SECONDS);
    if (sinceRing > 0.55 - k * 0.25) {
      sinceRing = 0;
      ring(state.player.position, { radius: 8 + k * 14, strength: 0.4 + k * 0.6, color: 0x7fdcff });
    }
    if (k === 1 && !finished) {
      finished = true;
      const { x, z } = state.player.position;
      emit('broadcast:done', { x, z, linked: linkedPlayers().length });
      if (aim) aim.onDone();
      else sendNet({ type: 'signal_done', biome: carrying()?.biome });
    }
  }
  const goal = active ? 0.35 + Math.min(1, held / BROADCAST_SECONDS) * 0.65 : 0;
  const linked = active ? linkedPlayers().length : 0;
  glow(tips, goal * (1 + linked * 0.6), delta);
  for (const [id, r] of state.remotePlayers) {
    const out = r.avatar?.emote?.id === 'broadcast';
    let t = otherTips.get(id);
    if (!t && !out) continue;
    if (!t) otherTips.set(id, t = createTips(r.group));
    glow(t, out ? 1 : 0, delta);
  }
}
