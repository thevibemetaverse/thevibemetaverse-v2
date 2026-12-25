import { COMMIT_HASH } from './version.js';
import { state } from './state.js';
import { otherKeys, setMoveKeys } from './key-scheme.js';
import { addDockButton, el } from './ui.js';

const GEAR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"/></svg>';

/** Help text: a new key binding gets a line here too. @type {Record<string, Array<[string, Array<[string, string]>]>>} */
const CONTROLS = {
  keyboard: [
    ['Moving', [
      ['Sprint', 'Shift'], ['Jump', 'Space'], ['Glide', 'Hold Space in the air'],
      ['Dive while gliding', 'Shift'], ['Look around', 'Drag'], ['Zoom', 'Scroll'],
    ]],
    ['Doing things', [
      ['Interact', 'E'], ['Chat', 'Enter'], ['Leave a message', 'N'], ['Emotes', 'G, then 1–9'], ['Wardrobe', 'C'], ['People', 'O'],
      ['Photo mode', 'P'], ['Mute', 'M'], ['Menu', 'Esc / Tab'], ['Settings', 'Ctrl/⌘ + S'],
    ]],
    ['Building', [
      ['Start or stop', 'B'], ['Place', 'Left click'], ['Delete mode', 'X'], ['Delete one thing', 'Right click'], ['Copy a piece', 'Middle click'],
      ['Pick a piece', '1–9'], ['Next or previous set', 'Tab / Q'], ['Turn', 'R / scroll'], ['Tip', 'V'],
      ['Free placement', 'Hold Shift'], ['Undo', 'Z'], ['Zoom', '+ − / Alt + scroll'], ['Leave delete mode, then stop', 'Esc'],
    ]],
  ],
  touch: [
    ['Moving', [
      ['Move', 'Left joystick'], ['Sprint', 'Push joystick all the way'], ['Jump', 'Jump button'],
      ['Glide', 'Hold jump in the air'], ['Dive while gliding', 'Dive button'], ['Look around', 'Drag'], ['Zoom', 'Pinch'],
    ]],
    ['Building', [
      ['Start', 'Hammer button'], ['Move the piece', 'Drag it'], ['Place', 'Tap it or ✓'],
      ['Delete mode', 'Bin button, then tap things'], ['Stop', '✕'],
    ]],
  ],
  gamepad: [
    ['Gamepad', [
      ['Move', 'Left stick'], ['Look around', 'Right stick'], ['Jump / glide', 'A'],
      ['Sprint', 'Right trigger'], ['Interact', 'Y'], ['Emotes', 'D-pad up'],
    ]],
  ],
};

let panel;
let fpsEl;
let controlsEl;
let panelVisible = false;
let frames = 0;
let lastTime = performance.now();

const KEY_SETS = [['arrows', 'Arrow keys'], ['wasd', 'WASD']];

const KEY_NAMES = Object.fromEntries(KEY_SETS);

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

/** Walking and looking never share keys, so choosing one hands the other set to the other. */
function initKeyRows() {
  // Nothing here for a phone.
  if (!matchMedia('(any-pointer: fine)').matches) return;
  const choose = (set) => {
    setMoveKeys(set);
    show();
  };
  const move = keyRow('Move', choose);
  const look = keyRow('Turn the camera', (set) => choose(otherKeys(set)));
  const show = () => {
    move.show(state.moveKeys);
    look.show(otherKeys(state.moveKeys));
    showControls();
  };
  show();
  document.getElementById('key-settings').append(move.row, look.row);
}

export function initSettings() {
  panel = document.getElementById('settings-panel');
  fpsEl = document.getElementById('fps-counter');
  const closeBtn = document.getElementById('settings-close');
  const commitEl = document.getElementById('commit-hash');

  controlsEl = document.getElementById('controls-help');
  initKeyRows();

  commitEl.textContent = COMMIT_HASH;
  addDockButton({ id: 'settings', icon: GEAR_ICON, label: 'Settings', onClick: () => toggle(true) });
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

/** Only what fits the device in your hands. A gamepad can turn up at any time, so this runs on each open. */
function showControls() {
  const sets = [...(state.isTouchDevice ? CONTROLS.touch : CONTROLS.keyboard)];
  if ([...navigator.getGamepads()].some(Boolean)) sets.push(...CONTROLS.gamepad);
  controlsEl.replaceChildren(...sets.flatMap(([title, rows]) => {
    const list = el('dl', 'controls-help__list');
    // Which keys walk is a choice, so those two lines are written from it.
    const chosen = title === 'Moving' && !state.isTouchDevice
      ? [['Move', KEY_NAMES[state.moveKeys]], ['Turn the camera', KEY_NAMES[otherKeys(state.moveKeys)]]] : [];
    for (const [action, input] of [...chosen, ...rows]) list.append(el('dt', '', action), el('dd', '', input));
    return [el('h3', 'controls-help__title', title), list];
  }));
}

function toggle(force) {
  panelVisible = force !== undefined ? force : !panelVisible;
  panel.classList.toggle('hidden', !panelVisible);
  if (panelVisible) {
    showControls();
    frames = 0;
    lastTime = performance.now();
    fpsEl.textContent = '--';
  }
}
