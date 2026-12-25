// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { home } from './land.js';
import { addInteractable } from './interact.js';
import { carrying } from './carry.js';
import { say, speaking, whisper } from './say.js';
import { addDockButton, dockItems, isTyping, onKey } from './ui.js';
import { playSfx } from './audio.js';
import { SFX } from './audio-sfx.js';
import { sing, strike } from './audio-synth.js';
import { burst } from './fx.js';
import { ring } from './movement-fx.js';
import { groundHeightAt } from './physics.js';
import { arrive } from './player.js';
import { blink, standAt } from './opening.js';
import { npcs } from './npc.js';
import { POCKET_SHAPES, glowingMaterial, halo, trinket } from './trinkets.js';
import { beenTo, foundLost, quests, questsKnown, takePocket } from './quests.js';
import { setUpLost, updateLost } from './lost-things.js';
import { REGIONS, lampOf } from '../shared/land.js';
import { POCKET, POCKET_AT, stopAt } from '../shared/quests.js';

/**
 * Four things in the grass beside your light, and room in your pocket for one. It decides the color of your lamp and who
 * takes to you first, and it does something:
 * the key warms near lost things (lost-things.js) · the cassette plays out loud · the ticket rides the tram that isn't
 * running · the sample finishes something for you, once (notebook.js).
 */

const REACH = 5.2;
const HOVER = 1.5;
/** How far off neighbors stop to listen. */
const EARSHOT = 60;
const TAPE_SECONDS = 8;
const TAPE_REST = 9.5;
const STOP_AT = { x: 93, y: 1.5, z: 97.6 };
const PLACE_NAMES = /** @type {Record<string, string>} */ ({ NEON_WARD: 'The Neon Ward.', COLD_STORAGE: 'Cold Storage.', CHIP_MESA: 'Chip Mesa.', DEFAULT: 'Default. End of the line.' });

/** @type {Record<string, { group: THREE.Group, gone: number, y: number }>} */
const things = {};
let out = false;
let tapeRest = 0;
let sinceLook = 0;
let nudged = false;

SFX.tape = {
  seconds: TAPE_SECONDS + 1.4, gain: 0.34, send: 0.34, range: 260, jitter: 0,
  make(o) {
    const beat = TAPE_SECONDS / 16;
    const keys = [[1, 1, 1], [2, 0.28, 0.6], [3, 0.09, 0.4]];
    // Four bars of something you nearly know.
    const tune = [['E4', 0, 1.5], ['G4', 1.5, 0.5], ['A4', 2, 1.5], ['G4', 3.5, 0.5], ['E4', 4, 1], ['D4', 5, 1], ['C4', 6, 2], ['D4', 8, 1.5], ['E4', 9.5, 0.5], ['G4', 10, 1], ['E4', 11, 1], ['D4', 12, 1.5], ['C4', 13.5, 0.5], ['A3', 14, 2]];
    for (const [f, at, long] of tune) strike(o, { f: String(f), at: Number(at) * beat, gain: 0.34, decay: 0.32 + Number(long) * 0.22, attack: 0.006, partials: keys });
    for (const [f, at] of [['A2', 0], ['E3', 2], ['F2', 4], ['C3', 6], ['G2', 8], ['D3', 10], ['A2', 12], ['E3', 14]]) sing(o, { f: String(f), at: Number(at) * beat, gain: 0.17, attack: 0.03, hold: beat * 1.3, decay: 0.2, harmonics: [1, 0.35, 0.12] });
    for (const [chord, at] of /** @type {Array<[string[], number]>} */ ([[['C4', 'E4'], 1], [['C4', 'E4'], 3], [['A3', 'C4'], 5], [['G3', 'C4'], 7], [['B3', 'D4'], 9], [['B3', 'D4'], 11], [['C4', 'E4'], 13], [['A3', 'C4'], 15]])) {
      for (const f of chord) strike(o, { f, at: at * beat, gain: 0.1, decay: 0.25, attack: 0.004, partials: keys });
    }
  },
};

// ── Choosing ──────────────────────────────────────────────────

const choosing = () => questsKnown() && home.lot >= 0 && !quests().pocket;

function lay() {
  const want = choosing();
  if (want === out) return;
  out = want;
  for (const [id, t] of Object.entries(things)) {
    const [dx, dz] = POCKET_AT[id];
    const { x, z } = lampOf(Math.max(0, home.lot));
    t.y = groundHeightAt(x + dx, z + dz, 8) + HOVER;
    t.group.position.set(x + dx, t.y, z + dz);
    if (want) t.gone = 0;
    t.group.visible = want || t.gone > 0;
  }
}

/** Pick it up, turn it over. It's for good, so nothing's taken until you say so. */
function lookAt(/** @type {keyof typeof POCKET} */ id) {
  const it = POCKET[id];
  say('', [`${it.name}. ${it.does}`, 'There’s room in your pocket for one of these. The others won’t wait.'], {
    hush: true, at: things[id].group.position, reach: 14,
    answers: [{ id: 'take', say: `${it.take}.` }, { id: 'leave', say: 'Put it back.' }],
    onAnswer: (a) => { if (a === 'take') take(id); },
  });
}
function take(/** @type {keyof typeof POCKET} */ id) {
  const { x, y, z } = things[id].group.position;
  for (const [other, t] of Object.entries(things)) t.gone = other === id ? 0.35 : 1.6;
  if (!takePocket(id)) return;
  burst({ position: { x, y, z }, count: 26, color: [Number(`0x${POCKET[id].lamp.slice(1)}`), 0xfff1d8], speed: 9, size: 0.4, life: 0.9, spread: 0.8, gravity: 4 });
  setTimeout(() => whisper(POCKET[id].first), 10_500);
}

// ── The cassette ──────────────────────────────────────────────

/** People stop what they're doing. */
function heard(/** @type {{ x: number, y: number, z: number }} */ at) {
  for (const n of npcs()) {
    const p = n.group.position;
    if (Math.hypot(p.x - at.x, p.z - at.z) < EARSHOT) n.listen(TAPE_SECONDS, at);
  }
}
function play(/** @type {{ x: number, y: number, z: number }} */ at) {
  playSfx('tape', { position: { x: at.x, y: at.y + 6, z: at.z } });
  for (let i = 0; i < 4; i++) setTimeout(() => ring(at, { radius: 9 + i * 2, strength: 0.45, color: 0xffb3a8 }), i * (TAPE_SECONDS / 4) * 1000);
  heard(at);
}
function pressPlay() {
  if (quests().pocket !== 'tape' || tapeRest > 0 || !state.player) return;
  tapeRest = TAPE_REST;
  sendNet({ type: 'tape' });
  play(state.player.position);
}

// ── The ticket ────────────────────────────────────────────────

function showTicket() {
  const been = quests().been.filter((id) => PLACE_NAMES[id]);
  const at = STOP_AT;
  if (!been.length) {
    say('', ['The ticket says: any stop you’ve already walked to.', 'So far, that’s this one.'], { hush: true, at, reach: 20 });
    return;
  }
  say('', 'You hold the ticket up. Something hums in the wire that isn’t there.', {
    hush: true, at, reach: 20,
    answers: [...been.map((id) => ({ id, say: PLACE_NAMES[id] })), { id: 'home', say: 'Home.' }, { id: '', say: 'Not today.' }],
    onAnswer: (id) => {
      if (!id) return;
      playSfx('given');
      blink(() => {
        if (id === 'home') return standAt(home.lot);
        const s = stopAt(id);
        arrive(s.x, s.z, s.heading);
      });
    },
  });
}

export function initPocket() {
  for (const id of /** @type {(keyof typeof POCKET)[]} */ (Object.keys(POCKET))) {
    const group = new THREE.Group();
    const mesh = trinket(POCKET_SHAPES[id]());
    mesh.material = glowingMaterial();
    mesh.castShadow = false;
    mesh.position.y = -1.2;
    mesh.rotation.z = 0.12;
    const glow = halo(POCKET[id].lamp, 7);
    /** @type {THREE.SpriteMaterial} */ (glow.material).opacity = 0.34;
    group.add(mesh, glow);
    group.visible = false;
    state.scene?.add(group);
    things[id] = { group, gone: 0, y: 0 };
    addInteractable({
      position: group.position, radius: REACH, label: `Look at ${POCKET[id].name.toLowerCase()}`,
      enabled: () => out && !carrying(), onInteract: () => lookAt(id),
    });
  }
  for (const e of ['quests', 'land:ready']) on(e, lay);
  addInteractable({ position: STOP_AT, radius: 9, label: 'Show your ticket', enabled: () => quests().pocket === 'ticket' && !carrying(), onInteract: showTicket });

  const button = () => {
    if (quests().pocket === 'tape' && !dockItems.has('tape')) addDockButton({ id: 'tape', icon: '', label: 'Play the cassette', onClick: pressPlay });
  };
  on('quests', button);
  onKey('KeyV', () => { if (!state.buildMode && !isTyping() && !speaking()) pressPlay(); });
  onNet('tape', ({ id }) => {
    const r = state.remotePlayers.get(id);
    if (r) play(r.group.position);
  });
  setUpLost(foundLost);
}

export function updatePocket(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p) return;
  tapeRest = Math.max(0, tapeRest - delta);
  const t = performance.now() / 1000;
  let i = 0;
  for (const thing of Object.values(things)) {
    i++;
    if (!thing.group.visible) continue;
    thing.group.position.y = thing.y + Math.sin(t * 1.1 + i * 1.7) * 0.14;
    thing.group.rotation.y = 0.35 * Math.sin(t * 0.6 + i * 2.1);
    if (out) continue;
    // Chosen, or not: into a pocket, or back into the ground.
    thing.gone = Math.max(0, thing.gone - delta);
    const k = Math.min(1, thing.gone / 0.35);
    thing.group.scale.setScalar(Math.max(0.001, k));
    thing.group.visible = thing.gone > 0;
  }
  updateLost(delta, p);
  sinceLook += delta;
  if (sinceLook < 0.6) return;
  sinceLook = 0;
  if (out && !nudged && !speaking() && state.gameState === 'EXPLORING' && Math.hypot(things.tape.group.position.x - p.x, things.tape.group.position.z - p.z) < 30) {
    nudged = true;
    whisper('Four things in the grass. They weren’t there before the light was.');
  }
  for (const [id, r] of Object.entries(REGIONS)) {
    if (questsKnown() && !quests().been.includes(id) && Math.hypot(r.x - p.x, r.z - p.z) < r.r) beenTo(id);
  }
}
