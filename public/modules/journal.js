// @ts-check
import { on } from './bus.js';
import { sendNet, serverNow } from './net.js';
import { addDockButton, el, onKey, openPanelId, togglePanel } from './ui.js';
import { ITEMS } from '../shared/catalog.js';
import { CHEST_DUST, DAY_MS, STREAK_REWARDS, streakReward } from '../shared/daily.js';
import { claimable, progress, todaysQuests } from './progress-state.js';

/** The journal panel: today's three quests, the bonus chest and the streak calendar. */

const PANEL_ID = 'journal';
const ICON = '<svg viewBox="0 0 24 24"><path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v15.5H7A2.5 2.5 0 0 1 4.5 18V5A1.5 1.5 0 0 1 6 3.5Z"/><path d="M4.5 18A2.5 2.5 0 0 1 7 15.5h11.5"/><path d="m11.5 6.3.9 1.9 2.1.3-1.5 1.5.35 2.1-1.85-1-1.85 1 .35-2.1L8.5 8.5l2.1-.3z"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const ICON_CHEST = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11V9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/><path d="M4 11h16v7.5H4z"/><path d="M10.5 11v2.5h3V11"/></svg>';
const ICON_SHIELD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 5 6v5.5c0 4.3 2.9 7.5 7 9 4.1-1.5 7-4.7 7-9V6z"/></svg>';

/** @type {HTMLButtonElement | null} */
let dockButton = null;
const body = el('div', 'journal');

function dustLabel(/** @type {number} */ amount) {
  return el('span', 'dust', `+${amount}`);
}

/** @param {string} text @param {() => void} onClick */
function claimButton(text, onClick) {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'btn btn--small', text));
  b.type = 'button';
  b.addEventListener('click', () => {
    b.disabled = true; // the server's reply redraws the panel
    onClick();
  });
  return b;
}

function questRow(/** @type {ReturnType<typeof todaysQuests>[number]} */ q) {
  const row = el('li', `quest${q.claimed ? ' is-claimed' : q.done ? ' is-done' : ''}`);
  const words = el('div', 'quest__words');
  words.append(el('div', 'quest__text', q.text), el('div', 'quest__hint dim', q.claimed ? 'Done for today' : q.hint));
  const side = el('div', 'quest__side');
  if (q.claimed) {
    const tick = el('span', 'quest__tick');
    tick.innerHTML = ICON_CHECK;
    side.appendChild(tick);
  } else if (q.done) {
    side.appendChild(claimButton(`Collect ${q.dust}`, () => sendNet({ type: 'quest_claim', index: q.index })));
  } else {
    side.appendChild(dustLabel(q.dust));
  }
  row.append(words, side);
  if (!q.claimed) {
    const bar = el('div', 'quest__bar');
    const fill = el('i');
    fill.style.transform = `scaleX(${q.n / q.goal})`;
    bar.appendChild(fill);
    const count = q.goal === 1 ? '' : `${q.n.toLocaleString('en')} / ${q.goal.toLocaleString('en')}${q.unit ? ` ${q.unit}` : ''}`;
    row.append(bar, el('div', 'quest__count dim', count));
  }
  return row;
}

function chestRow(/** @type {ReturnType<typeof todaysQuests>} */ quests) {
  const left = quests.filter((q) => !q.claimed).length;
  const row = el('div', `chest${progress.chest ? ' is-open' : left ? '' : ' is-ready'}`);
  const icon = el('span', 'chest__icon');
  icon.innerHTML = ICON_CHEST;
  const text = progress.chest ? 'Chest opened. See you tomorrow' : left ? `Finish all three for the chest` : 'All three done';
  row.append(icon, el('div', 'chest__text', text));
  if (!progress.chest && !left) row.appendChild(claimButton(`Open for ${CHEST_DUST}`, () => sendNet({ type: 'chest_claim' })));
  else if (!progress.chest) row.appendChild(dustLabel(CHEST_DUST));
  return row;
}

/** This week of the streak: seven days, today highlighted. */
function calendar(/** @type {number} */ count) {
  const row = el('ol', 'streak__days');
  const first = Math.floor((Math.max(1, count) - 1) / STREAK_REWARDS.length) * STREAK_REWARDS.length + 1;
  for (let day = first; day < first + STREAK_REWARDS.length; day++) {
    const cell = el('li', `streak__day${day < count ? ' is-past' : day === count ? ' is-today' : ''}`);
    cell.append(el('span', 'streak__label', String(day)), el('span', 'streak__dust', String(streakReward(day))));
    cell.setAttribute('aria-label', `Day ${day}, ${streakReward(day)} stardust${day <= count ? ', collected' : ''}`);
    row.appendChild(cell);
  }
  return row;
}

function streakSection() {
  const { count, best, saverReadyIn } = progress.streak;
  const section = el('section', 'streak');
  const head = el('div', 'streak__head');
  head.append(el('h3', '', count === 1 ? 'Day 1 here' : `${count} days in a row`), el('span', 'dim', best > count ? `Best: ${best}` : ''));

  const [next] = ITEMS.filter((item) => item.streak && item.streak > count)
    .sort((a, b) => /** @type {number} */ (a.streak) - /** @type {number} */ (b.streak));
  const goal = next?.streak
    ? `${next.name} joins your wardrobe on day ${next.streak}.`
    : 'Every streak reward is yours.';

  const saver = el('div', 'streak__saver dim');
  const shield = el('span', `streak__shield${saverReadyIn ? '' : ' is-ready'}`);
  shield.innerHTML = ICON_SHIELD;
  saver.append(shield, el('span', '', saverReadyIn
    ? `Streak saver recharges in ${saverReadyIn} ${saverReadyIn === 1 ? 'day' : 'days'}`
    : 'Streak saver ready. Miss a day, keep your count'));
  section.append(head, calendar(count), el('p', 'streak__goal', goal), saver);
  return section;
}

function timeLeft() {
  const minutes = Math.ceil((DAY_MS - (serverNow() % DAY_MS)) / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

function render() {
  if (!progress.ready) {
    body.replaceChildren(el('p', 'dim', 'Connecting to the world. Your journal opens as soon as it answers.'));
    return;
  }
  const quests = todaysQuests();
  const list = el('ul', 'quests');
  list.append(...quests.map(questRow));
  const head = el('div', 'journal__head');
  head.append(el('h3', '', 'Today'), el('span', 'dim', `New quests in ${timeLeft()}`));
  body.replaceChildren(head, list, chestRow(quests), streakSection());
}

function refresh() {
  dockButton?.classList.toggle('has-news', claimable() > 0);
  if (openPanelId() === PANEL_ID) render();
}

export function toggleJournal() {
  render();
  const open = togglePanel({
    id: PANEL_ID, title: 'Journal', content: body,
    onClose: () => dockButton?.classList.remove('is-active'),
  });
  dockButton?.classList.toggle('is-active', open);
}

export function initJournal() {
  dockButton = addDockButton({ id: 'journal', icon: ICON, label: 'Journal', key: 'L', onClick: toggleJournal });
  onKey('KeyL', toggleJournal);
  on('progress', refresh);
}
