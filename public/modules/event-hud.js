// @ts-check
import { state } from './state.js';
import { el, openPanelId, slot, togglePanel } from './ui.js';
import { MOVE_FLAGS } from './net.js';
import { starScore } from './star-shower.js';
import { starsNow, whaleNow } from './event-clock.js';
import { STAR_DUST, STAR_GOAL_MIN_CATCH, STAR_GOAL_REWARD, STAR_SHOWER_S, FIREWORK_COST } from '../shared/events.js';
import { WHALE_BREACH_S, WHALE_FAREWELL_S, WHALE_VISIT_S, createWhalePose, whalePose } from '../shared/whale-path.js';

/** The pill at the top: what's on, or what's next. Text refreshes once a second. */

const REFRESH_S = 1;
const OVERHEAD_DISTANCE = 130;

const svg = (/** @type {string} */ body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICONS = {
  whale: svg('<path d="M2.5 13.5C2.5 9.5 6 8 10 8c4.5 0 6 4 9 3.5 1.5-.3 2-1.5 2-3 0 6-4.5 9-10 9-5 0-8.5-1-8.5-4z"/><path d="M18 5.5c.3 1.8 1.5 3 3 3 .6-1.2.6-2.7 0-4"/><path d="M6.5 12.5v.01M10.5 17.5c0 1.5.8 2.5 2 3"/>'),
  stars: svg('<path d="m14 5 1.7 3.7 4 .5-3 2.8.8 4L14 14l-3.5 2 .8-4-3-2.8 4-.5z"/><path d="M8 15l-4 4M6 12l-2.5 2.5M11 18l-2 2"/>'),
  arrow: svg('<path d="M12 20V5M6 11l6-6 6 6"/>'),
};

/** @type {{ root: HTMLElement, icon: HTMLElement, text: HTMLElement, arrow: HTMLElement, bar: HTMLElement, fill: HTMLElement } | null} */
let pill = null;
/** @type {{ whale: HTMLElement, stars: HTMLElement } | null} */
let guideStatus = null;
let sinceRefresh = REFRESH_S;
let shownScore = -1;
const pose = createWhalePose();
const shown = { icon: '', text: '', live: false, bar: false };

/** 134 → "2:14" @param {number} seconds */
function clock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Phones share the top row with other buttons, so every line has a short form. */
const narrow = matchMedia('(max-width: 640px)');
const fit = (/** @type {string} */ long, /** @type {string} */ short) => (narrow.matches ? short : long);

function whaleText(/** @type {number} */ s, /** @type {number} */ distance) {
  const left = WHALE_VISIT_S - s;
  if (state.moveFlags & MOVE_FLAGS.RIDING) return fit(`Riding the whale, ${clock(left)} left`, `Riding, ${clock(left)}`);
  if (s < WHALE_BREACH_S) return fit('The whale is rising from the sea', 'Whale rising');
  if (left < WHALE_FAREWELL_S) return fit('The whale is on its way home', 'Whale leaving');
  if (distance < OVERHEAD_DISTANCE) return fit('The whale is passing overhead', 'Whale overhead');
  return fit('The whale is circling the island', 'Whale in the sky');
}

function starsText(/** @type {number} */ s) {
  const { n, goal } = starScore;
  const left = clock(STAR_SHOWER_S - s);
  if (n >= goal) return fit(`Goal reached. ${left} left to catch more`, `Goal met, ${left}`);
  return fit(`The island has caught ${n} of ${goal}`, `${n} of ${goal} stars`);
}

/** Screen-relative bearing to a point, in degrees clockwise from straight ahead. */
function bearingTo(/** @type {number} */ x, /** @type {number} */ z) {
  const p = state.player?.position;
  if (!p) return 0;
  const dx = x - p.x;
  const dz = z - p.z;
  const s = Math.sin(state.orbitAngle);
  const c = Math.cos(state.orbitAngle);
  return (Math.atan2(dx * c - dz * s, -dx * s - dz * c) * 180) / Math.PI;
}

let arrowTurn = 0;
/** Turn the arrow the short way round. */
function pointArrow(/** @type {number} */ degrees) {
  arrowTurn += ((((degrees - arrowTurn) % 360) + 540) % 360) - 180;
  if (pill) pill.arrow.style.transform = `rotate(${arrowTurn.toFixed(0)}deg)`;
}

function render(/** @type {{ icon: string, text: string, live: boolean, bar: boolean }} */ next) {
  if (!pill) return;
  if (next.text !== shown.text) pill.text.textContent = next.text;
  if (next.icon !== shown.icon) pill.icon.innerHTML = ICONS[next.icon]; // trusted, from ICONS above
  if (next.live !== shown.live) pill.root.classList.toggle('is-live', next.live);
  if (next.bar !== shown.bar) pill.bar.hidden = !next.bar;
  Object.assign(shown, next);
}

function refresh() {
  if (!pill) return;
  const stars = starsNow();
  const whale = whaleNow();
  pill.arrow.hidden = stars.active || !whale.active || Boolean(state.moveFlags & MOVE_FLAGS.RIDING);
  if (stars.active) {
    render({ icon: 'stars', text: starsText(stars.s), live: true, bar: true });
    pill.fill.style.transform = `scaleX(${Math.min(1, starScore.n / Math.max(1, starScore.goal)).toFixed(3)})`;
  } else if (whale.active) {
    whalePose(whale.s, whale.index, pose);
    const p = state.player?.position ?? pose;
    render({ icon: 'whale', text: whaleText(whale.s, Math.hypot(pose.x - p.x, pose.z - p.z)), live: true, bar: false });
    pointArrow(bearingTo(pose.x, pose.z));
  } else if (stars.nextInS < whale.nextInS) {
    render({ icon: 'stars', text: fit(`Star shower in ${clock(stars.nextInS)}`, `Stars in ${clock(stars.nextInS)}`), live: false, bar: false });
  } else {
    render({ icon: 'whale', text: fit(`The whale returns in ${clock(whale.nextInS)}`, `Whale in ${clock(whale.nextInS)}`), live: false, bar: false });
  }
  if (guideStatus) {
    guideStatus.whale.textContent = whale.active ? `Here for ${clock(WHALE_VISIT_S - whale.s)}` : `Back in ${clock(whale.nextInS)}`;
    guideStatus.stars.textContent = stars.active ? `Falling now, ${clock(STAR_SHOWER_S - stars.s)} left` : `In ${clock(stars.nextInS)}`;
  }
}

function guideEntry(/** @type {string} */ icon, /** @type {string} */ title, /** @type {string} */ text, /** @type {string} */ reward) {
  const root = el('section', 'event-guide');
  const mark = el('span', 'event-guide__icon');
  mark.innerHTML = ICONS[icon]; // trusted, from ICONS above
  const status = el('span', 'chip');
  const foot = el('div', 'event-guide__foot');
  foot.append(status, el('span', '', reward));
  root.append(mark, el('h3', '', title), el('p', 'dim', text), foot);
  return { root, status };
}

function openGuide() {
  const whale = guideEntry(
    'whale', 'The sky whale',
    'Every 15 minutes it breaches from the sea and circles the island. Glide across from the Observatory, or catch the warm air under its belly and let it lift you onto its back.',
    '40 stardust for a 20 second ride'
  );
  const stars = guideEntry(
    'stars', 'Star shower',
    `Every 10 minutes, stars fall all over the island. Run to the beams of light to catch them. Every catch counts toward one goal for everybody.`,
    `${STAR_DUST} each, ${STAR_GOAL_REWARD} for the goal if you caught ${STAR_GOAL_MIN_CATCH}`
  );
  const content = el('div', 'event-guide-list');
  content.append(whale.root, stars.root, el('p', 'dim', `Can't wait? The box in the plaza launches a firework for ${FIREWORK_COST} stardust.`));
  guideStatus = { whale: whale.status, stars: stars.status };
  togglePanel({ id: 'events', title: "What's on", content, onClose: () => (guideStatus = null) });
  refresh();
}

export function initEventHud() {
  const root = /** @type {HTMLButtonElement} */ (el('button', 'chip event-pill'));
  root.type = 'button';
  const icon = el('span', 'event-pill__icon');
  const text = el('span', 'event-pill__text');
  const arrow = el('span', 'event-pill__arrow');
  arrow.innerHTML = ICONS.arrow; // trusted, from ICONS above
  arrow.hidden = true;
  const bar = el('span', 'event-pill__bar');
  bar.hidden = true;
  const fill = el('i');
  bar.append(fill);
  root.append(icon, text, arrow, bar);
  root.addEventListener('click', () => {
    root.blur(); // so Space keeps meaning "jump"
    if (openPanelId() === 'events') guideStatus = null;
    openGuide();
  });
  slot('top-center').prepend(root);
  pill = { root, icon, text, arrow, bar, fill };
}

/** @param {number} delta */
export function updateEventHud(delta) {
  sinceRefresh += delta;
  if (sinceRefresh < REFRESH_S && starScore.n === shownScore) return;
  sinceRefresh = 0;
  shownScore = starScore.n;
  refresh();
}
