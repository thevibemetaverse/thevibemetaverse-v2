// @ts-check
import { state } from './state.js';
import { emit } from './bus.js';

/**
 * Shared UI kit. Every overlay in the game is built from these so it all looks
 * and behaves like one product. Tokens and component classes: styles/base.css.
 */

/** @type {Map<string, Set<(e: KeyboardEvent) => void>>} */
const keyHandlers = new Map();

/** @param {EventTarget | null} t */
export function isTyping(t = document.activeElement) {
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

/**
 * Key binding that stays quiet while the user is typing. Fires once per press.
 * @param {string} code - KeyboardEvent.code
 * @param {(e: KeyboardEvent) => void} cb
 */
export function onKey(code, cb) {
  let set = keyHandlers.get(code);
  if (!set) keyHandlers.set(code, (set = new Set()));
  set.add(cb);
}

/** @param {string} tag @param {string} [className] @param {string} [text] */
export function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Fixed HUD regions. Append into these instead of positioning your own fixed elements.
 * @param {'top-left' | 'top-center' | 'top-right' | 'right' | 'bottom-left' | 'dock'} name
 * @returns {HTMLElement}
 */
export function slot(name) {
  return /** @type {HTMLElement} */ (document.getElementById(`slot-${name}`));
}

/**
 * Icon button in the bottom dock.
 * @param {{ id: string, icon: string, label: string, key?: string, onClick: () => void }} o
 *   icon: inline SVG markup (24×24, stroke=currentColor); label: tooltip + aria; key: shown as a hint
 */
/** Everything the one menu offers, by id. @type {Map<string, { id: string, label: string, onClick: () => void }>} */
export const dockItems = new Map();

export function addDockButton({ id, icon, label, key, onClick }) {
  dockItems.set(id, { id, label, onClick });
  const b = /** @type {HTMLButtonElement} */ (el('button', 'dock-btn'));
  b.type = 'button';
  b.id = `dock-${id}`;
  b.setAttribute('aria-label', label);
  b.innerHTML = icon; // trusted, author-supplied SVG only
  const tip = el('span', 'dock-btn__tip', label);
  if (key) tip.appendChild(el('kbd', '', key));
  b.appendChild(tip);
  b.addEventListener('click', () => {
    b.blur(); // so Space keeps meaning "jump"
    onClick();
  });
  slot('dock').appendChild(b);
  return b;
}

/** @type {{ id: string, root: HTMLElement, onClose?: () => void } | null} */
let openPanelRef = null;

/**
 * Modal-ish side panel. One at a time; Esc, ✕ or reopening the same id closes it.
 * The world keeps running and the player can still walk.
 * @param {{ id: string, title: string, content: HTMLElement, wide?: boolean, onClose?: () => void }} o
 * @returns {boolean} true when now open, false when this call toggled it shut
 */
export function togglePanel({ id, title, content, wide = false, onClose }) {
  const wasOpen = openPanelRef?.id === id;
  closePanel();
  if (wasOpen) return false;
  const root = el('section', `panel${wide ? ' panel--wide' : ''}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', title);
  const head = el('header', 'panel__head');
  const close = /** @type {HTMLButtonElement} */ (el('button', 'panel__close', '×'));
  close.type = 'button';
  close.setAttribute('aria-label', `Close ${title}`);
  close.addEventListener('click', closePanel);
  head.append(el('h2', 'panel__title', title), close);
  const body = el('div', 'panel__body');
  body.appendChild(content);
  root.append(head, body);
  document.body.appendChild(root);
  openPanelRef = { id, root, onClose };
  emit('panel', id);
  return true;
}

export function closePanel() {
  if (!openPanelRef) return;
  const p = openPanelRef;
  openPanelRef = null;
  p.root.remove();
  p.onClose?.();
  emit('panel', null);
}

export function openPanelId() {
  return openPanelRef?.id ?? null;
}

const MAX_TOASTS = 4;

/**
 * Transient message, top-center.
 * @param {string} text
 * @param {{ kind?: 'info' | 'good' | 'bad' | 'event', ms?: number }} [o]
 */
export function toast(text, { kind = 'info', ms = 3200 } = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  while (box.children.length >= MAX_TOASTS) box.firstElementChild?.remove();
  const t = el('div', `toast toast--${kind}`, text);
  box.appendChild(t);
  setTimeout(() => {
    t.classList.add('toast--out');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

export function initUi() {
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (isTyping(e.target)) /** @type {HTMLElement} */ (e.target).blur();
      else closePanel();
    }
    if (e.repeat || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (state.gameState !== 'EXPLORING' && e.code !== 'Escape') return;
    const set = keyHandlers.get(e.code);
    if (set) for (const cb of set) cb(e);
  });
}
