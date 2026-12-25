// @ts-check
import { state } from '../state.js';
import { on } from '../bus.js';
import { addBroadcastTarget } from '../broadcast.js';
import { addInteractable } from '../interact.js';
import { playSfx } from '../audio.js';
import { createNpc } from '../npc.js';
import { HEAD as SOL } from '../npc-cast.js';
import { say, speaking } from '../say.js';
import { choose, ending, finishTalk, flag, nextTalk } from '../story.js';
import { mayRaise } from '../../shared/story.js';
import { stirHead } from '../horizon.js';
import { surge, tidy } from './cold-storage-look.js';
import { air } from './cold-storage-air.js';
import { isSitting, sitOn, updateSeat } from './cold-storage-seat.js';
import { CHAIR, DESK, GAP, SWITCH, clearDesk, inside, keep, lightRing, ringRunning, runRing } from './cold-storage-inside.js';
import { CX, CZ, EAR, FLOOR, GATE, STACKS, coldHeight, wz } from './cold-storage-plan.js';

/**
 * What he says and when. Asleep: from the street. Coming round: on the walkway. Awake: at his ear, arms out.
 * In the hollow under his crown the ring has one place empty; fill it and he tells you, then asks.
 * Answers: arms out by the desk (open), the switch (finish), or the empty chair and some patience (ask).
 */

/** Don't start the same speech again straight after someone walked off. */
const PATIENCE = 30;
/** How long you have to sit there before it counts as asking. */
const WAIT = 5;
/** Lines that reach further than a person's voice does. */
const LOUD = 150;

let quiet = 0;
let sat = 0;
let talking = false;
/** Seconds since the choice was made in this visit, or -1. */
let since = -1;

const asked = () => flag('head_asked') && !ending();

/** @param {import('../npc-cast.js').Talk | null} talk @param {{ x: number, y?: number, z: number } | undefined} at @param {boolean} auto @param {() => void} [then] */
function speak(talk, at, auto, then) {
  if (!talk || talking) return;
  talking = true;
  quiet = PATIENCE;
  stirHead(0.8);
  say('sol', talk.lines, {
    at, reach: LOUD, auto,
    onDone: () => { talking = false; finishTalk(talk); then?.(); },
    onLeave: () => { talking = false; },
  });
}

/** Everything he has to say in the room, one thing after the other. */
function tellAll() {
  speak(nextTalk(SOL.room), DESK, false, tellAll);
}

function onRing() {
  if (nextTalk(SOL.room)) {
    lightRing(true);
    tellAll();
  } else if (!flag('head_truth')) speak(nextTalk(SOL.asleep) ?? SOL.idle[0], DESK, true); // he isn't here enough yet
}

/** @param {'open' | 'finish' | 'ask'} how */
function answer(how) {
  if (!choose(how)) return;
  since = 0;
  surge.value = 1.2;
  if (how === 'open') playSfx('star', { position: DESK, volume: 0.8, pitch: 0.5 });
  talking = false;
  speak(SOL[how][0], DESK, false);
}

export function buildStory() {
  addBroadcastTarget({
    position: GAP, radius: 5.5, label: 'Hold',
    // Walk off halfway and the place is still yours: the ring stays open until he has asked.
    enabled: () => !flag('head_asked') && !ringRunning() && !talking && !ending(),
    onDone: () => {
      lightRing(false);
      runRing(onRing);
    },
  });
  addBroadcastTarget({ position: DESK, radius: 24, label: 'Hold', enabled: () => asked() && !talking, onDone: () => answer('open') });
  addInteractable({ position: SWITCH, radius: 6, label: 'Pull', enabled: () => asked() && !talking && !isSitting(), onInteract: () => answer('finish') });
  addInteractable({ position: CHAIR, radius: 5.5, label: 'Sit', enabled: () => !isSitting() && !talking, onInteract: () => { sat = 0; sitOn(CHAIR); } });
  addBroadcastTarget({
    position: { x: CX + EAR.x - 8, y: EAR.y, z: wz(EAR.v) }, radius: 14, label: 'Hold',
    enabled: () => (state.player?.position.y ?? 0) > EAR.y - 6 && !talking,
    onDone: () => {
      // He hears you, whether or not he can answer yet.
      stirHead(2.4);
      surge.value = 1.4;
      speak(nextTalk(SOL.awake) ?? (flag('head_fifth') ? SOL.idle[0] : nextTalk(SOL.waking)), undefined, true);
    },
  });
  // Ansel, who clears the step by day and warms his hands after.
  const [sx, sv] = STACKS[2];
  const step = { x: CX + 17, y: FLOOR, z: wz(GATE.v + 34) };
  const fire = { x: CX + sx - 9, y: coldHeight(sx - 9, sv + 5), z: wz(sv + 5) };
  createNpc({
    id: 'ansel', position: step, heading: 0.4,
    routine: [
      { from: 0, at: step, heading: 0.4, pose: 'shovel' },
      { from: 0.45, at: fire, via: [{ x: CX, z: wz(290) }], heading: Math.PI / 2, pose: 'hands' },
      { from: 0.85, at: step, via: [{ x: CX, z: wz(290) }], heading: Math.PI, pose: 'lookUp' },
    ],
  });
  settle();
  on('story:ready', settle);
}

/** Coming back later: the room is already the way it was left. */
function settle() {
  const end = ending();
  lightRing(flag('head_truth'));
  if (!end || since >= 0) return;
  since = 1e3;
  if (end === 'ask') clearDesk();
}

export function updateStory(/** @type {number} */ delta) {
  quiet -= delta;
  updateSeat();
  const p = state.player?.position;
  if (!p) return;
  if (!talking && quiet < 0 && !speaking() && air.indoors < 0.1) {
    if (p.y > EAR.y - 160) {
      if (Math.hypot(p.x - CX, p.z - CZ) < 380) speak(nextTalk(SOL.waking), undefined, true);
    } else if (Math.hypot(p.x - CX, p.z - CZ) < 430) speak(nextTalk(SOL.asleep), undefined, true);
  }
  // Sitting opposite him, saying nothing.
  const waiting = asked() && isSitting() && !talking && Math.hypot(p.x - CHAIR.x, p.z - CHAIR.z) < 3;
  sat = waiting ? sat + delta : 0;
  if (sat > WAIT) {
    sat = 0;
    if (mayRaise('end_ask', flag)) answer('ask');
    else speak(SOL.idle[0], DESK, true);
  }
  const end = ending();
  if (!end) return;
  since += delta;
  const k = Math.min(1, since / 6);
  if (end === 'open') {
    if (keep.uFlight.value < 0 && since < 100) keep.uFlight.value = 0;
    keep.uOpen.value = k;
  } else if (end === 'finish') {
    inside.pulled = Math.min(1, since * 3);
    keep.uGone.value = k;
    tidy.value = k;
    air.still = true;
  } else if (since > 14 && !inside.left && !talking) clearDesk();
}
