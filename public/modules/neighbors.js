// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { env } from './env.js';
import { home, lots } from './land.js';
import { patchLoad } from './load-field.js';
import { addBox } from './physics.js';
import { addBroadcastTarget } from './broadcast.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { hiss, strike } from './audio-synth.js';
import { blanket, doorBell, madeDoor, mikaHouse, oldDoor, ozHouse, perfectDoor, quilt } from './neighbors-houses.js';
import { createNpc } from './npc.js';
import { CAST, SCENES } from './npc-cast.js';
import { ending, flag, setFlag } from './story.js';
import { streetAt } from './quests.js';
import { LOTS } from '../shared/land.js';

/**
 * The houses either side of every lit lot, and the two people who live beside yours.
 *
 * The moment this file exists for: you hold your arms out near a dark house, its windows come on one at a time, and
 * somebody who has been in there for eleven years comes outside to look. `lightNeighbor(id)` starts it; power can call
 * that too, once a mast reaches next door.
 */

/** Everyone else's street is only drawn this near, nearest first. */
const VISIBLE = 900;
const MAX_LOTS = 24;
/** A broadcast this close to a dark house reaches it. */
const REACH = 112;
const WARM = new THREE.Color(1.0, 0.7, 0.4);
/** Oz's is dimmer: his door is pale and close to the bulb. */
const PORCH_LIGHT = { mika: 190, oz: 70 };

/** Where each house stands on its segment of street. @type {Record<string, (l: import('../shared/land.js').LotFrame) => { x: number, z: number }>} */
const PLACE = {
  mika: (l) => ({ x: l.minX + 64, z: l.z + 27 }),
  oz: (l) => ({ x: l.minX + 256, z: l.z + 32 }),
};
/** @typedef {'mika' | 'oz'} Who */
const BOTH = /** @type {Who[]} */ (['mika', 'oz']);

/**
 * @typedef {Object} Home - one kind of house, drawn on many lots
 * @property {import('./neighbors-houses.js').House} plan
 * @property {THREE.InstancedMesh[]} shells
 * @property {THREE.InstancedMesh} panes
 * @property {THREE.InstancedMesh[]} grays - the same house after somebody else has seen to it
 * @property {THREE.InstancedMesh} doors - everyone else's
 * @property {THREE.Mesh} door - yours
 * @property {THREE.PointLight} light
 * @property {number[]} glow - each of your neighbor's windows, 0 to 1
 * @property {number[]} goal
 * @property {number} ajar
 * @property {number} ajarGoal
 * @property {number} figure - where someone is walking behind the glass, or NaN
 * @property {import('./npc.js').Npc | null} person
 */
/** @type {Record<Who, Home>} */
const homes = /** @type {any} */ ({});

/**
 * What hangs in Mika's doorway once someone has done something about the draft, by answer (shared/quests.js).
 * `over`: hung beside the blanket, not in place of it.
 * @typedef {{ geometry: THREE.BufferGeometry, material: THREE.Material, cloth: boolean, over?: boolean, elsewhere: THREE.InstancedMesh }} Leaf
 * @type {Record<string, Leaf>}
 */
const leaves = {};
/** The blanket, whatever has happened to it since. @type {{ geometry: THREE.BufferGeometry, material: THREE.Material }} */
let first;
/** Your Mika's bell. @type {THREE.Mesh} */
let ringer;
/** Whether what's in her doorway is cloth, and is drawn aside, or swings. */
let cloths = true;

let sinceSort = 1;
let sinceHint = 0;
let playing = false;
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const tint = new THREE.Color();

SFX.window = {
  seconds: 1.6, gain: 0.3, send: 0.35, range: 190,
  make(o) {
    hiss(o, { f: 2600, q: 1.4, gain: 0.35, attack: 0.001, decay: 0.006 });
    strike(o, { f: 'D4', at: 0.05, gain: 0.55, decay: 0.55, attack: 0.03, partials: [[1, 1, 1], [2, 0.22, 0.6], [3, 0.08, 0.4]] });
    strike(o, { f: 'A3', at: 0.05, gain: 0.3, decay: 0.7, attack: 0.05, partials: [[1, 1, 1], [2, 0.1, 0.5]] });
  },
};
SFX.trying = {
  seconds: 2.7, gain: 0.26, send: 0.3, range: 320, jitter: 0.03,
  make(o) {
    for (const at of [0, 0.34, 0.62, 2.35]) hiss(o, { at, f: 3400, q: 2, gain: 0.3, attack: 0.001, decay: 0.005 });
    strike(o, { f: 'A3', at: 0.62, gain: 0.4, decay: 0.9, attack: 0.05, partials: [[1, 1, 1], [2, 0.18, 0.7], [3, 0.05, 0.5]] });
    strike(o, { f: 'D4', at: 0.7, gain: 0.16, decay: 0.7, attack: 0.08, partials: [[1, 1, 1]] });
  },
};
SFX.blanket = {
  seconds: 0.8, gain: 0.2, send: 0.15, range: 90, jitter: 0.05,
  make(o) { hiss(o, { f: 500, to: 1500, q: 0.7, attack: 0.16, hold: 0.1, decay: 0.09 }); },
};

// -- Glass, with a room behind it --

function paneMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x0b0f13, roughness: 0.08, metalness: 0.2 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aRoom;
        varying vec4 vRoom; varying vec2 vPane; varying vec2 vHalf; varying vec3 vRay;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRoom = aRoom;
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        vHalf = size * 0.5;
        vPane = position.xy * size;
        vec3 there = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        vRay = vec3(dot(there, instanceMatrix[0].xyz / size.x), dot(there, instanceMatrix[1].xyz / size.y), dot(there, instanceMatrix[2].xyz));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vRoom; varying vec2 vPane; varying vec2 vHalf; varying vec3 vRay;
        // x: glow, y: seed, z: where someone stands (99: nobody), w: how much like everyone else's it is
        vec3 roomBehind() {
          vec3 d = normalize(vRay);
          d.z = min(d.z, -0.03);
          vec2 room = vHalf + vec2(3.0, 2.4);
          const float DEPTH = 10.0;
          vec2 side = (sign(d.xy) * room - vPane) / d.xy;
          float back = DEPTH / -d.z;
          float t = min(back, min(side.x, side.y));
          vec3 hit = vec3(vPane, 0.0) + d * t;
          float s = mix(vRoom.y, 0.5, vRoom.w);
          vec3 wall = mix(vec3(0.62, 0.46, 0.3), vec3(0.5, 0.5, 0.42), s);
          if (t == back) {
            vec2 f = abs(hit.xy - vec2((s - 0.5) * 5.0, 1.0)) - vec2(1.3, 1.0);
            if (max(f.x, f.y) < 0.0) wall *= max(f.x, f.y) > -0.2 ? 0.25 : 0.55 + 0.5 * s;
            wall *= hit.y < -room.y + 3.4 && abs(hit.x + (s - 0.5) * 7.0) < 2.6 ? 0.32 : 1.0; // a dresser
          } else if (t == side.y) wall *= d.y < 0.0 ? vec3(0.42, 0.33, 0.26) : vec3(1.05);
          vec3 lamp = vec3((0.5 - s) * 4.0, room.y - 2.2, -5.0);
          float near = distance(hit, lamp);
          vec3 c = wall * (1.6 / (1.0 + near * near * 0.055));
          // The bulb's shade.
          vec3 toLamp = lamp - vec3(vPane, 0.0);
          float miss = length(toLamp - d * dot(toLamp, d));
          c += vec3(1.0, 0.85, 0.6) * smoothstep(0.75, 0.45, miss) * 1.8;
          // Somebody crossing the room.
          vec2 p = vPane + d.xy * (3.4 / -d.z) - vec2(vRoom.z, 0.0);
          float head = length((p - vec2(0.0, 1.0)) / vec2(0.72, 0.95));
          float body = length(max(abs(p - vec2(0.0, -4.0)) - vec2(0.7, 3.2), 0.0)) - 0.7;
          c *= mix(0.05, 1.0, smoothstep(0.0, 0.25, min(head - 1.0, body)));
          // Curtains, drawn back.
          float edge = abs(vPane.x) / vHalf.x;
          float hem = 0.7 + s * 0.12 + 0.05 * vPane.y / vHalf.y;
          vec3 fabric = mix(vec3(0.75, 0.5, 0.32), vec3(0.52, 0.46, 0.38), s) * (0.55 + 0.25 * sin(vPane.x * 9.0));
          return mix(c, fabric, smoothstep(hem, hem + 0.03, edge));
        }`)
      .replace('#include <emissivemap_fragment>', `
        vec3 room = roomBehind();
        vec3 same = vec3(1.0, 0.93, 0.86) * (0.8 + 0.2 * room.g);
        totalEmissiveRadiance += mix(room * vec3(1.3, 0.84, 0.46), same, vRoom.w * 0.75) * vRoom.x * 3.6;`);
  };
  mat.customProgramCacheKey = () => 'neighbor-pane';
  return patchLoad(mat);
}

// -- Setting up --

export function initNeighbors() {
  const pane = paneMaterial();
  const cloth = patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, side: THREE.DoubleSide }));
  const gloss = patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22 }));
  for (const who of BOTH) {
    const plan = who === 'mika' ? mikaHouse() : ozHouse();
    const shells = plan.parts.map(({ geometry, material }) => stamp(geometry, material, MAX_LOTS));
    const glass = new THREE.PlaneGeometry(1, 1);
    glass.setAttribute('aRoom', new THREE.InstancedBufferAttribute(new Float32Array(MAX_LOTS * plan.windows.length * 4), 4));
    const leaf = who === 'mika' ? blanket(plan.door.w + 0.2, plan.door.h + 0.1) : perfectDoor(plan.door.w, plan.door.h - 0.1);
    const skin = who === 'mika' ? cloth : gloss;
    const door = new THREE.Mesh(leaf, skin);
    door.castShadow = door.receiveShadow = true;
    door.visible = false;
    const light = new THREE.PointLight(WARM, 0, 60, 1.7);
    state.scene?.add(door, light);
    // One gray, for everything there was. Nothing's broken.
    const even = patchLoad(new THREE.MeshStandardMaterial({ color: 0xaeb2b6, roughness: 0.55, side: THREE.DoubleSide }));
    homes[who] = {
      plan, shells, door, grays: plan.parts.map(({ geometry }) => stamp(geometry, even, MAX_LOTS)), light, panes: stamp(glass, pane, MAX_LOTS * plan.windows.length), doors: stamp(leaf, skin, MAX_LOTS),
      glow: plan.windows.map(() => 0), goal: plan.windows.map(() => 0), ajar: 0, ajarGoal: 0, figure: NaN, person: null,
    };
    homes[who].panes.castShadow = false;
    addBroadcastTarget({
      get position() { const at = spotOf(who, who === 'mika' ? 'path' : 'path'); return { x: at.x, y: 0, z: at.z + 6 }; },
      radius: 34, label: 'Hold', enabled: () => dark(who) && !playing, onDone: () => {},
    });
  }
  {
    const { w, h } = homes.mika.plan.door;
    first = { geometry: homes.mika.door.geometry, material: cloth };
    const leaf = (/** @type {THREE.BufferGeometry} */ geometry, /** @type {THREE.Material} */ skin, /** @type {boolean} */ hangs, over = false) =>
      ({ geometry, material: skin, cloth: hangs, over, elsewhere: stamp(geometry, skin, MAX_LOTS) });
    leaves.blanket = leaf(quilt(w + 0.2, h + 0.1), cloth, true);
    leaves.door = leaf(madeDoor(w, h - 0.1), cloth, false);
    leaves.bell = leaf(doorBell(w, h), gloss, true, true);
    leaves.free = leaf(perfectDoor(w, h - 0.1), gloss, false);
    ringer = new THREE.Mesh(leaves.bell.geometry, gloss);
    ringer.visible = false;
    ringer.castShadow = true;
    state.scene?.add(ringer);
  }
  for (const e of ['quests', 'street']) on(e, () => { if (home.lot >= 0) hangDoor(); sinceSort = 1; });
  // Anywhere near enough counts, wherever you were standing and whatever else it did.
  on('broadcast:done', ({ x, z }) => {
    if (!home.lit || playing) return;
    const who = BOTH.filter(dark).map((w) => ({ w, d: Math.hypot(at(w).x - x, at(w).z - z) })).filter(({ d }) => d < REACH).sort((a, b) => a.d - b.d)[0];
    if (who) lightNeighbor(who.w);
  });
  on('land:ready', settle);
  on('lamp:lit', () => setTimeout(settle, 60));
  on('story:ready', settle);
  on('story:beat', ({ id }) => { if (id.startsWith('end_')) afterwards(); });
}

/** @param {THREE.BufferGeometry} geometry @param {THREE.Material} material @param {number} max */
function stamp(geometry, material, max) {
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  mesh.count = 0;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false; // chosen by distance around the player
  state.scene?.add(mesh);
  return mesh;
}

/** Middle of a neighbor's house on your own street. */
const at = (/** @type {Who} */ who, i = home.lot) => PLACE[who](LOTS[Math.max(0, i)]);

/** A named spot by your neighbor's house, in the world. @param {Who} who @param {string} name */
export function spotOf(who, name) {
  const { x, z } = at(who);
  const s = homes[who].plan.spots[name];
  return { x: x + s.x, y: s.y, z: z + s.z, heading: s.heading };
}

const dark = (/** @type {Who} */ who) => home.lit && home.lot >= 0 && !flag(`${who}_lit`) && (who === 'mika' || flag('mika_lit'));

/** Bring your street up to date with your story: who's awake, which doors hang where. */
function settle() {
  if (home.lot < 0) return;
  sinceSort = 1;
  for (const who of BOTH) {
    const h = homes[who];
    const { door } = h.plan;
    const { x, z } = at(who);
    h.door.position.set(x + door.x - door.w / 2 - (who === 'mika' ? 0.1 : 0), door.y, z + door.z + (who === 'mika' ? 0.45 : -0.15));
    h.door.visible = home.lit;
    hangLight(who);
    if (flag(`${who}_lit`) && !playing) {
      h.goal.fill(1);
      moveIn(who);
    }
  }
  hangDoor();
  // He never sleeps, so one of his windows was on all along.
  if (home.lit) homes.oz.goal[5] = Math.max(homes.oz.goal[5], 0.3);
  if (ending()) afterwards();
}

/** What you did about her door. After the ending the story has the last word on doors. */
function hangDoor() {
  const { door } = homes.mika;
  const how = ending();
  const leaf = leaves[streetAt(home.lot).door ?? ''];
  if (!how) {
    const { geometry, material } = leaf && !leaf.over ? leaf : first;
    door.geometry = geometry;
    door.material = material;
    cloths = !leaf || leaf.cloth;
    door.scale.set(1, 1, 1);
    door.rotation.set(0, 0, 0);
  } else cloths = false;
  ringer.visible = home.lit && how !== 'finish' && !!leaf?.over;
  const { x, z } = at('mika');
  const { door: frame } = homes.mika.plan;
  ringer.position.set(x + frame.x - frame.w / 2, frame.y, z + frame.z + 0.2);
}

/** Over the front door, once it works. */
function hangLight(/** @type {Who} */ who) {
  const { door } = homes[who].plan;
  const { x, z } = at(who);
  homes[who].light.position.set(x + door.x - 1.5, door.y + 9.6, z + door.z + 7.5);
}

/** Put them in their day. @param {Who} who */
function moveIn(who) {
  const h = homes[who];
  if (h.person || home.lot < 0) return h.person;
  const s = (/** @type {string} */ name) => spotOf(who, name);
  const step = s('step');
  h.person = createNpc({
    id: who, position: step, heading: 0,
    routine: who === 'mika'
      ? [
        { from: 0, at: s('chair'), via: [step], heading: 0, pose: 'sitMug' },
        { from: 0.12, at: s('radio'), via: [step], heading: Math.PI, pose: 'tinker' },
        { from: 0.3, at: s('path'), via: [step], heading: 0.35, pose: 'mug' },
        { from: 0.43, at: s('rail'), via: [step], heading: 0.3, pose: 'mug' },
        { from: 0.6, at: s('chair'), via: [step], heading: 0, pose: 'sitMug' },
        { from: 0.86, at: s('chair'), via: [step], heading: 0, pose: 'sleep' },
      ]
      : [
        { from: 0, at: step, via: [s('path')], heading: 0, pose: 'write' },
        { from: 0.18, path: [s('edge'), s('corner'), s('path')], stay: 16, pose: 'write' },
        { from: 0.42, at: step, via: [s('path')], heading: -0.2, pose: 'behindBack' },
        { from: 0.55, at: s('edge'), via: [s('path')], heading: 0.4, pose: 'lookUp' },
      ],
  });
  return h.person;
}

// -- The scene --

/** @type {Array<{ left: number, done: (v?: unknown) => void }>} */
const waits = [];
const wait = (/** @type {number} */ seconds) => new Promise((done) => { waits.push({ left: seconds, done }); });

/**
 * Power reaches a neighbor for the first time. Safe to call twice.
 * @param {Who} who
 */
export async function lightNeighbor(who) {
  if (playing || !home.lit || !setFlag(`${who}_lit`)) return;
  playing = true;
  homes[who].goal[HINT[who]] = 0;
  hangLight(who);
  try {
    await (who === 'mika' ? wakeMika() : wakeOz());
  } finally {
    playing = false;
    const p = homes[who].person;
    if (p) { p.busy = false; p.watching = null; }
  }
}

function lightWindow(/** @type {Who} */ who, /** @type {number} */ i, pitch = 1) {
  const h = homes[who];
  const w = h.plan.windows[i];
  h.goal[i] = 1;
  const { x, z } = at(who);
  playSfx('window', { position: { x: x + w.x, y: w.y, z: z + w.z }, pitch });
}

/**
 * A place on the way from `from` to the player where the player's own back isn't in front of them.
 * @param {{ x: number, z: number }} from @param {number} gap - how far from the player to stop
 */
function clearSpot(from, gap) {
  const p = state.player?.position;
  if (!p || !state.camera) return from;
  const c = state.camera.position;
  const away = Math.atan2(from.x - p.x, from.z - p.z);
  const sight = Math.atan2(p.x - c.x, p.z - c.z);
  let best = from;
  let least = Infinity;
  for (let a = -1.5; a <= 1.5; a += 0.15) {
    const x = p.x + Math.sin(away + a) * gap;
    const z = p.z + Math.cos(away + a) * gap;
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(x - c.x, z - c.z) - sight), Math.cos(Math.atan2(x - c.x, z - c.z) - sight)));
    // About a sixth of the screen to one side, and as little of a detour as that takes.
    const cost = Math.abs(off - 0.24) * 6 + Math.abs(a);
    if (cost < least) { least = cost; best = { x, z }; }
  }
  return best;
}

async function wakeMika() {
  const h = homes.mika;
  const mika = /** @type {import('./npc.js').Npc} */ (moveIn('mika'));
  const { x, z } = at('mika');
  mika.busy = true;
  mika.glances = false;
  mika.place(spotOf('mika', 'inside'), 0);
  mika.group.visible = false;
  mika.load();
  // Nothing. Then the attic, as if the house had to think about it. Then, faster, everything.
  const notes = [0.75, 1, 1.125, 1.5, 1.6875];
  for (const [i, gap] of [1.3, 1.25, 0.9, 0.62, 0.5].entries()) {
    await wait(gap);
    lightWindow('mika', i, notes[i]);
  }
  await wait(0.7);
  for (let t = 0; t < 1; t += 0.034) { // somebody, going from room to room
    h.figure = THREE.MathUtils.lerp(-16, 4, t);
    await wait(0.08);
  }
  h.figure = NaN;
  mika.pose('stand');
  await wait(0.35);
  h.ajarGoal = 1;
  playSfx('blanket', { position: { x: x + 7, y: 8, z: z + 10 } });
  await wait(0.3);
  await mika.walkTo(spotOf('mika', 'step'));
  await wait(0.5);
  const path = spotOf('mika', 'path');
  await mika.walkTo({ x: path.x, z: path.z - 4 });
  h.ajarGoal = 0;
  const p = state.player?.position;
  if (p && Math.hypot(p.x - path.x, p.z - path.z) > 16) await mika.walkTo(clearSpot(path, Math.max(15, Math.hypot(p.x - path.x, p.z - path.z) * 0.75)));
  // Out on the grass, looking back at a house with its lights on.
  mika.face({ x: x - 2, z });
  mika.watching = { x: x - 3, y: 21, z };
  await wait(2.6);
  mika.watching = null;
  mika.pose('hands');
  await wait(2.2);
  const player = state.player?.position;
  mika.pose('stand');
  if (player && mika.distance > 17 && mika.distance < 90) await mika.walkTo(clearSpot(mika.group.position, 13));
  if (player) mika.face(player);
  mika.glances = true;
  mika.watching = player ?? null;
  await wait(1.1);
  await new Promise((done) => mika.say(SCENES.mikaLights, { auto: true, reach: 130, onDone: () => done(0), onLeave: () => done(0) }));
  await wait(1.2);
}

async function wakeOz() {
  const h = homes.oz;
  const oz = /** @type {import('./npc.js').Npc} */ (moveIn('oz'));
  oz.busy = true;
  oz.place(spotOf('oz', 'inside'), 0);
  oz.load();
  await wait(1.1);
  lightWindow('oz', 5, 0.75);
  h.goal[5] = 0.3;
  await wait(0.9);
  // All at once. He keeps his bulbs in order.
  h.goal.forEach((_, i) => { h.goal[i] = 1; });
  lightWindow('oz', 0, 0.5625);
  await wait(2.2);
  h.ajarGoal = 1; // and not a sound
  await wait(1.5);
  await oz.walkTo(spotOf('oz', 'step'));
  h.ajarGoal = 0;
  await wait(0.5);
  oz.pose('write');
  oz.glances = false;
  await wait(2.6);
  const player = state.player?.position;
  if (player) oz.face(player);
  oz.glances = true;
  oz.watching = player ?? null;
  await wait(1);
  await new Promise((done) => oz.say(SCENES.ozLights, { auto: true, reach: 130, onDone: () => done(0), onLeave: () => done(0) }));
  await wait(1);
}

// -- After the choice --

/** Doors go home, or everyone gets the same one. */
function afterwards() {
  const how = ending();
  if (home.lot < 0 || !how) return;
  const { mika, oz } = homes;
  if (how === 'finish') {
    mika.door.geometry = oz.door.geometry;
    mika.door.material = oz.door.material;
    for (const who of BOTH) {
      const { look } = CAST[who];
      // The coat, the hat and the notebook weren't needed.
      homes[who].person?.wear({ ...look, top: { color: '#8d8f93', sleeves: 'short' }, legs: '#2c3444', shoes: '#d9d9d6', coat: undefined, wear: undefined, prop: undefined });
    }
  } else {
    const old = oldDoor(mika.plan.door.w, mika.plan.door.h - 0.1);
    oz.door.geometry = first.geometry;
    oz.door.material = first.material;
    mika.door.geometry = old.geometry;
    mika.door.material = old.material;
  }
}

// -- Every frame --

/** Which lots to draw, a few times a second. */
function sort() {
  const p = /** @type {THREE.Group} */ (state.player).position;
  if (env.staged) return []; // not in the opening picture
  const shown = new Set(lots.keys());
  if (home.lit && home.lot >= 0) shown.add(home.lot);
  return [...shown].map((i) => ({ i, d: Math.hypot(LOTS[i].x - p.x, LOTS[i].z - p.z) }))
    .filter(({ d }) => d < VISIBLE).sort((a, b) => a.d - b.d).slice(0, MAX_LOTS).map(({ i }) => i);
}

/** @type {Set<number>} */
const solid = new Set();
/** @type {number[]} */
let shown = [];

function place() {
  shown = sort();
  for (const who of BOTH) {
    const h = homes[who];
    const { windows, door, solid: walls } = h.plan;
    let leaf = 0;
    let bright = 0;
    let gone = 0;
    /** @type {Record<string, number>} */
    const hung = {};
    shown.forEach((i, n) => {
      const street = streetAt(i);
      // Free things take from Oz's side first. He'd say that's about right.
      const gray = (street.gray ?? 0) > (who === 'oz' ? 0 : 1);
      const { x, z } = at(who, i);
      m.makeTranslation(x, 0, z);
      // Same plans, different paint: the owner's street keeps the original.
      const r = Math.sin(i * 12.9898 + (who === 'oz' ? 4 : 0)) * 0.5 + 0.5;
      tint.setHSL(0.07 + r * 0.5, i === home.lot ? 0 : 0.12, i === home.lot ? 1 : 0.82 + r * 0.14);
      if (gray) {
        for (const s of h.grays) s.setMatrixAt(gone, m);
        gone++;
      } else {
        for (const s of h.shells) {
          s.setMatrixAt(bright, m);
          s.setColorAt(bright, tint);
        }
        bright++;
      }
      windows.forEach((w, k) => {
        m.compose(_v.set(x + w.x, w.y, z + w.z), q.setFromAxisAngle(UP, w.turn ?? 0), _s.set(w.w, w.h, 1));
        h.panes.setMatrixAt(n * windows.length + k, m);
      });
      if (i !== home.lot) {
        m.makeTranslation(x + door.x - door.w / 2, door.y, z + door.z + (who === 'mika' ? 0.45 : -0.15));
        const own = who === 'mika' ? leaves[street.door ?? ''] : undefined;
        if (own) own.elsewhere.setMatrixAt((hung[street.door ?? ''] = (hung[street.door ?? ''] ?? 0) + 1) - 1, m);
        if (!own || own.over) h.doors.setMatrixAt(leaf++, m);
      }
      if (solid.has(i * 2 + (who === 'oz' ? 1 : 0))) return;
      solid.add(i * 2 + (who === 'oz' ? 1 : 0));
      for (const b of walls) addBox({ minX: x + b.minX, maxX: x + b.maxX, minZ: z + b.minZ, maxZ: z + b.maxZ, minY: -1, maxY: b.maxY });
    });
    for (const s of h.shells) {
      s.count = bright;
      s.instanceMatrix.needsUpdate = true;
      if (s.instanceColor) s.instanceColor.needsUpdate = true;
    }
    for (const s of h.grays) {
      s.count = gone;
      s.instanceMatrix.needsUpdate = true;
    }
    if (who === 'mika') {
      for (const [answer, { elsewhere }] of Object.entries(leaves)) {
        elsewhere.count = hung[answer] ?? 0;
        elsewhere.instanceMatrix.needsUpdate = true;
      }
    }
    h.panes.count = shown.length * windows.length;
    h.panes.instanceMatrix.needsUpdate = true;
    h.doors.count = leaf;
    h.doors.instanceMatrix.needsUpdate = true;
  }
}

/** Glow of someone else's window: on after dusk, some earlier than others, some not at all tonight. */
function elsewhere(/** @type {number} */ i, /** @type {number} */ k) {
  const s = Math.abs(Math.sin(i * 7.13 + k * 3.7) * 43.7) % 1;
  return THREE.MathUtils.smoothstep(Math.max(env.night, env.golden * 0.7), s * 0.7, s * 0.7 + 0.12) * (s > 0.86 ? 0 : 1);
}

function glowUp(/** @type {number} */ delta) {
  const same = ending() === 'finish' ? 1 : 0;
  // By day the rooms are lit too; there's just more outside to compare them with.
  const dusk = 0.45 + 0.55 * Math.max(env.night, env.unloaded, env.golden * 0.8);
  for (const who of BOTH) {
    const h = homes[who];
    const room = /** @type {THREE.InstancedBufferAttribute} */ (h.panes.geometry.attributes.aRoom);
    h.glow.forEach((g, k) => {
      // A filament's way up: a stutter, too bright, then steady.
      const rising = h.goal[k] - g;
      h.glow[k] += rising * (1 - Math.exp(-delta * (rising > 0.3 ? 5 : 9)));
    });
    shown.forEach((i, n) => {
      h.plan.windows.forEach((w, k) => {
        const mine = i === home.lot;
        let g = mine ? h.glow[k] : elsewhere(i, k);
        if (mine && h.goal[k] === 1 && g < 0.93) g *= 0.55 + 0.75 * Math.abs(Math.sin(performance.now() / 37) * Math.sin(performance.now() / 91));
        const figure = mine && !Number.isNaN(h.figure) && !w.turn ? h.figure - w.x : 99;
        room.setXYZW(n * h.plan.windows.length + k, g * dusk * (mine ? 1.12 : 0.9), Math.abs(Math.sin(i * 3.1 + k * 5.3)), figure, mine ? same : 0);
      });
    });
    room.needsUpdate = true;
    const lit = flag(`${who}_lit`) ? h.glow.reduce((a, b) => a + b, 0) / h.glow.length : 0;
    h.light.intensity = PORCH_LIGHT[who] * lit ** 2 * dusk;
    h.ajar += (h.ajarGoal - h.ajar) * (1 - Math.exp(-delta * 3.4));
    const cloth = ending() === '' ? who === 'mika' && cloths : who === 'oz';
    if (cloth && !same) {
      h.door.scale.x = 1 - h.ajar * 0.74;
      h.door.scale.z = 1 + h.ajar * 1.4;
      h.door.rotation.x = Math.sin(env.shaderTime * 0.8) * 0.012;
    } else h.door.rotation.y = h.ajar * 1.75;
  }
}

/** One go at coming on: how bright at `t` seconds in. Catches, fails, catches, sags, goes. */
const TRIES = [[0, 0.7], [0.12, 0], [0.34, 0.9], [0.44, 0.25], [0.62, 1], [1.5, 0.8], [2.1, 0.45], [2.35, 0.7], [2.5, 0]];
const TRY_EVERY = 5.4;
let tried = -1;

/**
 * Until someone helps, one bulb next door keeps trying. It's the only warm thing in the dark, you can hear it, and it
 * does better the nearer you are.
 */
function hint(/** @type {number} */ delta) {
  const who = BOTH.find(dark);
  if (!who || playing) { tried = -1; sinceHint = 0; return; }
  const h = homes[who];
  const p = /** @type {THREE.Group} */ (state.player).position;
  const w = h.plan.windows[HINT[who]];
  const { x, z } = at(who);
  const near = 1 - THREE.MathUtils.smoothstep(Math.hypot(x + w.x - p.x, z + w.z - p.z), 40, 130);
  sinceHint += delta;
  // The first go comes soon after the lamp, while you're still looking around.
  const t = (sinceHint + TRY_EVERY - FIRST_TRY) % TRY_EVERY;
  const n = sinceHint < FIRST_TRY ? -1 : Math.floor((sinceHint - FIRST_TRY) / TRY_EVERY);
  let k = 0;
  if (n >= 0) for (const [from, level] of TRIES) if (t >= from) k = level;
  h.goal[HINT[who]] = k * (0.6 + 0.3 * near);
  if (n >= 0 && n !== tried) playSfx('trying', { position: { x: x + w.x, y: w.y, z: z + w.z } });
  tried = n;
  // Its light falls out onto the grass.
  h.light.position.set(x + w.x + Math.sin(w.turn ?? 0) * 6, w.y - 1, z + w.z + Math.cos(w.turn ?? 0) * 6);
  h.light.intensity = HINT_LIGHT * h.glow[HINT[who]] ** 2;
}
/** Which of their windows it is: one that looks at your lamp. */
const HINT = { mika: 2, oz: 2 };
const HINT_LIGHT = 200;
const FIRST_TRY = 2.2;

export function updateNeighbors(/** @type {number} */ delta) {
  if (!state.player) return;
  for (let i = waits.length - 1; i >= 0; i--) {
    waits[i].left -= delta;
    if (waits[i].left <= 0) waits.splice(i, 1)[0].done();
  }
  sinceSort += delta;
  if (sinceSort > 0.5) {
    sinceSort = 0;
    place();
  }
  glowUp(delta);
  hint(delta);
}
