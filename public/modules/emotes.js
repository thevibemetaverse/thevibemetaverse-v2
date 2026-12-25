// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { MOVE_FLAGS, onNet, sendNet } from './net.js';
import { burst } from './fx.js';
import { landingPuff } from './movement-fx.js';
import { setBoarding } from './locomotion.js';
import { EMOTE_POSES } from './avatar-poses.js';
import { addDockButton, closePanel, el, onKey } from './ui.js';

/** Emotes: number keys 1–8, a radial wheel on G, and the same thing played on everyone else. */

/** @type {{ id: string, label: string, icon: string }[]} icons: 24×24 strokes */
const EMOTES = [
  { id: 'wave', label: 'Wave', icon: '<path d="M8 13.5V6.2a1.4 1.4 0 0 1 2.8 0V11M10.8 10.5V4.7a1.4 1.4 0 0 1 2.8 0V11M13.6 10.5V6.2a1.4 1.4 0 0 1 2.8 0V14.5a6 6 0 0 1-6 6c-2.3 0-3.8-1-4.9-3L3.3 13.6a1.4 1.4 0 0 1 2.4-1.5L8 14.8"/><path d="M19 4.5c.9.8 1.5 1.9 1.7 3.1"/>' },
  { id: 'dance', label: 'Dance', icon: '<circle cx="13" cy="4.2" r="2"/><path d="M12.5 8.5 9 13l3.5 2.5L10 21M12.5 15.5l4.5 1.5.5 4M12.5 8.5l4 2 3.5-3M12.5 8.5 8 8.2 5 11"/>' },
  { id: 'clap', label: 'Clap', icon: '<path d="m7.5 13.5 4.8-4.8a1.3 1.3 0 0 1 1.9 1.9l-1.5 1.5 3-3a1.3 1.3 0 0 1 1.9 1.9l-2.6 2.6 1.4-1.4a1.3 1.3 0 0 1 1.9 1.9l-4.5 4.5a5 5 0 0 1-7.1 0l-.6-.6a4 4 0 0 1-1.1-2.9l.2-4.2a1.3 1.3 0 0 1 2.6.1z"/><path d="M9 5.5 8 3M12.5 5V2.5M16 5.5 17.2 3"/>' },
  { id: 'sit', label: 'Sit', icon: '<circle cx="12" cy="5.5" r="2.2"/><path d="M12 9.5v5M8 12.5l4-2.5 4 2.5M12 14.5c-3 0-6.5 1-6.5 3s4 2 6.5.8c2.5 1.2 6.5 1.2 6.5-.8s-3.5-3-6.5-3Z"/>' },
  { id: 'flip', label: 'Flip', icon: '<path d="M4.5 12a7.5 7.5 0 1 1 2.5 5.6"/><path d="M4 7.5 4.5 12l4.3-1"/><circle cx="12" cy="12" r="1.8"/>' },
  { id: 'laugh', label: 'Laugh', icon: '<circle cx="12" cy="12" r="8.5"/><path d="M7.7 13.2h8.6a4.3 4.3 0 0 1-8.6 0ZM7.5 9.8c.6-1 1.9-1 2.5 0M14 9.8c.6-1 1.9-1 2.5 0"/>' },
  { id: 'bow', label: 'Bow', icon: '<circle cx="5.7" cy="10.5" r="2"/><path d="M8.5 9.5c2-2 5-2.5 7-1L16.5 14l-1 7M16.5 14l2 7M10 9.5l.5 4.5-3 1.5"/>' },
  { id: 'point', label: 'Point', icon: '<path d="M10.5 10H20a1.4 1.4 0 0 1 0 2.8h-6.5M13.5 12.8h1.7a1.3 1.3 0 0 1 0 2.6h-1.7M13.5 15.4h.8a1.3 1.3 0 0 1 0 2.6H9.5C6.5 18 4 16.5 4 13.5c0-3 2-4.5 4.5-6.5l1.5-2a1.4 1.4 0 0 1 2.3 1.6L10.5 10"/>' },
];
const WHEEL_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.2a4.3 4.3 0 0 0 7 0"/><path d="M9 9.5v.3M15 9.5v.3"/></svg>';

/** Newcomers don't know who is mid-dance; anyone looping tells them again shortly after. */
const REPEAT_FOR_NEWCOMERS_MS = 900;
const BLOCKING_FLAGS = MOVE_FLAGS.AIRBORNE | MOVE_FLAGS.SWIMMING | MOVE_FLAGS.GLIDING;
const DANCE_SPARKLE_SECONDS = 0.5;

/** @type {HTMLElement | null} */
let wheel = null;
/** @type {HTMLButtonElement | null} */
let dockButton = null;
let sinceSparkle = 0;

const isLoop = (/** @type {string} */ id) => EMOTE_POSES[id]?.length === Infinity;

/**
 * Play an emote on the local player and show it to everyone.
 * @param {string} id
 * @returns {boolean} false when it can't play right now (unknown, moving, mid-air)
 */
export function playEmote(id) {
  const { avatar } = state;
  if (!avatar || state.gameState !== 'EXPLORING' || state.localPlayerMoving || state.moveFlags & BLOCKING_FLAGS) return false;
  if (avatar.emote?.id === id && isLoop(id)) return true;
  setBoarding(false);
  if (!avatar.playEmote(id)) return false;
  sendNet({ type: 'emote', id });
  announce(id, 'local', avatar);
  return true;
}

/** @param {string} id @param {'local' | import('./state.js').RemotePlayerRecord} target @param {import('./avatar-rig.js').Avatar} avatar */
function announce(id, target, avatar) {
  emit('emote', { id, target });
  const at = target === 'local' ? state.player?.position : target.group.position;
  if (id === 'flip' && avatar.emote && at) avatar.emote.onEnd = () => landingPuff(at, 45);
}

/** @param {{ id: string, emote: string }} msg */
function onRemoteEmote({ id, emote }) {
  const r = state.remotePlayers.get(id);
  if (emote === 'rest') return void r?.avatar?.stopEmote();
  if (!r?.avatar || (r.avatar.emote?.id === emote && isLoop(emote))) return;
  if (r.avatar.playEmote(emote)) announce(emote, r, r.avatar);
}

function repeatForNewcomer() {
  setTimeout(() => {
    const id = state.avatar?.emote?.id;
    if (id && isLoop(id)) sendNet({ type: 'emote', id });
  }, REPEAT_FOR_NEWCOMERS_MS * (0.5 + Math.random()));
}

// -- Wheel --

function buildWheel() {
  const root = el('div', 'emote-wheel');
  root.setAttribute('role', 'menu');
  root.setAttribute('aria-label', 'Emotes');
  const name = el('div', 'emote-wheel__name', 'Emotes');
  EMOTES.forEach(({ id, label, icon }, i) => {
    const b = /** @type {HTMLButtonElement} */ (el('button', 'emote-wheel__item'));
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.setAttribute('aria-label', label);
    b.style.setProperty('--i', String(i));
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
    b.appendChild(el('kbd', '', String(i + 1)));
    const show = () => { name.textContent = label; };
    b.addEventListener('pointerenter', show);
    b.addEventListener('focus', show);
    b.addEventListener('click', () => {
      closeWheel();
      playEmote(id);
    });
    root.appendChild(b);
  });
  root.appendChild(name);
  return root;
}

function closeWheel() {
  if (!wheel) return;
  if (wheel.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
  wheel.remove();
  wheel = null;
  dockButton?.classList.remove('is-active');
  window.removeEventListener('pointerdown', closeFromOutside, true);
}

function closeFromOutside(/** @type {PointerEvent} */ e) {
  const t = /** @type {Node} */ (e.target);
  if (!wheel?.contains(t) && !dockButton?.contains(t)) closeWheel();
}

function toggleWheel() {
  if (state.buildMode) return;
  if (wheel) {
    closeWheel();
    return;
  }
  closePanel();
  wheel = buildWheel();
  document.body.appendChild(wheel);
  dockButton?.classList.add('is-active');
  window.addEventListener('pointerdown', closeFromOutside, true);
}

export function initEmotes() {
  EMOTES.forEach(({ id }, i) => {
    onKey(`Digit${i + 1}`, () => {
      if (state.buildMode) return; // the numbers pick blocks there
      closeWheel();
      playEmote(id);
    });
  });
  onKey('KeyG', toggleWheel);
  onKey('Escape', closeWheel);
  on('panel', (id) => id && closeWheel());
  dockButton = addDockButton({ id: 'emotes', icon: WHEEL_ICON, label: 'Emotes', key: 'G', onClick: toggleWheel });
  onNet('emote', onRemoteEmote);
  onNet('player_joined', repeatForNewcomer);
}

/** Drop stardust from dancers' hands on the beat. */
function sparkle(/** @type {import('./avatar-rig.js').Avatar | null} */ avatar, /** @type {import('three').Vector3} */ at) {
  if (avatar?.emote?.id !== 'dance') return;
  burst({
    position: { x: at.x, y: at.y + 8, z: at.z }, count: 4, color: [0xffd977, 0xff9d6c, 0xb79bff, 0x8fe3ff],
    speed: 7, size: 0.45, life: 0.9, spread: 3.5, gravity: 9,
  });
}

export function updateEmotes(/** @type {number} */ delta) {
  const { avatar, player } = state;
  const interrupted = state.localPlayerMoving || state.moveFlags & (BLOCKING_FLAGS | MOVE_FLAGS.BOARDING);
  if (avatar?.emote && interrupted) avatar.stopEmote();
  for (const r of state.remotePlayers.values()) {
    if (r.avatar?.emote && (r.moving || r.flags & BLOCKING_FLAGS)) r.avatar.stopEmote();
  }
  sinceSparkle += delta;
  if (sinceSparkle < DANCE_SPARKLE_SECONDS || !player) return;
  sinceSparkle = 0;
  sparkle(avatar, player.position);
  for (const r of state.remotePlayers.values()) sparkle(r.avatar, r.group.position);
}
