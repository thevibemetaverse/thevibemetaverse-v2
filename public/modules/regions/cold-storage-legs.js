// @ts-check
import * as THREE from 'three';
import { state } from '../state.js';
import { headGeometry } from '../horizon.js';
import { material } from '../materials.js';
import { addInteractable } from '../interact.js';
import { createNpc } from '../npc.js';
import { HEAD as SOL } from '../npc-cast.js';
import { J } from '../avatar-poses.js';
import { playSfx } from '../audio.js';
import { burst } from '../fx.js';
import { say } from '../say.js';
import { ending, finishTalk, flag, nextTalk } from '../story.js';
import { addGlow } from './cold-storage-lights.js';
import { AISLE, CX, FLOOR, GATE, coldHeight, wz } from './cold-storage-plan.js';

/**
 * A small part of Sol that got up. He found some legs, he has a theory about arms, and he'll race you to the lamp at
 * the end of the street and back. He goes when you go. Beating him is the first thing he ever got wrong.
 */

/** Across the yard, from his mark to the lamp, in local v. */
const MARK = GATE.v + 34;
const LAMP = 560;
/** Moving this far toward the lamp counts as going. */
const GO = 4;
/** A little slower than a sprint, so it's close. */
const FAST = 55;
/** Which side he keeps to on the way out; he comes back on the other. */
const LANE = 5;
const HEAD_SIZE = 1.55;
/** He gives up waiting for you to finish. */
const LATE = 14;

const GRAY = '#8f8d89';
/** @type {import('../npc-body.js').Look} */
const LOOK = { cut: 'bald', skin: GRAY, top: { color: GRAY, sleeves: 'long' }, legs: GRAY, shoes: GRAY };

/** Middle of the street at local v. */
function middle(/** @type {number} */ v) {
  for (let i = 1; i < AISLE.length; i++) {
    const [x0, v0] = AISLE[i - 1];
    const [x1, v1] = AISLE[i];
    if (v <= v0 && v >= v1) return x0 + ((x1 - x0) * (v0 - v)) / (v0 - v1 || 1);
  }
  return 0;
}
const at = (/** @type {number} */ v, side = 0) => ({ x: CX + middle(v) + side, z: wz(v) });
const post = at(LAMP);
const home = { ...at(MARK, -LANE), y: FLOOR };

/** @type {import('../npc.js').Npc} */
let sol;
/** @type {'idle' | 'set' | 'race' | 'over'} */
let phase = 'idle';
let talking = false;
let dressed = false;
/** What the race knows: seconds, how much of it he has run, and what you have done. */
const race = { from: 0, time: 0, along: 0, turned: false, you: 0, him: 0 };
let puff = 0;

/** All stone, with his own head on. */
async function dress() {
  const { avatar } = sol;
  if (!avatar?.head || dressed) return;
  dressed = true;
  const geometry = await headGeometry();
  const bone = avatar.bones.find((b) => b.joint === J.HEAD);
  if (!geometry || !bone) return;
  const stone = material('plaster', { local: true, tint: 0xaeb4ba });
  avatar.root.traverse((o) => { if (/** @type {any} */ (o).isSkinnedMesh) /** @type {any} */ (o).material = stone; });
  // The tailor's head folds away into the neck; his goes where it was.
  const tiny = 1e-3;
  bone.node.scale.setScalar(tiny);
  const s = bone.node.getWorldScale(new THREE.Vector3()).x || tiny;
  const head = new THREE.Mesh(geometry, stone);
  head.name = 'sol-small-head';
  head.quaternion.copy(bone.post).invert();
  head.position.set(0, HEAD_SIZE * 0.6, 0.2).applyQuaternion(head.quaternion).divideScalar(s);
  head.scale.setScalar(HEAD_SIZE / s);
  head.castShadow = head.receiveShadow = true;
  bone.node.add(head);
  avatar.armsBack = true;
}

function speak(/** @type {import('../npc-cast.js').Talk | null} */ talk, auto = false, /** @type {() => void} */ then = () => {}) {
  if (!talk) return then();
  talking = true;
  const over = () => { talking = false; };
  say('sol', talk.lines, {
    at: sol.group.position, reach: auto ? 140 : 42, auto, face: auto ? undefined : () => sol.heading,
    onDone: () => { over(); finishTalk(talk); then(); },
    onLeave: () => { over(); if (auto) then(); },
  });
}

function onYourMarks() {
  phase = 'set';
  race.time = 0;
  race.from = Infinity;
  sol.face(0);
  sol.pose('behindBack');
}

/** Down the left, round the lamp, back up the right. */
function course() {
  const out = [];
  for (let v = MARK + 20; v < LAMP - 12; v += 24) out.push(at(v, -LANE));
  for (const [dx, dv] of [[-7, -3], [-5, 6], [0, 9], [5, 6], [7, -3]]) out.push({ x: post.x + dx, z: post.z + dv });
  for (let v = LAMP - 24; v > MARK - 4; v -= 24) out.push(at(v, LANE));
  out.push(at(MARK - 8, LANE));
  return out;
}

function go() {
  phase = 'race';
  Object.assign(race, { time: 0, along: 0, turned: false, you: 0, him: 0 });
  sol.glances = false; // chin up, eyes ahead
  sol.avatar?.kick(1.6);
  sol.pace = (FAST * 0.75) / 2.6;
  playSfx('dust', { position: sol.group.position });
  sol.walkTo(course(), { running: true }).then(() => {
    if (phase === 'race' && !race.him) race.him = race.time;
    sol.face(0);
  });
}

function finish(/** @type {boolean} */ won) {
  phase = 'over';
  sol.glances = true;
  speak(nextTalk(won ? SOL.legsWon : SOL.legsLost), true, () => {
    sol.walkTo(home).then(() => { sol.face(0); phase = 'idle'; });
  });
}

export function buildLegs(/** @type {THREE.Group} */ group) {
  sol = createNpc({ id: 'sol', name: 'Sol Alder', look: LOOK, talk: [], position: home, heading: 0, pose: 'behindBack', quiet: true, onUpdate: dress });
  sol.busy = true;
  sol.away = true;
  addInteractable({
    position: sol.group.position, radius: 13, label: 'Talk',
    enabled: () => phase === 'idle' && !talking && !sol.away && dressed,
    onInteract: () => speak(nextTalk(SOL.legs), false, onYourMarks),
  });
  // The lamp you go round.
  const y = coldHeight(post.x - CX, LAMP);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 11, 8), material('iron', { local: true }));
  pole.position.set(post.x, y + 5.5, post.z);
  pole.castShadow = true;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.1, 1.1) }));
  bulb.position.set(post.x, y + 11.3, post.z);
  group.add(pole, bulb);
  addGlow(post.x, y + 11.3, post.z, 0xffb469, 1, 34);
}

export function updateLegs(/** @type {number} */ delta) {
  if (!sol) return;
  const end = ending();
  sol.away = !flag('head_1') || end === 'finish' || end === 'ask';
  const p = state.player?.position;
  if (sol.away || !p) return;
  const you = p.z - wz(0);
  race.time += delta;
  if (phase === 'set') {
    const near = Math.hypot(p.x - home.x, p.z - home.z);
    if (near > 90 && you < MARK) phase = 'idle'; // thought better of it
    // You may line up wherever you like behind him, or a step in front.
    race.from = Math.min(race.from, Math.max(you, MARK));
    if (you > race.from + GO) go();
    return;
  }
  if (phase !== 'race') return;
  const g = sol.group.position;
  const him = g.z - wz(0);
  if (you > LAMP - 4) race.turned = true;
  if (race.turned && !race.you && you < MARK) race.you = race.time;
  // How far each of you has come, there and back.
  const far = LAMP - MARK;
  const mine = race.turned ? 2 * far - (you - MARK) : you - MARK;
  if (sol.goal) {
    const back = race.along > him;
    race.along = Math.max(race.along, him);
    const his = back && race.along > LAMP - 4 ? 2 * far - (him - MARK) : him - MARK;
    const lead = his - mine;
    // He could be anywhere. He'd rather be just ahead.
    const want = lead > 30 ? FAST * 0.72 : lead < -25 ? FAST * 1.06 : FAST;
    sol.pace = THREE.MathUtils.damp(sol.pace, want / 2.6, 3, delta);
    puff -= delta;
    if (puff < 0) {
      puff = 0.09;
      burst({ position: { x: g.x, y: g.y + 0.4, z: g.z }, color: 0xdfe6ea, count: 3, speed: 5, size: 0.5, life: 0.5 });
    }
  }
  if (race.him || race.you) {
    const won = race.you > 0 && (!race.him || race.you < race.him);
    // Whoever is second gets to finish, unless they've gone home.
    if ((race.him && race.you) || (race.him && race.time - race.him > LATE)) finish(won);
  } else if (race.time > 60) finish(false);
}
