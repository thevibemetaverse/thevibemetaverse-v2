// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { onNet, sendNet } from './net.js';
import { surfaceBelow } from './physics.js';
import { teleportPlayer } from './player.js';
import { closePanel, dockItems, el, togglePanel } from './ui.js';
import { home, lots } from './land.js';
import { warmLamp } from './lamps.js';
import { blink, standAt } from './opening.js';
import { isMuted } from './relations.js';
import { whisper } from './say.js';
import { LOTS } from '../shared/land.js';

/**
 * Bringing a friend, and going to see one. A link (`/?with=<pid>`) leads to the lamp of whoever sent it, whether
 * they're in or not. The visitor is lent the free lot nearest to it.
 * Bus: `invite:settled {found}` once we know where a link leads
 */

const PARAM = 'with';
const PID_RE = /^[0-9a-f]{10}$/;
const STAND_OFF = 8;
/** Two people at one lamp stand this far apart. */
const ASIDE = 9;
/** Radians between the camera and the line joining the two of you. */
const ARRIVAL_ANGLE = 0.6;
/** If the spot beside them is this much lower they're on a ledge, so land on their exact spot instead. */
const MAX_DROP = 6;
/** Lots this close are next door. */
const NEXT_DOOR = 330;

export const isInvite = (/** @type {unknown} */ pid) => typeof pid === 'string' && PID_RE.test(pid);

export function inviteLink() {
  return `${location.origin}/?${PARAM}=${state.wallet.pid}`;
}

/** Share sheet on touch, clipboard elsewhere. */
async function shareInvite() {
  const url = inviteLink();
  if (state.isTouchDevice && navigator.share) {
    try {
      await navigator.share({ title: 'The Vibe Metaverse', text: 'Come and see my place.', url });
      return;
    } catch (err) {
      if (/** @type {Error} */ (err).name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    whisper('Link copied. It leads to your lamp.');
  } catch {
    // Some browsers keep the clipboard to themselves: show it, ready to copy by hand.
    const link = /** @type {HTMLInputElement} */ (el('input', 'field'));
    link.readOnly = true;
    link.value = url;
    link.setAttribute('aria-label', 'Your link');
    const box = el('div', 'account');
    box.append(el('p', 'account__intro', 'This leads to your lamp.'), link);
    if (togglePanel({ id: 'invite', title: 'Invite a friend', content: box })) link.select();
  }
}

/** The lot someone calls home, or -1. @param {string} pid */
export function homeOf(pid) {
  for (const lot of lots.values()) if (lot.owner === pid) return lot.i;
  return -1;
}

/** Go and see someone's place, in or not. @param {string} pid @param {string} name */
export function visit(pid, name) {
  const lot = homeOf(pid);
  if (lot < 0) return;
  closePanel();
  blink(() => {
    standAt(lot, ASIDE);
    whisper(placeLine(pid, name));
  });
}

const isIn = (/** @type {string} */ pid) => [...state.remotePlayers.values()].some((r) => r.pid === pid);
const placeLine = (/** @type {string} */ pid, /** @type {string} */ name) => (isIn(pid) ? `${name}’s place.` : `${name}’s place. They left the light on.`);

/** Stand beside someone, facing them. @param {import('./state.js').RemotePlayerRecord} r */
function standBeside(r) {
  if (!state.player) return;
  const p = r.targetPosition;
  // In front of them, so arriving feels like a hello.
  let x = p.x + Math.sin(r.targetRotY) * STAND_OFF;
  let z = p.z + Math.cos(r.targetRotY) * STAND_OFF;
  let y = surfaceBelow(x, z, p.y).y;
  if (p.y - y > MAX_DROP) {
    x = p.x;
    z = p.z;
    y = p.y;
  }
  teleportPlayer(x, y, z);
  const away = x === p.x && z === p.z ? state.orbitAngle : Math.atan2(x - p.x, z - p.z);
  state.player.rotation.y = away + Math.PI;
  // Off to one side, so you don't stand in front of the person you came to see.
  state.orbitAngle = away + ARRIVAL_ANGLE;
}

/** @param {import('./state.js').RemotePlayerRecord} r */
export const goToPlayer = (r) => blink(() => standBeside(r));

function takeInviteParam() {
  const url = new URL(location.href);
  const pid = url.searchParams.get(PARAM);
  if (pid === null) return '';
  // One use: a refresh, or a copied address bar, shouldn't replay the invite.
  url.searchParams.delete(PARAM);
  history.replaceState(history.state, '', url);
  return isInvite(pid) ? pid : '';
}

/** @param {{ pid?: string, name: string, id: string | null, lot: number, mine: number }} msg */
function arriveAt({ pid = '', name, id, lot, mine }) {
  const host = id ? state.remotePlayers.get(id) : null;
  if (lot < 0 && !host) return emit('invite:settled', { found: false });
  if (!home.lit && mine >= 0 && mine !== home.lot) {
    home.lot = mine;
    emit('land:ready', home); // their own dark lamp waits beside this one now
  }
  if (lot >= 0) standAt(lot, pid === state.wallet.pid ? 0 : ASIDE);
  else if (host) standBeside(host);
  emit('invite:settled', { found: true });
  if (lot < 0 || pid === state.wallet.pid) return;
  warmLamp(lot);
  // Once their eyes have opened.
  setTimeout(() => {
    whisper(placeLine(pid, name));
    if (!home.lit && beside(home.lot, lot)) setTimeout(() => { if (!home.lit) whisper('The dark lamp next door is yours.'); }, 6500);
  }, 1800);
}

function beside(/** @type {number} */ a, /** @type {number} */ b) {
  const [p, q] = [LOTS[a], LOTS[b]];
  return !!p && !!q && Math.hypot(p.x - q.x, p.z - q.z) < NEXT_DOOR;
}

export function initInvite() {
  let hostPid = takeInviteParam();
  const offer = () => {
    if (home.lot >= 0) dockItems.set('home', { id: 'home', label: 'Go home', onClick: () => blink(() => standAt(home.lot)) });
    if (home.lit) dockItems.set('invite', { id: 'invite', label: 'Invite a friend', onClick: shareInvite });
  };
  on('land:ready', offer);
  on('land:lot', offer);
  on('net:open', () => {
    if (!hostPid) return;
    sendNet({ type: 'invited_by', pid: hostPid });
    hostPid = '';
  });
  onNet('invite_host', arriveAt);
  onNet('invite_arrived', ({ pid, name, lot }) => {
    if (isMuted(pid)) return;
    warmLamp(lot);
    whisper(`${name || 'Someone'} followed your link. They’re at your lamp.`);
  });
}
