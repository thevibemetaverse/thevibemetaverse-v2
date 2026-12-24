// @ts-check
import { BUNDLED_HARE, BUNDLED_METAVERSE_EXPLORER, BUNDLED_ROBOT, VIBELING, localAvatarUrl, setPlayerAvatarUrl } from './character.js';
import { onKey, slot } from './ui.js';

/**
 * Who you are, as one small button that opens into the choices. The markup lives
 * in index.html; this gives it icons and moves it into the HUD.
 */

/** @type {{ key: string, path: string | null, label: string, icon: string }[]} */
const AVATARS = [
  { key: 'explorer', path: null, label: 'Explorer', icon: '<circle cx="12" cy="7.5" r="3.7"/><path d="M4.8 20.5c.6-4.2 3.3-6.3 7.2-6.3s6.6 2.1 7.2 6.3"/>' },
  { key: 'robot', path: BUNDLED_ROBOT, label: 'Robot', icon: '<rect x="4.5" y="8" width="15" height="11" rx="3.5"/><path d="M12 8V4.5M9 12.5v1.5M15 12.5v1.5M2.5 12v3M21.5 12v3"/><circle cx="12" cy="3.8" r=".8"/>' },
  { key: 'rabbit', path: BUNDLED_HARE, label: 'Rabbit', icon: '<path d="M8.7 10.5C6.5 7 6.6 3 8.2 2.8c1.7-.2 2.6 3.5 2.9 6.7M15.3 10.5c2.2-3.5 2.1-7.5.5-7.7-1.7-.2-2.6 3.5-2.9 6.7"/><path d="M12 9.5c-3.7 0-6.2 2.4-6.2 5.7S8.5 21 12 21s6.2-2.5 6.2-5.8S15.7 9.5 12 9.5Z"/><path d="M9.7 14.5v.4M14.3 14.5v.4M11.3 17.3l.7.5.7-.5"/>' },
  { key: 'vibeling', path: VIBELING, label: 'Vibeling', icon: '<path d="M12 6.5V4"/><circle cx="12" cy="3" r="1"/><rect x="4" y="6.5" width="16" height="13.5" rx="6.7"/><path d="M9 12v2.5M15 12v2.5"/>' },
];

const svg = (/** @type {string} */ body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

/** @type {HTMLElement | null} */
let bar = null;

function currentKey() {
  const url = localAvatarUrl() || BUNDLED_METAVERSE_EXPLORER;
  return AVATARS.find((a) => (a.path ?? BUNDLED_METAVERSE_EXPLORER) === url)?.key ?? '';
}

/** Opening slides the buttons along, so a double click would land on somebody else. */
const SETTLE_MS = 350;
let openedAt = 0;

function setOpen(/** @type {boolean} */ open) {
  if (!bar) return;
  if (open) openedAt = performance.now();
  bar.classList.toggle('is-open', open);
  for (const b of bar.querySelectorAll('button')) {
    b.setAttribute('aria-expanded', String(open));
  }
}

function syncActive() {
  if (!bar) return;
  const key = currentKey();
  let any = false;
  for (const b of /** @type {NodeListOf<HTMLElement>} */ (bar.querySelectorAll('[data-avatar]'))) {
    const active = b.dataset.avatar === key;
    any ||= active;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  }
  // A custom avatar_url matches nothing; keep one button showing so the picker still opens.
  if (!any) bar.querySelector('[data-avatar]')?.classList.add('active');
}

/** Closed, the only visible button is the current avatar and it opens the rest. */
function onPick(/** @type {string | null} */ path) {
  if (!bar?.classList.contains('is-open')) {
    setOpen(true);
    return;
  }
  if (performance.now() - openedAt < SETTLE_MS) return;
  setOpen(false);
  if ((path ?? '') === localAvatarUrl()) return;
  setPlayerAvatarUrl(path);
  syncActive();
}

export function initAvatarPicker() {
  bar = document.getElementById('avatar-picker');
  if (!bar) return;
  for (const { key, path, label, icon } of AVATARS) {
    let b = /** @type {HTMLButtonElement | null} */ (bar.querySelector(`[data-avatar="${key}"]`));
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.dataset.avatar = key;
    }
    bar.append(b); // in our order, whatever the markup's
    b.innerHTML = svg(icon);
    b.setAttribute('aria-label', `Avatar: ${label}`);
    b.title = label;
    b.addEventListener('click', (e) => {
      /** @type {HTMLElement} */ (e.currentTarget).blur(); // so Space keeps meaning "jump"
      onPick(path);
    });
  }
  slot('top-right').prepend(bar);
  document.querySelector('.avatar-picker-shell')?.remove();
  window.addEventListener('pointerdown', (e) => {
    if (!bar?.contains(/** @type {Node} */ (e.target))) setOpen(false);
  });
  onKey('Escape', () => setOpen(false));
  syncActive();
}
