// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { material } from '../materials.js';
import { STEP_UP } from '../physics.js';
import { Mesher } from './cold-storage-mesher.js';
import { heightGrid, pace, valueNoise } from './cold-storage-solid.js';
import { dry } from './chip-mesa-look.js';
import { CX, CZ, DINER, FAB, MESAS, PADS, RADIUS, ROAD, clearOfMesas, desertHeight, groundLines, mesaHeight, mesaProfile, mesaReach } from './chip-mesa-plan.js';

/** Sand, rock, and what has been left lying on it. */

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group */
export function buildLand(solids, group) {
  const grid = heightGrid({ x: CX, z: CZ, r: RADIUS + 20, cell: state.quality === 'low' ? 7 : 5, height: (x, z) => desertHeight(x - CX, z - CZ), limit: 3 });
  solids.field(grid.field);
  solids.field({
    heightAt: (x, z, y) => { const h = mesaHeight(x - CX, z - CZ); return h <= y ? h : -Infinity; },
    resolve: (pos) => clearOfMesas(pos, 1.2, STEP_UP),
    above: (x, y, z) => mesaHeight(x - CX, z - CZ) > y,
  });
  const sand = new THREE.Mesh(grid.geometry(THREE, (x, z) => {
    const l = groundLines(x - CX, z - CZ);
    return [l.trace, l.along, l.track, l.road];
  }), dry('sand', { kind: 'sand' }));
  sand.name = 'mesa-sand';
  const m = /** @type {THREE.MeshStandardMaterial} */ (sand.material);
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -4;
  sand.receiveShadow = true;

  const rock = new THREE.Mesh(mesas(), dry('rock', { kind: 'rock' }));
  rock.name = 'mesa-rock';
  rock.castShadow = rock.receiveShadow = true;
  group.add(sand, rock);
  buildPoles(group, grid.sample);
  scatter(solids, group, grid.sample);
  return grid.sample;
}

/** Every mesa in one mesh: rings of rock, hard beds overhanging soft ones. */
function mesas() {
  const around = 84;
  /** @type {number[]} */ const position = [];
  /** @type {number[]} */ const index = [];
  for (const m of MESAS) {
    const rows = mesaProfile(m);
    const base = position.length / 3;
    rows.forEach(([q, y], k) => {
      for (let i = 0; i < around; i++) {
        const a = (i / around) * Math.PI * 2;
        const r = mesaReach(m, a) * q;
        // Gullies cut the cliffs all the way down; boulders gather under them.
        const bite = k > 2 && k < rows.length - 2 ? (valueNoise(i * 0.9 + m.seed, y / 60, m.seed + 5) - 0.5) * 3.4 + (valueNoise(i * 2.3, k * 1.3, m.seed + 6) - 0.5) * 1.6 : k < 3 ? (valueNoise(i * 1.7, k * 2.1, m.seed) - 0.5) * 4 : 0;
        const rr = Math.max(0, r + (q > 0.02 ? bite : 0));
        position.push(CX + m.u + Math.cos(a) * rr, y + (k > 1 && k < rows.length - 2 ? (valueNoise(i * 0.7, k, m.seed) - 0.5) * 1.2 : 0), CZ + m.v + Math.sin(a) * rr);
      }
      if (!k) return;
      for (let i = 0; i < around; i++) {
        const j = (i + 1) % around;
        const lo = base + (k - 1) * around;
        const hi = base + k * around;
        index.push(lo + i, hi + i, lo + j, lo + j, hi + i, hi + j);
      }
    });
  }
  const smooth = new THREE.BufferGeometry();
  smooth.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  smooth.setIndex(index);
  const flat = smooth.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** A line of leaning poles along the road, and the wire between them. */
function buildPoles(/** @type {THREE.Group} */ group, /** @type {(x: number, z: number) => number} */ ground) {
  const m = new Mesher();
  /** @type {number[][] | null} */
  let last = null;
  pace(ROAD.map(([u, v, y]) => [CX + u, y, CZ + v]), 62, ([x, , z], yaw, i) => {
    if (Math.hypot(x - CX, z - CZ) > RADIUS - 10) return;
    const px = x + Math.cos(yaw) * 17;
    const pz = z - Math.sin(yaw) * 17;
    const y = ground(px, pz);
    const lean = (valueNoise(i * 3.1, 1, 3) - 0.5) * 0.14;
    m.at(px, y - 1, pz, yaw, lean * 0.5, lean);
    m.beam([0, 0, 0], [0, 35, 0], 0.95, 0.75).beam([-4.4, 31.6, 0], [4.4, 31.6, 0], 0.6, 0.65).beam([-3.4, 28.6, 0], [3.4, 28.6, 0], 0.5, 0.65);
    for (const s of [-4, -1.6, 1.6, 4]) m.box(s, 31.9, 0, 0.4, 0.9, 0.4, 1.1);
    const tips = [-4, -1.6, 1.6, 4].map((s) => new THREE.Vector3(s, 32.8, 0).applyMatrix4(m.frame).toArray());
    if (last) {
      m.at(0, 0, 0);
      const from = last;
      tips.forEach((to, k) => {
        const sag = (/** @type {number} */ t) => from[k].map((a, c) => a + (to[c] - a) * t - (c === 1 ? 4.6 * 4 * t * (1 - t) * (0.8 + k * 0.13) : 0));
        for (let s = 0; s < 6; s++) m.beam(sag(s / 6), sag((s + 1) / 6), 0.13, 0.2);
      });
    }
    last = tips;
  });
  const mesh = new THREE.Mesh(m.geometry(), material('wood', { vertexColors: true, tint: 0xb9a48e }));
  mesh.name = 'mesa-poles';
  mesh.castShadow = true;
  group.add(mesh);
}

/** Fossils and scrub. The fossils have legs in two neat rows. */
function scatter(/** @type {ReturnType<import('./cold-storage-solid.js').createSolids>} */ solids, /** @type {THREE.Group} */ group, /** @type {(x: number, z: number) => number} */ ground) {
  const free = (/** @type {number} */ u, /** @type {number} */ v, /** @type {number} */ room) => {
    if (Math.hypot(u, v) > RADIUS - 24 || mesaHeight(u, v) > -1) return false;
    const l = groundLines(u, v);
    if (l.road < 13 + room || l.track < 11 + room || l.trace < 4 + room) return false;
    return ![DINER, FAB].some((b) => Math.abs(u - b.u) < b.w / 2 + 16 + room && Math.abs(v - b.v) < b.d / 2 + 16 + room);
  };
  const o = new THREE.Object3D();

  const chip = new Mesher();
  chip.at(0, 0, 0).box(0, 0, 0, 10, 2.4, 5.6, 0.85, { taper: 0.94 }).box(-4.3, 2.3, 0, 0.8, 0.14, 1.2, 0.3);
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) chip.beam([-4.1 + i * 1.37, 1.2, s * 2.7], [-4.1 + i * 1.37, 1.1, s * 3.7], 0.24, 1.5, 0.6).beam([-4.1 + i * 1.37, 1.15, s * 3.65], [-4.1 + i * 1.37, -1.6, s * 4], 0.24, 1.5, 0.5);
  const fossils = new THREE.InstancedMesh(chip.geometry(), material('rock', { vertexColors: true, tint: 0xffd9b8 }), 46);
  let n = 0;
  for (let i = 0; n < 46 && i < 900; i++) {
    const u = (valueNoise(i * 7.13, 1.1, 91) - 0.5) * 900;
    const v = (valueNoise(i * 5.71, 2.7, 92) - 0.5) * 900;
    const s = 0.5 + valueNoise(i * 3.3, 4, 93) ** 4 * 5.5;
    if (!free(u, v, s * 5)) continue;
    const x = CX + u;
    const z = CZ + v;
    const turn = valueNoise(i, 9, 94) * 7;
    o.position.set(x, ground(x, z) - s * 0.7, z);
    o.rotation.set((valueNoise(i, 5, 95) - 0.5) * 0.7, turn, (valueNoise(i, 6, 96) - 0.5) * 0.7);
    o.scale.setScalar(s);
    o.updateMatrix();
    fossils.setMatrixAt(n++, o.matrix);
    solids.box({ x, z, w: 9 * s, d: 5.4 * s, minY: -5, maxY: o.position.y + 2 * s, yaw: turn });
  }
  fossils.count = n;
  fossils.name = 'mesa-fossils';

  const bush = new Mesher();
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4;
    const h = 1.6 + valueNoise(i, 2, 8) * 1.7;
    const r = 0.5 + valueNoise(i, 3, 8) * 1.6;
    const mid = [Math.cos(a) * r * 0.5, h * 0.62, Math.sin(a) * r * 0.5];
    bush.at(0, 0, 0).beam([0, -0.3, 0], mid, 0.13, 2.4).beam(mid, [Math.cos(a + 0.5) * r * 1.2, h, Math.sin(a + 0.5) * r * 1.2], 0.09, 3.4);
  }
  const many = state.quality === 'low' ? 160 : 420;
  const scrub = new THREE.InstancedMesh(bush.geometry(), material('bark', { vertexColors: true, tint: 0xffffff }), many);
  n = 0;
  for (let i = 0; n < many && i < 4000; i++) {
    const u = (valueNoise(i * 3.77, 3.1, 71) - 0.5) * 920;
    const v = (valueNoise(i * 6.19, 5.7, 72) - 0.5) * 920;
    if (valueNoise(u / 46, v / 46, 73) < 0.42 || !free(u, v, 1)) continue;
    const x = CX + u;
    const z = CZ + v;
    o.position.set(x, ground(x, z), z);
    o.rotation.set(0, i * 1.7, 0);
    o.scale.setScalar(0.7 + valueNoise(i, 8, 74) * 0.9);
    o.updateMatrix();
    scrub.setMatrixAt(n++, o.matrix);
  }
  scrub.count = n;
  scrub.name = 'mesa-scrub';
  fossils.castShadow = fossils.receiveShadow = scrub.receiveShadow = true;
  fossils.computeBoundingSphere();
  scrub.computeBoundingSphere();

  // Where each wire ends: a plated ring round a hole with no bottom.
  const rings = new Mesher();
  const holes = new Mesher();
  for (const [u, v] of PADS) {
    const y = ground(CX + u, CZ + v);
    rings.at(CX + u, y, CZ + v).add(new THREE.CylinderGeometry(5.4, 6, 1.5, 28, 1, true).translate(0, 0.35, 0), 1).add(new THREE.RingGeometry(3.6, 5.4, 28).rotateX(-Math.PI / 2).translate(0, 1.1, 0), 1).add(new THREE.CylinderGeometry(3.6, 3.6, 3, 28, 1, true).scale(-1, 1, 1).translate(0, -0.4, 0), 0.5);
    holes.at(CX + u, y + 0.15, CZ + v).add(new THREE.CircleGeometry(3.7, 28).rotateX(-Math.PI / 2), 1);
    solids.box({ x: CX + u, z: CZ + v, w: 9, d: 9, minY: y - 2, maxY: y + 1.1 });
  }
  const plated = new THREE.Mesh(rings.geometry(), material('steel', { vertexColors: true, tint: 0xd08a55, side: THREE.DoubleSide }));
  plated.receiveShadow = true;
  plated.name = 'mesa-pads';
  const dark = new THREE.Mesh(holes.geometry(), new THREE.MeshBasicMaterial({ color: 0x050304 }));
  group.add(fossils, scrub, plated, dark);
}
