// @ts-check
import * as THREE from 'three';
import { CX, CZ, DINER, FAB, MESAS, RADIUS, desertHeight, mesaProfile, mesaReach } from './chip-mesa-plan.js';
import { farShape, sheet } from './cold-storage-far.js';

/** The desert from the Green: a row of flat tops, and one small warm light. */

/** @type {(() => void) | null} */
let watch = null;
const AROUND = 16;

export function initFar() {
  const shape = { position: /** @type {number[]} */ ([]), index: /** @type {number[]} */ ([]) };
  for (const m of MESAS) {
    const all = mesaProfile(m);
    const base = shape.position.length / 3;
    [all[0], all[2], all[Math.floor(all.length / 2)], all[all.length - 2], all[all.length - 1]].forEach(([q, y], k) => {
      for (let i = 0; i < AROUND; i++) {
        const a = (i / AROUND) * Math.PI * 2;
        const r = mesaReach(m, a) * q;
        shape.position.push(CX + m.u + Math.cos(a) * r, y - 1, CZ + m.v + Math.sin(a) * r);
        if (!k) continue;
        const j = (i + 1) % AROUND;
        const lo = base + (k - 1) * AROUND;
        const hi = base + k * AROUND;
        shape.index.push(lo + i, hi + i, lo + j, lo + j, hi + i, hi + j);
      }
    });
  }
  const geo = sheet(shape, (x, z) => desertHeight(x - CX, z - CZ), CX, CZ, RADIUS, 46);
  /** @type {number[]} */
  const lights = [];
  for (let i = 0; i < 7; i++) lights.push(CX + DINER.u - 30 + i * 10, DINER.y + 10, CZ + DINER.v + 17);
  for (let i = 0; i < 6; i++) lights.push(CX + FAB.u + 66, 2, CZ + FAB.v - 15 + i * 6);
  watch = farShape('mesa-far', geo, { x: CX, z: CZ }, lights, new THREE.Color(1.08, 0.86, 0.74), [680, 1050]);
}

export function updateFar() { watch?.(); }
