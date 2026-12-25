// @ts-check
import { closePanel, dockItems, el, isTyping, openPanelId } from './ui.js';
import { state } from './state.js';

/** The one menu. Everything that isn't the world lives here, out of sight until asked for. */

/** @type {HTMLElement} */
let root;
/** @type {HTMLElement} */
let list;
export const menuOpen = () => root?.classList.contains('is-open') ?? false;

/** Reading order; anything not named here goes at the end. */
const ORDER = ['home', 'invite', 'nights', 'wardrobe', 'journal', 'tape', 'people', 'notes', 'photo', 'emotes', 'chat', 'mute', 'account', 'settings'];
const place = (/** @type {string} */ id) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

function show(/** @type {boolean} */ open) {
  if (open) {
    list.replaceChildren(...[...dockItems.values()]
      .sort((a, b) => place(a.id) - place(b.id))
      .map(({ label, onClick }) => {
        const b = /** @type {HTMLButtonElement} */ (el('button', 'menu__item', label));
        b.type = 'button';
        b.addEventListener('click', () => { show(false); onClick(); });
        return b;
      }));
  }
  root.classList.toggle('is-open', open);
  root.inert = !open;
  if (open) /** @type {HTMLElement | null} */ (list.firstElementChild)?.focus({ preventScroll: true });
}

export function initMenu() {
  root = el('div', 'menu');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Menu');
  root.inert = true;
  list = el('nav', 'menu__list');
  root.append(list);
  root.addEventListener('click', (e) => { if (e.target === root) show(false); });
  const open = /** @type {HTMLButtonElement} */ (el('button', 'menu-open'));
  open.type = 'button';
  open.setAttribute('aria-label', 'Menu');
  open.addEventListener('click', () => {
    open.blur(); // so Space keeps meaning "jump"
    if (openPanelId()) closePanel();
    show(!menuOpen());
  });
  document.body.append(root, open);
  window.addEventListener('keydown', (e) => {
    if (e.repeat || isTyping(e.target)) return;
    if (e.code !== 'Tab' && e.code !== 'Escape') return;
    if (state.buildMode || state.cameraOverride) return;
    if (e.code === 'Escape' && openPanelId()) return;
    if (e.code === 'Tab' && menuOpen()) return; // Tab moves between items
    e.preventDefault();
    if (openPanelId()) closePanel();
    show(!menuOpen());
  }, true);
}
