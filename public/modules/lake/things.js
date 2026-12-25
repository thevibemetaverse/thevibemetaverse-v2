// @ts-check
/**
 * What came out of the lake, wherever it is now: in your hands, in somebody else's, on the ground, in a house.
 * The server keeps the list; this draws it and passes on what you do with it.
 */
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { on } from '../bus.js';
import { setFlag } from '../story.js';
import { npcById } from '../npc.js';
import { SCENES } from '../npc-cast.js';
import { body } from '../locomotion.js';
import { playSfx } from '../audio.js';
import { addInteractable } from '../interact.js';
import { addCarryable, carrying, hold } from '../carry.js';
import { groundHeightAt } from '../physics.js';
import { patchLoad } from '../load-field.js';
import { splash } from '../movement-fx.js';
import { onNet, sendNet } from '../net.js';
import { EMOTE_POSES, J, idlePose } from '../avatar-poses.js';
import { KINDS, WATER_Y, breathes, isWater } from '../../shared/lake.js';
import { countLanded, dropRod, hasRod, lineOut, restRod } from './rod.js';
import { createFish } from './creatures.js';
import { createLost } from './lost.js';

/** Where carry.js holds an object's origin above what it stands on. */
const HELD = 0.9;
const DRAW = 230;

/** @typedef {{ id: number, k: string, s: number, v: number, by: string, x: number, y: number, z: number, r: number, own: string, on?: number, held: string }} Data */
/**
 * @typedef {Object} Thing
 * @property {Data} d
 * @property {THREE.Group} object - what carry.js moves
 * @property {THREE.Group} inner
 * @property {ReturnType<typeof createFish> | null} fish
 * @property {import('./lost.js').Lost | null} lost
 * @property {THREE.Mesh | null} tank
 * @property {number} size
 * @property {number} t - since it changed hands
 * @property {import('../carry.js').Carryable} carry
 * @property {() => void} off
 * @property {THREE.Vector3 | null} fly - where it's coming from, on its way to your hands
 */
/** @type {Map<number, Thing>} */
const things = new Map();
const v = new THREE.Vector3();

export const nameOf = (/** @type {Data} */ d) => (d.k === 'photo' && d.on ? 'the photograph' : (d.k === 'halfling' || d.k === 'outline') && d.on ? 'the finished one' : KINDS[d.k]?.name ?? 'it');

// -- A tank, for the ones that breathe --

/** @type {THREE.MeshPhysicalMaterial | null} */ let glass = null;
function createTank(/** @type {number} */ size) {
  const w = size * 1.35;
  const h = size * 0.62 + 0.9;
  const d = size * 0.45 + 0.7;
  glass ??= /** @type {any} */ (patchLoad(new THREE.MeshStandardMaterial({ color: 0x7fb0b4, roughness: 0.06, transparent: true, opacity: 0.2, depthWrite: false })));
  const tank = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), /** @type {any} */ (glass));
  const brass = patchLoad(new THREE.MeshStandardMaterial({ color: 0x8d7544, roughness: 0.4, metalness: 0.7 }));
  const bars = [];
  for (const y of [0.05, h]) for (const s of [-1, 1]) {
    bars.push([w + 0.12, 0.1, 0.1, 0, y, (s * d) / 2], [0.1, 0.1, d, (s * w) / 2, y, 0]);
  }
  for (const a of [-1, 1]) for (const b of [-1, 1]) bars.push([0.1, h, 0.1, (a * w) / 2, h / 2, (b * d) / 2]);
  const frame = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), brass, bars.length);
  const m = new THREE.Matrix4();
  bars.forEach(([sx, sy, sz, x, y, z], i) => frame.setMatrixAt(i, m.makeScale(sx, sy, sz).setPosition(x, y, z)));
  frame.castShadow = true;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, h * 0.86, 0), patchLoad(new THREE.MeshStandardMaterial({ color: 0x9fc4c8, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false })));
  tank.add(frame, water);
  tank.userData.mid = h * 0.45;
  tank.renderOrder = 1;
  return tank;
}

// -- Making and moving --

function make(/** @type {Data} */ d) {
  const object = new THREE.Group();
  object.name = `thing-${d.k}`;
  const inner = new THREE.Group();
  object.add(inner);
  const size = (KINDS[d.k]?.size ?? 2) * d.s;
  const swims = breathes(d.k);
  const fish = swims ? createFish(d.k, d.v, !!d.on) : null;
  const lost = swims ? null : createLost(d.k, d.v, !!d.on);
  if (fish) { fish.mesh.scale.setScalar(size); inner.add(fish.mesh); }
  if (lost) { lost.group.position.y = -HELD; inner.add(lost.group); }
  /** @type {Thing} */
  const thing = /** @type {any} */ ({ d, object, inner, fish, lost, tank: null, size, t: 9, fly: null });
  thing.carry = { id: `lake:${d.id}`, object, label: '', socket: () => socketFor(thing) };
  thing.off = addInteractable({
    get position() { return object.position; }, radius: 9,
    label: () => (thing.d.k === 'letter' && !thing.d.own ? 'Pick up the apology' : `Pick up ${nameOf(thing.d)}`),
    enabled: () => !thing.d.held && !carrying() && object.visible && !lineOut() && (!thing.d.own || thing.d.own === state.wallet.pid),
    onInteract: () => { grab(thing); sendNet({ type: 'thing_take', id: thing.d.id }); },
  });
  state.scene?.add(object);
  return thing;
}

function drop(/** @type {Thing} */ t) {
  if (carrying() === t.carry) forget(t);
  t.off();
  t.object.removeFromParent();
  t.fish?.dispose();
  // Lost things own their geometry; fish share theirs.
  (t.tank ?? t.lost?.group)?.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  t.lost?.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
}
/** Out of your hands without putting it anywhere: carry.js clears its load when a carryable is unregistered. */
function forget(/** @type {Thing} */ t) { addCarryable(t.carry)(); }

function grab(/** @type {Thing} */ t) {
  if (hasRod()) dropRod();
  t.d.held = /** @type {string} */ (state.localPlayerId);
  t.t = 0;
  hold(t.carry);
}

/** Lay it where it belongs. */
function settle(/** @type {Thing} */ t) {
  const { d } = t;
  const swims = breathes(d.k);
  t.object.position.set(d.x, d.y, d.z);
  t.object.rotation.set(0, d.r, 0);
  if (swims && d.own && !t.tank) { t.tank = createTank(t.size); t.tank.position.y = -HELD; t.object.add(t.tank); }
  if ((!d.own || d.held) && t.tank) { t.tank.removeFromParent(); t.tank = null; }
}

function apply(/** @type {Data & { caught?: number }} */ m) {
  let t = things.get(m.id);
  if (t && (t.d.k !== m.k || (m.k === 'photo' && !!t.d.on !== !!m.on))) { drop(t); things.delete(m.id); t = undefined; }
  if (!t) { t = make(m); things.set(m.id, t); }
  const was = t.d;
  t.d = m;
  if (was.held !== m.held) t.t = 0;
  if (m.on && !was.on && t.fish) playSfx('completed', { position: t.object.position });
  const mine = m.held === state.localPlayerId;
  if (mine && carrying() !== t.carry) {
    if (carrying()) return;
    t.object.position.set(m.x, m.y, m.z);
    grab(t);
  } else if (!mine && carrying() === t.carry) forget(t);
  settle(t);
  if (m.caught) comeUp(t, mine);
}

/** Out of the water and into someone's hands. */
function comeUp(/** @type {Thing} */ t, /** @type {boolean} */ mine) {
  const holder = mine ? body.pos : state.remotePlayers.get(t.d.held)?.group.position;
  if (!holder) return;
  const yaw = mine ? body.heading : state.remotePlayers.get(t.d.held)?.group.rotation.y ?? 0;
  t.fly = new THREE.Vector3(holder.x + Math.sin(yaw) * 8.5, WATER_Y, holder.z + Math.cos(yaw) * 8.5);
  t.object.position.copy(t.fly);
  t.t = 0;
  splash(t.fly, WATER_Y, 22 + t.size * 5);
  playSfx('out-of-water', { position: t.fly });
  if (t.d.k === 'birthday') playSfx('birthday-hum', { position: t.fly });
  if (!mine) { restRod(t.d.held); return; }
  countLanded();
  showing = 1.6;
  const lines = /** @type {Record<string, string[]>} */ (SCENES)[`lake${t.d.k[0].toUpperCase()}${t.d.k.slice(1)}`];
  const odile = npcById('odile');
  if (lines && odile && env.night > 0.5 && Math.hypot(odile.group.position.x - body.pos.x, odile.group.position.z - body.pos.z) < 30) {
    odile.say(lines, { auto: true, reach: 60 });
    if (t.d.k === 'letter') setFlag('lake_letter');
  }
}

/** Seconds left of the view coming round to see what you've got. */
let showing = 0;
function show(/** @type {number} */ delta) {
  if (showing <= 0) return;
  showing -= delta;
  if (state.isPointerDown || state.localPlayerMoving) { showing = 0; return; }
  const off = body.heading + Math.PI + 1.05 - state.orbitAngle;
  state.orbitAngle += Math.atan2(Math.sin(off), Math.cos(off)) * (1 - Math.exp(-delta * 2.6));
  state.lastLookAt = performance.now();
}

// -- Where it could go --

/** The person you're facing, close enough to hand something to. */
function facing() {
  let best = null;
  let near = 10;
  for (const r of state.remotePlayers.values()) {
    const dx = r.group.position.x - body.pos.x;
    const dz = r.group.position.z - body.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > near || Math.abs(r.group.position.y - body.pos.y) > 6) continue;
    if ((dx * Math.sin(body.heading) + dz * Math.cos(body.heading)) / d < 0.5) continue;
    if ([...things.values()].some((t) => t.d.held === r.id)) continue;
    best = r;
    near = d;
  }
  return best;
}

const spot = { x: 0, y: 0, z: 0 };
/** @type {import('../carry.js').Socket} */
const socket = { position: spot, radius: 8, label: '', onPlace() {} };
/** @type {Thing | null} */ let socketThing = null;
/** @type {import('../state.js').RemotePlayerRecord | null} */ let receiver = null;
let socketAt = -1;
let socketOk = false;

function socketFor(/** @type {Thing} */ t) {
  // Asked for several times a frame.
  if (socketAt !== env.shaderTime || socketThing !== t) {
    socketAt = env.shaderTime;
    socketThing = t;
    socketOk = look(t);
  }
  return socketOk ? socket : null;
}
function look(/** @type {Thing} */ t) {
  if (t.fly) return false;
  spot.x = body.pos.x;
  spot.y = body.pos.y;
  spot.z = body.pos.z;
  receiver = facing();
  if (receiver) {
    socket.label = 'Hand it over';
    socket.onPlace = () => {
      if (!receiver) return;
      playSfx('jingle', { volume: 0.5 });
      t.d.held = receiver.id; // the server says so in a moment, or says otherwise
      sendNet({ type: 'thing_give', id: t.d.id, to: receiver.id });
    };
    return true;
  }
  for (const d of [9, 13]) {
    const x = body.pos.x + Math.sin(body.heading) * d;
    const z = body.pos.z + Math.cos(body.heading) * d;
    if (!isWater(x, z, -4)) continue;
    socket.label = breathes(t.d.k) ? `Let ${nameOf(t.d)} go` : t.d.k === 'letter' ? 'Throw back the apology' : `Throw back ${nameOf(t.d)}`;
    socket.onPlace = () => release(t, x, z);
    return true;
  }
  return false;
}

/** @type {{ object: THREE.Object3D, thing: Thing, from: THREE.Vector3, x: number, z: number, t: number }[]} */
const leaving = [];
function release(/** @type {Thing} */ t, /** @type {number} */ x, /** @type {number} */ z) {
  sendNet({ type: 'thing_let', id: t.d.id, x, z });
  if (t.d.k === 'letter' && env.night > 0.5) setFlag('lake_letter');
  goInto(t, x, z);
}
function goInto(/** @type {Thing} */ t, /** @type {number} */ x, /** @type {number} */ z) {
  things.delete(t.d.id);
  t.off();
  if (t.tank) { t.tank.removeFromParent(); t.tank = null; }
  leaving.push({ object: t.object, thing: t, from: t.object.position.clone(), x, z, t: 0 });
}

function updateLeaving(/** @type {number} */ delta) {
  for (let i = leaving.length - 1; i >= 0; i--) {
    const l = leaving[i];
    const before = l.t;
    l.t += delta;
    const k = Math.min(1, l.t / 0.75);
    l.object.position.lerpVectors(l.from, v.set(l.x, WATER_Y, l.z), k);
    l.object.position.y += Math.sin(k * Math.PI) * 3;
    const swims = !!l.thing.fish;
    if (k >= 1) {
      if (before < 0.75) { splash(v, WATER_Y, 16 + l.thing.size * 4); playSfx(swims ? 'thrash' : 'plop', { position: v }); }
      l.object.position.y = WATER_Y - (l.t - 0.75) * 2.2;
    }
    if (l.thing.fish) { l.thing.fish.swim(delta, k < 1 ? 0.8 : 0.4); l.thing.inner.rotation.z = -k * 0.7; }
    if (l.t > 1.6) { l.thing.off = () => {}; drop(l.thing); leaving.splice(i, 1); }
  }
}

// -- Most of a dog --

const PAWS = 26;
/** @type {THREE.InstancedMesh | null} */ let paws = null;
const dog = { x: 0, z: 0, yaw: 0, stride: 0, side: 1, head: 0, life: new Float32Array(PAWS), still: 0 };
function walkDog(/** @type {number} */ delta, /** @type {boolean} */ out) {
  if (!paws) {
    if (!out) return;
    const pad = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ r) => new THREE.RingGeometry(r * 0.72, r, 12).rotateX(-Math.PI / 2).translate(x, 0, z);
    const parts = [pad(0, -0.1, 0.24), pad(-0.27, 0.2, 0.11), pad(-0.1, 0.34, 0.11), pad(0.1, 0.34, 0.11), pad(0.27, 0.2, 0.11)];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(parts.flatMap((p) => [.../** @type {THREE.BufferGeometry} */ (p.toNonIndexed()).attributes.position.array]), 3));
    paws = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -5000 /* over the grass */ }), PAWS);
    paws.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PAWS * 3), 3);
    paws.frustumCulled = false; // follows the player
    paws.name = 'dog';
    state.scene?.add(paws);
    dog.x = body.pos.x - 6;
    dog.z = body.pos.z - 6;
  }
  let alive = false;
  for (let i = 0; i < PAWS; i++) {
    const life = Math.max(0, dog.life[i] - delta / 7);
    dog.life[i] = life;
    alive ||= life > 0;
    const c = life * (0.3 + env.night * 1.5);
    paws.instanceColor?.setXYZ(i, 0.3 * c, 0.5 * c, 0.6 * c);
  }
  if (paws.instanceColor) paws.instanceColor.needsUpdate = true;
  paws.visible = alive || out;
  if (!out) return;
  // A little behind and to one side, and never quite where you look.
  const heel = body.heading + 2.5;
  const tx = body.pos.x + Math.sin(heel) * 6;
  const tz = body.pos.z + Math.cos(heel) * 6;
  const d = Math.hypot(tx - dog.x, tz - dog.z);
  if (d > 60) { dog.x = tx; dog.z = tz; }
  if (d < 1.4) {
    // Once you've stopped, it does too. A moment later.
    if (dog.still === 0) playSfx('jingle', { position: { x: dog.x, y: body.pos.y + 2, z: dog.z } });
    dog.still += delta;
    return;
  }
  dog.still = 0;
  const step = Math.min(d, delta * (7 + d * 1.6));
  dog.x += ((tx - dog.x) / d) * step;
  dog.z += ((tz - dog.z) / d) * step;
  dog.yaw = Math.atan2(tx - dog.x, tz - dog.z);
  if ((dog.stride += step) < 1.9) return;
  dog.stride = 0;
  dog.side = -dog.side;
  const i = dog.head++ % PAWS;
  dog.life[i] = 1;
  const x = dog.x + Math.cos(dog.yaw) * 0.55 * dog.side;
  const z = dog.z - Math.sin(dog.yaw) * 0.55 * dog.side;
  paws.setMatrixAt(i, new THREE.Matrix4().makeRotationY(dog.yaw).setPosition(x, groundHeightAt(x, z, body.pos.y) + 0.09, z));
  paws.instanceMatrix.needsUpdate = true;
}

// -- Arms full --

EMOTE_POSES.cradle = {
  length: Infinity,
  pose(p, c) {
    idlePose(p, c);
    for (const [arm, fore, s] of [[J.ARM_L, J.FORE_L, 1], [J.ARM_R, J.FORE_R, -1]]) {
      p[arm * 3] = -0.75; p[arm * 3 + 1] = 0; p[arm * 3 + 2] = 0.06 * s;
      p[fore * 3] = -0.75; p[fore * 3 + 1] = 0; p[fore * 3 + 2] = 0;
    }
  },
};
function cradle(/** @type {import('../avatar-rig.js').Avatar | null | undefined} */ a, /** @type {boolean} */ full) {
  if (!a) return;
  if (!full) { if (a.emote?.id === 'cradle') a.stopEmote(); } else if (!a.emote && !a.motion.moving && !a.motion.flags) a.playEmote('cradle');
}

// -- Wiring --

let asked = { x: 1e9, z: 0 };
let armsOut = 0;
/** @type {Set<string>} */ let full = new Set();

export function initThings() {
  onNet('things', ({ list }) => list.forEach(apply));
  onNet('thing', apply);
  onNet('thing_gone', ({ id, how, x, z }) => {
    const t = things.get(id);
    if (!t) return;
    if (how === 'let' && Math.hypot(x - state.player?.position.x, z - state.player?.position.z) < DRAW) {
      if (carrying() === t.carry) forget(t);
      goInto(t, x, z);
      return;
    }
    things.delete(id);
    drop(t);
  });
  onNet('welcome', () => {
    // Whatever was here belongs to the last connection.
    for (const t of things.values()) drop(t);
    things.clear();
    asked.x = 1e9;
  });
  on('carry:drop', ({ id, placed }) => {
    if (placed || !id.startsWith('lake:')) return;
    const t = things.get(+id.slice(5));
    if (!t) return;
    const p = t.object.position;
    Object.assign(t.d, { held: '', x: p.x, y: p.y, z: p.z, r: body.heading });
    settle(t);
    sendNet({ type: 'thing_put', id: t.d.id, x: p.x, y: p.y, z: p.z, r: ((body.heading % 6.2832) + 6.2832) % 6.2832 });
  });
}

export function updateThings(/** @type {number} */ delta) {
  const { x, z } = body.pos;
  if (state.localPlayerId && Math.hypot(asked.x - x, asked.z - z) > 150 && sendNet({ type: 'things_ask' })) asked = { x, z };
  let collar = false;
  const now = new Set();
  for (const t of things.values()) {
    const { d, object } = t;
    t.t += delta;
    const mine = carrying() === t.carry;
    const other = d.held && !mine ? state.remotePlayers.get(d.held) : null;
    if (d.held) now.add(d.held);
    if (other) {
      const yaw = other.group.rotation.y;
      v.copy(other.group.position);
      v.x += Math.sin(yaw) * 2.6;
      v.z += Math.cos(yaw) * 2.6;
      v.y += 5.4;
      if (t.t < 0.8 || t.fly) object.position.lerp(v, 1 - Math.exp(-delta * 9)); else object.position.copy(v);
      object.rotation.y = yaw;
    }
    if (t.fly) {
      // carry.js would snatch it; this gives it the arc of something swung in on a line.
      const k = Math.min(1, t.t / 0.8);
      const holder = mine ? body.pos : other?.group.position;
      const yaw = mine ? body.heading : other?.group.rotation.y ?? 0;
      if (holder) {
        v.set(holder.x + Math.sin(yaw) * 2.6, holder.y + 5.4, holder.z + Math.cos(yaw) * 2.6);
        object.position.lerpVectors(t.fly, v, k * k * (3 - 2 * k));
        object.position.y += Math.sin(k * Math.PI) * 3.4;
      }
      if (k >= 1 || !holder) t.fly = null;
    }
    const far = Math.hypot(object.position.x - x, object.position.z - z) > DRAW;
    object.visible = !far;
    if (far) continue;
    pose(t, delta);
    if (mine && d.k === 'collar') collar = true;
  }
  for (const id of new Set([...full, ...now])) cradle(id === state.localPlayerId ? state.avatar : state.remotePlayers.get(id)?.avatar, now.has(id));
  full = now;
  walkDog(delta, collar);
  updateLeaving(delta);
  finish(delta);
  show(delta);
}

function pose(/** @type {Thing} */ t, /** @type {number} */ delta) {
  const { d, inner } = t;
  if (!t.fish) {
    t.lost?.update?.(delta, env.shaderTime + d.id, env.night);
    // Up in your hands, and turned so you can see it yourself.
    inner.position.y = d.held && /** @type {import('./lost.js').Lost} */ (t.lost).height < 3 ? 1.2 : 0;
    inner.rotation.y = d.held && ['letter', 'photo'].includes(d.k) ? Math.PI : 0;
    inner.rotation.x = d.held || (d.k === 'photo' && d.on) || !['letter', 'photo'].includes(d.k) ? 0 : -0.28;
    return;
  }
  if (d.on) t.fish.load(delta);
  const wet = !!t.tank;
  if (d.held) {
    // Across your arms, and it doesn't like it. Then it settles.
    inner.position.set(0, 0.8, 0);
    inner.rotation.set(0.35, 0.75, Math.sin(t.t * 9) * 0.12 * Math.exp(-t.t * 0.4));
    const kick = Math.sin(t.t * 1.3 + d.id) > 0.93 ? 1 : 0;
    t.fish.swim(delta, 0.9 * Math.exp(-t.t * 0.9) + kick * 0.7 + 0.08, 0.35);
  } else if (wet) {
    const a = env.shaderTime * 0.5 + d.id;
    inner.position.set(Math.sin(a) * t.size * 0.09, /** @type {THREE.Mesh} */ (t.tank).userData.mid - HELD + Math.sin(a * 1.7) * 0.08, 0);
    inner.rotation.set(0, Math.sin(a * 0.5) * 0.12, 0);
    t.fish.swim(delta, 0.12, 0);
  } else {
    inner.position.set(0, -HELD + t.size * 0.055, 0);
    inner.rotation.set(Math.PI / 2, 0, 0);
    t.fish.swim(delta, Math.sin(t.t * 2.1 + d.id) > 0.8 ? 0.9 : 0.04, 0.3);
  }
}

/** Arms out over something unfinished. */
function finish(/** @type {number} */ delta) {
  if (state.avatar?.emote?.id !== 'broadcast') { armsOut = 0; return; }
  const before = armsOut;
  armsOut += delta;
  if (before > 1.1 || armsOut <= 1.1) return;
  for (const { d, object } of things.values()) {
    if (d.on || !['halfling', 'outline'].includes(d.k)) continue;
    if (d.held === state.localPlayerId || (!d.held && object.position.distanceTo(body.pos) < 15)) { sendNet({ type: 'thing_load', id: d.id }); return; }
  }
}
/** For play tests. */
export const debugThings = { things, apply };
