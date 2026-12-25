// @ts-check
import * as THREE from 'three';
import { hang, loft, ramp, scalp } from './npc-body.js';

/**
 * What people wear and hold. Each entry sews itself onto the pattern in npc-body.js, in its rest pose:
 * arms out, 10 units tall, facing +Z.
 *
 * @typedef {import('./npc-body.js').Pattern} Pattern
 */

const { sin, cos, PI } = Math;
const box = (/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const tube = (/** @type {number} */ top, /** @type {number} */ bottom, /** @type {number} */ h, seg = 14, open = false) => new THREE.CylinderGeometry(top, bottom, h, seg, 1, open);
const orb = (/** @type {number} */ r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
const lathe = (/** @type {number[][]} */ profile, seg = 28) => new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg);
const neck = () => /** @type {Array<[string, number]>} */ ([['Spine2', 0.5], ['Neck', 0.5]]);

/** @type {Record<string, (p: Pattern, a: string, b: string) => void>} */
export const PIECES = {
  /** Upturned coat collar. */
  collar(p, a) {
    p.add(loft({ rows: 3, cols: 26, from: 0.5, to: PI * 2 - 0.5, ring: (t, g) => ({ y: 8.75 - t * 0.75 + cos(g) * 0.1, rx: 0.74, rz: 0.66 - t * 0.1, z: -0.22 }) }), neck, { color: a, rough: 0.7 });
  },
  hoodDown(p, a) {
    p.add(new THREE.TorusGeometry(0.62, 0.24, 8, 20, PI * 1.35).rotateX(PI / 2).rotateY(-PI * 0.175).scale(1.05, 1.15, 1).translate(0, 8.3, -0.36), 'Spine2', { color: a });
    p.add(orb(0.55).scale(1, 1.05, 0.5).translate(0, 7.95, -0.98), 'Spine2', { color: a });
  },
  /** Second color: a fur edge. */
  hoodUp(p, a, b) {
    p.add(new THREE.SphereGeometry(0.98, 26, 16, 0, PI * 2, 0.86, PI - 0.86).rotateX(PI / 2).scale(0.92, 1.12, 1.05).translate(0, 9.24, -0.12), 'Head', { color: a, rough: 0.6 });
    p.add(loft({ rows: 4, cols: 26, from: 0.45, to: PI * 2 - 0.45, ring: (t) => ({ y: 8.75 - t * 0.8, rx: 0.78 + t * t * 0.55, rz: 0.72 + t * 0.12, z: -0.24 }) }), neck, { color: a, rough: 0.6 });
    if (b) p.add(new THREE.TorusGeometry(0.76, 0.17, 7, 26).scale(0.92, 1.12, 1).translate(0, 9.24, 0.56), 'Head', { color: b });
  },
  scarf(p, a) {
    p.add(new THREE.TorusGeometry(0.58, 0.24, 9, 24).rotateX(PI / 2).scale(1.05, 1.15, 1.08).translate(0, 8.42, -0.2), neck, { color: a });
    p.add(new THREE.CapsuleGeometry(0.24, 1.7, 3, 8).scale(1, 1, 0.4).rotateZ(0.1).translate(0.34, 7.4, 0.62), 'Spine2', { color: a });
  },
  beanie(p, a) {
    const color = new THREE.Color(a);
    p.body('head', { keep: (x, y, z) => scalp(x, y, z, -0.04), inflate: (_x, y) => 0.07 + ramp(y, 9.6, 9.95) * 0.2, paint: () => ({ color, rough: 0.95 }) });
    p.add(new THREE.TorusGeometry(0.58, 0.09, 7, 26).rotateX(PI / 2 - 0.32).scale(0.93, 1, 1.12).translate(0, 9.5, -0.02), 'Head', { color: a });
  },
  headscarf(p, a) {
    const color = new THREE.Color(a);
    p.body('head', { keep: (x, y, z) => scalp(x, y, z, -0.1), inflate: (_x, y) => 0.05 + ramp(y, 9.6, 9.95) * 0.05, paint: () => ({ color, rough: 0.9 }) });
    p.add(new THREE.TorusGeometry(0.57, 0.045, 6, 26).rotateX(PI / 2 - 0.3).scale(0.95, 1, 1.14).translate(0, 9.5, 0), 'Head', { color: a });
    p.add(orb(0.24).scale(1.3, 0.8, 0.8).translate(0, 9.0, -0.82), 'Head', { color: a });
    p.add(new THREE.CapsuleGeometry(0.13, 0.7, 3, 8).scale(1, 1, 0.5).rotateX(0.35).translate(0.12, 8.62, -0.96), 'Head', { color: a });
  },
  /** Crown, band. */
  peakedCap(p, a, b) {
    p.add(tube(0.8, 0.74, 0.42, 26).scale(0.92, 1, 1.08).translate(0, 9.82, -0.1), 'Head', { color: b });
    p.add(tube(0.98, 0.8, 0.36, 26).scale(0.94, 1, 1.05).rotateX(0.12).translate(0, 10.16, -0.08), 'Head', { color: a });
    p.add(orb(0.98, 24, 8).scale(0.94, 0.14, 1.05).rotateX(0.12).translate(0, 10.33, -0.08), 'Head', { color: a });
    p.add(new THREE.CylinderGeometry(0.86, 0.9, 0.06, 20, 1, false, -1.1, 2.2).scale(0.95, 1, 1).rotateX(0.32).translate(0, 9.72, 0), 'Head', { color: '#101216', rough: 0.25 });
    p.add(orb(0.11, 8, 6).translate(0, 9.86, 0.72), 'Head', { color: '#c9a55a', rough: 0.3 });
  },
  brimHat(p, a, b) {
    p.add(lathe([[0, 1.02], [0.42, 1.0], [0.62, 0.86], [0.7, 0.3], [0.74, 0.06], [1.0, 0], [1.36, -0.08], [1.38, -0.13], [0.7, -0.04]]).scale(0.96, 1, 1.08).rotateX(-0.06).translate(0, 9.72, -0.1), 'Head', { color: a });
    p.add(tube(0.735, 0.76, 0.22, 26, true).scale(0.96, 1, 1.08).rotateX(-0.06).translate(0, 9.9, -0.1), 'Head', { color: b, rough: 0.5 });
  },
  headphones(p, a, b) {
    p.add(new THREE.TorusGeometry(0.76, 0.08, 7, 26, PI).scale(1, 1.05, 1).translate(0, 9.3, -0.02), 'Head', { color: a, rough: 0.4 });
    for (const s of [1, -1]) {
      p.add(tube(0.36, 0.36, 0.26, 18).rotateZ(PI / 2).translate(s * 0.72, 9.25, -0.02), 'Head', { color: a, rough: 0.4 });
      p.add(tube(0.2, 0.2, 0.04, 14).rotateZ(PI / 2).translate(s * 0.87, 9.25, -0.02), 'Head', { color: b, glow: 1.2 });
    }
  },
  glasses(p, a) {
    for (const s of [1, -1]) {
      p.add(new THREE.TorusGeometry(0.19, 0.028, 6, 18).translate(s * 0.27, 9.34, 0.72), 'Head', { color: a, rough: 0.3 });
      p.add(box(0.03, 0.04, 0.72, s * 0.5, 9.36, 0.38), 'Head', { color: a, rough: 0.3 });
    }
    p.add(box(0.18, 0.03, 0.03, 0, 9.38, 0.74), 'Head', { color: a, rough: 0.3 });
  },
  /** Dark wraparound lenses. */
  shades(p, a) {
    p.add(loft({ rows: 2, cols: 16, from: -1.15, to: 1.15, ring: (t) => ({ y: 9.52 - t * 0.32, rx: 0.63, rz: 0.72 }) }), 'Head', { color: a, rough: 0.12 });
  },
  /** Pushed up on the forehead. Frame, lens. */
  goggles(p, a, b) {
    p.add(tube(0.68, 0.68, 0.16, 26, true).scale(0.93, 1, 1.06).rotateX(-0.12).translate(0, 9.74, 0), 'Head', { color: '#1b1d22' });
    for (const s of [1, -1]) {
      p.add(tube(0.25, 0.28, 0.24, 18).rotateX(PI / 2).translate(s * 0.29, 9.78, 0.7), 'Head', { color: a, rough: 0.4 });
      p.add(tube(0.2, 0.2, 0.03, 18).rotateX(PI / 2).translate(s * 0.29, 9.78, 0.83), 'Head', { color: b, rough: 0.1, glow: 0.35 });
    }
  },
  headband(p, a) {
    p.add(tube(0.66, 0.65, 0.2, 26, true).scale(0.92, 1, 1.06).rotateX(-0.12).translate(0, 9.66, 0), 'Head', { color: a });
  },
  apron(p, a) {
    p.add(loft({ rows: 9, cols: 14, from: -1.1, to: 1.1, ring: (t, g) => ({ y: 6.35 - t * 3.6, rx: 1.12 + t * 0.12 + sin(g * 5) * 0.03 * t, rz: 0.94 + t * 0.12 }) }), hang(6.2, 3), { color: a });
    p.add(loft({ rows: 4, cols: 10, from: -0.72, to: 0.72, ring: (t) => ({ y: 7.75 - t * 1.45, rx: 0.92 + t * 0.2, rz: 0.96 - t * 0.02, z: 0 }) }), 'Spine1', { color: a });
    p.add(tube(1.14, 1.14, 0.16, 26, true).scale(1, 1, 0.83).translate(0, 6.3, -0.02), 'Hips', { color: a });
  },
  lanyard(p, a) {
    for (const s of [1, -1]) p.add(box(0.07, 1.6, 0.03).rotateZ(s * 0.2).rotateX(-0.05).translate(s * 0.2, 7.5, 0.84), 'Spine2', { color: a });
    p.add(box(0.5, 0.68, 0.05, 0, 6.5, 0.88), 'Spine1', { color: '#f4efe6', rough: 0.35 });
    p.add(box(0.5, 0.17, 0.06, 0, 6.77, 0.885), 'Spine1', { color: a, rough: 0.35 });
  },
  toolbelt(p, a) {
    p.add(tube(1.08, 1.1, 0.26, 26, true).scale(1, 1, 0.72).translate(0, 5.75, -0.04), 'Hips', { color: a, rough: 0.55 });
    for (const [x, z] of [[1.08, 0.2], [-1.08, 0.1], [0.9, -0.5]]) p.add(box(0.42, 0.62, 0.4, x, 5.4, z), 'Hips', { color: a, rough: 0.6 });
  },
  satchel(p, a) {
    p.add(box(1.3, 0.95, 0.42).rotateY(PI / 2).translate(1.2, 4.9, -0.1), 'Hips', { color: a, rough: 0.6 });
    p.add(new THREE.TorusGeometry(1.45, 0.05, 5, 40).scale(0.62, 1.2, 0.6).rotateZ(-0.52).translate(0.2, 6.7, 0), 'Spine1', { color: a, rough: 0.6 });
  },
  /** Double-breasted. */
  buttons(p, a) {
    for (let i = 0; i < 4; i++) for (const s of [1, -1]) p.add(orb(0.07, 7, 5).translate(s * 0.34, 7.6 - i * 0.55, 0.86 - i * 0.02), 'Spine1', { color: a, rough: 0.3 });
  },
  earpiece(p) {
    p.add(orb(0.07, 8, 6).translate(0.56, 9.3, 0.02), 'Head', { color: '#dfe8ee', glow: 0.4 });
  },
};

/**
 * Held things, made around the hand. With the forearm level in front, +Z here points up and the fingers forward.
 * @type {Record<string, (p: Pattern) => void>}
 */
export const PROPS = {
  broom(p) {
    const { x, y, z } = p.hand('Right');
    p.add(tube(0.09, 0.09, 9.2, 8).rotateX(PI / 2).translate(x, y, z - 1.1), 'RightProp', { color: '#8a6a45', rough: 0.7 });
    p.add(new THREE.ConeGeometry(0.72, 1.5, 12, 1).rotateX(PI / 2).scale(1.35, 0.6, 1).translate(x, y, z - 6), 'RightProp', { color: '#b89b5e' });
    p.add(tube(0.26, 0.4, 0.4, 10).rotateX(PI / 2).translate(x, y, z - 5.25), 'RightProp', { color: '#7c2f2a' });
  },
  shovel(p) {
    const { x, y, z } = p.hand('Right');
    p.add(tube(0.1, 0.1, 8.4, 8).rotateX(PI / 2).translate(x, y, z - 1), 'RightProp', { color: '#6d5a45' });
    p.add(box(1.7, 0.14, 1.9, x, y, z - 5.9), 'RightProp', { color: '#5c6f7d', rough: 0.35 });
  },
  mug(p) {
    const { x, y, z } = p.hand('Right');
    p.add(tube(0.3, 0.27, 0.62, 16).rotateX(PI / 2).translate(x - 0.1, y, z + 0.1), 'RightProp', { color: '#e6dccb', rough: 0.35 });
    p.add(tube(0.26, 0.26, 0.02, 14).rotateX(PI / 2).translate(x - 0.1, y, z + 0.43), 'RightProp', { color: '#2a1a10', rough: 0.15 });
  },
  notebook(p) {
    const { x, y, z } = p.hand('Left');
    p.add(box(0.95, 1.3, 0.13, x + 0.3, y, z + 0.14), 'LeftProp', { color: '#4d2a22', rough: 0.6 });
    p.add(box(0.86, 1.22, 0.04, x + 0.3, y, z + 0.22), 'LeftProp', { color: '#e8dfc9' });
    const r = p.hand('Right');
    p.add(tube(0.035, 0.05, 0.7, 6).rotateX(PI / 2).translate(r.x - 0.2, r.y, r.z - 0.05), 'RightProp', { color: '#c9a55a', rough: 0.3 });
  },
  paper(p) {
    const { x, y, z } = p.hand('Left');
    for (const s of [1, -1]) p.add(box(1.4, 0.03, 1.9).rotateZ(s * 0.16).translate(x + 0.1, y - 1.0 + s * 0.66, z + 0.7), 'LeftProp', { color: '#d8d2c2' });
  },
  rod(p) {
    const { x, y, z } = p.hand('Right');
    p.add(tube(0.03, 0.11, 11, 7).rotateZ(PI / 2).rotateY(0.5).translate(x - 3.7, y, z + 2.1), 'RightProp', { color: '#3b3a36', rough: 0.4 });
    p.add(tube(0.2, 0.2, 0.22, 12).translate(x + 0.1, y - 0.2, z - 0.2), 'RightProp', { color: '#a9812f', rough: 0.3 });
  },
  screwdriver(p) {
    const { x, y, z } = p.hand('Right');
    p.add(tube(0.1, 0.1, 0.5, 8).rotateZ(PI / 2).translate(x, y, z), 'RightProp', { color: '#b5483a', rough: 0.4 });
    p.add(tube(0.03, 0.03, 0.6, 6).rotateZ(PI / 2).translate(x - 0.5, y, z), 'RightProp', { color: '#aab2ba', rough: 0.25 });
  },
  ladle(p) {
    const { x, y, z } = p.hand('Right');
    p.add(tube(0.05, 0.05, 2.6, 7).rotateX(PI / 2).translate(x, y, z - 1), 'RightProp', { color: '#a7adb3', rough: 0.25 });
    p.add(orb(0.34, 12, 8).scale(1, 1, 0.7).translate(x - 0.2, y, z - 2.3), 'RightProp', { color: '#a7adb3', rough: 0.25 });
  },
  chip(p) {
    const { x, y, z } = p.hand('Right');
    p.add(box(1.5, 1.5, 0.12, x - 0.5, y, z + 0.25), 'RightProp', { color: '#16382c', rough: 0.3 });
    p.add(box(0.8, 0.8, 0.1, x - 0.5, y, z + 0.34), 'RightProp', { color: '#c9b26a', rough: 0.2 });
  },
};
