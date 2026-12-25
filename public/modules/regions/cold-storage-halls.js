// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { Mesher } from './cold-storage-mesher.js';
import { cold } from './cold-storage-look.js';
import { CX, HALLS, coldHeight, wz } from './cold-storage-plan.js';
import { valueNoise } from './cold-storage-solid.js';

/** The halls: dark, windowless, half buried, and awake in long rows. One mesh for all of them. */

const BAY = 9.5;

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group */
export function buildHalls(solids, group) {
  const m = new Mesher();
  const detail = state.quality === 'low' ? 1 : 2;
  for (const h of HALLS) {
    const pick = (/** @type {number} */ s) => valueNoise(h.seed * 5.3, s * 2.9, 17);
    const low = Math.min(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => coldHeight(h.x + (a * h.w) / 2, h.v + (b * h.d) / 2))) - 12;
    const top = h.y + h.h;
    const tall = top - low;
    m.at(CX + h.x, low, wz(h.v), h.yaw, (pick(1) - 0.5) * 0.035, (pick(2) - 0.5) * 0.035);
    const tone = 0.34 + pick(3) * 0.16;
    m.box(0, 0, 0, h.w, tall, h.d, tone, { seed: h.seed });
    // Fins between the bays; the lights live in the shade between them.
    for (const [length, half, along] of /** @type {[number, number, boolean][]} */ ([[h.d, h.w / 2, true], [h.w, h.d / 2, false]])) {
      const bays = Math.max(2, Math.round(length / BAY));
      for (let i = 0; i <= bays; i++) {
        const s = -length / 2 + (i / bays) * length;
        for (const side of [-1, 1]) {
          if (along) m.box(side * (half + 0.7), 0, s, 1.5, tall - 3, 1.7, tone * 0.72, { sides: '' });
          else m.box(s, 0, side * (half + 0.7), 1.7, tall - 3, 1.5, tone * 0.72, { sides: '' });
        }
      }
    }
    // Storey lines, a heavier crown, and machinery on the roof.
    for (let y = tall - 24; y > 18; y -= 22) m.box(0, y, 0, h.w + 2.2, 1.1, h.d + 2.2, tone * 0.85, { sides: '' });
    m.box(0, tall - 5, 0, h.w + 3.4, 4.2, h.d + 3.4, tone * 0.62, { sides: '' });
    m.box(0, tall - 0.8, 0, h.w + 1.6, 2.6, h.d + 1.6, tone * 0.8, { sides: '' });
    for (let i = 0; i < detail + 1; i++) {
      const s = (i + 0.5) / (detail + 1) - 0.5;
      m.box((pick(8 + i) - 0.5) * h.w * 0.35, tall + 1.8, s * h.d * 0.86, 8 + pick(5 + i) * 8, 4 + pick(6 + i) * 7, 11, tone * 0.7, { sides: '' });
    }
    solids.box({ x: CX + h.x, z: wz(h.v), w: h.w + 2.6, d: h.d + 2.6, minY: low, maxY: top + 1.7, yaw: h.yaw });
  }
  const mesh = new THREE.Mesh(m.geometry(true), cold('concrete', { tint: 0x7d8794, vertexColors: true, leds: true, rime: 0.34 }));
  mesh.name = 'cold-halls';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}
