// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { HEAD, headGeometry } from '../horizon.js';
import { cold } from './cold-storage-look.js';
import { CX, CZ, HALL, RADIUS, ROOM, FLOOR, coldHeight, isIndoors, ramp, trodden } from './cold-storage-plan.js';
import { heightGrid } from './cold-storage-solid.js';

/** The ice he sits in, and him, as something you can stand on and bump into. */

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group @param {{ reach: (y: number, x: number, z: number) => number } | undefined} him */
export function buildLand(solids, group, him) {
  const grid = heightGrid({
    x: CX, z: CZ, r: RADIUS + 24, cell: state.quality === 'low' ? 10 : 7,
    height: (x, z) => coldHeight(x - CX, z - CZ),
    // Open where the corridor and the hollow are.
    skip: (x, z) => (Math.abs(x - CX) < HALL.half + 5 && z - CZ < 206 && z - CZ > 40) || Math.hypot(x - CX - ROOM.x, z - CZ - ROOM.v) < ROOM.r + 26
      || (z - CZ < 120 && !!him && him.reach(coldHeight(x - CX, z - CZ, false) + 4, x - CX, z - CZ) > Math.hypot(x - CX, z - CZ) + 22),
    inside: (x, y, z) => isIndoors(x - CX, y, z - CZ),
  });
  solids.field(grid.field);
  const geo = grid.geometry(THREE, (x, z, y, ny) => {
    const u = x - CX;
    const v = z - CZ;
    // Close to him the sky is half stone.
    const sheltered = 1 - 0.6 * ramp(Math.hypot(u, v), 330, 190);
    return [trodden(u, v), sheltered, ny, 0];
  });
  const mesh = new THREE.Mesh(geo, cold('snow', { ground: true }));
  const m = /** @type {THREE.MeshStandardMaterial} */ (mesh.material);
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -4;
  mesh.name = 'cold-land';
  mesh.receiveShadow = true;
  group.add(mesh);
  return grid;
}

// --- Him ------------------------------------------------------------------------------

const BAND = 10;
const TURNS = 72;
const LOWEST = -40;
const BANDS = 44;
const TOP_CELL = 9;
const TOP_SIDE = 96;
/** Shoulders are ground, everything above is face. */
const SHOULDER_TOP = 236;

/** Outline of the head by height and direction, and the tops of his shoulders, read off the model once. */
export async function buildHeadSolid(solids) {
  const geo = await headGeometry();
  if (!geo) return;
  const outline = new Float32Array(BANDS * TURNS);
  const top = new Float32Array(TOP_SIDE * TOP_SIDE).fill(-Infinity);
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const index = /** @type {THREE.BufferAttribute} */ (geo.index);
  const s = HEAD.height / 2;
  const y0 = HEAD.y + s;
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    const ax = p.getX(a) * s, ay = p.getY(a) * s + y0, az = p.getZ(a) * s;
    if (ay > 420) continue;
    const bx = p.getX(b) * s - ax, by = p.getY(b) * s + y0 - ay, bz = p.getZ(b) * s - az;
    const cx = p.getX(c) * s - ax, cy = p.getY(c) * s + y0 - ay, cz = p.getZ(c) * s - az;
    const up = (n.getY(a) + n.getY(b) + n.getY(c)) / 3 > 0.2;
    const steps = Math.ceil(Math.max(Math.hypot(bx, by, bz), Math.hypot(cx, cy, cz)) / 5) + 1;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        const x = ax + (bx * i + cx * j) / steps;
        const y = ay + (by * i + cy * j) / steps;
        const z = az + (bz * i + cz * j) / steps;
        const band = Math.floor((y - LOWEST) / BAND);
        if (band >= 0 && band < BANDS) {
          const o = band * TURNS + turnOf(x, z);
          outline[o] = Math.max(outline[o], Math.hypot(x, z));
        }
        if (!up || y > SHOULDER_TOP) continue;
        const k = Math.round(x / TOP_CELL) + TOP_SIDE / 2;
        const l = Math.round(z / TOP_CELL) + TOP_SIDE / 2;
        if (k >= 0 && l >= 0 && k < TOP_SIDE && l < TOP_SIDE) top[l * TOP_SIDE + k] = Math.max(top[l * TOP_SIDE + k], y);
      }
    }
  }
  const topAt = (/** @type {number} */ k, /** @type {number} */ l) => top[l * TOP_SIDE + k];
  function shoulder(/** @type {number} */ x, /** @type {number} */ z) {
    const u = x / TOP_CELL + TOP_SIDE / 2;
    const v = z / TOP_CELL + TOP_SIDE / 2;
    const k = Math.floor(u);
    const l = Math.floor(v);
    if (k < 0 || l < 0 || k >= TOP_SIDE - 1 || l >= TOP_SIDE - 1) return -Infinity;
    const fu = u - k;
    const fv = v - l;
    let sum = 0;
    let weight = 0;
    for (const [i, j, w] of [[k, l, (1 - fu) * (1 - fv)], [k + 1, l, fu * (1 - fv)], [k, l + 1, (1 - fu) * fv], [k + 1, l + 1, fu * fv]]) {
      const h = topAt(i, j);
      if (h < 60) continue;
      sum += h * w;
      weight += w;
    }
    return weight > 0.45 ? sum / weight : -Infinity;
  }
  const reach = (/** @type {number} */ y, /** @type {number} */ x, /** @type {number} */ z) => {
    const band = Math.floor((y - LOWEST) / BAND);
    return band < 0 || band >= BANDS ? 0 : outline[band * TURNS + turnOf(x, z)];
  };
  solids.field({
    heightAt(x, z, y) {
      if (y < 60) return -Infinity;
      const h = shoulder(x - CX, z - CZ);
      return h <= y ? h : -Infinity;
    },
    resolve(pos) {
      const x = pos.x - CX;
      const z = pos.z - CZ;
      const r = Math.hypot(x, z);
      if (r > 420 || isIndoors(x, pos.y, z)) return;
      const h = pos.y > 60 ? shoulder(x, z) : -Infinity;
      if (h > pos.y && h < pos.y + 7) pos.y = h;
      // On his shoulder only what rises steeply ahead is a wall.
      const wall = (h > pos.y - 6 ? reach(pos.y + 24, x, z) : Math.max(reach(pos.y + 8, x, z), reach(pos.y + 2, x, z))) + 1.8;
      if (r >= wall || r < wall - 60 || r < 1) return;
      const k = Math.min(wall, r + 1.5) / r;
      pos.x = CX + x * k;
      pos.z = CZ + z * k;
    },
  });
  return { shoulder: (/** @type {number} */ x, /** @type {number} */ z) => shoulder(x - CX, z - CZ), reach };
}

const turnOf = (/** @type {number} */ x, /** @type {number} */ z) => ((Math.round((Math.atan2(x, z) / (Math.PI * 2)) * TURNS) % TURNS) + TURNS) % TURNS;
export const floorOf = () => FLOOR;
