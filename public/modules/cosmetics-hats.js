// @ts-check
import * as THREE from 'three';
import { itemById } from '../shared/catalog.js';
import { cone, hoop, horn, lathe, merge, part, sphere, star, toyMesh, tube } from './cosmetics-parts.js';

/**
 * Hats are modelled on an imaginary head: a unit sphere whose top touches the origin,
 * face toward +Z. The rig scales them to the real head.
 *
 * @typedef {Object} HatDef
 * @property {(c: number[]) => THREE.BufferGeometry} build
 * @property {(mesh: THREE.Object3D, t: number) => void} [animate]
 */

const TAU = Math.PI * 2;

/** @template T @param {number} n @param {(i: number, angle: number) => T} fn @returns {T[]} */
const around = (n, fn) => Array.from({ length: n }, (_, i) => fn(i, (i / n) * TAU));

/** @type {Record<string, HatDef>} */
const HATS = {
  'hat-party': {
    build: ([pink, yellow, blue]) => {
      const dots = around(9, (i, a) => {
        const h = 0.25 + (i % 3) * 0.5;
        const r = 0.72 * (1 - (h + 0.35) / 2.15) + 0.02;
        return part(sphere(0.11, 8, 6), i % 2 ? yellow : blue, { at: [Math.cos(a) * r, h, Math.sin(a) * r], glow: 0.25 });
      });
      return merge([
        part(cone(0.72, 2.1, 24), pink, { at: [0, 0.75, 0] }),
        part(hoop(0.71, 0.07), yellow, { at: [0, -0.28, 0] }),
        ...around(8, (i, a) => part(sphere(0.2, 8, 6), i % 2 ? yellow : 0xffffff, { at: [Math.cos(a) * 0.13, 1.85 + (i % 2) * 0.1, Math.sin(a) * 0.13], glow: 0.2 })),
        ...dots,
      ]).rotateZ(-0.14).rotateX(-0.06);
    },
  },

  'hat-cat': {
    build: ([fur, pink]) => {
      const ear = (/** @type {number} */ side) => [
        part(cone(0.46, 0.95, 4), fur, { at: [side * 0.6, 0.12, 0], turn: [0, Math.PI / 4, side * -0.3], size: [1, 1, 0.55] }),
        part(cone(0.3, 0.68, 4), pink, { at: [side * 0.6, 0.08, 0.14], turn: [0.06, Math.PI / 4, side * -0.3], size: [1, 1, 0.45], glow: 0.15 }),
      ];
      // Stops above the temples, so it hugs narrow heads as well as round ones.
      const band = new THREE.TorusGeometry(1.02, 0.07, 8, 20, Math.PI * 0.7).rotateZ(Math.PI * 0.15);
      return merge([...ear(-1), ...ear(1), part(band, fur, { at: [0, -1, 0] })]);
    },
    // Mostly still, with a quick double twitch every few seconds.
    animate: (mesh, t) => {
      const beat = t % 4.6;
      mesh.rotation.z = beat < 0.36 ? Math.sin(beat * 35) * 0.05 : 0;
    },
  },

  'hat-mushroom': {
    build: ([red, cream]) => {
      const spots = [[0, 0.98, 0, 0.3], ...around(6, (i, a) => [Math.cos(a) * 1.02, 0.5 - (i % 2) * 0.16, Math.sin(a) * 1.02, 0.24 - (i % 2) * 0.05])];
      return merge([
        part(lathe([[1.42, -0.22], [1.5, -0.08], [1.4, 0.24], [1.08, 0.64], [0.6, 0.92], [0, 1.02]], 28), red),
        part(lathe([[0.62, -0.42], [0.66, -0.2], [1.42, -0.22]], 28), cream),
        ...spots.map(([x, y, z, r]) => part(sphere(r, 10, 8), cream, { at: [x, y, z], size: [1, 0.62, 1], glow: 0.12 })),
      ]).rotateZ(0.08);
    },
  },

  'hat-flowers': {
    build: ([pink, yellow, violet]) => {
      const leaves = around(12, (i, a) => part(sphere(0.2, 8, 6), i % 2 ? 0x4f9a55 : 0x6dbb62, {
        at: [Math.cos(a) * 0.93, -0.36 + (i % 2) * 0.09, Math.sin(a) * 0.93], turn: [0, -a, 0.5], size: [0.5, 0.35, 1.3],
      }));
      const flowers = around(8, (i, a) => {
        const petal = [pink, 0xfff3f7, violet, 0xffb27a][i % 4];
        const r = i % 2 ? 0.17 : 0.22;
        const cx = Math.cos(a + 0.2) * 1.0;
        const cz = Math.sin(a + 0.2) * 1.0;
        const cy = -0.27 + (i % 2) * 0.06;
        const petals = around(5, (_, b) => {
          // Petals sit in the plane facing outward and slightly up.
          const u = Math.cos(b) * r;
          const v = Math.sin(b) * r;
          return part(sphere(r * 0.72, 8, 6), petal, { at: [cx - Math.sin(a + 0.2) * u, cy + v, cz + Math.cos(a + 0.2) * u], size: 1, glow: 0.1 });
        });
        return [...petals, part(sphere(r * 0.6, 8, 6), yellow, { at: [cx * 1.13, cy + 0.03, cz * 1.13], glow: 0.35 })];
      }).flat();
      return merge([part(hoop(0.93, 0.08), 0x3f7d47, { at: [0, -0.35, 0] }), ...leaves, ...flowers]);
    },
  },

  'hat-top': {
    build: ([black, red]) =>
      merge([
        part(lathe([[0, -0.3], [1.32, -0.24], [1.38, -0.16], [1.28, -0.14], [0.8, -0.16]], 32), black),
        part(lathe([[0.78, -0.2], [0.74, 0.5], [0.84, 1.32], [0.8, 1.4], [0, 1.4]], 32), black),
        part(tube(0.79, 0.81, 0.3, 32, true), red, { at: [0, 0.02, 0], size: [1.01, 1, 1.01] }),
        part(star(0.2, 0.06), 0xffd35c, { at: [0.5, 0.03, 0.62], turn: [0, 0.68, 0.2], glow: 0.5 }),
      ]).rotateZ(-0.12),
  },

  'hat-viking': {
    build: ([steel, bone]) => {
      const horns = [-1, 1].map((s) => part(horn([[s * 0.85, -0.25, 0], [s * 1.4, -0.12, 0], [s * 1.72, 0.4, 0], [s * 1.6, 1.05, 0.05]], 0.29, 0.03), bone));
      return merge([
        part(lathe([[1.04, -0.62], [1.03, -0.3], [0.86, 0.1], [0.5, 0.34], [0, 0.42]], 28), steel),
        part(hoop(1.04, 0.11), 0xb98a3e, { at: [0, -0.56, 0], glow: 0.08 }),
        part(new THREE.TorusGeometry(1.03, 0.09, 8, 24, Math.PI), 0xb98a3e, { at: [0, -0.62, 0], turn: [0, Math.PI / 2, 0], size: [1, 1.02, 1], glow: 0.08 }),
        ...around(10, (_, a) => part(sphere(0.08, 6, 5), 0xffe2a0, { at: [Math.cos(a) * 1.12, -0.56, Math.sin(a) * 1.12], glow: 0.2 })),
        part(cone(0.1, 0.4, 8), 0xb98a3e, { at: [0, 0.6, 0] }),
        ...horns,
        ...[-1, 1].map((s) => part(tube(0.31, 0.31, 0.14, 14), 0xb98a3e, { at: [s * 0.98, -0.24, 0], turn: [0, 0, Math.PI / 2] })),
      ]);
    },
  },

  'hat-wizard': {
    build: ([violet, gold]) => {
      const tip = horn([[0, -0.2, 0], [0, 0.8, 0], [0.1, 1.55, -0.12], [0.5, 2.15, -0.35], [0.92, 2.2, -0.5]], 0.86, 0.04, 14);
      const stars = [[0.42, 0.55, 0.6, 0.2], [-0.5, 0.25, 0.68, 0.15], [-0.18, 1.02, 0.46, 0.17], [0.62, 0.05, -0.62, 0.17], [-0.5, 0.75, -0.42, 0.14]];
      return merge([
        part(lathe([[0.7, -0.26], [1.5, -0.42], [1.78, -0.3], [1.72, -0.24], [1.3, -0.3], [0.7, -0.12]], 32), violet),
        part(tip, violet),
        part(tube(0.8, 0.86, 0.26, 28, true), gold, { at: [0, -0.06, 0], size: [1.03, 1, 1.03], glow: 0.15 }),
        ...stars.map(([x, y, z, r]) => part(star(r, 0.05), gold, { at: [x, y, z], turn: [-0.3, Math.atan2(x, z), 0.3], glow: 1.4 })),
      ]).rotateX(-0.08);
    },
  },

  'hat-ufo': {
    build: ([metal, green]) =>
      merge([
        part(lathe([[0, -0.3], [0.7, -0.24], [1.5, 0.02], [1.56, 0.1], [1.3, 0.22], [0.62, 0.36], [0, 0.4]], 32), metal),
        part(sphere(0.62, 18, 10), 0xaef2ff, { at: [0, 0.34, 0], size: [1, 0.85, 1], glow: 0.35 }),
        part(sphere(0.24, 10, 8), green, { at: [0, 0.62, 0], size: [1, 1.2, 1], glow: 0.9 }),
        ...around(10, (i, a) => part(sphere(0.11, 8, 6), i % 2 ? green : 0xffd35c, { at: [Math.cos(a) * 1.42, 0.06, Math.sin(a) * 1.42], glow: 2.2 })),
        part(tube(0.34, 0.5, 0.12, 18), green, { at: [0, -0.32, 0], glow: 2 }),
      ]),
    animate: (mesh, t) => {
      mesh.position.set(Math.sin(t * 1.1) * 0.18, 1.15 + Math.sin(t * 2.1) * 0.14, Math.cos(t * 0.9) * 0.14);
      mesh.rotation.set(Math.sin(t * 1.3) * 0.1, t * 1.6, Math.cos(t * 1.1) * 0.1);
    },
  },

  'hat-crown': {
    build: ([gold, ruby]) => {
      const points = around(5, (_, a) => [
        part(cone(0.34, 0.72, 4), gold, { at: [Math.cos(a) * 0.88, 0.42, Math.sin(a) * 0.88], turn: [0, -a + Math.PI / 4, 0], size: [0.8, 1, 0.8], glow: 0.18 }),
        part(sphere(0.12, 10, 8), 0xfff2c4, { at: [Math.cos(a) * 0.88, 0.82, Math.sin(a) * 0.88], glow: 0.9 }),
      ]).flat();
      const gems = around(5, (i, a) => part(new THREE.OctahedronGeometry(0.15), [ruby, 0x5fd4ff, 0x7dffb0, 0xb79bff, ruby][i], {
        at: [Math.cos(a) * 0.97, -0.04, Math.sin(a) * 0.97], glow: 0.9,
      }));
      return merge([
        part(tube(0.93, 0.88, 0.56, 30, true), gold, { at: [0, -0.02, 0], glow: 0.18 }),
        part(hoop(0.91, 0.08), 0xfff2c4, { at: [0, -0.3, 0], glow: 0.3 }),
        part(hoop(0.95, 0.06), 0xfff2c4, { at: [0, 0.25, 0], glow: 0.3 }),
        part(sphere(0.84, 18, 8), 0x8e2440, { at: [0, -0.06, 0], size: [1, 0.42, 1] }),
        ...points,
        ...gems,
      ]);
    },
  },

  'hat-halo': {
    build: ([gold]) =>
      merge([
        part(hoop(0.98, 0.1, 40), gold, { glow: 2.4 }),
        part(hoop(1.24, 0.025, 40), gold, { at: [0, 0.02, 0], glow: 1.2 }),
      ]),
    animate: (mesh, t) => {
      mesh.position.y = 0.72 + Math.sin(t * 1.7) * 0.1;
      mesh.rotation.set(0.14 + Math.sin(t * 1.1) * 0.05, t * 0.5, 0.05);
    },
  },
};

/** @type {Map<string, THREE.BufferGeometry>} */
const geometries = new Map();

/**
 * @param {string} id
 * @returns {{ object: THREE.Mesh, animate: ((mesh: THREE.Object3D, t: number) => void) | undefined } | null}
 */
export function createHat(id) {
  const def = HATS[id];
  const item = itemById(id);
  if (!def || !item) return null;
  let geometry = geometries.get(id);
  if (!geometry) geometries.set(id, (geometry = def.build(item.colors)));
  return { object: toyMesh(geometry), animate: def.animate };
}
