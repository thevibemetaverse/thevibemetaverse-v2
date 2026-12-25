// @ts-check
/**
 * The counter in the market's bend. The cook has stepped out; the apron is on its hook. Behind the counter everything
 * is done with E: a bowl, a ladle of one broth or the other, noodles, whatever goes on top. Guests think their order
 * out loud, as neon over their heads, and stare at what they want. When the last one has eaten, it's over.
 */
import * as THREE from 'three';
import { state } from '../state.js';
import { addInteractable } from '../interact.js';
import { onNet, sendNet, serverNow } from '../net.js';
import { playSfx } from '../audio.js';
import { BOWL, RAMEN } from '../../shared/ward.js';
import { WARD, rng } from './neon-ward-plan.js';
import { HUES, hangSign, solidBox } from './neon-ward-streets.js';
import { COMMON_GLSL, uniforms } from './neon-ward-glsl.js';

/** Local layout: guests face north from the street side, cooks work between counter and stove. */
const C = Object.freeze({ x: RAMEN.x - WARD.x, z: RAMEN.z - WARD.z, y: 0.1 });
const FRONT_Z = C.z + 1;
const BACK_Z = C.z - 9.4;
const TOP = 5.6;
const SEAT = Array.from({ length: RAMEN.SEATS }, (_, i) => C.x - 9.6 + i * 6.4);
const SHELF_X = Array.from({ length: RAMEN.SHELF }, (_, i) => C.x - 4 + i * 4);
const REACH = 5.2;

const AMBER = 0xd8872c;
const RED = 0xc0301a;
/** @type {{ part: number, x: number, z: number, label: string }[]} */
const STATIONS = [
  { part: BOWL.EMPTY, x: C.x - 12.6, z: BACK_Z + 1.4, label: 'Take a bowl' },
  { part: BOWL.AMBER, x: C.x - 8.4, z: BACK_Z, label: 'Ladle the amber' },
  { part: BOWL.RED, x: C.x - 3.6, z: BACK_Z, label: 'Ladle the red' },
  { part: BOWL.NOODLES, x: C.x + 1.2, z: BACK_Z, label: 'Drop in noodles' },
  { part: BOWL.EGG, x: C.x + 5.6, z: BACK_Z, label: 'Half an egg' },
  { part: BOWL.GREENS, x: C.x + 9.4, z: BACK_Z, label: 'Greens' },
  { part: BOWL.SWIRL, x: C.x + 12.8, z: C.z - 5.4, label: 'Fish cake' },
];

/**
 * @typedef {{ want: number, since: number, till: number, face: number, eating: boolean }} Seat
 * @typedef {{ phase: 'idle' | 'open' | 'closed', start: number, seats: (Seat | null)[], shelf: number[], served: number, came: number, cooks: Record<string, number> }} Shift
 */
/** @type {Shift} */
let shift = { phase: 'idle', start: 0, seats: Array(RAMEN.SEATS).fill(null), shelf: Array(RAMEN.SHELF).fill(0), served: 0, came: 0, cooks: {} };
let closedAt = 0;
let me = '';
const group = new THREE.Group();

export const ramenPhase = () => shift.phase;

const mine = () => (me in shift.cooks ? shift.cooks[me] : -1);
const working = () => shift.phase === 'open' && mine() >= 0;

// -- Room --

/** @param {import('./neon-ward-streets.js').Site} site */
export function buildRamen(site) {
  const { kit } = site;
  const x0 = C.x - 15.4;
  const x1 = C.x + 12.9;
  const roof = 17;
  // Counter with a gap at the west end to step through.
  solidBox(site, 'wood', x0 + 5.4, x1, 0, TOP - 0.5, FRONT_Z - 1.6, FRONT_Z + 0.6, 0x7a5136);
  kit.span('wood', x0 + 5, x1, TOP - 0.5, TOP, FRONT_Z - 2.2, FRONT_Z + 1.4, 0xb98a5c);
  kit.span('wood', x0 + 7, x1 - 2, TOP + 1.5, TOP + 1.75, FRONT_Z - 2, FRONT_Z - 0.4, 0xa87a50);
  for (const x of [x0 + 7.4, C.x, x1 - 2.4]) kit.bar('steel', [x, TOP, FRONT_Z - 1.2], [x, TOP + 1.5, FRONT_Z - 1.2], 0.14, 0x33363a, { sides: 5 });
  // Back: stove, tiles, shelves of bowls.
  solidBox(site, 'steel', x0 + 2.4, x1, 0, 4.6, BACK_Z - 3.4, BACK_Z - 0.6, 0x9aa0a4);
  kit.span('steel', x0 + 2, x1, 4.6, 4.9, BACK_Z - 3.6, BACK_Z - 0.4, 0xb4babd);
  kit.span('paint', x0, x1, 0, roof, BACK_Z - 3.5, BACK_Z - 3.2, 0x8f8370);
  for (let i = 0; i < 28; i++) for (let j = 0; j < 4; j++) kit.box('paint', x0 + 0.5 + i, 6 + j * 1.1, BACK_Z - 3.16, 0.92, 1, 0.08, (i * 7 + j * 3) % 11 ? 0xc9bda2 : 0x7d9a94);
  kit.span('wood', x0 + 3, x1 - 1, 11.4, 11.8, BACK_Z - 3.2, BACK_Z - 1.6, 0x7a5136);
  const rand = rng(31);
  for (let i = 0; i < 17; i++) for (let k = 0; k < 1 + rand() * 4; k++) kit.bar('paint', [x0 + 4.4 + i * 1.4, 11.8 + k * 0.36, BACK_Z - 2.4], [x0 + 4.4 + i * 1.4, 12.3 + k * 0.36, BACK_Z - 2.4], 0.34, 0xd6cfbf, { r2: 0.6, sides: 9 });
  solidBox(site, 'wood', x0, x0 + 0.8, 0, roof, BACK_Z - 3.4, C.z - 4, 0x5c3d2c);
  // Two big pots, one basket pot, trays.
  for (const [x, c] of [[C.x - 8.4, AMBER], [C.x - 3.6, RED]]) {
    kit.bar('steel', [x, 4.9, BACK_Z - 1.9], [x, 7.4, BACK_Z - 1.9], 1.5, 0xb8bec2, { sides: 18 });
    kit.bar('paint', [x, 6.9, BACK_Z - 1.9], [x, 7, BACK_Z - 1.9], 1.42, /** @type {number} */ (c), { sides: 18, caps: true, emit: 0.35 });
    kit.bar('steel', [x + 0.5, 6.8, BACK_Z - 1.6], [x + 1.5, 9.4, BACK_Z - 0.9], 0.09, 0xb8bec2, { sides: 5 });
    site.vents.push({ x, y: 7.2, z: BACK_Z - 1.9, size: 1.5, tall: 9 });
  }
  kit.bar('steel', [C.x + 1.2, 4.9, BACK_Z - 1.9], [C.x + 1.2, 7, BACK_Z - 1.9], 1.7, 0x8d9498, { sides: 18 });
  kit.bar('paint', [C.x + 1.2, 6.6, BACK_Z - 1.9], [C.x + 1.2, 6.75, BACK_Z - 1.9], 1.6, 0xe8dcae, { sides: 18, caps: true, emit: 0.16 });
  site.vents.push({ x: C.x + 1.2, y: 7, z: BACK_Z - 1.9, size: 1.8, tall: 10 });
  const tray = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number[]} */ colors, /** @type {number} */ y) => {
    kit.box('steel', x, y + 0.2, z, 3, 0.4, 2.2, 0x8d9498);
    for (let i = 0; i < 9; i++) kit.box('paint', x - 1 + (i % 3), y + 0.55, z - 0.6 + Math.floor(i / 3) * 0.6, 0.7, 0.4, 0.45, colors[i % colors.length], { turn: rand() });
  };
  tray(C.x + 5.6, BACK_Z - 1.9, [0xf2e6c8, 0xe89a28], 4.9);
  tray(C.x + 9.4, BACK_Z - 1.9, [0x4c8a3a, 0x67a84a, 0x35682c], 4.9);
  solidBox(site, 'wood', C.x + 12, C.x + 15.2, 0, 4.9, C.z - 8, C.z - 2.6, 0x7a5136);
  tray(C.x + 13.4, C.z - 5.4, [0xf0e2dc, 0xe07a8a], 4.9);
  // Stack of clean bowls by the way in.
  solidBox(site, 'wood', x0 + 0.8, x0 + 2.6, 0, 4.6, BACK_Z - 0.4, BACK_Z + 2.4, 0x7a5136);
  for (let i = 0; i < 8; i++) kit.bar('paint', [x0 + 1.7, 4.7 + i * 0.34, BACK_Z + 1], [x0 + 1.7, 5.3 + i * 0.34, BACK_Z + 1], 0.5, i % 3 ? 0xd6cfbf : 0x8f3a2c, { r2: 0.86, sides: 12 });
  // Roof, cloth, lamps.
  kit.box('steel', C.x - 1.2, roof + 0.3, C.z - 4.2, 30, 0.5, 19, 0x3c4144, { tip: 0.05 });
  site.covers.push({ x0, x1, z0: C.z - 14, z1: C.z + 6, y: roof });
  for (let i = 0; i < 6; i++) kit.box('paint', x0 + 6.4 + i * 3.9, roof - 1.9, C.z + 4.2, 3.6, 2.4 - (i % 2) * 0.3, 0.1, i % 2 ? 0x8a2a1e : 0x9c3524);
  kit.bar('wood', [x0 + 3, roof - 0.7, C.z + 4.2], [x1, roof - 0.7, C.z + 4.2], 0.16, 0x7a5136);
  for (const x of [x0 + 3.4, x1 - 0.2]) kit.bar('wood', [x, 0, C.z + 4.6], [x, roof, C.z + 4.6], 0.35, 0x5c3d2c);
  for (const x of [C.x - 8, C.x, C.x + 8]) {
    kit.bar('paint', [x, roof, C.z - 3.4], [x, 13.4, C.z - 3.4], 0.06, 0x101010, { sides: 3 });
    kit.bar('steel', [x, 12.8, C.z - 3.4], [x, 13.7, C.z - 3.4], 1.5, 0x5a2a22, { r2: 0.3, sides: 14 });
    kit.box('paint', x, 12.6, C.z - 3.4, 0.9, 0.7, 0.9, 0xffc27a, { emit: 6 });
    site.lamps.push({ x, y: 11.4, z: C.z - 3.4, ny: -1, color: 0xffa858, reach: 38, power: 0.95 });
  }
  hangSign(site, { x: C.x, y: roof + 3.6, z: C.z + 4.6, nx: 0, nz: 1, text: 'NOODLES', size: 3.4, color: HUES.amber });
  hangSign(site, { x: C.x + 14.6, y: roof + 7.6, z: C.z + 7, nx: 0, nz: 1, text: 'bowl', size: 5, color: HUES.red, both: true });
  for (const x of SEAT) {
    kit.bar('steel', [x, 0, FRONT_Z + 4], [x, 3.4, FRONT_Z + 4], 0.3, 0x4a4e52);
    kit.bar('paint', [x, 3.4, FRONT_Z + 4], [x, 3.9, FRONT_Z + 4], 1.2, 0x7a2a20, { sides: 14, caps: true });
  }
  // The apron.
  kit.box('paint', x0 + 0.95, 8.6, C.z - 11.4, 0.14, 5, 3, 0x20302f);
  kit.bar('steel', [x0 + 0.8, 11.4, C.z - 11.4], [x0 + 1.5, 11.6, C.z - 11.4], 0.1, 0xb8bec2, { sides: 5 });
}

// -- Bowls --

const paint = (/** @type {number} */ c, glow = 0.12) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, emissive: c, emissiveIntensity: glow });
const MAT = { bowl: paint(0xe4dccb), rim: paint(0x9c3524), amber: paint(AMBER, 0.3), red: paint(RED, 0.35), noodle: paint(0xf0dc9a, 0.22), white: paint(0xf6efdf, 0.2), yolk: paint(0xf09a20, 0.4), green: paint(0x4f9a3a, 0.25), pink: paint(0xe8708a, 0.3) };
const GEO = {
  bowl: new THREE.CylinderGeometry(1, 0.52, 0.85, 16, 1, true).translate(0, 0.42, 0),
  rim: new THREE.TorusGeometry(1, 0.06, 6, 18).rotateX(Math.PI / 2).translate(0, 0.85, 0),
  broth: new THREE.CircleGeometry(0.93, 18).rotateX(-Math.PI / 2).translate(0, 0.7, 0),
  noodles: new THREE.TorusKnotGeometry(0.36, 0.075, 72, 5, 5, 7).rotateX(Math.PI / 2).scale(1.35, 0.5, 1.35).translate(0, 0.74, 0),
  egg: new THREE.SphereGeometry(0.3, 10, 6, 0, 7, 0, Math.PI / 2).scale(1, 0.5, 1.3).translate(0.4, 0.86, 0.1),
  yolk: new THREE.SphereGeometry(0.16, 8, 6).scale(1, 0.5, 1).translate(0.4, 0.98, 0.1),
  leaf: new THREE.BoxGeometry(0.75, 0.1, 0.24),
  cake: new THREE.CylinderGeometry(0.34, 0.34, 0.12, 12).translate(-0.3, 0.92, 0.3),
  swirl: new THREE.TorusGeometry(0.16, 0.05, 5, 12).rotateX(Math.PI / 2).translate(-0.3, 0.99, 0.3),
};
GEO.bowl.computeVertexNormals();
MAT.bowl.side = THREE.DoubleSide;

/** A bowl whose contents can change. */
function createBowl() {
  const b = new THREE.Group();
  /** @type {[THREE.BufferGeometry, THREE.Material, number][]} */
  const parts = [
    [GEO.bowl, MAT.bowl, BOWL.EMPTY], [GEO.rim, MAT.rim, BOWL.EMPTY], [GEO.broth, MAT.amber, BOWL.AMBER], [GEO.broth, MAT.red, BOWL.RED], [GEO.noodles, MAT.noodle, BOWL.NOODLES],
    [GEO.egg, MAT.white, BOWL.EGG], [GEO.yolk, MAT.yolk, BOWL.EGG], [GEO.cake, MAT.white, BOWL.SWIRL], [GEO.swirl, MAT.pink, BOWL.SWIRL],
  ];
  for (const [g, m, bit] of parts) {
    const mesh = new THREE.Mesh(g, m);
    mesh.userData.bit = bit;
    b.add(mesh);
  }
  for (const [x, z, a] of [[-0.35, -0.3, 0.4], [-0.1, -0.45, -0.3], [0.15, -0.35, 1]]) {
    const leaf = new THREE.Mesh(GEO.leaf, MAT.green);
    leaf.position.set(x, 0.92, z);
    leaf.rotation.set(0.3, a, 0.2);
    leaf.userData.bit = BOWL.GREENS;
    b.add(leaf);
  }
  b.scale.setScalar(0.88);
  b.visible = false;
  group.add(b);
  return b;
}
function fill(/** @type {THREE.Group} */ b, /** @type {number} */ bits) {
  if (b.userData.bits === bits) return;
  b.userData.bits = bits;
  b.visible = bits > 0;
  for (const m of b.children) m.visible = (bits & m.userData.bit) !== 0;
}

/** @type {THREE.Group[]} */
const shelf = [];
/** @type {THREE.Group[]} */
const served = [];
/** @type {Map<string, THREE.Group>} */
const hands = new Map();

// -- Guests --

/** @typedef {{ root: THREE.Group, head: THREE.Group, arm: THREE.Group, sign: THREE.Mesh, spoon: number, no: number, here: number, material: THREE.MeshStandardMaterial }} Guest */
/** @type {Guest[]} */
const guests = [];

const orderMaterial = () => new THREE.ShaderMaterial({
  name: 'RamenOrder', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, side: THREE.DoubleSide,
  uniforms: { ...uniforms, uWant: { value: 0 }, uPatience: { value: 1 }, uOn: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  // A neon bowl, drawn with distances: broth colour fills it, noodles are waves, the topping sits on the rim.
  fragmentShader: /* glsl */ `
    ${COMMON_GLSL}
    uniform float uWant, uPatience, uOn;
    varying vec2 vUv;
    float has(float bit) { return step(1.0, mod(floor(uWant / bit), 2.0)); }
    vec3 neon(float d, vec3 c) { d = abs(d); return c * (smoothstep(0.05, 0.02, d) * 2.4 + exp(-d * 13.0) * 0.4); }
    float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * clamp(dot(p, b) / dot(b, b), 0.0, 1.0)); }
    void main() {
      vec2 p = (vUv - 0.5) * vec2(3.2, 3.2);
      vec3 broth = mix(vec3(1.0, 0.52, 0.1), vec3(1.0, 0.09, 0.04), has(4.0));
      vec2 b = p + vec2(0.0, 0.12);
      float body_ = max(length(b) - 0.95, b.y);
      vec3 c = neon(abs(body_) , broth) + broth * smoothstep(0.0, -0.1, body_) * 0.42;
      for (float i = -1.0; i <= 1.0; i++) c += neon(max(abs(p.x - i * 0.38 - sin(p.y * 9.0 + i) * 0.07), abs(p.y + 0.42) - 0.24), vec3(1.0, 0.86, 0.5)) * 0.7;
      vec2 t = p - vec2(0.0, 0.42);
      c += has(16.0) * (neon(length(t * vec2(1.0, 1.35)) - 0.36, vec3(1.0, 0.94, 0.84)) + vec3(1.0, 0.5, 0.05) * smoothstep(0.2, 0.12, length(t)) * 2.6);
      float leaf = min(seg(t, vec2(0.0, -0.3), vec2(0.0, 0.34)), min(seg(t, vec2(0.0, -0.1), vec2(0.36, 0.26)), seg(t, vec2(0.0, -0.1), vec2(-0.36, 0.26))));
      c += has(32.0) * neon(leaf, vec3(0.3, 1.0, 0.25));
      float a = atan(t.y, t.x), r = length(t);
      c += has(64.0) * (neon(r - 0.4, vec3(1.0, 0.9, 0.88)) + neon((fract(r / 0.16 - a / 6.2832) - 0.5) * 0.16, vec3(1.0, 0.25, 0.42)) * step(r, 0.33));
      // Running out of patience, it gutters like the rest of the street.
      float gutter = mix(1.0, step(0.35, hash1(floor(uTime * 2.6))) * 0.7 + 0.25, step(uPatience, 0.3));
      gl_FragColor = vec4(c * uOn * gutter, 0.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

function createGuest(/** @type {number} */ i) {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc08a68, roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.8 });
  const add = (/** @type {THREE.Object3D} */ to, /** @type {THREE.BufferGeometry} */ g, /** @type {THREE.Material} */ m, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  add(root, new THREE.CylinderGeometry(0.75, 1.05, 3.4, 12).scale(1.1, 1, 0.8), material, 0, 5.5);
  add(root, new THREE.SphereGeometry(1.02, 12, 8).scale(1.08, 0.5, 0.72), material, 0, 7.1);
  for (const x of [-0.55, 0.55]) {
    add(root, new THREE.CapsuleGeometry(0.4, 1.9, 3, 8).rotateX(Math.PI / 2 - 0.15), dark, x, 4, -1);
    add(root, new THREE.CapsuleGeometry(0.32, 2, 3, 8), dark, x, 2.4, -2.1);
  }
  const head = new THREE.Group();
  head.position.set(0, 7.9, 0);
  add(head, new THREE.SphereGeometry(0.66, 14, 12).scale(1, 1.18, 1.05), skin, 0, 0.55);
  add(head, new THREE.SphereGeometry(0.72, 14, 8, 0, 7, 0, 1.45).scale(1, 1.1, 1.08), dark, 0, 0.66, 0.1);
  add(head, new THREE.SphereGeometry(0.12, 8, 6), skin, 0, 0.5, -0.7);
  for (const x of [-0.24, 0.24]) add(head, new THREE.SphereGeometry(0.075, 8, 6), dark, x, 0.68, -0.63);
  root.add(head);
  const arm = new THREE.Group();
  arm.position.set(0.95, 7, -0.1);
  add(arm, new THREE.CapsuleGeometry(0.3, 1.5, 3, 8), material, 0, -0.9, 0);
  add(arm, new THREE.CapsuleGeometry(0.24, 1.3, 3, 8).rotateX(Math.PI / 2), material, 0, -1.8, -0.9);
  root.add(arm);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), orderMaterial());
  sign.position.set(0, 11.75, -1);
  sign.renderOrder = 4;
  root.add(sign);
  root.position.set(SEAT[i] + WARD.x, C.y, FRONT_Z + 4 + WARD.z);
  root.visible = false;
  group.add(root);
  return { root, head, arm, sign, spoon: 0, no: 0, here: 0, material };
}

// -- The tower of dishes --

const DISHES = RAMEN.GUESTS;
const dish = new THREE.InstancedMesh(GEO.bowl, MAT.bowl, DISHES);
const fall = Array.from({ length: DISHES }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, down: false }));
const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const e4 = new THREE.Euler();
const v4 = new THREE.Vector3();
const one = new THREE.Vector3(0.88, 0.88, 0.88);
const STACK = { x: C.x + 9.6 + WARD.x, y: TOP + 0.1, z: FRONT_Z - 1.2 + WARD.z };

function updateDishes(/** @type {number} */ delta) {
  const n = shift.phase === 'idle' ? 0 : shift.served;
  dish.count = n;
  if (!n) return;
  const t = uniforms.uTime.value;
  const crash = shift.phase === 'closed' && serverNow() - closedAt > 1600;
  for (let i = 0; i < n; i++) {
    const f = fall[i];
    if (!crash) {
      // Every bowl on the pile makes it lean a little more than is wise.
      const lean = i * i * 0.012 * Math.sin(t * 1.3 + 0.4) * (0.3 + n / 14) + i * 0.05 * Math.sin(i * 2.4);
      f.x = STACK.x + lean;
      f.y = STACK.y + i * 0.45;
      f.z = STACK.z + Math.cos(i * 1.7) * 0.07;
      f.down = false;
      f.spin = lean * 0.12;
      f.vx = 0;
    } else {
      if (!f.vx) {
        f.vx = 1.5 + i * 0.9 + Math.random() * 2;
        f.vz = 2 + Math.random() * 5;
        f.vy = 2 + i * 0.3;
        if (i === n - 1) playSfx('land', { position: STACK, volume: 1.4, pitch: 1.8 });
      }
      if (!f.down) {
        f.vy -= 46 * delta;
        f.x += f.vx * delta;
        f.y += f.vy * delta;
        f.z += f.vz * delta;
        f.spin += delta * 9;
        if (f.y < C.y) {
          f.y = C.y;
          if (Math.abs(f.vy) > 9) {
            playSfx('click', { position: f, volume: 1.3, pitch: 0.7 + Math.random() * 0.8 });
            f.vy *= -0.34;
            f.vx *= 0.6;
            f.vz *= 0.6;
          } else {
            f.down = true;
            f.spin = Math.round(f.spin / Math.PI) * Math.PI;
            if (Math.round(f.spin / Math.PI) % 2) f.y += 0.9;
          }
        }
      }
    }
    m4.compose(v4.set(f.x, f.y, f.z), q4.setFromEuler(e4.set(f.spin, i * 1.1, f.spin * 0.3)), one);
    dish.setMatrixAt(i, m4);
  }
  dish.instanceMatrix.needsUpdate = true;
}

// -- Verbs --

function wire() {
  addInteractable({
    position: { x: C.x - 13 + WARD.x, y: 0, z: C.z - 9 + WARD.z }, radius: 7.5, label: 'Put on the apron',
    enabled: () => shift.phase !== 'closed' && !working() && Object.keys(shift.cooks).length < RAMEN.MAX_COOKS,
    onInteract: () => sendNet({ type: 'ramen_in' }),
  });
  for (const s of STATIONS) {
    addInteractable({
      position: { x: s.x + WARD.x, y: 0, z: s.z + WARD.z }, radius: REACH, label: s.label,
      enabled: () => working() && fits(mine(), s.part),
      onInteract: () => {
        sendNet({ type: 'ramen_add', part: s.part });
        playSfx(s.part === BOWL.AMBER || s.part === BOWL.RED ? 'splash' : 'click', { volume: 0.5, pitch: 0.9 + s.part / 200 });
      },
    });
  }
  SEAT.forEach((x, i) => addInteractable({
    position: { x: x + WARD.x, y: 0, z: FRONT_Z - 3.4 + WARD.z }, radius: 4.4, label: 'Serve',
    enabled: () => working() && mine() >= (BOWL.EMPTY | BOWL.AMBER) && !!shift.seats[i] && !shift.seats[i]?.eating,
    onInteract: () => sendNet({ type: 'ramen_serve', seat: i }),
  }));
  SHELF_X.forEach((x, i) => addInteractable({
    position: { x: x + WARD.x, y: 0, z: FRONT_Z - 3.6 + WARD.z }, radius: 3.2, label: () => (mine() ? 'Leave it here' : 'Take it'),
    enabled: () => working() && (mine() > 0) !== (shift.shelf[i] > 0) && !(mine() > 0 && nearGuest()),
    onInteract: () => sendNet({ type: 'ramen_shelf', slot: i }),
  }));
  addInteractable({
    position: { x: C.x + 13.2 + WARD.x, y: 0, z: C.z - 11 + WARD.z }, radius: 4, label: 'Tip it out',
    enabled: () => working() && mine() > BOWL.EMPTY,
    onInteract: () => sendNet({ type: 'ramen_tip' }),
  });
}

function fits(/** @type {number} */ held, /** @type {number} */ part) {
  if (part === BOWL.EMPTY) return held === 0;
  if (!held || held & part) return false;
  if (part === BOWL.AMBER || part === BOWL.RED) return !(held & (BOWL.AMBER | BOWL.RED));
  if (part === BOWL.NOODLES) return true;
  return !(held & (BOWL.EGG | BOWL.GREENS | BOWL.SWIRL));
}

/** Somebody hungry right in front of you beats the shelf. */
function nearGuest() {
  const p = state.player?.position;
  return !!p && SEAT.some((x, i) => shift.seats[i] && !shift.seats[i]?.eating && Math.hypot(x + WARD.x - p.x, FRONT_Z - 3.4 + WARD.z - p.z) < 4.4);
}

/** Leaving the counter is leaving the job. */
let outside = 0;
function watchLeaving(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p || !working()) return void (outside = 0);
  const away = p.z > C.z + 9 + WARD.z || Math.abs(p.x - C.x - WARD.x) > 24 || p.z < C.z - 20 + WARD.z;
  outside = away ? outside + delta : 0;
  if (outside > 2) {
    outside = 0;
    sendNet({ type: 'ramen_out' });
  }
}

function take(/** @type {any} */ m) {
  if (!m || !Array.isArray(m.seats) || !Array.isArray(m.shelf)) return;
  const before = shift;
  shift = { phase: m.phase, start: m.start, seats: m.seats, shelf: m.shelf, served: m.served, came: m.came, cooks: m.cooks ?? {} };
  if (shift.phase === 'closed' && before.phase !== 'closed') closedAt = serverNow();
  if (shift.served > before.served) playSfx('board', { position: STACK, volume: 0.6, pitch: 1.4 });
}

export function initRamen(/** @type {THREE.Group} */ root) {
  for (let i = 0; i < RAMEN.SHELF; i++) {
    const b = createBowl();
    b.position.set(SHELF_X[i] + WARD.x, TOP + 1.8, FRONT_Z - 1.2 + WARD.z);
    shelf.push(b);
  }
  for (let i = 0; i < RAMEN.SEATS; i++) {
    guests.push(createGuest(i));
    const b = createBowl();
    b.position.set(SEAT[i] + WARD.x, TOP + 0.05, FRONT_Z + 0.3 + WARD.z);
    served.push(b);
  }
  dish.frustumCulled = false;
  dish.count = 0;
  group.add(dish);
  group.name = 'ward-ramen';
  root.add(group);
  onNet('ramen', take);
  onNet('ramen_no', (m) => { if (guests[m.seat]) { guests[m.seat].no = 1; playSfx('click', { position: guests[m.seat].root.position, pitch: 0.5 }); } });
  onNet('welcome', (m) => { me = m.id; take(m.ward?.ramen); });
  me = state.localPlayerId ?? '';
  wire();
}

const COATS = [0x4a3a30, 0x2f3d42, 0x5a2f2a, 0x3b3f36, 0x46424f];

/** Where on the wall a guest's eyes go: broth, then topping, then back at you. */
function gazeOf(/** @type {number} */ want, /** @type {number} */ t, /** @type {number} */ seatX) {
  const turn = Math.floor(t / 1.6) % 3;
  const s = STATIONS.find((k) => k.part !== BOWL.EMPTY && k.part !== BOWL.NOODLES && want & k.part && (turn === 1) === (k.part >= BOWL.EGG));
  const x = turn === 2 || !s ? (state.player?.position.x ?? 0) - WARD.x : s.x;
  return Math.max(-1.1, Math.min(1.1, Math.atan2(-(x - seatX), 14)));
}

export function updateRamen(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p) return;
  group.visible = Math.hypot(p.x - RAMEN.x, p.z - RAMEN.z) < 190;
  if (!group.visible) return;
  watchLeaving(delta);
  const now = serverNow();
  const t = uniforms.uTime.value;
  guests.forEach((g, i) => {
    const s = shift.seats[i];
    g.here += ((s ? 1 : 0) - g.here) * Math.min(1, delta * 5);
    g.root.visible = g.here > 0.03;
    fill(served[i], s?.eating ? s.want : 0);
    if (!g.root.visible) return;
    // They hop onto the stool, and off it.
    g.root.position.y = C.y + Math.sin(Math.min(1, g.here) * Math.PI) * 1.4;
    g.root.position.z = FRONT_Z + 4 + (1 - g.here) * 7 + WARD.z;
    const m = /** @type {THREE.ShaderMaterial} */ (g.sign.material);
    m.uniforms.uOn.value += ((s && !s.eating ? 1 : 0) - m.uniforms.uOn.value) * Math.min(1, delta * 7);
    if (!s) return;
    g.material.color.set(COATS[s.face % COATS.length]);
    const left = (s.till - now) / Math.max(1, s.till - s.since);
    m.uniforms.uWant.value = s.want;
    m.uniforms.uPatience.value = left;
    g.no = Math.max(0, g.no - delta * 0.9);
    const age = (now - s.since) / 1000;
    if (s.eating) {
      // Head down, elbow going, bowl to the face at the end.
      const slurp = Math.sin(t * 13 + i);
      const gulp = left < 0.12 ? 1 : 0;
      g.head.rotation.set(-0.62 + slurp * 0.07 + gulp * 1.1, 0, 0);
      g.arm.rotation.x = 0.55 + slurp * 0.25 + gulp * 0.6;
      served[i].position.y = TOP + 0.05 + gulp * 2.2;
      served[i].rotation.x = gulp * -0.9;
    } else {
      const want = gazeOf(s.want, age, SEAT[i]);
      g.head.rotation.y += (want + Math.sin(g.no * 24) * g.no * 0.8 - g.head.rotation.y) * Math.min(1, delta * 7);
      g.head.rotation.x = -0.05;
      // Fingers on the counter, faster as it drags on.
      g.arm.rotation.x = 0.35 + Math.max(0, Math.sin(t * (left < 0.4 ? 17 : 7) + i)) * (left < 0.4 ? 0.14 : 0.04);
      served[i].position.y = TOP + 0.05;
      served[i].rotation.x = 0;
    }
  });
  shift.shelf.forEach((bits, i) => fill(shelf[i], bits));

  // What cooks hold.
  for (const [id, b] of hands) if (!shift.cooks[id]) fill(b, 0);
  for (const [id, bits] of Object.entries(shift.cooks)) {
    if (!bits) continue;
    let b = hands.get(id);
    if (!b) hands.set(id, (b = createBowl()));
    const who = id === me ? state.player : state.remotePlayers.get(id)?.group;
    fill(b, who ? bits : 0);
    if (!who) continue;
    const yaw = who.rotation.y;
    b.position.set(who.position.x + Math.sin(yaw) * 2.3, who.position.y + 5.4 + Math.sin(t * 5) * 0.06, who.position.z + Math.cos(yaw) * 2.3);
    b.rotation.y = yaw;
  }
  updateDishes(delta);
}
