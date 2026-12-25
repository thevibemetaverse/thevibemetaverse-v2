// @ts-check
import { state } from '../state.js';
import { isConnected, sendNet, serverNow } from '../net.js';
import { closePanel, el, openPanelId, togglePanel } from '../ui.js';
import { placeNameAt } from '../places.js';
import { friends, setFriend, setMuted } from '../relations.js';
import { whisper } from '../say.js';
import { NOTES_EACH, NOTE_CHARS, NOTE_DAYS } from '../../shared/notes.js';

/**
 * The words: reading a message, writing one, and the list of your own. No box, like the rest of the talk in the game (say.js).
 *
 * @typedef {{ id: number, text: string, name: string, pid: string, t: number, thanks: number, thanked: boolean, may: boolean, tpose: boolean, steps: string }} Note
 */

const DAY_MS = 86_400_000;
const PANEL_ID = 'notes';
const COUNT_FROM = 60;

const WHY = {
  empty: 'Write something first.',
  words: 'Some words in that can’t be left here. Try saying it another way.',
  link: 'Links, emails and phone numbers can’t be left here.',
  standing: 'Stand on something first.',
  lamp: 'Not under the lamp. A few steps away is fine.',
  close: 'There’s already a message here. Take a few steps.',
  day: 'That’s enough for one day. Come back tomorrow.',
  offline: 'Not connected right now. Trying again.',
};

/** @type {HTMLElement} */
let box;
/** @type {Note | null} */
let reading = null;
/** @type {HTMLInputElement | null} */
let input = null;
/** @type {HTMLElement | null} */
let said = null;
let sending = false;

export const openNote = () => reading;
export const isWriting = () => input !== null;

/** @param {string} label @param {() => void} onClick @param {string} [key] */
function action(label, onClick, key) {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'note__do', label));
  b.type = 'button';
  if (key) b.prepend(el('kbd', '', key));
  b.addEventListener('click', () => {
    b.blur(); // so Space keeps meaning "jump"
    onClick();
  });
  return b;
}

export function initCard() {
  box = el('section', 'note');
  box.hidden = true;
  document.body.appendChild(box);
}

export function closeNote() {
  reading = null;
  input = null;
  said = null;
  sending = false;
  box.hidden = true;
  box.replaceChildren();
}

function ago(/** @type {number} */ t) {
  const minutes = Math.floor((serverNow() - t) / 60_000);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
const thanksText = (/** @type {number} */ n) => (n === 1 ? '1 thank-you' : `${n} thank-yous`);

// -- Reading --

const mine = (/** @type {Note} */ n) => n.pid !== '' && n.pid === state.wallet.pid;

/** Thank them; when there's nobody to thank, or it's done, put it down. */
export function pressNote() {
  if (!reading) return;
  if (mine(reading) || reading.thanked) return closeNote();
  if (!sendNet({ type: 'note_thank', id: reading.id })) return;
  reading.thanked = true;
  reading.thanks++;
  onThank();
  showNote(reading);
}

let onWrite = () => {};
let onThank = () => {};
/** @type {(id: number) => void} */
let onGone = () => {};
/** @param {{ write: () => void, thank: () => void, gone: (id: number) => void }} o */
export function onCard({ write, thank, gone }) {
  onWrite = write;
  onThank = thank;
  onGone = gone;
}

/** @param {Note} n @returns {HTMLElement[]} what else can be done about it, or about whoever wrote it */
function rest(n) {
  const remove = (/** @type {string} */ label) => action(label, () => {
    if (!sendNet({ type: 'note_del', id: n.id })) return;
    closeNote();
    onGone(n.id);
  });
  if (mine(n)) return [remove('Delete')];
  if (!n.pid) return [];
  const all = [];
  if (n.may) all.push(remove('Clear it away'));
  if (!friends.has(n.pid)) {
    all.push(action('Add friend', () => {
      if (!setFriend(n.pid, true)) return;
      whisper(`You’ll hear when ${n.name} arrives.`);
      showNote(n);
    }));
  }
  all.push(
    action('Mute', () => {
      closeNote();
      setMuted(n.pid, true);
      whisper(`${n.name} is muted. They won’t know.`);
    }),
    action('Report', () => {
      if (!sendNet({ type: 'note_report', id: n.id })) return;
      closeNote();
      onGone(n.id);
      whisper('You won’t see that one again.');
    }),
  );
  return all;
}

/** @param {Note} n */
export function showNote(n) {
  closeNote();
  reading = n;
  box.setAttribute('role', 'status');
  box.setAttribute('aria-label', 'Message');
  const head = el('div', 'note__head');
  head.append(el('span', 'note__name', mine(n) ? 'You' : n.name));
  if (n.pid) head.append(el('span', '', ago(n.t)));
  if (n.thanks) head.append(el('span', '', thanksText(n.thanks)));
  const actions = el('div', 'note__actions');
  actions.append(mine(n) || n.thanked ? action('Close', closeNote, 'E') : action('Thank them', pressNote, 'E'), action('Leave your own', onWrite, 'N'));
  const others = rest(n);
  if (others.length) {
    const more = action('More', () => more.replaceWith(...others));
    actions.append(more);
  }
  box.append(head, el('p', 'note__text', n.text), actions);
  box.hidden = false;
}

// -- Writing --

export function openWriter() {
  if (isWriting()) return void input?.focus();
  closeNote();
  closePanel();
  box.removeAttribute('role');
  box.setAttribute('aria-label', 'Leave a message');
  const form = el('form', 'note__form');
  const field = /** @type {HTMLInputElement} */ (el('input', 'note__input'));
  field.type = 'text';
  field.maxLength = NOTE_CHARS;
  field.placeholder = 'Leave a message here';
  field.autocomplete = 'off';
  field.enterKeyHint = 'send';
  field.setAttribute('aria-label', 'Your message');
  const count = el('span', 'note__count');
  field.addEventListener('input', () => {
    count.textContent = field.value.length >= COUNT_FROM ? String(NOTE_CHARS - field.value.length) : '';
    if (!sending) say(HINT);
  });
  field.addEventListener('keydown', (e) => { if (e.code === 'Escape') closeNote(); });
  form.append(field, count);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    send();
  });
  const hint = el('p', 'note__hint');
  hint.setAttribute('role', 'status');
  const actions = el('div', 'note__actions');
  actions.append(action('Leave it', send, 'Enter'), action('Your messages', () => { closeNote(); openMine(); }), action('Cancel', closeNote));
  box.append(form, hint, actions);
  box.hidden = false;
  input = field;
  said = hint;
  say(HINT);
  field.focus();
}

const HINT = 'Whoever finds it will see your last few steps.';
function say(/** @type {string} */ text) {
  if (!said) return;
  said.textContent = text;
  said.classList.toggle('is-no', text !== HINT);
}

function send() {
  if (!input || sending) return;
  if (!input.value.trim()) return say(WHY.empty);
  if (!isConnected()) return say(WHY.offline);
  sending = sendNet({ type: 'note_leave', text: input.value });
}

/** The server said no, and the words are still there to change. @param {{ why: keyof typeof WHY | 'wait', ms?: number }} msg */
export function refused({ why, ms = 0 }) {
  sending = false;
  say(why === 'wait' ? `You just left one. Another in ${Math.ceil(ms / 1000)} seconds.` : WHY[why] ?? WHY.offline);
  input?.focus();
}
/** The line went dead before an answer came. */
export function lostAnswer() {
  if (!sending) return;
  sending = false;
  say(WHY.offline);
}

export function accepted() {
  if (isWriting()) closeNote();
  /** @type {HTMLElement | null} */ (document.activeElement)?.blur?.();
  whisper(`It’ll be here for ${NOTE_DAYS} days.`);
}

// -- Yours --

/** @type {HTMLElement | null} */
let list = null;

export function openMine() {
  if (openPanelId() === PANEL_ID) return;
  const body = el('div', 'notes');
  list = el('ul', 'notes__list');
  body.append(el('p', 'notes__sum', `You can have ${NOTES_EACH} out there at once. After that, the oldest makes room.`), list);
  togglePanel({ id: PANEL_ID, title: 'Your messages', content: body, onClose: () => { list = null; } });
  if (!sendNet({ type: 'notes_mine' })) list?.append(el('li', 'notes__none', WHY.offline));
}

/** @param {{ list: { id: number, text: string, t: number, until: number, thanks: number, x: number, y: number, z: number }[] }} msg */
export function showMine(msg) {
  if (!list) return;
  if (!msg.list.length) return list.replaceChildren(el('li', 'notes__none', 'None yet.'));
  list.replaceChildren(...msg.list.map((n) => {
    const row = el('li', 'notes__row');
    const left = Math.max(1, Math.ceil((n.until - serverNow()) / DAY_MS));
    const about = [placeNameAt(n), left === 1 ? '1 day left' : `${left} days left`, ...(n.thanks ? [thanksText(n.thanks)] : [])].join(' · ');
    const text = el('div');
    text.append(el('p', 'notes__text', n.text), el('p', 'notes__about', about));
    const b = /** @type {HTMLButtonElement} */ (el('button', 'btn btn--quiet btn--small', 'Delete'));
    b.type = 'button';
    b.addEventListener('click', () => { if (sendNet({ type: 'note_del', id: n.id })) onGone(n.id); });
    row.append(text, b);
    return row;
  }));
}
