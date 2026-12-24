// @ts-check
import { state } from './state.js';
import { on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { surfaceBelow } from './physics.js';
import { teleportPlayer } from './player.js';
import { burst } from './fx.js';
import { playSfx } from './audio.js';
import { toast } from './ui.js';

/** Invite links (`/?with=<pid>`) and "take me to them". */

const PARAM = 'with';
const PID_RE = /^[0-9a-f]{10}$/;
const STAND_OFF = 8;
/** Radians between the camera and the line joining the two of you. */
const ARRIVAL_ANGLE = 0.6;
/** If the spot beside them is this much lower they're on a ledge, so land on their exact spot instead. */
const MAX_DROP = 6;

export function inviteLink() {
  return `${location.origin}/?${PARAM}=${state.wallet.pid}`;
}

/**
 * Share sheet on touch, clipboard elsewhere.
 * @returns {Promise<'shared' | 'copied' | 'cancelled' | 'failed'>}
 */
export async function shareInvite() {
  const url = inviteLink();
  if (state.isTouchDevice && navigator.share) {
    try {
      await navigator.share({ title: 'The Vibe Metaverse', text: 'Come walk around with me. You land right next to me.', url });
      return 'shared';
    } catch (err) {
      if (/** @type {Error} */ (err).name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/**
 * Land beside someone, facing them.
 * @param {import('./state.js').RemotePlayerRecord} r
 */
export function goToPlayer(r) {
  if (!state.player) return;
  const p = r.targetPosition;
  // In front of them, so arriving feels like a hello rather than a jump scare.
  let x = p.x + Math.sin(r.targetRotY) * STAND_OFF;
  let z = p.z + Math.cos(r.targetRotY) * STAND_OFF;
  let y = surfaceBelow(x, z, p.y).y;
  if (p.y - y > MAX_DROP) {
    x = p.x;
    z = p.z;
    y = p.y;
  }
  burst({ position: state.player.position, count: 30, color: [0xffd977, 0xb79bff], speed: 14, size: 0.7, life: 0.8, spread: 3 });
  teleportPlayer(x, y, z);
  const away = x === p.x && z === p.z ? state.orbitAngle : Math.atan2(x - p.x, z - p.z);
  state.player.rotation.y = away + Math.PI;
  // Off to one side, so you don't stand in front of the person you came to see.
  state.orbitAngle = away + ARRIVAL_ANGLE;
  burst({ position: state.player.position, count: 40, color: [0xffd977, 0xb79bff, 0x8fe3ff], speed: 16, size: 0.8, life: 1, spread: 3, gravity: -6 });
  playSfx('star', { volume: 0.7 });
}

function takeInviteParam() {
  const url = new URL(location.href);
  const pid = url.searchParams.get(PARAM);
  if (pid === null) return '';
  // One use: a refresh, or a copied address bar, shouldn't replay the invite.
  url.searchParams.delete(PARAM);
  history.replaceState(history.state, '', url);
  return PID_RE.test(pid) ? pid : '';
}

export function initInvite() {
  let hostPid = takeInviteParam();
  on('net:open', () => {
    if (!hostPid) return;
    sendNet({ type: 'invited_by', pid: hostPid });
    hostPid = '';
  });
  onNet('invite_host', (msg) => {
    const host = state.remotePlayers.get(msg.id);
    if (!host) {
      toast(`${msg.name} isn't here right now. Have a look around, they'll be glad you came`, { ms: 5000 });
      return;
    }
    goToPlayer(host);
    toast(`You're here with ${msg.name}`, { kind: 'good', ms: 4500 });
  });
  onNet('invite_arrived', (msg) => {
    toast(`${msg.name || 'Your friend'} followed your invite. They're right beside you`, { kind: 'good', ms: 5000 });
  });
}
