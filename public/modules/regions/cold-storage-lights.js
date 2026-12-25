// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';

/**
 * Three point lights shared by Cold Storage and Chip Mesa, made once so walking between regions never
 * changes the number of lights (which would rebuild every shader). Each frame they go to whoever needs one most.
 *
 * @typedef {{ x: number, y: number, z: number, color: THREE.Color, power: number, reach: number }} Glow
 */

const COUNT = 3;
/** @type {THREE.PointLight[]} */
let lights = [];
/** @type {Set<Glow>} */
const glows = new Set();

/** @param {number} x @param {number} y @param {number} z @param {THREE.ColorRepresentation} color @param {number} power candela @param {number} reach @returns {Glow} */
export function addGlow(x, y, z, color, power, reach) {
  if (!lights.length) {
    lights = Array.from({ length: COUNT }, () => new THREE.PointLight(0xffffff, 0, 60, 1.6));
    state.scene?.add(...lights);
  }
  const g = { x, y, z, color: new THREE.Color(color), power, reach };
  glows.add(g);
  return g;
}

/** @type {{ g: Glow, need: number }[]} */
let ranked = [];
let since = 1;
export function updateGlows(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p || !lights.length) return;
  since += delta;
  if (since > 0.2) {
    since = 0;
    ranked = [...glows].map((g) => ({ g, need: g.power > 0.5 ? Math.hypot(g.x - p.x, g.y - p.y, g.z - p.z) - g.reach * 0.6 : Infinity }))
      .filter((r) => r.need < 220).sort((a, b) => a.need - b.need).slice(0, COUNT);
  }
  lights.forEach((light, i) => {
    const r = ranked[i];
    if (!r) {
      light.intensity = 0;
      return;
    }
    light.position.set(r.g.x, r.g.y, r.g.z);
    light.color.copy(r.g.color);
    light.distance = r.g.reach;
    light.intensity = r.g.power * (1 - THREE.MathUtils.smoothstep(r.need, 140, 220));
  });
}
