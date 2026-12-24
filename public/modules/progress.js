// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { burst } from './fx.js';
import { levelForXp, onNet, sendNet, xpForLevel } from './net.js';
import { el, slot, toast } from './ui.js';
import { ITEMS } from '../shared/catalog.js';
import { initJournal, toggleJournal } from './journal.js';
import { initOnboarding, updateOnboarding } from './onboarding.js';
import { initProgressState, progress, todaysQuests } from './progress-state.js';
import { initStardust, updateStardust } from './stardust.js';

/**
 * Level, stardust and the moments around earning them. The parts live in their own files:
 * stardust.js (the motes), onboarding.js (first minute), journal.js (quests and streak).
 */

const RING_LENGTH = 100;
const POP_LIFE_MS = 2600;
const MAX_POPS = 4;
const COUNT_MS = 650;
const LEVEL_CARD_MS = 3400;
const LEVEL_COLORS = [0xffd977, 0xff9d6c, 0xb79bff, 0x8fe3ff];
/** Skip fireworks for people too far away to see. */
const LEVEL_FX_DISTANCE = 160;

/** @type {{ ring: SVGCircleElement, level: HTMLElement, dust: HTMLElement, pops: HTMLElement } | null} */
let hud = null;
/** @type {Map<string, { root: HTMLElement, amount: HTMLElement, total: number, timer: number }>} */
const pops = new Map();
let shownDust = -1;
let countFrame = 0;

function buildHud() {
  const root = /** @type {HTMLButtonElement} */ (el('button', 'wallet'));
  root.type = 'button';
  root.setAttribute('aria-label', 'Your level and stardust. Opens the journal');
  root.addEventListener('click', () => {
    root.blur();
    toggleJournal();
  });
  const badge = el('span', 'wallet__level');
  badge.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="17" class="wallet__track"/>
    <circle cx="20" cy="20" r="17" class="wallet__ring" pathLength="${RING_LENGTH}"/></svg>`;
  const level = el('span', 'wallet__number', '1');
  badge.appendChild(level);
  const dust = el('span', 'dust wallet__dust', '0');
  root.append(badge, dust);
  const popList = el('div', 'pops');
  slot('top-left').append(root, popList);
  hud = { ring: /** @type {SVGCircleElement} */ (badge.querySelector('.wallet__ring')), level, dust, pops: popList };
}

/** Roll the number toward its new value, writing only when the digits change. */
function countTo(/** @type {number} */ goal) {
  if (!hud) return;
  cancelAnimationFrame(countFrame);
  const { dust } = hud;
  const from = shownDust;
  if (from < 0 || from === goal) {
    shownDust = goal;
    dust.textContent = goal.toLocaleString('en');
    return;
  }
  const start = performance.now();
  const step = (/** @type {number} */ now) => {
    const t = Math.min(1, Math.max(0, now - start) / COUNT_MS);
    const value = Math.round(from + (goal - from) * (1 - (1 - t) ** 3));
    if (value !== shownDust) {
      shownDust = value;
      dust.textContent = value.toLocaleString('en');
    }
    if (t < 1) countFrame = requestAnimationFrame(step);
  };
  countFrame = requestAnimationFrame(step);
}

function showWallet(/** @type {typeof state.wallet} */ wallet) {
  if (!hud) return;
  const level = levelForXp(wallet.xp);
  const floor = xpForLevel(level);
  const share = (wallet.xp - floor) / (xpForLevel(level + 1) - floor);
  hud.ring.style.strokeDashoffset = String(RING_LENGTH * (1 - share));
  hud.level.textContent = String(level);
  countTo(wallet.dust);
}

function removePop(/** @type {string} */ reason) {
  const pop = pops.get(reason);
  if (!pop) return;
  pops.delete(reason);
  clearTimeout(pop.timer);
  pop.root.classList.add('pop--out');
  setTimeout(() => pop.root.remove(), 260);
}

/** Repeat rewards for the same thing grow the pop that's already there. */
function showPop(/** @type {string} */ reason, /** @type {number} */ dust, /** @type {number} */ xp) {
  if (!hud || (dust <= 0 && xp <= 0)) return;
  const paysDust = dust > 0;
  let pop = pops.get(reason);
  if (!pop) {
    if (pops.size >= MAX_POPS) removePop(/** @type {string} */ (pops.keys().next().value));
    const root = el('div', 'pop');
    const amount = el('span', paysDust ? 'pop__amount dust' : 'pop__amount pop__amount--xp');
    root.append(amount, el('span', 'pop__reason', reason.charAt(0).toUpperCase() + reason.slice(1)));
    hud.pops.appendChild(root);
    pop = { root, amount, total: 0, timer: 0 };
    pops.set(reason, pop);
  } else {
    pop.amount.classList.remove('is-bumped');
    void pop.amount.offsetWidth; // restart the bump animation
    pop.amount.classList.add('is-bumped');
  }
  pop.total += paysDust ? dust : xp;
  pop.amount.textContent = paysDust ? `+${pop.total}` : `+${pop.total} xp`;
  clearTimeout(pop.timer);
  pop.timer = window.setTimeout(() => removePop(reason), POP_LIFE_MS);
}

/** A column of light and a ring rolling outward. @param {{ x: number, y: number, z: number }} p */
function levelFx(p) {
  burst({ position: { x: p.x, y: p.y + 1, z: p.z }, count: 70, color: LEVEL_COLORS, speed: 7, size: 0.9, life: 1.7, gravity: -16, spread: 5 });
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    burst({
      position: { x: p.x, y: p.y + 1.2, z: p.z }, count: 2, color: LEVEL_COLORS[i % LEVEL_COLORS.length], speed: 1.5,
      size: 0.95, life: 0.9, velocity: { x: Math.cos(a) * 34, y: 2, z: Math.sin(a) * 34 },
    });
  }
}

function celebrateLevel(/** @type {number} */ level) {
  if (state.player) levelFx(state.player.position);
  const card = el('div', 'levelup');
  card.setAttribute('role', 'status');
  card.append(el('div', 'levelup__label', 'Level'), el('div', 'levelup__number', String(level)));
  const unlocked = ITEMS.filter((item) => item.level === level).map((item) => item.name);
  if (unlocked.length) card.appendChild(el('div', 'levelup__unlock', `New in the wardrobe: ${unlocked.join(', ')}`));
  document.body.appendChild(card);
  setTimeout(() => card.remove(), LEVEL_CARD_MS);
}

/** Tell the server, but only about something today's quests are still waiting for. */
function hintQuest(/** @type {string} */ id) {
  if (todaysQuests().some((q) => q.reported && q.id === id && !q.done)) sendNet({ type: 'quest_hint', id });
}

function subscribe() {
  on('wallet', showWallet);
  on('reward', (r) => {
    showPop(r.reason || 'Nice', r.dust, r.xp);
    if (r.levelUp) celebrateLevel(r.wallet.level);
  });
  on('quest', (q) => hintQuest(q?.id));
  on('emote', (e) => e?.target === 'local' && hintQuest('emote'));
  onNet('player_level', ({ id }) => {
    const other = state.remotePlayers.get(id);
    if (other && state.player && other.group.position.distanceTo(state.player.position) < LEVEL_FX_DISTANCE) levelFx(other.group.position);
  });
  const announceSaver = (/** @type {any} */ msg) => {
    if ((msg.progress ?? msg).saverUsed) toast(`Missed a day? Your streak saver had it. Day ${progress.streak.count}.`, { kind: 'good', ms: 6000 });
  };
  onNet('welcome', announceSaver);
  onNet('progress', announceSaver);
}

export function initProgress() {
  buildHud();
  initProgressState();
  subscribe();
  initStardust();
  initJournal();
  initOnboarding();
  emit('wallet', state.wallet);
}

/** @param {number} delta */
export function updateProgress(delta) {
  updateStardust(delta);
  updateOnboarding(delta);
}
