// @ts-check
import { on } from './bus.js';
import { addDockButton, el, onKey, openPanelId, togglePanel } from './ui.js';
import { CAST } from './npc-cast.js';
import { quests, useSample } from './quests.js';
import { state } from './state.js';
import { POCKET, QUESTS, answerOf, stepOf } from '../shared/quests.js';

/** A small notebook: what's in your pocket, what you've said you'd do, what you said. No map in it. */

/** @param {string} head @param {HTMLElement[]} rows */
function part(head, rows) {
  const root = el('section', 'book__part');
  root.append(el('h3', 'book__head', head), ...rows);
  return root;
}
/** @param {string} name @param {string} text */
function entry(name, text) {
  const root = el('div', 'book__entry');
  root.append(el('span', 'book__name', name), el('p', '', text));
  return root;
}

function pages() {
  const root = el('div', 'book');
  const mine = quests();
  /** @type {HTMLElement[]} */
  const doing = [];
  /** @type {HTMLElement[]} */
  const said = [];
  for (const q of QUESTS) {
    const e = mine.log[q.id];
    const a = e && answerOf(q.id, e.a);
    if (!a) continue;
    const step = stepOf(mine, q.id);
    const who = CAST[q.who].name;
    if (e.done) {
      said.push(entry(q.name, e.free ? `${a.note} Tam’s people did it for you. ${step ? `You could still do it by hand. ${step.hint}` : ''}` : a.note));
      continue;
    }
    const row = entry(q.name, step ? step.hint : `Go back to ${who}.`);
    if (step && mine.samples) {
      const use = /** @type {HTMLButtonElement} */ (el('button', 'book__act', 'Let the free sample do it'));
      use.type = 'button';
      use.addEventListener('click', () => { useSample(q.id); });
      row.append(use);
    }
    doing.push(row);
  }
  if (mine.pocket) {
    const it = POCKET[/** @type {keyof typeof POCKET} */ (mine.pocket)];
    const spent = mine.pocket === 'sample' && !mine.samples;
    root.append(part('In your pocket', [entry(it.name, spent ? 'Empty now.' : it.does)]));
  }
  if (doing.length) root.append(part('You said you would', doing));
  if (said.length) root.append(part('What you said', said));
  if (!root.children.length) root.append(el('p', 'book__does', 'Nothing in here yet. Someone will ask you something.'));
  return root;
}

const open = () => togglePanel({ id: 'journal', title: 'Notebook', content: pages() });

export function initNotebook() {
  addDockButton({ id: 'journal', icon: '', label: 'Notebook', onClick: open });
  onKey('KeyJ', () => { if (!state.buildMode) open(); });
  on('quests', () => {
    if (openPanelId() !== 'journal') return;
    document.querySelector('.panel .book')?.replaceWith(pages());
  });
}
