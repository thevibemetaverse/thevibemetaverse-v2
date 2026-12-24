// @ts-check
import { closePanel, el, openPanelId, toast, togglePanel } from './ui.js';
import { serverNow } from './net.js';

/** The two pieces of paper around wish lanterns: the composer at the stand and the card you read in the air. */

const PANEL_ID = 'lantern';
const MAX_CHARS = 80;
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20S4 15.3 4 9.5A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 20 9.5C20 15.3 12 20 12 20Z"/></svg>';

/** Order matters: the server stores the index. */
export const LANTERN_COLORS = [
  { name: 'Apricot', hex: 0xff9a4d },
  { name: 'Rose', hex: 0xff6f86 },
  { name: 'Honey', hex: 0xffc94a },
  { name: 'Lilac', hex: 0xb48cff },
  { name: 'Mint', hex: 0x6fe3b4 },
];

/** @param {number} color */
const css = (color) => `#${(LANTERN_COLORS[color] ?? LANTERN_COLORS[0]).hex.toString(16).padStart(6, '0')}`;

let nextWishAt = 0;
let chosen = 0;

/** @param {number} at - server time */
export function setNextWishAt(at) {
  nextWishAt = at;
}

function waitText() {
  const minutes = Math.ceil((nextWishAt - serverNow()) / 60_000);
  return minutes > 0 ? `Your last wish is still climbing. You can send another in ${minutes} min` : '';
}

/** @param {(color: number) => void} onPick */
function colorPicker(onPick) {
  const row = el('div', 'wish__colors');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', 'Paper color');
  const swatches = LANTERN_COLORS.map(({ name }, i) => {
    const b = /** @type {HTMLButtonElement} */ (el('button', 'wish__color'));
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', name);
    b.style.setProperty('--swatch', css(i));
    b.addEventListener('click', () => pick(i));
    row.appendChild(b);
    return b;
  });
  const pick = (/** @type {number} */ i) => {
    chosen = i;
    swatches.forEach((s, j) => s.setAttribute('aria-checked', String(i === j)));
    onPick(i);
  };
  pick(chosen);
  return row;
}

/** @param {(text: string, color: number) => boolean} onRelease */
export function openComposer(onRelease) {
  const form = /** @type {HTMLFormElement} */ (el('form', 'wish'));
  const stage = el('div', 'wish__stage');
  const lantern = el('div', 'wish__lantern is-empty');
  stage.appendChild(lantern);

  const input = /** @type {HTMLInputElement} */ (el('input', 'field'));
  input.type = 'text';
  input.maxLength = MAX_CHARS;
  input.placeholder = 'I hope…';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Your wish');
  const left = el('span', 'wish__left');
  const field = el('div', 'wish__field');
  field.append(input, left);

  const submit = /** @type {HTMLButtonElement} */ (el('button', 'btn', 'Let it go'));
  submit.type = 'submit';
  const wait = waitText();
  const note = el('p', 'wish__note', wait || 'It drifts over the lake and the plaza for a week. Anyone who flies close can read it.');

  const refresh = () => {
    const text = input.value.trim();
    lantern.textContent = text || 'Your wish goes here';
    lantern.classList.toggle('is-empty', !text);
    left.textContent = String(MAX_CHARS - input.value.length);
    submit.disabled = !text || Boolean(waitText());
  };
  input.addEventListener('input', refresh);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || waitText()) return;
    submit.disabled = true;
    if (onRelease(text, chosen)) return;
    toast('Not connected right now. Trying again');
    submit.disabled = false;
  });

  form.append(stage, field, colorPicker((i) => form.style.setProperty('--paper', css(i))), submit, note);
  refresh();
  // Next tick, or the E that opened this gets typed into it.
  if (togglePanel({ id: PANEL_ID, title: 'Send up a wish', content: form })) setTimeout(() => input.focus());
}

export function closeComposer() {
  if (openPanelId() === PANEL_ID) closePanel();
}

/** @param {number} t */
function agoText(t) {
  const hours = (serverNow() - t) / 3_600_000;
  if (hours < 1) return 'just now';
  if (hours < 24) return `${Math.floor(hours)} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** @type {HTMLElement | null} */
let card = null;
let hovered = false;

/** Whether the pointer is on the card, so it shouldn't be taken away. */
export const isWishCardHovered = () => hovered;

export function hideWishCard() {
  card?.remove();
  card = null;
  hovered = false;
}

function createCard() {
  const c = el('aside', 'wish-card');
  c.addEventListener('pointerenter', (e) => { hovered = e.pointerType === 'mouse'; });
  c.addEventListener('pointerleave', () => { hovered = false; });
  return c;
}

/**
 * @param {import('./lanterns.js').Wish} wish
 * @param {{ mine: boolean, onLight: () => void, onReport: () => void }} o
 */
export function showWishCard(wish, { mine, onLight, onReport }) {
  const fresh = !card;
  card ??= createCard();
  card.style.setProperty('--paper', css(wish.color));

  const heart = /** @type {HTMLButtonElement} */ (el('button', 'btn btn--small wish-card__light'));
  heart.type = 'button';
  heart.innerHTML = HEART; // our own markup
  const count = wish.hearts ? ` · ${wish.hearts}` : '';
  heart.append(mine ? `${wish.hearts} lit this up` : wish.lit ? `Lit up${count}` : `Light it up${count}`);
  heart.disabled = mine || wish.lit;
  heart.addEventListener('click', () => {
    onLight();
    showWishCard(wish, { mine, onLight, onReport });
  });

  const row = el('div', 'wish-card__row');
  row.appendChild(heart);
  if (wish.pid && !mine) {
    const report = /** @type {HTMLButtonElement} */ (el('button', 'wish-card__report', 'Report'));
    report.type = 'button';
    report.addEventListener('click', onReport);
    row.appendChild(report);
  }
  card.replaceChildren(
    el('p', 'wish-card__text', wish.text),
    el('p', 'wish-card__by', wish.pid ? `${wish.name}, ${agoText(wish.t)}` : wish.name),
    row,
  );
  if (fresh) document.body.appendChild(card);
}
