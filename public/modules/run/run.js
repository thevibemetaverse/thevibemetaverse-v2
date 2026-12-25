// @ts-check
/**
 * First one to the last lamp. Cross the chalk by Juno's feet and she goes; nothing says so. Her chalk shows the way up.
 * The lamp by the sofa gives you a light, and you bring it to the one at the end of the canal, which hasn't got one.
 * Everyone's last run goes along beside you as a wireframe, and is chalked on the pavement under the lamp.
 */
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { body } from '../locomotion.js';
import { say } from '../say.js';
import { flag, setFlag } from '../story.js';
import { npcById } from '../npc.js';
import { CAST, SCENES } from '../npc-cast.js';
import { createBody } from '../npc-body.js';
import { Avatar } from '../avatar-rig.js';
import { EMOTE_POSES, J, idlePose } from '../avatar-poses.js';
import { MOVE_FLAGS, onNet, sendNet } from '../net.js';
import { playSfx } from '../audio.js';
import { SFX } from '../audio-sfx.js';
import { hiss, sing, strike } from '../audio-synth.js';
import { burst } from '../fx.js';
import { FLAME, LAST, LONGEST, ROWS, START } from '../../shared/run.js';
import { WARD } from '../../shared/ward.js';
import { LENGTH, MARKS, POINTS, TAKEOFF, alongRoute, progress } from './route.js';
import { Ghost } from './ghost.js';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

Object.assign(SFX, {
  'run-lit': { seconds: 1.6, gain: 0.36, send: 0.4, make(o) { hiss(o, { f: 500, to: 2400, q: 0.8, gain: 0.5, attack: 0.05, decay: 0.12 }); ['A4', 'E5', 'A5'].forEach((f, i) => strike(o, { f, at: 0.04 + i * 0.07, decay: 0.3, gain: 0.7 })); } },
  'lamp-on': { seconds: 3.4, gain: 0.42, send: 0.5, range: 400, make(o) { strike(o, { f: 92, decay: 0.3, gain: 0.8 }); hiss(o, { f: 2600, q: 2, gain: 0.25, attack: 0.002, decay: 0.05 }); ['D4', 'A4', 'D5', 'E5', 'A5'].forEach((f, i) => sing(o, { f, at: 0.1 + i * 0.09, gain: 0.32, attack: 0.05, hold: 0.7, decay: 0.55, harmonics: [1, 0.35, 0.12, 0.05] })); } },
  chalk: { seconds: 1.4, gain: 0.12, send: 0.15, range: 120, make(o) { for (let i = 0; i < 9; i++) hiss(o, { f: 2500 + (i % 3) * 500, q: 3, at: i * 0.13 + (i % 2) * 0.03, gain: 0.7, attack: 0.01, hold: 0.05, decay: 0.02 }); } },
  go: { seconds: 0.4, gain: 0.2, send: 0.1, make(o) { hiss(o, { f: 700, to: 1700, q: 1, attack: 0.02, decay: 0.06 }); } },
});

EMOTE_POSES.crouchstart = {
  length: Infinity,
  pose(p, c) {
    idlePose(p, c);
    const set = (/** @type {number} */ j, /** @type {number} */ x, y = 0, z = 0) => { p[j * 3] = x; p[j * 3 + 1] = y; p[j * 3 + 2] = z; };
    const bounce = Math.sin(c.t * 5.2) * 0.05;
    set(J.SPINE, 0.42 + bounce);
    set(J.CHEST, 0.2);
    set(J.ARM_L, -0.95, 0, 0.1); set(J.FORE_L, -1.2);
    set(J.ARM_R, 0.75, 0, -0.12); set(J.FORE_R, -1.25);
    set(J.THIGH_L, -0.75 + bounce); set(J.SHIN_L, 0.85);
    set(J.THIGH_R, 0.42); set(J.SHIN_R, 0.42);
  },
};

const run = {
  on: false, time: 0, along: 0, astray: 0, lit: false, side: 0, ready: 0,
  /** Seconds since somebody lit the last lamp, as far as this browser knows. */
  since: 1e9,
};
/** @type {Ghost[]} */ const ghosts = [];
/** @type {{ pid: string, name: string, time: number }[]} */ let list = [];
let asked = 0;
/** People carrying a light, and how bright. @type {Map<string, { sprite: THREE.Sprite, on: number, at: THREE.Vector3 }>} */
const flames = new Map();

/** @type {THREE.Group} */ let root;
/** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ let bulb;
/** @type {THREE.Sprite} */ let halo;
/** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ let pool;
/** @type {THREE.CanvasTexture} */ let slate;
let written = 1;
let glow = 0;

// -- Juno, running --

const juno = {
  /** @type {THREE.Group} */ group: new THREE.Group(),
  /** @type {Avatar | null} */ avatar: null,
  on: false, s: 0, speed: 0, wait: 0, arrived: false, rest: 0, y: 0, lit: false, won: false,
};
const spot = { x: 0, y: 0, z: 0, fly: false };

async function dressJuno() {
  const { model, props } = await createBody(CAST.juno.look);
  juno.avatar = new Avatar(model);
  for (const p of props) p.scale.setScalar(0.0001);
  juno.group.add(juno.avatar.root);
}

function junoSays(/** @type {string[]} */ lines) {
  say('juno', lines, { auto: true, at: juno.group.position, reach: 260 });
}

function junoGoes() {
  const n = npcById('juno');
  if (!n || !juno.avatar) return;
  juno.group.position.copy(n.group.position);
  juno.group.rotation.y = n.heading;
  n.away = true;
  // She folded it up on the way back.
  juno.avatar.gliderOut = 0;
  juno.avatar.motion.flags = 0;
  juno.avatar.motion.moving = false;
  for (let i = 0; i < 20; i++) juno.avatar.update(0.05);
  snuff('juno');
  Object.assign(juno, { on: true, s: 6, speed: 20, wait: 0, arrived: false, rest: 0, lit: false, won: false, y: 0 });
  juno.group.visible = true;
}

/** Back on her corner, when nobody's looking. */
function junoReturns() {
  juno.on = false;
  juno.group.visible = false;
  const n = npcById('juno');
  if (n) { n.away = false; n.pose('pockets'); }
}

function updateJuno(/** @type {number} */ delta) {
  if (!juno.on || !juno.avatar) return;
  const { avatar, group } = juno;
  const p = body.pos;
  const m = avatar.motion;
  const far = group.position.distanceTo(p);
  if (!juno.arrived) {
    // She's faster than you by about as much as you need her to be.
    const lead = juno.s - run.along;
    const mine = ghosts.length && own ? LENGTH / own.time : 0;
    const flying = juno.s > TAKEOFF;
    let want = flying ? 60 : mine ? clamp(mine * 1.04, 38, 54) : 44;
    if (run.on) {
      if (lead > 28) want *= clamp(1 - (lead - 28) / 70, 0.25, 1);
      if (lead < 4 && juno.s < LENGTH * 0.85) want = Math.min(59, want * 1.35);
    } else { juno.wait += delta; want = 0; }
    juno.speed = damp(juno.speed, want, 3, delta);
    juno.s += juno.speed * delta;
    alongRoute(juno.s, spot);
    const fly = !!spot.fly;
    // The corners of the line, rounded off.
    const k = 1 - Math.exp(-delta * (fly ? 5 : 9));
    const x0 = group.position.x;
    const z0 = group.position.z;
    group.position.x += (spot.x - x0) * k;
    group.position.z += (spot.z - z0) * k;
    group.position.y += (spot.y - group.position.y) * (1 - Math.exp(-delta * 14));
    const vx = (group.position.x - x0) / Math.max(delta, 1e-4);
    const vz = (group.position.z - z0) / Math.max(delta, 1e-4);
    const speed = Math.hypot(vx, vz);
    if (speed > 2) {
      const turn = Math.atan2(vx, vz) - group.rotation.y;
      group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * delta));
    } else if (!run.on) {
      const turn = Math.atan2(p.x - x0, p.z - z0) - group.rotation.y;
      group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-4 * delta));
    }
    m.flags = fly ? MOVE_FLAGS.AIRBORNE | MOVE_FLAGS.GLIDING : 0;
    m.moving = speed > 3;
    m.speed = speed;
    m.vy = fly ? -8 : 0;
    if (!juno.lit && juno.s > TAKEOFF - 8) { juno.lit = true; kindle('juno'); }
    if (juno.s >= LENGTH - 2) {
      juno.arrived = true;
      snuff('juno');
      if (run.on) { juno.won = true; lightLast(); }
    }
    if (juno.wait > 9 && far > 60) junoReturns();
  } else {
    juno.rest += delta;
    m.flags = 0;
    m.moving = false;
    m.speed = 0;
    group.position.y = damp(group.position.y, 0.1, 8, delta);
    const turn = Math.atan2(p.x - group.position.x, p.z - group.position.z) - group.rotation.y;
    group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-3 * delta));
    if (!avatar.emote) avatar.playEmote('npc:pockets');
    if (juno.rest > 12 && far > 130 && !run.on) junoReturns();
  }
  if (far < 420) avatar.update(delta);
}

// -- A light in the hand --

/** @type {THREE.Texture | null} */ let soft = null;
function softMap() {
  if (soft) return soft;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [s, a] of [[0, 1], [0.1, 0.55], [0.3, 0.16], [0.65, 0.03], [1, 0]]) r.addColorStop(s, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return (soft = new THREE.CanvasTexture(c));
}
const sprite = (/** @type {number} */ color) => new THREE.Sprite(new THREE.SpriteMaterial({ map: softMap(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));

/** @param {string} id - 'me', 'juno', or a player */
function kindle(id) {
  let f = flames.get(id);
  if (!f) {
    f = { sprite: sprite(0xff9440), on: 0, at: new THREE.Vector3(FLAME.x, FLAME.y, FLAME.z) };
    root.add(f.sprite);
    flames.set(id, f);
  }
  f.at.set(FLAME.x, FLAME.y, FLAME.z);
  f.on = 1;
  playSfx('run-lit', id === 'me' ? {} : { position: f.at });
}
function snuff(/** @type {string} */ id) { const f = flames.get(id); if (f) f.on = 0; }

function updateFlames(/** @type {number} */ delta) {
  for (const [id, f] of flames) {
    const who = id === 'me' ? state.player : id === 'juno' ? juno.group : state.remotePlayers.get(id)?.group;
    if (!who) { f.sprite.removeFromParent(); f.sprite.material.dispose(); flames.delete(id); continue; }
    const yaw = who.rotation.y;
    // It trails a little: it's a light, not a hat.
    const t = env.shaderTime;
    const k = 1 - Math.exp(-delta * 13);
    f.at.x += (who.position.x - Math.sin(yaw) * 0.6 + Math.cos(yaw) * -2.1 - f.at.x) * k;
    f.at.y += (who.position.y + 6.2 + Math.sin(t * 5) * 0.2 - f.at.y) * k;
    f.at.z += (who.position.z - Math.cos(yaw) * 0.6 - Math.sin(yaw) * -2.1 - f.at.z) * k;
    f.sprite.position.copy(f.at);
    const m = f.sprite.material;
    m.opacity = damp(m.opacity, f.on, 5, delta);
    f.sprite.scale.setScalar((4.6 + Math.sin(t * 17) * 0.25 + Math.sin(t * 29) * 0.2) * Math.max(0.01, m.opacity));
    f.sprite.visible = m.opacity > 0.02;
  }
}

// -- The last lamp, and what's written under it --



function buildLamp() {
  const iron = new THREE.MeshStandardMaterial({ color: 0x24282b, roughness: 0.55, metalness: 0.6 });
  const parts = [
    [new THREE.CylinderGeometry(1.1, 1.4, 1, 8), 0.5], [new THREE.CylinderGeometry(0.62, 0.85, 1.4, 8), 1.6],
    [new THREE.CylinderGeometry(0.26, 0.42, 15, 10), 9.5], [new THREE.CylinderGeometry(0.7, 0.36, 0.7, 6), 17.2],
    [new THREE.CylinderGeometry(0.15, 1.5, 1.2, 6), 21.4], [new THREE.SphereGeometry(0.24, 8, 6), 22.2],
  ];
  for (const [g, y] of /** @type {[THREE.BufferGeometry, number][]} */ (parts)) {
    const m = new THREE.Mesh(g, iron);
    m.position.y = y;
    root.add(m);
    m.position.add(v.set(LAST.x, 0, LAST.z));
  }
  const bars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.05, 3.4, 4), iron, 6);
  const mat = new THREE.Matrix4();
  for (let i = 0; i < 6; i++) bars.setMatrixAt(i, mat.makeTranslation(LAST.x + Math.cos(i * 1.0472) * 1.02, 19.2, LAST.z + Math.sin(i * 1.0472) * 1.02));
  bars.computeBoundingSphere();
  bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.6, 2.9, 6), new THREE.MeshBasicMaterial({ color: 0x0c0d0e, transparent: true, opacity: 0.85 }));
  bulb.position.set(LAST.x, 19.2, LAST.z);
  halo = sprite(0xffa04a);
  halo.position.set(LAST.x, 19.4, LAST.z);
  // The street reads its light from a baked map; this lamp comes and goes, so its light is painted on.
  pool = new THREE.Mesh(new THREE.PlaneGeometry(72, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softMap(), color: 0xff9a48, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
  pool.position.set(LAST.x + 5, 0.14, LAST.z - 5);
  pool.renderOrder = 1;
  root.add(bars, bulb, halo, pool);
}

/** Pavement and chalk, drawn once per visitor. */
function buildSlate() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 640;
  slate = new THREE.CanvasTexture(c);
  slate.colorSpace = THREE.SRGBColorSpace;
  slate.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 7.25).rotateX(-Math.PI / 2), chalkMaterial(slate));
  m.position.set(LAST.x + 8.5, 0.17, LAST.z + 0.7);
  // Written to be read by whoever comes up the canal.
  m.rotation.y = Math.PI / 2;
  m.renderOrder = 2;
  m.name = 'run-chalk';
  root.add(m);
}
const chalkMaterial = (/** @type {THREE.Texture} */ map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });

const HAND = '"Segoe Print", "Bradley Hand", "Chalkboard SE", "Noteworthy", "Comic Sans MS", cursive';
/** Knock grains out of whatever has been drawn, the way a rough pavement does. */
function grain(/** @type {CanvasRenderingContext2D} */ g, w, h, n) {
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < n; i++) {
    g.globalAlpha = 0.35 + Math.random() * 0.6;
    const r = Math.random() * 2.2;
    g.fillRect(Math.random() * w, Math.random() * h, r, r);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}
function stroke(/** @type {CanvasRenderingContext2D} */ g, x0, y0, x1, y1, width) {
  g.lineCap = 'round';
  for (let pass = 0; pass < 3; pass++) {
    g.lineWidth = width * (0.5 + pass * 0.22);
    g.globalAlpha = 0.5;
    g.beginPath();
    g.moveTo(x0, y0);
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 34));
    for (let i = 1; i <= n; i++) g.lineTo(lerp(x0, x1, i / n) + (Math.random() - 0.5) * 2.4, lerp(y0, y1, i / n) + (Math.random() - 0.5) * 3.2);
    g.stroke();
  }
  g.globalAlpha = 1;
}
/** One row each, latest first. The line is as long as you took. @param {number} k - how much of the first row is written */
function write(k = 1) {
  const c = /** @type {HTMLCanvasElement} */ (slate.image);
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.clearRect(0, 0, c.width, c.height);
  const rows = list.slice(0, ROWS);
  rows.forEach((r, i) => {
    const y = 62 + i * 82;
    const part = i ? 1 : k;
    const mine = r.pid === state.wallet.pid;
    g.globalAlpha = 1;
    g.fillStyle = g.strokeStyle = mine ? '#ffd9a4' : '#e9e6dc';
    g.font = `${mine ? 68 : 62}px ${HAND}`;
    const name = (r.name || 'somebody').slice(0, 12);
    g.fillText(name.slice(0, Math.ceil(name.length * Math.min(1, part * 2))), 330 - Math.min(300, g.measureText(name).width), y + 20, 300);
    const length = clamp((r.time / 45) * 640, 60, 660);
    if (part > 0.5) stroke(g, 350, y, 350 + length * (part * 2 - 1), y, 9);
    if (part === 1) stroke(g, 350 + length, y - 17, 350 + length, y + 17, 8);
  });
  grain(g, c.width, c.height, 15000);
  slate.needsUpdate = true;
}

/** Juno's chalk: an arrow wherever you might wonder. */
function buildArrows() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.strokeStyle = '#ece8dd';
  stroke(g, 128, 226, 128, 40, 17);
  stroke(g, 128, 36, 62, 106, 17);
  stroke(g, 128, 36, 196, 100, 17);
  grain(g, 256, 256, 5200);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  /** @type {number[]} */
  const at = [26, 92, 178, 238, 292];
  for (const i of [11, 13, 15, 16, 22, 24]) at.push(MARKS[i] + 7);
  const arrows = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.6, 6.4).rotateX(-Math.PI / 2).rotateY(Math.PI), chalkMaterial(map), at.length + 1);
  const o = new THREE.Object3D();
  o.rotation.order = 'YXZ';
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 0, y: 0, z: 0 };
  at.forEach((s, i) => {
    alongRoute(s - 2, a);
    alongRoute(s + 2, b);
    o.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.16, (a.z + b.z) / 2);
    o.rotation.set(-Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)), Math.atan2(b.x - a.x, b.z - a.z) + ((i * 7) % 5) * 0.04 - 0.08, 0);
    o.scale.setScalar(1);
    o.updateMatrix();
    arrows.setMatrixAt(i, o.matrix);
  });
  // The last one is by the edge of the roof, and it doesn't stop at the edge.
  const edge = POINTS.findIndex((p) => p.fly);
  const [p, q] = [POINTS[edge - 1], POINTS[edge]];
  o.position.set(p.x - 1, p.y + 0.16, p.z - 1);
  o.rotation.set(0, Math.atan2(q.x - p.x, q.z - p.z), 0);
  o.scale.setScalar(1.35);
  o.updateMatrix();
  arrows.setMatrixAt(at.length, o.matrix);
  arrows.renderOrder = 2;
  arrows.name = 'run-arrows';
  arrows.computeBoundingSphere();
  root.add(arrows);
  // Her line, from curb to curb.
  const l = document.createElement('canvas');
  l.width = 512;
  l.height = 64;
  const h = /** @type {CanvasRenderingContext2D} */ (l.getContext('2d'));
  h.strokeStyle = '#ece8dd';
  stroke(h, 14, 32, 498, 32, 26);
  grain(h, 512, 64, 5200);
  const lineMap = new THREE.CanvasTexture(l);
  lineMap.colorSpace = THREE.SRGBColorSpace;
  const line = new THREE.Mesh(new THREE.PlaneGeometry(START.half * 2, 2.2).rotateX(-Math.PI / 2), chalkMaterial(lineMap));
  line.position.set(START.x, 0.16, START.z);
  line.rotation.y = Math.atan2(START.nx, START.nz);
  line.renderOrder = 2;
  line.name = 'run-line';
  root.add(line);
}
const v = new THREE.Vector3();

function lightLast() {
  if (run.since > 4) {
    playSfx('lamp-on', { position: { x: LAST.x, y: 12, z: LAST.z } });
    burst({ position: { x: LAST.x, y: 19, z: LAST.z }, count: 26, color: [0xffb060, 0xffe0a8], speed: 9, size: 0.6, life: 0.9, spread: 1.4, gravity: 12 });
  }
  run.since = 0;
}

// -- The run --

/** @type {{ time: number, path: number[], pid: string } | null} */
let own = null;

function begin() {
  Object.assign(run, { on: true, time: 0, along: 0, astray: 0, lit: false });
  sendNet({ type: 'run_go' });
  junoGoes();
  playSfx('go');
  if (!flag('last_lamp')) junoSays(SCENES.junoGo);
}

function stop() {
  run.on = false;
  snuff('me');
  for (const g of ghosts) g.hide();
}

function finish(/** @type {{ pid: string, name: string, time: number }} */ m) {
  const first = !juno.on || !juno.arrived;
  const news = !flag('last_lamp');
  stop();
  lightLast();
  setFlag('last_lamp');
  if (juno.on) {
    if (!juno.won) { juno.s = Math.max(juno.s, LENGTH - 50); }
    setTimeout(() => junoSays(first ? SCENES.junoLost : SCENES.junoWon), news ? 2600 : 1400);
    if (juno.s < LENGTH) run.along = juno.s; // she lands
  }
  list = [m, ...list.filter((r) => r.pid !== m.pid)];
  written = 0;
  playSfx('chalk', { position: { x: LAST.x + 12, y: 0, z: LAST.z } });
  asked = 3; // the new ghosts, once it's settled
}

function updateRun(/** @type {number} */ delta) {
  const p = body.pos;
  const dx = p.x - START.x;
  const dz = p.z - START.z;
  const ahead = dx * START.nx + dz * START.nz;
  const across = Math.abs(dx * START.nz - dz * START.nx);
  const here = p.y < 8 && across < START.half + 1 && Math.abs(ahead) < 22;
  const n = npcById('juno');
  if (here && ahead < 0 && !run.on && n && !n.away && !n.talking) {
    run.ready += delta;
    if (run.ready > 0.5) { n.pose('crouchstart'); n.face(Math.atan2(START.nx, START.nz)); }
  } else if (!run.on && run.ready > 0 && ahead < 0) {
    run.ready = 0;
    if (n && !n.away) { n.pose('pockets'); n.face(1.9); }
  }
  // Again, at once, if you like: she's at the lamp or somewhere behind you, so she's back here before you are.
  if (here && ahead < -4 && !run.on && juno.on && juno.group.position.distanceTo(p) > 90) junoReturns();
  if (here && run.side < 0 && ahead >= 0 && !run.on && run.ready > 0.5) begin();
  if (ahead >= 0) run.ready = 0;
  run.side = here ? ahead : 0;
  if (!run.on) return;
  run.time += delta;
  const now = progress(p, run.along);
  run.along = Math.max(run.along, now.at);
  run.astray = now.away > 70 || (p.y < 6 && run.along > 300 && run.along < TAKEOFF) ? run.astray + delta : 0;
  if (run.astray > 5 || run.time > LONGEST) { stop(); return; }
  for (const g of ghosts) if (g.run) g.show(run.time, delta);
}

function listen() {
  const me = (/** @type {{ id: string }} */ m) => m.id === state.localPlayerId;
  onNet('runs', (m) => {
    list = m.list;
    own = m.ghosts.find((/** @type {any} */ g) => g.pid === state.wallet.pid) ?? null;
    if (Date.now() - m.at < 600_000 && run.since > 1e8) run.since = 30;
    if (written >= 1) write();
    if (run.on) return;
    m.ghosts.forEach((/** @type {any} */ g, /** @type {number} */ i) => {
      ghosts[i] ??= new Ghost();
      ghosts[i].run = g;
      // You, a little warmer than the rest.
      ghosts[i].material.color.set(g.pid === state.wallet.pid ? 0xffc48a : 0x86c4e0);
    });
  });
  onNet('run_lit', (m) => {
    if (me(m)) { if (run.on) { run.lit = true; kindle('me'); if (!flag('last_lamp')) junoSays(SCENES.junoLit); } } else kindle(m.id);
  });
  onNet('run_done', (m) => {
    if (me(m)) return void finish(m);
    snuff(m.id);
    lightLast();
    list = [m, ...list.filter((r) => r.pid !== m.pid)];
    written = 0;
  });
  onNet('run_off', (m) => { if (me(m)) stop(); else snuff(m.id); });
}

export function initRun() {
  root = new THREE.Group();
  root.name = 'juno-run';
  buildLamp();
  buildSlate();
  buildArrows();
  juno.group.name = 'juno-running';
  juno.group.visible = false;
  root.add(juno.group);
  state.scene?.add(root);
  dressJuno().catch((err) => console.warn('[run]', err));
  listen();
  sendNet({ type: 'run_ask' });
}

export function updateRunGame(/** @type {number} */ delta) {
  const p = body.pos;
  const near = Math.hypot(p.x - WARD.x, p.z - WARD.z) < WARD.r + 160 && env.gloom > 0.01;
  root.visible = near;
  if (!near) { if (run.on) stop(); if (juno.on) junoReturns(); return; }
  if (asked > 0 && (asked -= delta) <= 0) sendNet({ type: 'run_ask' });
  updateRun(delta);
  updateJuno(delta);
  updateFlames(delta);
  if (written < 1) { written = Math.min(1, written + delta / 1.7); write(written); }
  // Dead iron. While there's a run on, a breath of light in it, so you can see from the roof where you're going.
  run.since += delta;
  const t = env.shaderTime;
  const lit = 1 - smoothstep(run.since, 420, 480);
  const flicker = run.since < 1.2 ? (Math.sin(run.since * 60) > -0.2 ? 1 : 0.2) : 1 + 0.03 * Math.sin(t * 13);
  const hint = run.on ? 0.1 + 0.08 * Math.max(0, Math.sin(t * 2.2)) : 0;
  glow = damp(glow, Math.max(lit * flicker, hint), 9, delta);
  bulb.material.color.setRGB(0.05 + glow * 4.6, 0.05 + glow * 2.4, 0.05 + glow * 0.95);
  pool.material.opacity = lit > 0 ? glow * 0.62 : 0;
  pool.visible = lit > 0;
  const d = Math.hypot(LAST.x - p.x, LAST.z - p.z);
  halo.scale.setScalar(12 + glow * 16 + (hint ? d * 0.05 : 0));
  halo.material.opacity = Math.min(1, glow * (lit > 0 ? 0.7 : 4));
}
/** For play tests. */
export const debugRun = { run, juno, ghosts, begin, kindle };
