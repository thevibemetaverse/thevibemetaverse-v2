import { COMMIT_HASH } from './version.js';
import { state } from './state.js';
import { otherKeys, setMoveKeys } from './key-scheme.js';
import { dockItems, el, togglePanel } from './ui.js';

let panel;
let fpsEl;
let panelVisible = false;
let frames = 0;
let lastTime = performance.now();

const KEY_SETS = [['arrows', 'Arrow keys'], ['wasd', 'WASD']];

/** One line of choices. `pick` gets the chosen key set. */
function keyRow(label, pick) {
  const row = el('div');
  const options = el('div', 'clothes__options');
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', label);
  const buttons = KEY_SETS.map(([set, name]) => {
    const b = el('button', 'clothes__cut', name);
    b.type = 'button';
    b.addEventListener('click', () => pick(set));
    options.append(b);
    return { set, b };
  });
  row.append(el('div', 'clothes__head', label), options);
  return { row, show: (chosen) => { for (const { set, b } of buttons) b.setAttribute('aria-pressed', String(set === chosen)); } };
}

/** What players can change. Walking and looking never share keys, so choosing one hands the other set to the other. */
function openSettings() {
  const choose = (set) => {
    setMoveKeys(set);
    show();
  };
  const move = keyRow('Move', choose);
  const look = keyRow('Turn the camera', (set) => choose(otherKeys(set)));
  const show = () => {
    move.show(state.moveKeys);
    look.show(otherKeys(state.moveKeys));
  };
  show();
  const content = el('div', 'clothes');
  content.append(move.row, look.row);
  togglePanel({ id: 'settings', title: 'Settings', content });
}

export function initSettings() {
  // It's all about keys so far: nothing in it for a phone.
  if (matchMedia('(any-pointer: fine)').matches) dockItems.set('settings', { id: 'settings', label: 'Settings', onClick: openSettings });
  panel = document.getElementById('settings-panel');
  fpsEl = document.getElementById('fps-counter');
  const closeBtn = document.getElementById('settings-close');
  const commitEl = document.getElementById('commit-hash');

  commitEl.textContent = COMMIT_HASH;
  closeBtn.addEventListener('click', () => toggle(false));

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      toggle();
    }
  });
}

export function updateSettings() {
  if (!panelVisible) return;
  frames++;
  const now = performance.now();
  if (now - lastTime >= 500) {
    const fps = Math.round((frames * 1000) / (now - lastTime));
    fpsEl.textContent = fps;
    frames = 0;
    lastTime = now;
  }
}

function toggle(force) {
  panelVisible = force !== undefined ? force : !panelVisible;
  panel.classList.toggle('hidden', !panelVisible);
  if (panelVisible) {
    frames = 0;
    lastTime = performance.now();
    fpsEl.textContent = '--';
  }
}
