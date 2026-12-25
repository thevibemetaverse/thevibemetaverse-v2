// @ts-check
/**
 * The club's one rule, which nobody tells you: hold still on the beat. Move between beats and stop on them, dance, or
 * stand in the pose, and the room answers. With company it answers much faster, and at the end of it, it lets go.
 */
import { state } from '../state.js';
import { BEAT_MS } from '../beat.js';
import { isConnected, onNet, sendNet, serverNow } from '../net.js';
import { CLUB } from '../../shared/ward.js';
import { uniforms } from './neon-ward-glsl.js';

export const room = { e: 0, buildAt: 0 };
/** What the lights show: chases the room so nothing snaps except the drop. */
let shown = 0;
let high = 21;
let lastBeat = 0;
let moved = false;
let still = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Speeds either side of "holding still". */
const MOVING = 6;
const STILL = 3;
/** Poses that count without having to stop. */
const HELD = ['dance', 'broadcast'];

export function initClub() {
  const take = (/** @type {any} */ m) => { room.e = Number(m?.e) || 0; room.buildAt = Number(m?.buildAt) || 0; };
  onNet('club', take);
  onNet('welcome', (m) => take(m.ward?.club));
}

/** Where the room is in its story at server time `t`. */
export function clubPhase(/** @type {number} */ t) {
  const bars = room.buildAt ? (t - room.buildAt) / CLUB.BAR_MS : -1;
  const build = bars >= 0 && bars < CLUB.BUILD_BARS ? Math.floor(bars) : -1;
  const drop = bars >= CLUB.BUILD_BARS && bars < CLUB.BUILD_BARS + CLUB.DROP_BARS ? Math.floor(bars - CLUB.BUILD_BARS) : -1;
  return { e: room.e, build, drop, bars };
}

export const inClub = (/** @type {{ x: number, y: number, z: number }} */ p) => p.x > CLUB.minX && p.x < CLUB.maxX && p.z > CLUB.minZ && p.z < CLUB.maxZ && p.y < CLUB.maxY;

/** Did the local player just hold a beat? */
function listen(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p || !inClub(p)) return;
  const speed = Math.hypot(state.playerVel.x, state.playerVel.z);
  const pose = HELD.includes(state.avatar?.emote?.id ?? '');
  if (speed > MOVING) {
    moved = true;
    still = 0;
  } else if (speed < STILL) still += delta;
  const beats = serverNow() / BEAT_MS;
  const beat = Math.floor(beats + 0.5);
  const off = Math.abs(beats - beat);
  if (beat === lastBeat || off > 0.2) return;
  // Stopped just now, near the beat; or holding a pose through it.
  const stopped = moved && speed < STILL && still < 0.24;
  if (!pose && !stopped) return;
  lastBeat = beat;
  moved = false;
  uniforms.uPulse.value[0] = 1;
  if (isConnected()) sendNet({ type: 'club_hit' });
}

export function updateClub(/** @type {number} */ delta) {
  listen(delta);
  const t = serverNow();
  const { bars } = clubPhase(t);
  const building = bars >= 0 && bars < CLUB.BUILD_BARS;
  const dropping = bars >= CLUB.BUILD_BARS && bars < CLUB.BUILD_BARS + CLUB.DROP_BARS;
  shown += ((dropping ? 1 : room.e) - shown) * Math.min(1, delta * 1.5);
  const c = uniforms.uClub.value;
  c.x = shown;
  c.y = building ? Math.max(0.002, bars / CLUB.BUILD_BARS) : 0;
  c.z = dropping ? Math.min(1, (CLUB.BUILD_BARS + CLUB.DROP_BARS - bars) / 3) : 0;
  // 64 beats, a whole number of every pattern but the walking row's nine: 576 fits them all.
  uniforms.uBeat.value = (t / BEAT_MS) % 576;
  uniforms.uKick.value = 1 - ((t / BEAT_MS) % 1);
  uniforms.uTubes.value.y = calm.matches ? 0 : 1;
  // The ceiling climbs with the build, and lands with the bass.
  const want = building ? 20 + 6.5 * (bars / CLUB.BUILD_BARS) : dropping ? 14.5 : 20 - shown * 2.5;
  high += (want - high) * Math.min(1, delta * (dropping && bars < CLUB.BUILD_BARS + 0.5 ? 14 : 1.2));
  uniforms.uTubes.value.x = high;
  for (let i = 0; i < 8; i++) uniforms.uPulse.value[i] = Math.max(0, uniforms.uPulse.value[i] - delta * 1.7);
  // Dancers you can see leave rings too.
  const beat = Math.floor(t / BEAT_MS);
  if (beat === ringed) return;
  ringed = beat;
  let i = 1;
  for (const r of state.remotePlayers.values()) {
    if (i >= 8) break;
    if (inClub(r.group.position) && HELD.includes(r.avatar?.emote?.id ?? '')) uniforms.uPulse.value[i] = 1;
    i++;
  }
}
let ringed = 0;
