// @ts-check
import { state } from './state.js';
import { on } from './bus.js';
import { bringEvening, env } from './env.js';
import { home } from './land.js';
import { npcById } from './npc.js';
import { SCENES } from './npc-cast.js';
import { ending, flag, setFlag } from './story.js';
import { speaking } from './say.js';
import { COMES, FirstLamp, hasLamp } from '../shared/evening.js';

/**
 * The first time there's light in your own house, evening comes, for you and nobody else, so you can see it. Then
 * Mika says one thing, if Mika is out there. It happens once in a player's life: `first_evening` in their story.
 */

/** Your lot and the street in front of it. */
const AT_HOME = 100;
/** As far as anyone talks across grass. */
const ACROSS = 95;
/** After this many seconds without a chance to say it, the moment has gone. */
const TOO_LATE = 14;

/** @type {import('./build-house.js').House | null} */
let house = null;
let watch = new FirstLamp();
let clock = 0;
/** Seconds until Mika speaks, or NaN. */
let until = NaN;

export function initEvening() {
  const mine = (/** @type {{ lot: number, house: import('./build-house.js').House }} */ e) => {
    if (!home.lit || e.lot !== home.lot || e.lot < 0) return false;
    if (e.house !== house) {
      house = e.house;
      watch = new FirstLamp();
    }
    return true;
  };
  on('build:changed', (e) => { if (mine(e) && watch.looked) watch.touch(clock); }); // the first is only it arriving
  on('power:changed', (e) => {
    if (!mine(e)) return;
    const p = state.player?.position;
    const here = !!p && env.staged === 0 && Math.hypot(p.x - e.house.at.x, p.z - e.house.at.z) < AT_HOME;
    const lit = hasLamp(e.power, (slot) => e.house.pieces[slot]?.t);
    const what = watch.look({ lit, had: flag('first_evening'), here, now: clock });
    if (!what || !setFlag('first_evening') || what === 'quiet') return;
    until = bringEvening() ? COMES + 1.5 : 4;
  });
}

export function updateEvening(/** @type {number} */ delta) {
  clock += delta;
  if (Number.isNaN(until) || (until -= delta) > 0) return;
  if (until < -TOO_LATE) { until = NaN; return; }
  const mika = npcById('mika');
  if (!mika || !flag('mika_lit') || ending() === 'finish') { until = NaN; return; }
  if (mika.busy || mika.talking || speaking()) return;
  until = NaN;
  if (!mika.avatar || mika.away || mika.restPose === 'sleep' || !(mika.distance < ACROSS)) return;
  mika.say(SCENES.mikaEvening, { auto: true, reach: ACROSS + 20 });
}
