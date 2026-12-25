// @ts-check
import { state } from './state.js';
import { onNet, sendNet } from './net.js';
import { el, togglePanel } from './ui.js';
import { clock } from '../shared/night.js';

/**
 * Every night there has been, newest first, with the names of whoever held it, and who has held the most.
 * Fetched the first time somebody asks to read it.
 *
 * @typedef {{ id: number, n: number, at: number, held: boolean, secs: number, count: number, by: [string, string, number][] }} Row
 */

const FEW = 6;
/** How many of those who held the most, before the nights themselves. */
const BEST = 3;

/** @type {HTMLElement | null} */
let top = null;
/** @type {HTMLElement | null} */
let list = null;
/** @type {HTMLButtonElement | null} */
let more = null;
let oldest = 0;

const mine = (/** @type {string} */ pid) => pid === state.wallet.pid;

/** @param {Row} row */
function nightRow(row) {
  const item = el('li', 'nights__row');
  const head = el('div', 'nights__head');
  head.append(el('span', 'nights__n', `Night ${row.n}`), el('span', row.held ? 'nights__held' : 'nights__lost', row.held ? 'Held' : `Lost after ${clock(row.secs)}`));
  const when = el('time', 'nights__when', new Date(row.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  head.append(when);
  const names = el('div', 'nights__by');
  const write = (/** @type {number} */ n) => {
    names.replaceChildren(...row.by.slice(0, n).map(([pid, name, secs]) => {
      const who = el('span', mine(pid) ? 'nights__who is-you' : 'nights__who', name);
      who.append(el('i', '', clock(secs)));
      return who;
    }));
    const left = row.count - Math.min(n, row.by.length);
    if (!left) return;
    if (row.by.length <= n) return void names.append(el('span', 'nights__who', `and ${left} more`));
    const b = /** @type {HTMLButtonElement} */ (el('button', 'nights__all', `and ${left} more`));
    b.type = 'button';
    b.addEventListener('click', () => write(Infinity));
    names.append(b);
  };
  if (row.count) write(FEW);
  else names.append(el('span', 'nights__who', 'Nobody held on for long.'));
  item.append(head, names);
  return item;
}

onNet('nights', ({ rows, more: older, before, top: best }) => {
  if (!list || !top || !more) return;
  if (!before) {
    list.replaceChildren();
    top.replaceChildren(...best.map((/** @type {[string, string, number, number]} */ [pid, name, n, secs]) => {
      const row = el('li', mine(pid) ? 'nights__best is-you' : 'nights__best');
      row.append(el('span', '', name), el('span', '', n === 1 ? '1 night' : `${n} nights`), el('span', '', clock(secs)));
      return row;
    }));
    const others = [...top.children].slice(BEST);
    if (others.length) {
      const all = /** @type {HTMLButtonElement} */ (el('button', 'nights__all', `and ${others.length} more`));
      all.type = 'button';
      all.addEventListener('click', () => all.parentElement?.replaceWith(...others));
      for (const row of others) row.remove();
      const last = el('li');
      last.append(all);
      top.append(last);
    }
    /** @type {HTMLElement} */ (top.parentElement).hidden = !best.length;
    if (!rows.length) list.append(el('li', 'nights__none', 'No night yet. The first one is still to come.'));
  }
  list.append(...rows.map(nightRow));
  oldest = rows.at(-1)?.id ?? 0;
  more.hidden = !older;
});

/** @param {{ streak: number, best: number }} night */
export function openLog({ streak, best }) {
  const box = el('div', 'nights');
  box.append(el('p', 'nights__sum', `${streak === 1 ? '1 night' : `${streak} nights`} held in a row. The longest was ${best}.`));
  const most = el('section');
  most.hidden = true;
  top = el('ol', 'nights__top');
  most.append(el('h3', 'nights__title', 'Most nights held'), top);
  list = el('ol', 'nights__list');
  more = /** @type {HTMLButtonElement} */ (el('button', 'account__other', 'Earlier nights'));
  more.type = 'button';
  more.hidden = true;
  more.addEventListener('click', () => sendNet({ type: 'night_ask', before: oldest }));
  box.append(most, el('h3', 'nights__title', 'Every night'), list, more);
  const open = togglePanel({ id: 'nights', title: 'The nights', content: box, onClose: () => { top = list = more = null; } });
  if (open) sendNet({ type: 'night_ask' });
}
