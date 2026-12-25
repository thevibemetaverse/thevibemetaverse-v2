// @ts-check
import * as THREE from 'three';
import { Mesher } from './cold-storage-mesher.js';
import { cold } from './cold-storage-look.js';
import { CHIN, CLIMB, CX, CZ, EAR, GANTRY, STAIRS, coldHeight, wz } from './cold-storage-plan.js';
import { pace, smoothRoute, valueNoise } from './cold-storage-solid.js';

/**
 * The way up: stone steps in the ice, footholds across his shoulder, then the walkway that whoever
 * works on him has bolted round his jaw.
 */

const HALF = 4.6;
/** Everything bolted to him. There's nothing to bolt it to while he isn't showing. */
export const rig = new THREE.Group();

/**
 * @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group
 * @param {{ shoulder: (x: number, z: number) => number, reach: (y: number, x: number, z: number) => number } | undefined} him
 */
export function buildClimb(solids, group, him) {
  group.add(rig);
  const stone = new Mesher();
  const steel = new Mesher();

  // Slabs set in the snow, a little askew.
  const path = CLIMB.map(([x, v, y]) => [CX + x, y, wz(v)]);
  pace(path, 5.2, ([x, , z], yaw, i) => {
    if (i < 3) return;
    const y = coldHeight(x - CX, z - CZ);
    const r = valueNoise(i * 1.7, 3.3, 5);
    stone.at(x + (r - 0.5) * 1.6, y - 3.1, z, yaw + (r - 0.5) * 0.3, 0, (r - 0.5) * 0.05);
    stone.box(0, 0, 0, 9 + r * 3, 3.15 + r * 0.2, 4 + r * 0.8, 0.8 + r * 0.3);
  });
  // Marker posts: iron, knee-deep in drift, each with a scrap of light.
  pace(path, 46, ([x, , z], yaw, i) => {
    if (!i) return;
    const side = i % 2 ? 1 : -1;
    const px = x + Math.cos(yaw) * 8.5 * side;
    const pz = z - Math.sin(yaw) * 8.5 * side;
    steel.at(px, coldHeight(px - CX, pz - CZ) - 1, pz, yaw, 0, side * 0.05);
    steel.box(0, 0, 0, 0.5, 9.5, 0.5, 0.7).box(0, 9.5, 0, 0.9, 0.35, 0.9, 0.5);
  });

  // Across the shoulder: slabs while there is cloth to lay them on, then steel up to the walkway.
  const over = smoothRoute([[326, 122, -84], [300, 138, -74], [262, 156, -62], [232, 170, -52], [204, 192, -42], [174, 211, -34]], 4)
    .map(([x, y, v]) => {
      const h = him?.shoulder(CX + x, wz(v)) ?? 0;
      return { p: [CX + x, Math.max(y, h > 60 ? h + 0.4 : 0), wz(v)], lies: h > 60 && y - h < 2.5 };
    });
  let leaves = over.findIndex((o, i) => i > 3 && !o.lies);
  if (leaves < 0) leaves = over.length - 2;
  const cloth = over.slice(0, leaves + 1).map((o) => o.p);
  const link = [...over.slice(leaves).map((o) => o.p), GANTRY[0]];
  pace(cloth, 5, ([x, y, z], yaw, i) => {
    const r = valueNoise(i * 2.3, 9.1, 6);
    stone.at(x, y - 3.3, z, yaw, 0, 0).box(0, 0, 0, 8.5 + r, 3.35, 4.1, 0.8 + r * 0.3);
  });
  solids.walk(cloth, HALF, false);

  // --- The walkway ---
  solids.walk(link.slice(0, 2), HALF, false);
  solids.walk(link.slice(1), HALF);
  solids.walk(GANTRY, HALF);
  solids.walk(STAIRS, HALF);
  solids.pad({ x: CX + CHIN.x, y: CHIN.y, z: wz(CHIN.v), w: CHIN.w, d: CHIN.d });
  solids.pad({ x: CX + EAR.x, y: EAR.y, z: wz(EAR.v), w: EAR.w, d: EAR.d });

  /** @param {number[][]} points @param {boolean} steps */
  const deck = (points, steps) => {
    pace(points, steps ? 2.5 : 3, ([x, y, z], yaw, i) => {
      const r = valueNoise(i * 3.1, 1.7, 7);
      steel.at(x, y - 0.42, z, yaw).box(0, 0, 0, HALF * 2, 0.4, steps ? 2.2 : 2.85, 0.6 + r * 0.25);
    });
    // Two stringers and a rail on each side.
    for (const side of [-1, 1]) {
      /** @type {number[] | null} */
      let last = null;
      pace(points, 9, ([x, y, z], yaw) => {
        const p = [x + Math.cos(yaw) * HALF * side, y, z - Math.sin(yaw) * HALF * side];
        steel.at(0, 0, 0);
        steel.beam([p[0], p[1] - 1.2, p[2]], [p[0], p[1] + 4.7, p[2]], 0.34, 0.5);
        if (last) {
          steel.beam([last[0], last[1] - 0.9, last[2]], [p[0], p[1] - 0.9, p[2]], 0.9, 0.42, 0.45);
          steel.beam([last[0], last[1] + 4.6, last[2]], [p[0], p[1] + 4.6, p[2]], 0.3, 0.72);
          steel.beam([last[0], last[1] + 2.4, last[2]], [p[0], p[1] + 2.4, p[2]], 0.16, 0.5);
        }
        last = p;
      });
    }
    // Struts back into the stone.
    if (steps) {
      // Stairs hang from him instead: nothing below them to walk into.
      pace(points, 30, ([x, y, z]) => {
        const u = x - CX;
        const v = z - CZ;
        const r = Math.hypot(u, v);
        const k = Math.max(him?.reach(y + 16, u, v) ?? 0, r - 40) / r - 5 / r;
        steel.at(0, 0, 0).beam([x - (u / r) * HALF, y + 4.6, z - (v / r) * HALF], [CX + u * k, y + 17, CZ + v * k], 0.45, 0.45);
        steel.beam([x - (u / r) * HALF, y - 1, z - (v / r) * HALF], [CX + u * k, y - 1.5, CZ + v * k], 0.6, 0.45);
      });
      return;
    }
    pace(points, 27, ([x, y, z]) => {
      const u = x - CX;
      const v = z - CZ;
      const r = Math.hypot(u, v);
      const wall = him?.reach(y - 12, u, v) ?? r - 20;
      const k = (Math.max(wall, r - 46) - 7) / r;
      steel.at(0, 0, 0).beam([x + (u / r) * 3, y - 1, z + (v / r) * 3], [CX + u * k, y - 20, CZ + v * k], 0.8, 0.45);
      steel.beam([x, y - 1, z], [CX + u * k, y - 4, CZ + v * k], 0.6, 0.45);
    });
  };
  deck(link, true);
  deck(GANTRY, false);
  deck(STAIRS, true);

  // Landings.
  for (const p of [CHIN, EAR]) {
    const x = CX + p.x;
    const z = wz(p.v);
    steel.at(x, p.y - 0.45, z);
    for (let i = -p.w / 2 + 1.5; i < p.w / 2; i += 3) steel.box(i, 0, 0, 2.8, 0.42, p.d, 0.62 + valueNoise(i, p.y, 3) * 0.2);
    steel.box(0, -1.6, p.d / 2 - 0.6, p.w, 1.6, 0.8, 0.42).box(0, -1.6, -p.d / 2 + 0.6, p.w, 1.6, 0.8, 0.42);
    const u = p.x;
    const r = Math.hypot(u, p.v);
    for (const s of [-0.36, 0.36]) {
      const ax = x + (p === CHIN ? s * p.w : p.w * 0.3);
      const az = z + (p === CHIN ? p.d * 0.3 : s * p.d);
      steel.at(0, 0, 0).beam([ax, p.y - 1, az], [CX + (ax - CX) * (1 - 60 / r), p.y - 44, CZ + (az - CZ) * (1 - 60 / r)], 1.3, 0.42);
    }
  }
  // Rails on the outer edges only: the inner side is him.
  const rail = (/** @type {number[]} */ a, /** @type {number[]} */ b) => {
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 9));
    steel.at(0, 0, 0);
    for (let i = 0; i <= n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n;
      const z = a[2] + ((b[2] - a[2]) * i) / n;
      steel.beam([x, a[1] - 1, z], [x, a[1] + 4.7, z], 0.34, 0.5);
    }
    steel.beam([a[0], a[1] + 4.6, a[2]], [b[0], b[1] + 4.6, b[2]], 0.3, 0.72);
    steel.beam([a[0], a[1] + 2.4, a[2]], [b[0], b[1] + 2.4, b[2]], 0.16, 0.5);
  };
  const cx = CX + CHIN.x;
  const cz = wz(CHIN.v);
  rail([cx - CHIN.w / 2, CHIN.y, cz + CHIN.d / 2], [cx + CHIN.w / 2, CHIN.y, cz + CHIN.d / 2]);
  rail([cx - CHIN.w / 2, CHIN.y, cz - CHIN.d / 2], [cx - CHIN.w / 2, CHIN.y, cz + CHIN.d / 2]);
  const ex = CX + EAR.x;
  const ez = wz(EAR.v);
  rail([ex + EAR.w / 2, EAR.y, ez - EAR.d / 2], [ex + EAR.w / 2, EAR.y, ez + EAR.d / 2]);
  rail([ex - EAR.w / 2, EAR.y, ez - EAR.d / 2], [ex + EAR.w / 2, EAR.y, ez - EAR.d / 2]);
  // Somewhere to sit and look at the world.
  steel.at(cx + 2, CHIN.y, cz + 8).box(0, 1.9, 0, 15, 0.6, 3.4, 0.8).box(-6, 0, 0, 0.7, 2, 3, 0.5).box(6, 0, 0, 0.7, 2, 3, 0.5);
  solids.box({ x: cx + 2, z: cz + 8, w: 15, d: 3.4, minY: CHIN.y, maxY: CHIN.y + 2.5 });

  // Doors in his collar, a person high. Someone is still up behind two of them.
  if (him) {
    const lit = new Mesher();
    [-58, -33, 31, 47, 66].forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const y = 108 + Math.abs(deg) * 0.16;
      const r = Math.max(him.reach(y, Math.sin(a), Math.cos(a)), him.reach(y + 10, Math.sin(a), Math.cos(a))) + 0.6;
      steel.at(CX + Math.sin(a) * r, y, CZ + Math.cos(a) * r, a);
      steel.box(0, -1, 0, 9.4, 15.8, 1.8, 0.34).box(0, 0, 0.5, 6.4, 13, 1.2, 0.6).box(0, -1.4, 3.2, 14, 0.6, 6.4, 0.5);
      for (const s of [-1, 0, 1]) steel.beam([s * 6.8, -1, 6.2], [s * 6.8, 3.6, 6.2], 0.24, 0.5);
      steel.beam([-6.8, 3.6, 6.2], [6.8, 3.6, 6.2], 0.24, 0.6);
      lit.at(CX + Math.sin(a) * r, y, CZ + Math.cos(a) * r, a).box(0, 14.9, 1.1, 1.8, 0.5, 0.5, 1);
      if (i % 3 === 1) lit.box(0, 0.05, 1.12, 5.8, 0.28, 0.1, 1).box(3.1, 0, 1.12, 0.16, 12.6, 0.1, 1);
    });
    const glow = new THREE.Mesh(lit.geometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.35, 0.6) }));
    glow.name = 'cold-collar-light';
    rig.add(glow);
  }

  const slabs = new THREE.Mesh(stone.geometry(), cold('rock', { tint: 0x9aa0a8, vertexColors: true, snow: 0.55, rime: 0.4 }));
  const metal = new THREE.Mesh(steel.geometry(), cold('steel', { tint: 0x8e979f, vertexColors: true, snow: 0.4, rime: 0.5 }));
  slabs.name = 'cold-steps';
  metal.name = 'cold-walkway';
  for (const m of [slabs, metal]) {
    m.castShadow = m.receiveShadow = true;
    rig.add(m);
  }
}
