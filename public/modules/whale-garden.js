// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gridGeometry, restBackHeight, spineX } from './whale-model.js';
import { seededRandom } from './utils.js';

/**
 * The garden on the whale's back: a blossom tree hung with lanterns, a small
 * gate with a bell, stepping stones and flowers. One vertex-coloured geometry.
 */

export const TREE_Z = -3;
export const GATE_Z = 18;
const GATE_HALF_WIDTH = 5.6;
const GATE_HEIGHT = 14;

const BARK = 0x5a3b34;
const BLOSSOM = [0xff86b0, 0xff98bb, 0xf5739f, 0xffabc6];
const VERMILION = 0xd8432b;
const STONE = 0x8d93a6;
const LANTERN = 0xff7a1f;

/** Solid things riders bump into, in whale space: [x, z, radius]. */
export const GARDEN_POSTS = [
  [spineX(TREE_Z), TREE_Z, 1.5],
  [spineX(GATE_Z) - GATE_HALF_WIDTH, GATE_Z, 0.8],
  [spineX(GATE_Z) + GATE_HALF_WIDTH, GATE_Z, 0.8],
];

/** Middle of the gate at head height, in whale space. */
export const BELL = new THREE.Vector3(spineX(GATE_Z), restBackHeight(0, GATE_Z) + GATE_HEIGHT - 2.4, GATE_Z);

/** Colour a part and tag its glow; strips what the shared material doesn't use. */
function paint(geo, color, glow = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const count = g.getAttribute('position').count;
  const c = new THREE.Color(color);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(count).fill(glow), 1));
  return g;
}

/** Move a part to a spot on the back. @param {number} dx - sideways from the spine */
function settle(geo, dx, z, lift = 0, yaw = 0) {
  return geo.rotateY(yaw).translate(spineX(z) + dx, restBackHeight(dx, z) + lift, z);
}

/** Tapering branch along a curve. */
function limb(points, r0, r1) {
  const curve = new THREE.CatmullRomCurve3(points);
  const at = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const flat = new THREE.Vector3(0, 0, 1);
  return gridGeometry(8, 6, (t, c, p) => {
    curve.getPoint(t, at);
    curve.getTangent(t, dir);
    side.crossVectors(dir, flat).normalize();
    up.crossVectors(side, dir);
    const a = c * Math.PI * 2;
    const r = THREE.MathUtils.lerp(r0, r1, t ** 0.8) * (1 + 0.6 * (1 - t) ** 8);
    p.copy(at).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
  }, true);
}

/** A cloud of petals around a soft core. */
function blossomPuff(centre, radius, rand) {
  const core = new THREE.IcosahedronGeometry(radius * 0.86, 2).scale(1, 0.72, 1).translate(...centre.toArray());
  const parts = [paint(core, BLOSSOM[2], 0.1)];
  const n = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  // Teardrop: round at the tip, pinched where it meets the branch.
  const petal = new THREE.CircleGeometry(1, 7);
  const shape = petal.getAttribute('position');
  for (let k = 0; k < shape.count; k++) shape.setX(k, shape.getX(k) * (0.62 + shape.getY(k) * 0.26));
  const facing = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < 120; i++) {
    n.set(rand() * 2 - 1, rand() * 1.7 - 0.7, rand() * 2 - 1).normalize();
    const at = n.clone().multiply(new THREE.Vector3(radius, radius * 0.74, radius)).multiplyScalar(0.8 + rand() * 0.28).add(centre);
    const spin = rand() * Math.PI * 2;
    const tilt = n.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.3)).normalize();
    m.compose(at, q.setFromUnitVectors(facing, tilt), new THREE.Vector3().setScalar(0.38 + rand() * 0.42));
    const card = paint(petal.clone().rotateZ(spin).applyMatrix4(m), BLOSSOM[(rand() * BLOSSOM.length) | 0], 0.12);
    // Light every petal as part of the puff, not as a loose card.
    const normal = card.getAttribute('normal');
    for (let k = 0; k < normal.count; k++) normal.setXYZ(k, n.x, n.y, n.z);
    parts.push(card);
  }
  return parts;
}

function lantern(x, y, z, size) {
  const paper = new THREE.SphereGeometry(size, 8, 6).scale(1, 1.15, 1).translate(x, y, z);
  const cap = new THREE.CylinderGeometry(size * 0.45, size * 0.55, size * 0.3, 8).translate(x, y + size * 1.15, z);
  const base = cap.clone().translate(0, -size * 2.3, 0);
  const string = new THREE.CylinderGeometry(0.06, 0.06, 3, 4).translate(x, y + size * 1.15 + 1.5, z);
  return [paint(paper, LANTERN, 1), paint(cap, 0x3a2430), paint(base, 0x3a2430), paint(string, 0x3a2430)];
}

function buildTree(rand) {
  const x = spineX(TREE_Z);
  const y = restBackHeight(0, TREE_Z) - 0.8;
  const v = (/** @type {number} */ dx, /** @type {number} */ dy, /** @type {number} */ dz) => new THREE.Vector3(x + dx, y + dy, TREE_Z + dz);
  const limbs = [
    limb([v(0, 0, 0), v(0.9, 4.5, -0.6), v(-0.5, 9, -1.6), v(0.4, 14, -2.4)], 1.35, 0.5),
    limb([v(0.6, 5.5, -0.8), v(3.4, 9, 0.4), v(6.4, 11.4, 1.8)], 0.7, 0.24),
    limb([v(-0.2, 7.4, -1.3), v(-3.4, 10.6, -0.4), v(-6.2, 12.4, 1)], 0.62, 0.22),
    limb([v(0, 9, -1.6), v(0.6, 12, -4.6), v(0.4, 13.4, -7.4)], 0.55, 0.2),
  ].map((g) => paint(g, BARK));
  const puffs = [
    [v(0.3, 17, -2.2), 5.2], [v(6.6, 13.2, 1.8), 3.9], [v(-6.4, 14, 1), 4.1], [v(0.4, 14.8, -8), 4],
    [v(3.4, 15.6, 2.6), 3.6], [v(-3, 16.6, -5), 3.8], [v(4.4, 15, -4.8), 3.5],
  ].flatMap(([c, r]) => blossomPuff(c, r, rand));
  const lights = [[6.2, 7.6, 2], [-5.6, 8, 1.4], [2.8, 8.8, 3.6], [-2.4, 8.6, -5.4], [3.6, 8.2, -5.6], [-2.6, 9.6, 3]]
    .flatMap(([dx, dy, dz], i) => lantern(x + dx, y + dy, TREE_Z + dz, 0.8 + 0.12 * (i % 3)));
  return [...limbs, ...puffs, ...lights];
}

function buildGate() {
  const box = (/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ d) => new THREE.BoxGeometry(w, h, d);
  const top = restBackHeight(0, GATE_Z) + GATE_HEIGHT;
  const x = spineX(GATE_Z);
  const parts = [-1, 1].flatMap((side) => {
    const foot = restBackHeight(GATE_HALF_WIDTH, GATE_Z) - 0.6;
    const post = new THREE.CylinderGeometry(0.5, 0.62, top - foot, 8).translate(x + side * GATE_HALF_WIDTH, (top + foot) / 2, GATE_Z);
    const shoe = new THREE.CylinderGeometry(0.85, 1, 1.6, 8).translate(x + side * GATE_HALF_WIDTH, foot + 1, GATE_Z);
    return [paint(post, VERMILION, 0.08), paint(shoe, 0x2b2232)];
  });
  const lintel = curvedBeam(GATE_HALF_WIDTH * 2 + 6, 1.1, 1.7, 1.3).translate(x, top + 0.5, GATE_Z);
  const roof = curvedBeam(GATE_HALF_WIDTH * 2 + 7.4, 0.5, 2.3, 1.6).translate(x, top + 1.3, GATE_Z);
  parts.push(
    paint(lintel, VERMILION, 0.08),
    paint(roof, 0x2b2232),
    paint(box(GATE_HALF_WIDTH * 2 + 2.6, 0.8, 0.8).translate(x, top - 2.2, GATE_Z), VERMILION, 0.08),
    paint(box(0.9, 1.7, 0.5).translate(x, top - 0.9, GATE_Z), 0xe8a02e, 0.25),
    paint(new THREE.CylinderGeometry(0.42, 0.95, 1.5, 10, 1).translate(BELL.x, BELL.y - 0.8, BELL.z), 0xe8a02e, 0.25),
    paint(new THREE.SphereGeometry(0.3, 6, 4).translate(BELL.x, BELL.y - 1.7, BELL.z), 0xffe2a0, 0.6)
  );
  parts.push(...lantern(x + GATE_HALF_WIDTH + 1.9, top - 4.4, GATE_Z, 0.8), ...lantern(x - GATE_HALF_WIDTH - 1.9, top - 4.4, GATE_Z, 0.8));
  return parts;
}

/** Beam whose ends sweep up, as on a shrine gate. */
function curvedBeam(width, height, depth, lift) {
  const g = new THREE.BoxGeometry(width, height, depth, 10, 1, 1);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / (width / 2);
    pos.setY(i, pos.getY(i) + lift * u ** 4);
  }
  g.computeVertexNormals();
  return g;
}

function buildGround(rand) {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const stone = new THREE.CylinderGeometry(1.5 + rand() * 0.5, 1.9, 0.7, 7).scale(1, 1, 0.8);
    parts.push(paint(settle(stone, Math.sin(i * 1.7) * 0.7, 25 - i * 3.1, 0.02, rand() * 6), STONE));
  }
  for (const side of [-1, 1]) {
    const lift = (/** @type {THREE.BufferGeometry} */ g, /** @type {number} */ y) => settle(g, side * 5.2, 8, y);
    parts.push(
      paint(lift(new THREE.CylinderGeometry(0.4, 0.7, 2.4, 6), 0.9), STONE),
      paint(lift(new THREE.BoxGeometry(1.2, 1.1, 1.2), 2.6), LANTERN, 0.9),
      paint(lift(new THREE.ConeGeometry(1.4, 1, 4).rotateY(Math.PI / 4), 3.6), 0x6b7086)
    );
  }
  const blade = new THREE.ConeGeometry(0.16, 1, 3, 1, true).translate(0, 0.4, 0);
  for (let i = 0; i < 230; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    const dx = Math.cos(a) * r * 8.2;
    const z = 8 + Math.sin(a) * r * 18;
    if (Math.abs(dx) < 2.2 && z > 1) continue; // keep the path clear
    const flower = rand() < 0.2;
    const h = flower ? 1.5 : 0.9 + rand() * 1.3;
    const g = blade.clone().scale(1, h, 1).rotateZ((rand() - 0.5) * 0.7);
    parts.push(paint(settle(g, dx, z), rand() < 0.5 ? 0x5f9d3c : 0x86bd4a));
    if (!flower) continue;
    const bloom = new THREE.OctahedronGeometry(0.27, 0);
    parts.push(paint(settle(bloom, dx, z, h * 0.95), [0x6fc8ff, 0xffd95e, 0xff8fc0][(rand() * 3) | 0], 0.45));
  }
  return parts;
}

export function buildGardenGeometry() {
  const rand = seededRandom(4242);
  const merged = mergeGeometries([...buildTree(rand), ...buildGate(), ...buildGround(rand)]);
  merged.computeBoundingSphere();
  return merged;
}
