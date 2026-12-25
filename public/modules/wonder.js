// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { onNet } from './net.js';
import { env } from './env.js';
import { isPostFxActive } from './quality.js';

/**
 * Odds and ends of the world. Each lives in its own file, fetched once the player is up and walking, and does
 * nothing on most frames.
 *
 * @typedef {{ held: number[], closeAt: number, fall: number, back: number }} Ring
 */

/** The server's side of it. */
export const seen = {
  pairs: /** @type {number[][]} */ ([]),
  ring: /** @type {Ring | null} */ (null),
  perch: /** @type {Record<string, number>} */ ({}),
  stars: /** @type {{ at: number, p: number[][] }[]} */ ([]),
  /** lot → [x, z, heading, arms][] @type {Map<number, number[][]>} */
  shades: new Map(),
  away: 0,
};

const PARTS = [
  () => import('./wonder-rain.js'),
  () => import('./wonder-flash.js'),
  () => import('./wonder-ring.js'),
  () => import('./wonder-stars.js'),
  () => import('./wonder-lamp.js'),
  () => import('./wonder-birds.js'),
  () => import('./wonder-stop.js'),
  () => import('./wonder-steps.js'),
];

/** @type {{ name: string, update: (delta: number) => void }[]} */
const running = [];
let asked = false;
let ready = false;

export function initWonder() {
  onNet('welcome', ({ wonder }) => {
    if (!wonder) return;
    Object.assign(seen, wonder.now);
    seen.stars = wonder.stars;
    seen.shades = new Map(wonder.shades);
    seen.away = Math.max(seen.away, wonder.away);
    ready = true;
    emit('wonder:stars');
  });
  onNet('wonder', ({ pairs, ring, perch }) => Object.assign(seen, { pairs, ring, perch }));
  onNet('wonder_star', ({ stars }) => { seen.stars = stars; emit('wonder:stars'); });
  onNet('wonder_shade', ({ lot, list }) => { seen.shades.set(lot, list); });
  on('net:close', () => Object.assign(seen, { pairs: [], ring: null, perch: {} }));
}

async function fetchParts() {
  for (const get of PARTS) {
    // One at a time, when there's a moment.
    await new Promise((go) => { if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 120); });
    try {
      const part = await get();
      const made = part.init();
      if (made) warmUp(made);
      running.push({ name: part.name, update: part.update });
    } catch (err) {
      console.warn('[wonder]', err);
    }
  }
}

/** Build shaders ahead of time, the way the frame will want them. @param {THREE.Object3D} object */
function warmUp(object) {
  const { renderer, camera, scene } = state;
  if (!renderer || !camera || !scene) return;
  const before = renderer.getRenderTarget();
  const target = isPostFxActive() ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }) : null;
  renderer.setRenderTarget(target);
  renderer.compile(object, camera, scene);
  renderer.setRenderTarget(before);
  target?.dispose();
}

export function updateWonder(/** @type {number} */ delta) {
  if (env.staged > 0 || !ready) return;
  if (!asked) {
    asked = true;
    fetchParts();
  }
  for (let i = running.length - 1; i >= 0; i--) {
    try {
      running[i].update(delta);
    } catch (err) {
      console.error('[wonder]', running[i].name, err);
      running.splice(i, 1);
    }
  }
}
