// @ts-check
/** Grass doesn't grow through floors: a small map, around the player, of ground that something is standing on. */
import * as THREE from 'three';
import { PIECES, insideSolid, rotate, unrotate } from '../shared/pieces.js';

const SIDE = 256;
const TEXEL = 1.5;
const SPAN = SIDE * TEXEL;
/** How far the player walks before the map is drawn again around them. */
const DRIFT = 60;
/** Pieces starting higher than this leave room for grass. */
const LOW = 2.6;

const data = new Uint8Array(SIDE * SIDE);
const map = new THREE.DataTexture(data, SIDE, SIDE, THREE.RedFormat);
map.minFilter = map.magFilter = THREE.LinearFilter;
map.unpackAlignment = 1;
map.needsUpdate = true;

/** xy: corner of the map */
export const coverUniforms = { uCover: { value: map }, uCoverAt: { value: new THREE.Vector2(1e6, 1e6) } };

export const COVER_GLSL = /* glsl */ `
  uniform sampler2D uCover;
  uniform vec2 uCoverAt;
  float uncovered(vec2 xz) {
    vec2 q = (xz - uCoverAt) / ${SPAN.toFixed(1)};
    if (min(q.x, q.y) < 0.0 || max(q.x, q.y) > 1.0) return 1.0;
    return step(textureLod(uCover, q, 0.0).r, 0.3);
  }
`;

const centre = new THREE.Vector2(1e6, 1e6);
let stale = true;
export const coverChanged = () => { stale = true; };

const w = [0, 0, 0];
const l = [0, 0, 0];

/** @param {{ x: number, z: number }} p @param {Iterable<import('./build-house.js').House>} houses */
export function updateCover(p, houses) {
  if (!stale && Math.hypot(p.x - centre.x, p.z - centre.y) < DRIFT) return;
  stale = false;
  centre.set(Math.round(p.x / TEXEL) * TEXEL, Math.round(p.z / TEXEL) * TEXEL);
  const x0 = centre.x - SPAN / 2;
  const z0 = centre.y - SPAN / 2;
  coverUniforms.uCoverAt.value.set(x0, z0);
  data.fill(0);
  for (const h of houses) {
    const { x: hx, z: hz, yaw } = h.at;
    if (Math.abs(hx - centre.x) > SPAN || Math.abs(hz - centre.y) > SPAN) continue;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const q of h.pieces) {
      if (!q || q.y > LOW + 1) continue;
      const d = PIECES[q.t];
      if (d.key === 'hedge' || q.y + d.centre[1] - d.half[1] > LOW) continue;
      rotate(q.turn, d.centre[0], 0, d.centre[2], w);
      const mx = q.x + w[0];
      const mz = q.z + w[2];
      const r = Math.hypot(d.half[0], d.half[2]);
      const wx = hx + c * mx + s * mz;
      const wz = hz - s * mx + c * mz;
      for (let j = Math.max(0, Math.floor((wz - r - z0) / TEXEL)); j <= Math.min(SIDE - 1, (wz + r - z0) / TEXEL); j++) {
        for (let i = Math.max(0, Math.floor((wx - r - x0) / TEXEL)); i <= Math.min(SIDE - 1, (wx + r - x0) / TEXEL); i++) {
          const dx = x0 + (i + 0.5) * TEXEL - hx;
          const dz = z0 + (j + 0.5) * TEXEL - hz;
          unrotate(q.turn, c * dx - s * dz - q.x, 0, s * dx + c * dz - q.z, l);
          if (insideSolid(d, l[0], d.centre[1], l[2], 0.7)) data[j * SIDE + i] = 255;
        }
      }
    }
  }
  map.needsUpdate = true;
}
