// @ts-check
/** Sky Race overlay: countdown, clock with splits, and the result card. DOM writes only on change. */
import { el, slot } from './ui.js';
import { MEDALS, RINGS } from '../shared/race-course.js';
import { RACE_RESULT_MS } from './constants.js';
import { formatTime } from './race-props.js';

const SPLIT_MS = 1900;

const count = el('div', 'race-count');
const hud = el('div', 'race-hud');
const clock = el('span', 'race-hud__clock', '0:00.0');
const split = el('span', 'race-hud__split');
const rings = el('span', 'race-hud__rings');
const card = el('section', 'race-card');
/** @type {ReturnType<typeof setTimeout> | undefined} */
let splitTimer;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let cardTimer;

/** @param {{ onQuit: () => void }} o */
export function initRaceHud({ onQuit }) {
  const quit = /** @type {HTMLButtonElement} */ (el('button', 'race-hud__quit', 'Quit'));
  quit.type = 'button';
  quit.addEventListener('click', () => {
    quit.blur();
    onQuit();
  });
  const pips = el('span', 'race-hud__pips');
  for (let i = 0; i < RINGS.length; i++) pips.appendChild(el('i'));
  rings.append(pips);
  hud.append(clock, rings, quit, split);
  hud.hidden = count.hidden = card.hidden = split.hidden = true;
  count.setAttribute('aria-live', 'assertive');
  card.setAttribute('aria-live', 'polite');
  slot('top-center').appendChild(hud);
  document.body.append(count, card);
}

/** Big centred "3", "2", "1", "Go"; '' clears it. */
export function showCount(/** @type {string} */ value) {
  count.hidden = !value;
  count.textContent = value;
  if (!value) return;
  // Restart the pop animation for each number.
  count.classList.remove('is-pop');
  void count.offsetWidth;
  count.classList.add('is-pop');
}

export function showHud(/** @type {boolean} */ on) {
  hud.hidden = !on;
  split.hidden = true;
  if (!on) return;
  hideResult();
  setClock(0);
  setProgress(0);
}

export function setClock(/** @type {number} */ ms) {
  clock.textContent = formatTime(ms).slice(0, -1);
}

export function setProgress(/** @type {number} */ done) {
  const pips = /** @type {HTMLElement} */ (rings.firstElementChild).children;
  for (let i = 0; i < pips.length; i++) pips[i].className = i < done ? 'is-done' : i === done ? 'is-next' : '';
  rings.setAttribute('aria-label', `Ring ${Math.min(done + 1, RINGS.length)} of ${RINGS.length}`);
}

/** @param {number} deltaMs - against your best run at the same ring; negative is faster */
export function showSplit(deltaMs) {
  split.hidden = false;
  split.className = `race-hud__split ${deltaMs <= 0 ? 'is-ahead' : 'is-behind'}`;
  split.textContent = `${deltaMs <= 0 ? '−' : '+'}${(Math.abs(deltaMs) / 1000).toFixed(2)}`;
  clearTimeout(splitTimer);
  splitTimer = setTimeout(() => (split.hidden = true), SPLIT_MS);
}

/** @param {{ ms: number, medal: number, improved: boolean, previousBest: number, best: number, place: number }} r */
function resultLine({ ms, improved, previousBest, best, place }) {
  const seconds = (/** @type {number} */ v) => (v / 1000).toFixed(2);
  if (place === 1) return 'Fastest today. Your ghost is the one to beat.';
  if (improved && previousBest) return `${seconds(previousBest - ms)}s faster than your best.`;
  if (improved) return 'Your first time on the board.';
  return `${seconds(ms - best)}s off your best.`;
}

/** What it would take to earn the next medal up. */
function nextMedal(/** @type {number} */ medal, /** @type {number} */ ms) {
  const better = medal < 0 ? MEDALS.length - 1 : medal - 1;
  if (better < 0) return '';
  return `${((ms - MEDALS[better].ms) / 1000).toFixed(1)}s more for ${MEDALS[better].id}.`;
}

/** @param {any} r - race_result @param {{ onAgain: () => void }} o */
export function showResult(r, { onAgain }) {
  const medal = r.medal >= 0 ? MEDALS[r.medal].id : '';
  card.className = `race-card${medal ? ` race-card--${medal}` : ''}`;
  const badge = el('div', 'race-card__medal', medal ? medal[0].toUpperCase() + medal.slice(1) : 'Finished');
  const time = el('div', 'race-card__time', formatTime(r.ms));
  const line = el('p', '', resultLine(r));
  const more = el('p', 'dim', [r.place > 1 ? `Number ${r.place} today.` : '', nextMedal(r.medal, r.ms)].filter(Boolean).join(' '));
  const again = /** @type {HTMLButtonElement} */ (el('button', 'btn', 'Race again'));
  const done = /** @type {HTMLButtonElement} */ (el('button', 'btn btn--quiet', 'Done'));
  again.type = done.type = 'button';
  again.addEventListener('click', () => {
    again.blur();
    onAgain();
  });
  done.addEventListener('click', hideResult);
  const buttons = el('div', 'race-card__buttons');
  buttons.append(again, done);
  card.replaceChildren(badge, time, line, more, buttons);
  card.hidden = false;
  clearTimeout(cardTimer);
  cardTimer = setTimeout(hideResult, RACE_RESULT_MS);
}

export function hideResult() {
  card.hidden = true;
  clearTimeout(cardTimer);
}
