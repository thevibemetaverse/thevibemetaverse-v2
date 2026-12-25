// @ts-check
import { state } from './state.js';
import { on } from './bus.js';
import { onNet, retryWithin } from './net.js';
import { el } from './ui.js';

/**
 * What you see while the server is away. A deploy says goodbye first, so the screen is up at once; when the server is
 * back, the page loads again to get the new version, and you're standing where you were. Without a goodbye it's only a
 * bad connection: after a while it says so, and carries on where it left off.
 *
 * People who open the link in the meantime get the same screen from sw.js, if they've been here before.
 */

const BACK_KEY = 'vibe:back';
/** Older than this and it's another visit. */
const BACK_MS = 10 * 60_000;
/** A connection may be gone this long before anybody needs to know. */
const PATIENCE_MS = 6_000;

/** @type {HTMLElement | null} */
let screen = null;
let leaving = false;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

function show(/** @type {string} */ title, /** @type {string} */ text) {
  screen?.remove();
  screen = el('div', 'updating');
  screen.setAttribute('role', 'alert');
  screen.append(el('div', 'updating__light'), el('div', 'updating__title', title), el('p', 'updating__text', text));
  document.body.append(screen);
}

function hide() {
  clearTimeout(timer);
  screen?.remove();
  screen = null;
}

/** Where you stood when the page had to load again, once. @returns {{ x: number, z: number, heading: number } | null} */
export function cameBack() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(BACK_KEY) ?? 'null');
    sessionStorage.removeItem(BACK_KEY);
    return saved && Date.now() - saved.at < BACK_MS && [saved.x, saved.z, saved.heading].every(Number.isFinite) ? saved : null;
  } catch {
    return null;
  }
}

function loadAgain() {
  const p = state.player;
  // Someone still in front of the opening picture hasn't stood anywhere yet.
  if (p && !document.body.classList.contains('is-picture')) {
    try {
      sessionStorage.setItem(BACK_KEY, JSON.stringify({ at: Date.now(), x: p.position.x, z: p.position.z, heading: p.rotation.y }));
    } catch { /* they start from the beginning */ }
  }
  location.reload();
}

export function initUpdating() {
  onNet('updating', () => {
    leaving = true;
    retryWithin(4_000);
    clearTimeout(timer);
    show('The metaverse is updating', 'Back in a minute or two. Everything you made is saved.');
  });
  on('net:close', () => {
    if (leaving) return;
    clearTimeout(timer);
    timer = setTimeout(() => show('Reconnecting', 'The connection dropped. You’ll be back as soon as it returns.'), PATIENCE_MS);
  });
  on('net:open', () => {
    if (leaving) loadAgain();
    else hide();
  });
  // Nothing in it touches a page that loads: see sw.js.
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
