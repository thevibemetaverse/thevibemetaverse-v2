// @ts-check
import { state } from './state.js';
import { onNet, sendNet } from './net.js';
import { on } from './bus.js';
import { home } from './land.js';
import { rememberName } from './nametag.js';
import { closePanel, dockItems, el, togglePanel } from './ui.js';

/**
 * Keeping your home: a name and a password. The menu offers it once your lamp is lit; picking up the tools for your
 * first house asks for it, and hands them to you the moment it's done.
 */

const WHY = {
  name: 'Use 3 to 20 letters or numbers.',
  pass: 'Use at least 8 characters.',
  taken: 'Someone has that name.',
  wrong: 'That name and password don’t match.',
  wait: 'Too many tries. Wait a quarter of an hour.',
  busy: 'Try again in a moment.',
  storage: 'This browser blocks storage, so it can’t stay signed in.',
  home: 'This is the browser the home was made on.',
};

let account = '';
/** What they were about to do. @type {(() => void) | null} */
let then = null;
/** @type {HTMLElement | null} */
let line = null;
/** @type {HTMLButtonElement | null} */
let button = null;

function field(/** @type {string} */ label, /** @type {Partial<HTMLInputElement>} */ props) {
  const wrap = el('label', 'account__field', label);
  const input = /** @type {HTMLInputElement} */ (el('input', 'field'));
  Object.assign(input, props);
  wrap.append(input);
  return { wrap, input };
}

/** @param {{ title: string, intro: string, action: string, make: boolean, other?: { label: string, open: () => void } }} o */
function askFor({ title, intro, action, make, other }) {
  const form = /** @type {HTMLFormElement} */ (el('form', 'account'));
  const name = field('Name', { name: 'username', autocomplete: 'username', maxLength: 20, required: true });
  const pass = field('Password', {
    name: 'password', type: 'password', autocomplete: make ? 'new-password' : 'current-password', minLength: 8, maxLength: 128, required: true,
  });
  line = el('p', 'account__line');
  line.setAttribute('role', 'status');
  button = /** @type {HTMLButtonElement} */ (el('button', 'btn', action));
  form.append(el('p', 'account__intro', intro), name.wrap, pass.wrap, line, button);
  if (other) {
    const link = /** @type {HTMLButtonElement} */ (el('button', 'account__other', other.label));
    link.type = 'button';
    link.addEventListener('click', () => { closePanel(); other.open(); });
    form.append(link);
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (button) button.disabled = true;
    if (!sendNet({ type: make ? 'account_make' : 'account_open', name: name.input.value, pass: pass.input.value })) answer({ ok: false, why: 'busy' });
  });
  if (togglePanel({ id: 'account', title, content: form, onClose: () => { then = null; } })) {
    // A moment later, or the key that opened this is typed into it.
    setTimeout(() => name.input.focus({ preventScroll: true }), 0);
  }
}

const openKeep = () => askFor({
  title: 'Keep this home', action: 'Keep it', make: true,
  intro: 'Choose a name and a password, and this home opens from any browser. There’s no email, so we can’t reset the password. Save it somewhere.',
  other: { label: 'I already have a home', open: openReturn },
});
/** Before the first piece. @param {() => void} next */
function openFirst(next) {
  askFor({
    title: 'Before you build', action: 'Start building', make: true,
    intro: 'Choose a name and a password, so what you build is yours from any browser. There’s no email, so we can’t reset the password. Save it somewhere.',
    other: { label: 'I already have a home', open: openReturn },
  });
  then = next;
}
export const openReturn = () => askFor({
  title: 'Go back home', action: 'Open the door', make: false,
  intro: 'The name and password you kept your home with.',
});

function openSignedIn() {
  const box = el('div', 'account');
  line = el('p', 'account__line');
  button = /** @type {HTMLButtonElement} */ (el('button', 'btn btn--quiet', 'Sign out of this browser'));
  button.type = 'button';
  button.addEventListener('click', () => sendNet({ type: 'account_end' }));
  box.append(el('p', 'account__intro', `This home is kept as ${account}. Your name and password open it from any browser.`), line, button);
  togglePanel({ id: 'account', title: account, content: box });
}

function answer(/** @type {{ ok: boolean, name?: string, why?: keyof typeof WHY, moved?: boolean, called?: string }} */ msg) {
  if (msg.moved) {
    if (msg.called) rememberName(msg.called); // or the page would come back and rename them
    return location.reload();
  }
  if (button) button.disabled = false;
  if (!msg.ok) {
    if (line) line.textContent = (msg.why && WHY[msg.why]) || WHY.busy;
    return;
  }
  account = msg.name ?? '';
  offer();
  const next = then;
  closePanel();
  if (account) next?.();
}

/** What the menu says depends on what there is to keep. */
function offer() {
  state.account = account;
  const label = account ? `Kept as ${account}` : home.lit ? 'Keep this home' : 'I’ve been here before';
  dockItems.set('account', { id: 'account', label, onClick: account ? openSignedIn : home.lit ? openKeep : openReturn });
}

export function initAccount() {
  onNet('welcome', (msg) => { account = msg.account ?? ''; offer(); });
  onNet('account', answer);
  on('account:needed', ({ next }) => openFirst(next));
  on('land:ready', offer);
  on('land:lot', offer);
  offer();
}
