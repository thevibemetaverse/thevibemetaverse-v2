// @ts-check
/** Neon that lands on things: every glowing object is splashed once into a small 3D texture that all shaders read. */
import * as THREE from 'three';
import { VOLUME, uniforms } from './neon-ward-glsl.js';

/**
 * @typedef {{ x: number, y: number, z: number, color: THREE.ColorRepresentation, reach: number, power: number, nx?: number, nz?: number, ny?: number }} Lamp
 *   n: the way it faces; light doesn't leak through the wall behind it
 */

const { nx, ny, nz, half, top } = VOLUME;
const field = new Float32Array(nx * ny * nz * 3);
const color = new THREE.Color();

function splash(/** @type {Lamp} */ l) {
  color.set(l.color).multiplyScalar(l.power);
  const cell = (half * 2) / nx;
  const rise = top / ny;
  const i0 = Math.max(0, Math.floor((l.x + half - l.reach) / cell));
  const i1 = Math.min(nx - 1, Math.ceil((l.x + half + l.reach) / cell));
  const k0 = Math.max(0, Math.floor((l.z + half - l.reach) / cell));
  const k1 = Math.min(nz - 1, Math.ceil((l.z + half + l.reach) / cell));
  const j0 = Math.max(0, Math.floor((l.y - l.reach) / rise));
  const j1 = Math.min(ny - 1, Math.ceil((l.y + l.reach) / rise));
  const faces = l.nx || l.nz || l.ny;
  for (let j = j0; j <= j1; j++) {
    const dy = (j + 0.5) * rise - l.y;
    for (let k = k0; k <= k1; k++) {
      const dz = (k + 0.5) * cell - half - l.z;
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * cell - half - l.x;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= l.reach) continue;
        let w = (1 - d / l.reach) ** 2 / (1 + (d / 9) ** 2);
        if (faces && d > cell) {
          const facing = (dx * (l.nx ?? 0) + dy * (l.ny ?? 0) + dz * (l.nz ?? 0)) / d;
          w *= Math.min(1, Math.max(0, (facing + 0.25) * 2));
        }
        const o = ((j * nz + k) * nx + i) * 3;
        field[o] += color.r * w;
        field[o + 1] += color.g * w;
        field[o + 2] += color.b * w;
      }
    }
  }
}

/** @param {Lamp[]} lamps @param {() => Promise<void>} breathe - lets a frame through */
export async function bakeLight(lamps, breathe) {
  field.fill(0);
  for (let i = 0; i < lamps.length; i++) {
    splash(lamps[i]);
    if (i % 24 === 23) await breathe();
  }
  const data = new Uint8Array(nx * ny * nz * 4);
  for (let i = 0, o = 0; i < field.length; i += 3, o += 4) {
    for (let c = 0; c < 3; c++) data[o + c] = Math.min(255, Math.sqrt(field[i + c] / 6) * 255);
    data[o + 3] = 255;
  }
  const map = new THREE.Data3DTexture(data, nx, nz, ny);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  uniforms.uGlow.value.dispose();
  uniforms.uGlow.value = map;
}

/** Roofs, bridges and awnings, seen from above: rain stops at them. @param {{ x0: number, x1: number, z0: number, z1: number, y: number }[]} covers */
export function bakeCover(covers) {
  const n = 448;
  const cell = (half * 2) / n;
  const data = new Uint8Array(n * n);
  for (const c of covers) {
    const v = Math.min(255, Math.round((c.y / 140) * 255));
    for (let k = Math.max(0, Math.round((c.z0 + half) / cell)); k < Math.min(n, Math.round((c.z1 + half) / cell)); k++) {
      for (let i = Math.max(0, Math.round((c.x0 + half) / cell)); i < Math.min(n, Math.round((c.x1 + half) / cell)); i++) {
        if (data[k * n + i] < v) data[k * n + i] = v;
      }
    }
  }
  const map = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  map.needsUpdate = true;
  uniforms.uCoverMap.value = map;
}
