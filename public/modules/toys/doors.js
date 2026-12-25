// @ts-check
/** Front doors, standing in a row in the grass, with nothing behind them. One's missing. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from '../state.js';
import { env } from '../env.js';
import { body, onLaunched, placeBody } from '../locomotion.js';
import { groundHeightAt } from '../physics.js';
import { material } from '../materials.js';
import { patchLoad } from '../load-field.js';
import { onNet, sendNet } from '../net.js';
import { playSfx } from '../audio.js';
import { SFX } from '../audio-sfx.js';
import { hiss, sing, strike } from '../audio-synth.js';
import { DOORS, doorAt } from '../../shared/toys.js';
import { softSpot } from './ball.js';

Object.assign(SFX, {
  'door-knock': { seconds: 0.5, gain: 0.34, send: 0.14, range: 210, make(o) { strike(o, { f: 118, decay: 0.07, gain: 1, partials: [[1, 1, 1], [2.4, 0.5, 0.6], [4.3, 0.25, 0.4]] }); hiss(o, { f: 800, q: 0.8, gain: 0.5, attack: 0.001, decay: 0.03 }); } },
  'door-bell': { seconds: 2.4, gain: 0.3, send: 0.35, range: 420, make(o) { strike(o, { f: 'E5', decay: 0.6 }); strike(o, { f: 'C5', at: 0.42, decay: 0.8 }); } },
  'door-open': { seconds: 1.8, gain: 0.2, send: 0.3, range: 200, make(o) { hiss(o, { f: 300, to: 900, q: 5, gain: 0.4, attack: 0.2, decay: 0.25 }); sing(o, { f: 'A4', at: 0.3, gain: 0.3, attack: 0.3, hold: 0.3, decay: 0.5 }); } },
  'door-up': { seconds: 0.3, gain: 0.12, send: 0.1, range: 140, make(o) { strike(o, { f: 210, decay: 0.05, gain: 0.8 }); } },
});

const { count, gap, step, width, height } = DOORS;
const PAINT = [0x5e2f29, 0x34463d, 0x2b3847, 0x927541, 0xb9b3a4, 0x483a48, 0x46565e, 0x6e4632, 0x26272a, 0x5c6549];
/** Leaning on the next one; only the last to go lies flat. */
const LEANING = 1.12;
const FLAT = 1.53;

const spots = Array.from({ length: count }, (_, i) => ({ ...doorAt(i), y: 0, lean: 0, v: 0, knocked: true, shut: 1 }));
/** @type {{ from: number, dir: number, to: number, age: number, open: number } | null} */
let row = null;
let rising = -1;
let riseFrom = 0;
let told = 0;
let inside = 0;
const swing = [0, 0];

/** @type {THREE.Group} */ let root;
/** @type {THREE.InstancedMesh} */ let doors;
/** @type {{ hinge: THREE.Group, light: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, spill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> }[]} */ const ends = [];

const block = (w = 1, h = 1, d = 1, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** Vertex colors tint: paint takes the door's own color, brass doesn't. */
function tinted(/** @type {THREE.BufferGeometry} */ g, /** @type {number} */ c) {
  const color = new THREE.Color(c);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
/** Stands on its bottom edge, facing +z. */
function doorGeometry() {
  const w = width;
  const h = height;
  const parts = [tinted(block(w, h, 0.34, 0, h / 2, 0), 0xffffff)];
  for (const s of [-1, 1]) {
    for (const [x, y, pw, ph] of [[-1.25, 7.5, 1.7, 3.2], [1.25, 7.5, 1.7, 3.2], [-1.25, 2.7, 1.7, 3.6], [1.25, 2.7, 1.7, 3.6]]) {
      parts.push(tinted(block(pw, ph, 0.1, x, y, s * 0.2), 0xd2d2d2), tinted(block(pw - 0.5, ph - 0.5, 0.1, x, y, s * 0.25), 0xf6f6f6));
    }
    parts.push(tinted(new THREE.SphereGeometry(0.27, 8, 6).translate(2.3, 4.8, s * 0.48), 0xe0b060), tinted(block(1.3, 0.34, 0.08, 0, 5, s * 0.22), 0xe0b060));
  }
  return mergeGeometries(parts);
}

function build() {
  root = new THREE.Group();
  root.name = 'toy-doors';
  const geometry = doorGeometry();
  const paint = patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 }));
  doors = new THREE.InstancedMesh(geometry, paint, count);
  doors.castShadow = true;
  doors.receiveShadow = true;
  root.add(doors);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) doors.setColorAt(i, c.set(PAINT[(i * 7 + (i % 3)) % PAINT.length]));
  const frame = mergeGeometries([block(0.7, height + 0.9, 1.1, -width / 2 - 0.4, (height + 0.9) / 2, 0), block(0.7, height + 0.9, 1.1, width / 2 + 0.4, (height + 0.9) / 2, 0), block(width + 1.5, 0.7, 1.1, 0, height + 0.55, 0), block(width + 2.4, 0.3, 2.4, 0, 0.1, 0)]);
  const spot = softSpot();
  for (const [n, i] of [0, count - 1].entries()) {
    const s = spots[i];
    const g = new THREE.Group();
    g.position.set(s.x, s.y, s.z);
    // Both face along the row, toward each other.
    g.rotation.y = s.turn + (n ? Math.PI : 0);
    const f = new THREE.Mesh(frame, material('paint', { tint: 0xe6e0d2 }));
    f.castShadow = true;
    const hinge = new THREE.Group();
    hinge.position.x = -width / 2;
    const leaf = new THREE.InstancedMesh(geometry, paint, 1);
    leaf.setMatrixAt(0, new THREE.Matrix4().makeTranslation(width / 2, 0, 0));
    leaf.setColorAt(0, c.set(0x9c3a2a));
    leaf.castShadow = true;
    hinge.add(leaf);
    const light = new THREE.Mesh(new THREE.PlaneGeometry(width, height).translate(0, height / 2, -0.1), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }));
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(22, 30).rotateX(-Math.PI / 2).translate(0, 0.14, 7), new THREE.MeshBasicMaterial({ map: spot, color: 0xffb468, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    g.add(f, hinge, light, spill);
    root.add(g);
    ends.push({ hinge, light, spill });
  }
  state.scene?.add(root);
}

const o = new THREE.Object3D();
o.rotation.order = 'YXZ';
function pose() {
  for (let i = 0; i < count; i++) {
    const s = spots[i];
    o.position.set(s.x, s.y, s.z);
    o.rotation.set(s.lean, s.turn, 0);
    o.scale.setScalar(i === 0 || i === gap || i === count - 1 ? 0 : 1);
    o.updateMatrix();
    doors.setMatrixAt(i, o.matrix);
  }
  doors.instanceMatrix.needsUpdate = true;
}

export function initDoors() {
  for (const s of spots) s.y = groundHeightAt(s.x, s.z);
  build();
  pose();
  doors.computeBoundingSphere();
  // They fall, so give the sphere some room.
  if (doors.boundingSphere) doors.boundingSphere.radius += 8;
  onNet('doors', (m) => {
    if (!m.dir) {
      if (row) { rising = 0; riseFrom = row.to; }
      row = null;
      return;
    }
    const known = row && row.from === m.from;
    if (m.by && known) {
      const g = spots[gap];
      playSfx('door-knock', { position: g, pitch: 1.5 });
      // You're the door.
      if (m.by === state.localPlayerId) {
        const t = g.turn;
        body.vel.set(Math.sin(t) * m.dir * 34, 36, Math.cos(t) * m.dir * 34);
        onLaunched();
      }
    }
    if (m.open >= 0 && (row?.open ?? -1) < 0) {
      playSfx('door-bell', { position: spots[m.open] });
      playSfx('door-open', { position: spots[m.open] });
    }
    if (!known) for (const s of spots) s.knocked = false;
    row = { from: m.from, dir: m.dir, to: m.to, open: m.open, age: known && row ? Math.max(row.age, m.age - 0.1) : m.age };
    rising = -1;
  });
}

export function updateDoors(/** @type {number} */ delta) {
  const p = body.pos;
  const near = Math.hypot(p.x - spots[18].x, p.z - spots[18].z) < 620;
  root.visible = near;
  if (!near) return;
  told -= delta;
  let moved = false;
  if (row) {
    row.age += delta;
    for (let i = row.from; (row.to - i) * row.dir >= 0; i += row.dir) {
      if (i === gap) continue;
      const s = spots[i];
      const t = row.age - Math.abs(i - row.from) * step;
      if (t <= 0) break;
      const last = i === row.to || i + row.dir === gap;
      const most = (last ? FLAT : LEANING) * row.dir;
      if (Math.abs(s.lean - most) < 1e-3) continue;
      // Slow to go, then all at once.
      s.lean = most * Math.min(1, (t / (last ? 0.5 : 0.36)) ** 2);
      moved = true;
      if (!s.knocked && Math.abs(s.lean) > 0.62) { s.knocked = true; playSfx('door-knock', { position: s, pitch: 0.82 + ((i * 5) % 7) * 0.06 }); }
    }
  } else if (rising >= 0) {
    // One after another, from the end, as if nothing happened.
    rising += delta;
    let left = false;
    for (let i = 1; i < count - 1; i++) {
      const s = spots[i];
      if (!s.lean) continue;
      left = true;
      if (rising < Math.abs(i - riseFrom) * 0.09) continue;
      const was = Math.abs(s.lean);
      s.lean = Math.sign(s.lean) * Math.max(0, was - delta * 3.4);
      if (!s.lean) playSfx('door-up', { position: s, volume: 0.6, pitch: 0.9 + ((i * 3) % 5) * 0.06 });
      moved = true;
    }
    if (!left) rising = -1;
  }
  if (moved) pose();

  // Walk into one. (Shoulders, not a button.)
  const v = Math.hypot(body.vel.x, body.vel.z);
  if (!row && rising < 0 && told <= 0 && v > 6 && p.y < 12) {
    for (let i = 1; i < count - 1; i++) {
      if (i === gap) continue;
      const s = spots[i];
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      if (dx * dx + dz * dz > 36) continue;
      const ahead = dx * Math.sin(s.turn) + dz * Math.cos(s.turn);
      const across = dx * Math.cos(s.turn) - dz * Math.sin(s.turn);
      const toward = body.vel.x * Math.sin(s.turn) + body.vel.z * Math.cos(s.turn);
      if (Math.abs(across) > width / 2 + 0.8 || Math.abs(ahead) > 2.4 || Math.abs(toward) < 4 || ahead * toward > 0) continue;
      told = 0.5;
      sendNet({ type: 'door_push', i, dir: Math.sign(toward) });
      break;
    }
  }

  // The end ones.
  for (const [n, e] of ends.entries()) {
    const i = n ? count - 1 : 0;
    const open = row?.open === i ? 1 : 0;
    swing[n] = THREE.MathUtils.damp(swing[n], open, open ? 3 : 7, delta);
    const k = swing[n];
    e.hinge.rotation.y = -k * 1.9;
    e.light.material.color.setRGB(2.1 * k, 1.5 * k, 0.86 * k);
    e.light.visible = k > 0.02;
    e.spill.visible = k > 0.02;
    e.spill.material.opacity = k * (0.25 + env.night * 0.5);
    if (!open || k < 0.5 || inside > 0) continue;
    const s = spots[i];
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    if (Math.abs(dx * Math.sin(s.turn) + dz * Math.cos(s.turn)) < 1.5 && Math.abs(dx * Math.cos(s.turn) - dz * Math.sin(s.turn)) < width / 2) {
      // In at this one, out at the other.
      const q = spots[n ? 0 : count - 1];
      const out = n ? 1 : -1;
      const gx = Math.sin(q.turn) * out;
      const gz = Math.cos(q.turn) * out;
      placeBody(q.x + gx * 4, groundHeightAt(q.x + gx * 4, q.z + gz * 4) + 0.2, q.z + gz * 4);
      body.vel.set(gx * 26, 12, gz * 26);
      body.heading = Math.atan2(gx, gz);
      state.orbitAngle = body.heading + Math.PI;
      playSfx('door-open', { position: q });
      inside = 1.5;
    }
  }
  inside -= delta;
}
export const debugDoors = { spots, get row() { return row; } };
