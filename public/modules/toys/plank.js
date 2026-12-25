// @ts-check
/** A plank over a cable drum with a fridge on one end. Jump on the other end. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from '../state.js';
import { env } from '../env.js';
import { body, onLaunched } from '../locomotion.js';
import { addSurface, STEP_UP } from '../physics.js';
import { wardSurface } from '../regions/neon-ward-kit.js';
import { onNet, sendNet } from '../net.js';
import { playSfx } from '../audio.js';
import { SFX } from '../audio-sfx.js';
import { hiss, strike } from '../audio-synth.js';
import { burst } from '../fx.js';
import { softSpot } from './ball.js';
import { PLANK } from '../../shared/toys.js';

Object.assign(SFX, {
  'plank-knock': { seconds: 0.7, gain: 0.42, send: 0.18, range: 220, make(o) { strike(o, { f: 146, decay: 0.09, gain: 1, partials: [[1, 1, 1], [2.7, 0.5, 0.6], [5.1, 0.22, 0.4]] }); hiss(o, { f: 1100, q: 0.9, gain: 0.5, attack: 0.001, decay: 0.03 }); } },
  'plank-fridge': { seconds: 1.3, gain: 0.46, send: 0.22, range: 260, make(o) { strike(o, { f: 98, decay: 0.16, gain: 1, partials: [[1, 1, 1], [2.32, 0.6, 0.8], [3.9, 0.4, 0.6], [6.6, 0.2, 0.4]] }); [0.05, 0.13, 0.19, 0.3].forEach((at, i) => strike(o, { f: 1900 + i * 340, at, decay: 0.06, gain: 0.16 })); hiss(o, { f: 700, q: 0.6, gain: 0.6, attack: 0.001, decay: 0.07 }); } },
  'plank-whoosh': { seconds: 0.8, gain: 0.2, send: 0.1, make(o) { hiss(o, { f: 400, to: 1900, q: 0.8, attack: 0.05, decay: 0.2 }); } },
});

const { half, pivot, wide } = PLANK;
const LEAN = Math.asin((pivot - 0.35) / half);
/** Which end is down, and how far it's got: -1..1. */
let down = -1;
let tilt = -1;
let speed = 0;
/** The fridge, in the air. */
const fridge = { y: 0, v: 0, up: false, turn: 0, rate: 0 };
let falling = 0;
let told = 0;
/** @type {THREE.Group} */ let root;
/** @type {THREE.Group} */ let board;
/** @type {THREE.Group} */ let box;
/** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ let spill;

/** Height of the top of the plank, `along` it from the drum. */
const topAt = (/** @type {number} */ along) => pivot + 0.45 - along * Math.sin(LEAN) * tilt;
const onPlank = (/** @type {number} */ x, /** @type {number} */ z) => Math.abs(z - PLANK.z) < wide + 0.6 && Math.abs(x - PLANK.x) < half * Math.cos(LEAN) + 0.4;

const block = (w = 1, h = 1, d = 1, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** The street's light only falls on things that have a color to give back. */
function plain(/** @type {THREE.BufferGeometry} */ g) {
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  return g;
}

function build() {
  root = new THREE.Group();
  root.name = 'toy-plank';
  root.position.set(PLANK.x, 0, PLANK.z);
  const drum = mergeGeometries([
    new THREE.CylinderGeometry(pivot, pivot, 0.5, 24).rotateX(Math.PI / 2).translate(0, pivot, 2.4),
    new THREE.CylinderGeometry(pivot, pivot, 0.5, 24).rotateX(Math.PI / 2).translate(0, pivot, -2.4),
    new THREE.CylinderGeometry(pivot * 0.62, pivot * 0.62, 4.6, 16).rotateX(Math.PI / 2).translate(0, pivot, 0),
  ]);
  const spool = new THREE.Mesh(plain(drum), wardSurface('wood', { tint: 0xffd9a8 }));
  // The plank rides over the top, so sink the drum a touch.
  spool.scale.setScalar(0.94);
  spool.castShadow = true;
  board = new THREE.Group();
  const planks = [-1.76, 0, 1.76].map((z, i) => block(half * 2 - (i === 1 ? 0 : 0.8), 0.5, 1.68, i * 0.2 - 0.2, 0.2, z));
  for (const x of [-half * 0.78, half * 0.78]) planks.push(block(0.7, 0.3, 5.4, x, -0.15, 0));
  const deck = new THREE.Mesh(plain(mergeGeometries(planks)), wardSurface('wood', { local: true, tint: 0xffe2bb }));
  deck.castShadow = true;
  // Worn pale where people land.
  const tape = new THREE.Mesh(block(0.8, 0.04, 5.2, half - 6.6, 0.47, 0), new THREE.MeshStandardMaterial({ color: 0xe8d9a8, roughness: 0.8 }));
  board.add(deck, tape);
  board.position.y = pivot;
  box = new THREE.Group();
  const shell = mergeGeometries([
    block(4.6, 0.35, 4.2, 0, 0.18, 0), block(4.6, 0.35, 4.2, 0, 8.6, 0), block(0.35, 8.4, 4.2, -2.12, 4.4, 0), block(4.6, 8.4, 0.35, 0, 4.4, -1.95), block(4.6, 8.4, 0.35, 0, 4.4, 1.95),
    block(4, 0.12, 3.6, 0, 3, 0), block(4, 0.12, 3.6, 0, 5.6, 0),
  ]);
  const white = wardSurface('paint', { local: true, tint: 0xe9ebe4 });
  const body_ = new THREE.Mesh(plain(shell), white);
  // The door never did shut.
  const door = new THREE.Mesh(plain(mergeGeometries([block(0.4, 8.5, 4.2, 0, 4.4, -2.1), block(0.5, 2.2, 0.3, 0.4, 5, -3.8)])), white);
  door.position.set(2.3, 0, 2.05);
  door.rotation.y = -1.7;
  const inside = new THREE.Mesh(block(0.1, 7.9, 3.5, -1.9, 4.4, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.42, 1.12) }));
  const lunch = new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(0.4, 0.4, 1.5, 10).translate(0.6, 3.8, 0.7), block(1, 0.8, 1.1, 0.5, 3.5, -0.8), new THREE.SphereGeometry(0.5, 10, 8).translate(0.7, 6.1, 0.2)]), new THREE.MeshStandardMaterial({ color: 0xb4462e, roughness: 0.6 }));
  box.add(body_, door, inside, lunch);
  for (const m of [body_, door]) m.castShadow = true;
  // What falls out of a fridge at night.
  spill = new THREE.Mesh(new THREE.PlaneGeometry(26, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softSpot(), color: 0xfff0c4, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
  spill.position.set(-PLANK.seat + 6, 0.13, 0);
  root.add(spill);
  root.add(spool, board, box);
  state.scene?.add(root);
}

export function initPlank() {
  build();
  addSurface({
    heightAt(x, z, y) {
      if (!onPlank(x, z)) return -Infinity;
      const h = topAt(x - PLANK.x);
      return h <= y ? h : -Infinity;
    },
    resolve(pos, radius) {
      // The fridge is a fridge.
      if (fridge.up) return;
      const dx = pos.x - (PLANK.x - PLANK.seat + 0.5);
      const dz = pos.z - PLANK.z;
      const mx = 2.5 + radius - Math.abs(dx);
      const mz = 2.2 + radius - Math.abs(dz);
      if (mx <= 0 || mz <= 0 || pos.y > 8 + STEP_UP) return;
      if (mx < mz) pos.x += Math.sign(dx || 1) * mx;
      else pos.z += Math.sign(dz || 1) * mz;
    },
  });
  onNet('plank', (m) => {
    const turned = m.down !== down;
    down = m.down;
    if (!m.power) return void (tilt = down);
    const at = { x: PLANK.x + down * PLANK.seat, y: 1, z: PLANK.z };
    if (m.fridge) Object.assign(fridge, { v: m.fridge, up: true, rate: (Math.PI * 2 * Math.round(1 + m.fridge / 60)) / ((2 * m.fridge) / PLANK.gravity), turn: 0 });
    else if (down === -1 && fridge.up) land();
    playSfx('plank-knock', { position: at, pitch: 0.9 + Math.random() * 0.2 });
    if (!turned) return;
    // Whoever's on the other end.
    const p = body.pos;
    const along = (p.x - PLANK.x) * -down;
    if (onPlank(p.x, p.z) && along > 3 && p.y < 9 && body.vel.y <= 1) {
      p.y = Math.max(p.y, pivot + 1);
      body.vel.y = m.power * Math.min(1, 0.55 + along / 24);
      onLaunched();
      playSfx('plank-whoosh');
    }
  });
}

function land() {
  fridge.up = false;
  fridge.y = 0;
  fridge.turn = 0;
  const at = { x: PLANK.x - PLANK.seat, y: 1.5, z: PLANK.z };
  playSfx('plank-fridge', { position: at });
  burst({ position: at, count: 14, color: [0xb9b2a2, 0xe9e4d4], speed: 11, size: 0.5, life: 0.6, spread: 2, gravity: 24 });
}

export function updatePlank(/** @type {number} */ delta) {
  const p = body.pos;
  const near = Math.hypot(p.x - PLANK.x, p.z - PLANK.z) < 420 && env.gloom > 0.01;
  root.visible = near;
  if (!near) return;
  // A knock and a small shiver.
  speed += ((down - tilt) * 900 - speed * 34) * Math.min(delta, 0.02);
  tilt = THREE.MathUtils.clamp(tilt + speed * delta, -1.06, 1.06);
  board.rotation.z = -LEAN * tilt;
  if (fridge.up) {
    fridge.y += fridge.v * delta;
    fridge.v -= PLANK.gravity * delta;
    fridge.turn += fridge.rate * delta;
    if (fridge.y <= 0 && fridge.v < 0) { fridge.y = 0; fridge.turn = 0; if (down === -1) land(); }
  }
  const seat = topAt(-PLANK.seat + 0.5);
  box.position.set(-PLANK.seat + 0.5, seat + fridge.y, 0);
  box.rotation.z = fridge.up ? fridge.turn : -LEAN * tilt;
  spill.material.opacity = 0.3 * Math.exp(-fridge.y / 14);
  // Landing on the end that's up.
  told -= delta;
  const along = (p.x - PLANK.x) * -down;
  const on = body.mode === 'ground' && onPlank(p.x, p.z) && Math.abs(p.y - topAt(p.x - PLANK.x)) < 1.2;
  if (on && along > 6.5 && told <= 0) {
    told = 0.35;
    sendNet({ type: 'plank_land', end: -down, v: Math.round(Math.max(falling, 0)) });
  }
  if (body.mode !== 'ground') falling = Math.max(0, -body.vel.y);
  else if (told <= 0) falling = 0;
}
export const debugPlank = { fridge, get down() { return down; }, get tilt() { return tilt; } };
