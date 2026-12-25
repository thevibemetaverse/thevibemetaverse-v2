// @ts-check
/** A ball nobody finished drawing. Keep it off the grass and it gets its sides back, one a touch. */
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { body } from '../locomotion.js';
import { onNet, sendNet } from '../net.js';
import { playSfx } from '../audio.js';
import { SFX } from '../audio-sfx.js';
import { hiss, strike } from '../audio-synth.js';
import { burst } from '../fx.js';
import { BALL, ballRests, kickBall, stepBall } from '../../shared/toys.js';

const { damp } = THREE.MathUtils;
Object.assign(SFX, {
  // A paper drum with a note in it.
  'ball-touch': { seconds: 0.9, gain: 0.32, send: 0.22, range: 190, make(o) { strike(o, { f: 'D4', decay: 0.28, gain: 0.9 }); strike(o, { f: 'A5', decay: 0.12, gain: 0.25 }); hiss(o, { f: 900, q: 1, gain: 0.35, attack: 0.002, decay: 0.03 }); } },
  'ball-grass': { seconds: 0.5, gain: 0.2, send: 0.08, range: 150, make(o) { hiss(o, { f: 380, q: 0.8, gain: 0.8, attack: 0.003, decay: 0.06 }); strike(o, { f: 74, decay: 0.1, gain: 0.7 }); } },
  'ball-apart': { seconds: 1.3, gain: 0.22, send: 0.3, range: 190, make(o) { ['A5', 'E5', 'D5', 'A4', 'D4'].forEach((f, i) => strike(o, { f, at: i * 0.07, decay: 0.14, gain: 0.5 })); } },
  'ball-sun': { seconds: 3, gain: 0.36, send: 0.5, range: 500, make(o) { ['D4', 'A4', 'D5', 'F#5', 'A5', 'D6'].forEach((f, i) => strike(o, { f, at: i * 0.08, decay: 0.9, gain: 0.5 })); } },
});
/** Up the scale as it fills in. */
const SCALE = [0, 2, 4, 7, 9];
const noteOf = (/** @type {number} */ n) => 2 ** ((SCALE[(n - 1) % 5] + 12 * Math.floor((n - 1) / 5)) / 12) * 0.75;

/** Out of sight past this, unless it's lit. */
const GONE_AT = 250;

const b = { x: BALL.x, y: BALL.r, z: BALL.z, vx: 0, vy: 0, vz: 0 };
/** What the server's position added when it last disagreed; it melts away. */
const off = new THREE.Vector3();
let sides = 0;
let sun = 0;
let glow = 0;
let wait = 0;
/** @type {THREE.Group} */ let root;
/** @type {THREE.Group} */ let ball;
/** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>} */ let skin;
/** @type {THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>} */ let wire;
/** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ let shade;
/** @type {THREE.Sprite} */ let halo;
const lift = new THREE.Vector3(BALL.x, BALL.r, BALL.z);
const axis = new THREE.Vector3();
const spin = new THREE.Vector3(0.2, 0.1, 0);
const q = new THREE.Quaternion();

/** A soft round spot, white in the middle. */
export function softSpot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [s, a] of [[0, 1], [0.35, 0.6], [0.7, 0.14], [1, 0]]) r.addColorStop(s, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function resize(/** @type {number} */ n) { sides = n; skin.geometry.setDrawRange(0, n * 3); skin.visible = n > 0; }

function apart() {
  const n = sides;
  resize(0);
  if (n < 2) return;
  playSfx('ball-apart', { position: b, volume: 0.4 + n / 30 });
  burst({ position: b, count: n * 3, color: [0xf3efe2, 0x9fc4d6], speed: 13, size: 0.7, life: 0.9, spread: 3, gravity: 26 });
}

export function initBall() {
  root = new THREE.Group();
  root.name = 'toy-ball';
  ball = new THREE.Group();
  const solid = new THREE.IcosahedronGeometry(BALL.r * 0.985, 0);
  // Sides go on all over the place, not from the top down.
  const from = /** @type {Float32Array} */ (solid.attributes.position.array).slice();
  const to = solid.attributes.position.array;
  for (let i = 0; i < 20; i++) to.set(from.subarray(((i * 7) % 20) * 9, ((i * 7) % 20) * 9 + 9), i * 9);
  solid.computeVertexNormals();
  skin = new THREE.Mesh(solid, new THREE.MeshStandardMaterial({ color: 0xf2eee1, roughness: 0.62, side: THREE.DoubleSide, emissive: 0xffc070, emissiveIntensity: 0 }));
  skin.castShadow = true;
  wire = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(BALL.r, 0)), new THREE.LineBasicMaterial({ color: 0x9cc6dc, transparent: true, opacity: 0.95 }));
  ball.add(skin, wire);
  const spot = softSpot();
  shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: spot, color: 0x0a1208, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  shade.renderOrder = 1;
  halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: spot, color: 0xffb060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  root.add(ball, shade, halo);
  state.scene?.add(root);
  resize(0);

  onNet('ball', (m) => {
    off.add(axis.set(b.x - m.b[0], b.y - m.b[1], b.z - m.b[2]));
    if (off.length() > 30) off.set(0, 0, 0);
    [b.x, b.y, b.z, b.vx, b.vy, b.vz] = m.b;
    if (m.by) {
      if (m.by !== state.localPlayerId) spin.set(b.vz, 0, -b.vx).multiplyScalar(0.12);
      if (m.sides > sides) playSfx('ball-touch', { position: b, pitch: noteOf(m.sides) });
    }
    if (m.sun > 0 && !sun) { if (m.by) playSfx('ball-sun', { position: b }); lift.set(b.x, b.y, b.z); }
    sun = m.sun;
    if (m.fell) apart(); else if (m.sides !== sides) resize(m.sides);
  });
}

export function updateBall(/** @type {number} */ delta) {
  const p = body.pos;
  const near = Math.hypot(p.x - BALL.x, p.z - BALL.z) < 620;
  // From the streets it would be a toy floating on the horizon. Only when it's lit is it there to be seen from afar.
  const seen = sun > 0 ? 1 : 1 - THREE.MathUtils.smoothstep(Math.hypot(p.x - b.x, p.z - b.z), GONE_AT - 70, GONE_AT);
  root.visible = near && seen > 0;
  if (!near) return;
  // Drawn lines catch the light there is; they aren't a light.
  wire.material.opacity = (0.8 - env.night * 0.5) * seen;
  ball.scale.setScalar(0.4 + 0.6 * seen);
  wait -= delta;
  if (sun > 0) {
    sun = Math.max(0.001, sun - delta);
    // Up it goes, to where a lamp ought to be.
    lift.x = damp(lift.x, BALL.x, 0.8, delta);
    lift.y = damp(lift.y, BALL.sunHeight + Math.sin(env.shaderTime * 0.7) * 1.4, 0.8, delta);
    lift.z = damp(lift.z, BALL.z, 0.8, delta);
    ball.position.copy(lift);
    spin.set(0, 0.35, 0.08);
  } else {
    if (!ballRests(b)) for (let i = 0; i < 2; i++) if (stepBall(b, delta / 2)) playSfx('ball-grass', { position: b });
    off.multiplyScalar(Math.exp(-9 * delta));
    ball.position.set(b.x, b.y, b.z).add(off);
    ball.position.y = Math.max(BALL.r * 0.9, ball.position.y);
    if (b.y <= BALL.r + 0.3) spin.set(b.vz / BALL.r, 0, -b.vx / BALL.r);
    // Feet or head.
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const dy = b.y - THREE.MathUtils.clamp(b.y, p.y + 1.5, p.y + 7);
    if (wait <= 0 && Math.hypot(dx, dy, dz) < BALL.r + 2.3) {
      wait = 0.4;
      kickBall(b, p, body.vel);
      spin.set(b.vz, 0, -b.vx).multiplyScalar(0.12);
      sendNet({ type: 'ball_hit', v: [body.vel.x, body.vel.y, body.vel.z].map((v) => Math.round(v * 10) / 10) });
    }
  }
  const turn = spin.length();
  if (turn > 0.01) ball.quaternion.premultiply(q.setFromAxisAngle(axis.copy(spin).divideScalar(turn), turn * delta));
  glow = damp(glow, sun > 0 ? 1 : 0, sun > 0 ? 1.6 : 4, delta);
  const dark = Math.max(0.25, env.night);
  // It warms up a little as it gets there, so you can feel it coming.
  skin.material.emissiveIntensity = glow * (1.2 + dark * 1.6) + (sides / BALL.sides) ** 2 * 0.22 * dark;
  wire.material.color.setRGB(0.55 + glow * 0.9, 0.74 + glow * 0.3, 0.85 - glow * 0.1);
  halo.position.copy(ball.position);
  halo.scale.setScalar(20 + glow * 26);
  halo.material.opacity = glow * 0.55 * dark;
  // Its shadow, which is how you get under it. Lit, it throws the opposite.
  const h = Math.max(0, ball.position.y - BALL.r);
  shade.position.set(ball.position.x, 0.12, ball.position.z);
  const lit = glow > 0.3;
  shade.material.blending = lit ? THREE.AdditiveBlending : THREE.NormalBlending;
  shade.material.color.set(lit ? 0xffa85a : 0x0a1208);
  shade.scale.setScalar(lit ? 74 : BALL.r * 2.5 + h * 0.12);
  shade.material.opacity = lit ? glow * 0.34 * dark : Math.max(0.22, 0.5 - h * 0.008);
}
export const debugBall = { b, get sides() { return sides; }, get sun() { return sun; } };
