// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { emit } from '../bus.js';
import { addBroadcastTarget } from '../broadcast.js';
import { material } from '../materials.js';
import { Mesher } from './cold-storage-mesher.js';
import { addGlow } from './cold-storage-lights.js';
import { CX, CZ, FAB } from './chip-mesa-plan.js';

/** A hall with no windows. White light under the door, day and night. */

const X = CX + FAB.u;
const Z = CZ + FAB.v;
const Y = FAB.y;
const W = FAB.w / 2;
const D = FAB.d / 2;
const DOOR = 17;
const TALL = 25;
const GAP = 1.2;
const OPEN_SECONDS = 40;

/** @type {THREE.Mesh} */
let door;
/** @type {THREE.Mesh} */
let wafer;
/** @type {ReturnType<typeof addGlow>} */
let spill;
/** @type {THREE.MeshBasicMaterial} */
let pool;
let left = 0;
/** @type {() => void} */
let unblock = () => {};
/** @type {() => void} */
let block = () => {};
let blocked = true;
export const fab = { open: 0, within: 0 };
const waferTime = { value: 0 };

/** @param {ReturnType<import('./cold-storage-solid.js').createSolids>} solids @param {THREE.Group} group */
export function buildFab(solids, group) {
  const out = new Mesher().at(X, Y, Z);
  // Walls round the doorway, which faces east, down the wash.
  out.box(-1, -3, D - 1, W * 2 - 2, FAB.h + 3, 2, 1).box(-1, -3, -D + 1, W * 2 - 2, FAB.h + 3, 2, 1).box(-W + 1, -3, 0, 2, FAB.h + 3, D * 2, 1);
  for (const s of [-1, 1]) out.box(W - 1, -3, s * (DOOR + (D - DOOR) / 2), 2, FAB.h + 3, D - DOOR, 1);
  out.box(W - 1, TALL, 0, 2, FAB.h - TALL, DOOR * 2, 1).box(0, FAB.h, 0, W * 2 + 1.6, 1.6, D * 2 + 1.6, 0.8);
  // Panel joints, a dark plinth, ducts on the roof breathing.
  for (let i = 1; i < 12; i++) for (const s of [-1, 1]) out.box(-W + i * (W / 6), 0, s * (D + 0.05), 0.3, FAB.h, 0.2, 0.62);
  for (const s of [-1, 1]) out.box(0, -3, s * (D + 0.2), W * 2 + 0.6, 5, 0.5, 0.34);
  for (let i = 0; i < 6; i++) out.box(-48 + i * 19, FAB.h + 1.6, (i % 2 ? 1 : -1) * 9, 10, 5.5, 12, 0.72).box(-48 + i * 19, FAB.h + 7.1, (i % 2 ? 1 : -1) * 9, 7, 0.8, 9, 0.35);
  out.box(-6, FAB.h + 1.6, 0, 104, 3, 3.6, 0.6);
  for (const s of [-1, 1]) out.box(W + 0.3, 0, s * (DOOR + 0.7), 1.2, TALL + 1.4, 1.4, 0.4);
  out.box(W + 0.3, TALL, 0, 1.2, 1.4, DOOR * 2 + 2.8, 0.4);
  const hall = new THREE.Mesh(out.geometry(), material('paint', { vertexColors: true, tint: 0xe9e6df }));
  hall.name = 'fab-hall';
  hall.castShadow = hall.receiveShadow = true;

  const leaf = new Mesher();
  leaf.box(0, 0, 0, 1, TALL - 0.4, DOOR * 2, 0.7);
  for (let i = 0; i < 9; i++) leaf.box(0.55, 0.6 + i * 2.75, 0, 0.3, 0.3, DOOR * 2, 0.5);
  door = new THREE.Mesh(leaf.geometry(), material('steel', { vertexColors: true, tint: 0xc4c8cc, local: true }));
  door.position.set(X + W - 1, Y + GAP, Z);
  door.name = 'fab-door';
  door.castShadow = true;

  for (const s of [-1, 1]) solids.box({ x: X, z: Z + s * (D - 1), w: W * 2, d: 2.4, minY: Y - 4, maxY: Y + FAB.h + 1.6 });
  for (const s of [-1, 1]) solids.box({ x: X + W - 1, z: Z + s * (DOOR + (D - DOOR) / 2), w: 2.4, d: D - DOOR, minY: Y - 4, maxY: Y + FAB.h });
  solids.box({ x: X - W + 1, z: Z, w: 2.4, d: D * 2, minY: Y - 4, maxY: Y + FAB.h });
  solids.box({ x: X, z: Z, w: W * 2 + 1.6, d: D * 2 + 1.6, minY: Y + FAB.h, maxY: Y + FAB.h + 1.6 });
  solids.box({ x: X, z: Z, w: W * 2, d: D * 2, minY: Y - 4, maxY: Y + 0.5 });
  block = () => { unblock = solids.box({ x: X + W - 1, z: Z, w: 2, d: DOOR * 2, minY: Y + GAP, maxY: Y + TALL }); };
  block();

  // --- Inside: so clean it has no shadows. ---
  const white = new Mesher().at(X, Y, Z);
  const V = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => new THREE.Vector3(x, y, z);
  const a = W - 2.1;
  const d = D - 2.1;
  const h = FAB.h - 0.2;
  white.quad([V(-a, 0.5, d), V(-a, 0.5, -d), V(-a, h, -d), V(-a, h, d)], V(1, 0, 0), [0.9, 0.96, 1]);
  white.quad([V(-a, 0.5, -d), V(a, 0.5, -d), V(a, h, -d), V(-a, h, -d)], V(0, 0, 1), [0.62, 0.68, 0.72]);
  white.quad([V(a, 0.5, d), V(-a, 0.5, d), V(-a, h, d), V(a, h, d)], V(0, 0, -1), [0.62, 0.68, 0.72]);
  white.quad([V(-a, 0.5, d), V(a, 0.5, d), V(a, 0.5, -d), V(-a, 0.5, -d)], V(0, 1, 0), [0.42, 0.46, 0.5]);
  white.quad([V(-a, h, -d), V(a, h, -d), V(a, h, d), V(-a, h, d)], V(0, -1, 0), [0.8, 0.85, 0.88]);
  for (let i = 0; i < 9; i++) {
    const x = -46 + i * 11.6;
    white.box(x, h - 0.7, 0, 1.1, 0.5, d * 1.7, [1.9, 2, 2.1], { floor: true });
    white.box(x, 0.52, 0, 0.14, 0.02, d * 2, 0.3);
    for (const s of [-1, 1]) {
      if (i < 2) continue;
      white.box(x, 0.5, s * (d - 5), 9, 11, 9, [0.76, 0.8, 0.83]).box(x, 11.5, s * (d - 5), 8, 1, 8, [0.5, 0.54, 0.57]);
      white.box(x, 5, s * (d - 9.55), 5, 3, 0.1, [1.5, 1.05, 0.28]);
      solids.box({ x: X + x, z: Z + s * (d - 5), w: 9, d: 9, minY: Y, maxY: Y + 12 });
    }
  }
  white.box(-46, 0.5, 0, 9, 1.6, 26, 0.5);
  solids.box({ x: X - 46, z: Z, w: 9, d: 26, minY: Y, maxY: Y + 2.1 });
  const room = new THREE.Mesh(white.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  room.name = 'fab-room';

  wafer = new THREE.Mesh(new THREE.CircleGeometry(15, 72), new THREE.ShaderMaterial({
    uniforms: { uTime: waferTime },
    vertexShader: 'varying vec2 vP; varying vec3 vW; varying vec3 vNw; void main() { vP = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vNw = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vP; varying vec3 vW; varying vec3 vNw;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main() {
        vec3 v = normalize(cameraPosition - vW);
        vec2 g = vP / 2.5;
        vec2 id = floor(g);
        vec2 f = abs(fract(g) - 0.5);
        float street = smoothstep(0.455, 0.475, max(f.x, f.y));
        vec2 fine = floor(fract(g) * 9.0);
        float block = h(fine + id * 0.0);
        // Light splits on lines this thin.
        float a = dot(v, normalize(vec3(0.3, 0.7, 0.2))) * 5.0 + dot(vP, vec2(0.06, 0.11)) + block * 0.35;
        vec3 rainbow = 0.5 + 0.5 * cos(6.2832 * (a + vec3(0.0, 0.33, 0.62)));
        vec3 c = mix(vec3(0.34, 0.37, 0.42), rainbow, 0.62) * (0.55 + 0.4 * block);
        c = mix(c, vec3(0.75, 0.79, 0.83), street);
        // One of them is running.
        vec2 live = vec2(1.0, 2.0);
        c = all(equal(id, live)) ? mix(c, vec3(2.6, 1.3, 0.45), (1.0 - street) * (0.6 + 0.4 * sin(uTime * 2.0))) : c;
        c *= 1.0 - smoothstep(14.4, 14.7, length(vP)) * 0.6;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  wafer.position.set(X - 46, Y + 19.5, Z);
  wafer.rotation.y = Math.PI / 2;
  wafer.name = 'wafer';

  // What comes out under the door, lying on the sand.
  pool = new THREE.MeshBasicMaterial({ map: poolTexture(), color: 0xdff2ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const lying = new THREE.Mesh(new THREE.PlaneGeometry(62, 74).rotateX(-Math.PI / 2), pool);
  lying.position.set(X + W + 31, Y + 0.6, Z);
  lying.name = 'fab-spill';
  const crack = new THREE.Mesh(new THREE.BoxGeometry(0.6, GAP, DOOR * 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.6, 2.9) }));
  crack.position.set(X + W - 2, Y + GAP / 2 + 0.1, Z);
  group.add(hall, door, room, wafer, lying, crack);
  crackMesh = crack;
  roomMesh = room;
  spill = addGlow(X + W + 6, Y + 3, Z, 0xcfeaff, 200, 60);

  addBroadcastTarget({
    position: { x: X + W + 8, y: Y, z: Z }, radius: 17, label: 'Hold',
    enabled: () => left <= 0,
    onDone: () => { left = OPEN_SECONDS; emit('mesa:fab'); },
  });
}
/** @type {THREE.Mesh} */
let crackMesh;
/** @type {THREE.Mesh} */
let roomMesh;

function poolTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const out = x / 127;
      const across = Math.abs(y / 127 - 0.5) * 2;
      const half = 0.46 + out * 0.4;
      const edge = 1 - THREE.MathUtils.smoothstep(across, half - 0.06 - out * 0.4, half);
      const v = edge * (1 - out) ** 2.4;
      img.data.set([255, 255, 255, v * 255], (y * 128 + x) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export function updateFab(/** @type {number} */ delta) {
  const p = state.player?.position;
  const within = !!p && Math.abs(p.x - X) < W + 5 && Math.abs(p.z - Z) < D && p.y < Y + FAB.h;
  // It doesn't close on anyone.
  if (left > 0) left = within ? Math.max(left, 6) : left - delta;
  const goal = left > 0 ? 1 : 0;
  fab.open += Math.sign(goal - fab.open) * Math.min(Math.abs(goal - fab.open), delta / 4.2);
  const k = fab.open * fab.open * (3 - 2 * fab.open);
  door.position.y = Y + GAP + k * (TALL - GAP - 1);
  const shut = fab.open < 0.42;
  if (shut !== blocked) {
    blocked = shut;
    if (shut) block();
    else unblock();
  }
  const inHall = within && !!p && p.x < X + W - 2;
  roomMesh.visible = wafer.visible = fab.open > 0;
  crackMesh.visible = fab.open <= 0;
  wafer.rotation.z = env.shaderTime * 0.06;
  waferTime.value = env.shaderTime;
  const dusk = Math.max(env.night, env.golden * 0.6);
  pool.opacity = (0.12 + dusk * 0.5) * (0.6 + k * 0.7);
  spill.power = (30 + dusk * 160) * (1 + k * 2.2);
  if (inHall) spill.power = 0;
  fab.within = inHall ? 1 : 0;
}
export const fabDoor = { x: X + W + 14, y: Y, z: Z + 21, heading: Math.PI / 2 };
