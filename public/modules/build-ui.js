// @ts-check
/** The one strip along the bottom while you build: kinds, then pieces and what they're made of. Paint takes its place while you hold the brush, and a red bar in delete mode. */
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { el, onKey } from './ui.js';
import { pieceGeometry } from './build-mesh.js';
import { clearLeftBehind, hand, leftBehind, marked, place, setAway, setFree, stop, take, turnHand, undoLast, toggleBuild, within } from './build-mode.js';
import { crews, letIn } from './build-store.js';
import { home } from './land.js';
import { purse } from './tokens.js';
import { MATERIALS, PIECES, TINTS } from '../shared/pieces.js';
import { priceOf } from '../shared/tokens.js';
import { ITEMS, PAINT_ITEM } from '../shared/unlocks.js';
import { has } from './quests.js';

const GROUPS = [['floor', 'Ground'], ['wall', 'Walls'], ['frame', 'Frame'], ['roof', 'Roof'], ['stairs', 'Stairs'], ['inside', 'Living'], ['power', 'Power'], ['gift', 'Yours']];
/** More of the kit turns up as you build. Pieces standing on the lot → tier. */
const TIERS = [0, 9, 36];
const ICON = 96;
const BIN = '<path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13"/>';
const UNDO = '<path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-3"/>';
const NEAR_FRIEND = 50;
/** Leave the choice alone this long and the strip steps back. */
const QUIET_AFTER = 4;

/** @type {HTMLElement | null} */
let root = null;
/** @type {Record<string, HTMLElement>} */
let part = {};
let group = 'floor';
/** @type {import('./build-house.js').House | null} */
let house = null;
let drawn = '';
let best = 0;
/** Seconds since you last changed what's in your hand. */
let still = 0;
let quiet = false;

/** Counts only ever up within a visit, so nothing disappears from the strip under your hand. @param {import('./build-house.js').House} h */
export function tierOf(h) {
  best = Math.max(best, h.structure.count);
  return TIERS.findLastIndex((n) => best >= n);
}

/** Everything you've built enough for, and everything you've been given. @param {import('../shared/pieces.js').PieceDef} d */
const inKit = (d) => d.tier <= (house ? tierOf(house) : 0) && (d.group !== 'gift' || has(d.key));
const groups = () => GROUPS.filter(([g]) => Object.values(PIECES).some((d) => d.group === g && inKit(d)));
const list = () => Object.values(PIECES).filter((d) => d.group === group && inKit(d));

/** @param {string} name @param {string} label @param {string} icon @param {() => void} act */
function touchButton(name, label, icon, act) {
  const b = /** @type {HTMLButtonElement} */ (el('button', `build__touch build__touch--${name}`));
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
  b.addEventListener('click', act);
  return b;
}

/** A button with a word on it, and its key. @param {string} name @param {string} label @param {string} icon @param {string} key @param {() => void} act */
function rowButton(name, label, icon, key, act) {
  const b = /** @type {HTMLButtonElement} */ (el('button', `build__do build__do--${name}`));
  b.type = 'button';
  if (icon) b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
  b.append(el('span', '', label), el('kbd', '', key));
  b.addEventListener('click', () => { b.blur(); act(); });
  return b;
}

function build() {
  root = el('section', 'build');
  root.setAttribute('aria-label', 'Building');
  root.hidden = true;
  part = { kinds: el('div', 'build__kinds'), pieces: el('div', 'build__pieces'), made: el('div', 'build__made'), friend: el('button', 'build__friend'), bin: rowButton('bin', 'Delete', BIN, 'X', () => setAway(true)), away: el('div', 'build__away'), says: el('p', 'build__says'), purse: el('p', 'build__purse') };
  part.kinds.setAttribute('role', 'tablist');
  const row = el('div', 'build__row');
  part.says.setAttribute('role', 'status');
  part.away.append(part.says, rowButton('undo', 'Undo', UNDO, 'Z', undoLast), rowButton('done', 'Done', '', 'X', () => setAway(false)));
  row.append(part.pieces, part.made, part.bin, part.away);
  const touch = el('div', 'build__hands');
  touch.append(
    touchButton('undo', 'Undo', UNDO, undoLast),
    touchButton('away', 'Delete mode', BIN, () => setAway(!hand.away)),
    touchButton('free', 'Place freely', '<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>', () => setFree(!hand.free)),
    touchButton('turn', 'Turn', '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7M17.5 2.5v4.3h-4.3"/>', () => turnHand(1)),
    touchButton('put', 'Place', '<path d="m5 12.5 4.5 4.5L19 7.5"/>', place),
  );
  const close = touchButton('close', 'Stop building', '<path d="m6 6 12 12M18 6 6 18"/>', stop);
  /** @type {HTMLButtonElement} */ (part.friend).type = 'button';
  part.friend.hidden = true;
  root.append(part.friend, touch, close, part.purse, part.kinds, row);
  document.body.append(root);
  for (let i = 0; i < 9; i++) {
    onKey(`Digit${i + 1}`, () => {
      if (!state.buildMode) return;
      const d = list()[i];
      if (d) take({ t: d.id });
    });
  }
  onKey('KeyQ', () => { if (state.buildMode) show(nextGroup(-1)); });
  window.addEventListener('keydown', (e) => {
    if (!state.buildMode || e.code !== 'Tab') return;
    e.preventDefault();
    show(nextGroup(e.shiftKey ? -1 : 1));
  });
}

function nextGroup(/** @type {number} */ by) {
  const shown = groups().map(([g]) => g);
  return shown[(shown.indexOf(group) + by + shown.length) % shown.length];
}

/** @param {string} g */
function show(g) {
  group = g;
  if (hand.brush) {
    hand.brush = false;
    hand.tint = 0;
  }
  setAway(false);
  const first = list()[0];
  if (first && PIECES[hand.t].group !== g) take({ t: first.id });
  else refreshStrip();
}

/** @param {import('./build-house.js').House} h */
export function openStrip(h) {
  if (!root) build();
  house = h;
  if (root) root.hidden = false;
  drawn = '';
  refreshStrip();
}
export function closeStrip() {
  if (root) root.hidden = true;
  house = null;
}

export function refreshStrip() {
  if (!root || root.hidden || !house) return;
  group = PIECES[hand.t].group;
  const pieces = list();
  const d = PIECES[hand.t];
  tally();
  const key = `${group}|${pieces.length}|${hand.t}|${hand.m}|${hand.tint}|${hand.free}|${hand.away}|${house.structure.count > 0}|${hand.brush}`;
  if (key === drawn) return;
  const samePieces = drawn.split('|').slice(0, 2).join('|') === `${group}|${pieces.length}` && !drawn.endsWith('true');
  drawn = key;
  still = 0;
  root.classList.toggle('is-away', hand.away);
  root.classList.toggle('is-free', hand.free);
  root.classList.toggle('is-bare', !house.structure.count);
  part.kinds.replaceChildren(...groups().map(([id, label]) => {
    const b = /** @type {HTMLButtonElement} */ (el('button', 'build__kind', label));
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(id === group && !hand.away));
    b.addEventListener('click', () => { b.blur(); show(id); });
    return b;
  }));
  const tier = tierOf(house);
  if (hand.brush) {
    part.pieces.replaceChildren(...TINTS.map((c, i) => ({ c, i })).filter(({ i }) => !PAINT_ITEM[i] || has(PAINT_ITEM[i])).map(({ c, i }) => swatch(PAINT_ITEM[i] ? ITEMS[PAINT_ITEM[i]].name : i ? `Paint ${i}` : 'Bare', c || 'transparent', i === hand.tint, () => {
      hand.tint = i;
      refreshStrip();
    })));
  } else if (!samePieces) {
    part.pieces.replaceChildren(...pieces.map((p, i) => {
      const b = /** @type {HTMLButtonElement} */ (el('button', 'build__piece'));
      b.type = 'button';
      b.dataset.id = String(p.id);
      b.title = p.name;
      b.setAttribute('aria-label', p.name);
      if (i < 9) b.append(el('kbd', '', String(i + 1)));
      icon(p.id, p.mats[0], b);
      b.addEventListener('click', () => { b.blur(); take({ t: p.id, tint: 0 }); });
      return b;
    }));
  }
  if (!hand.brush) {
    for (const b of /** @type {Iterable<HTMLElement>} */ (part.pieces.children)) {
      const mine = b.dataset.id === String(hand.t);
      b.setAttribute('aria-pressed', String(mine && !hand.away));
      if (mine) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  const mats = hand.brush ? [] : d.mats.filter((m, i) => !i || MATERIALS[m].tier <= tier);
  part.made.replaceChildren(
    ...(mats.length > 1 ? mats.map((m) => swatch(MATERIALS[m].name, MATERIALS[m].color, m === hand.m, () => take({ t: hand.t, m }))) : []),
    ...(tier || Object.values(PAINT_ITEM).some(has) ? [brush()] : []),
  );
}

/** Seconds left of saying where to find more. */
let dear = 0;
/** They tried to put down something they can't pay for. */
export function tooDear() {
  dear = 5;
  tally();
}

/** What it costs, or what comes back, and what you have. */
function tally() {
  if (!house) return;
  const have = purse();
  const cost = priceOf(hand.t, hand.m);
  if (hand.away) {
    const says = consequence();
    if (part.says.textContent !== says) part.says.textContent = says;
  }
  const text = dear > 0 ? 'Not enough. Find loose ground' : hand.brush || hand.away ? `${have} tokens` : `${cost} of ${have} tokens`;
  if (part.purse.textContent !== text) part.purse.textContent = text;
  part.purse.classList.toggle('is-short', !hand.away && !hand.brush && cost > have);
}

/** Delete mode's one line: what a click would do, before it does it. */
function consequence() {
  const it = marked();
  const touch = state.isTouchDevice;
  if (!it) return touch ? 'Tap anything to delete it' : 'Click anything to delete it';
  if (it.blocked) return 'You can only delete what you added';
  if (!it.falls) return `Delete the ${it.name}`;
  const rest = it.falls === 1 ? '1 more piece falls with it' : `${it.falls} more pieces fall with it`;
  return `${touch ? 'Tap again to delete' : 'Delete'} the ${it.name}. ${rest}`;
}

function brush() {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'build__brush'));
  b.type = 'button';
  b.title = 'Brush';
  b.setAttribute('aria-label', 'Brush');
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5 19.5 9.5 11 16l-3-3zM8 13c-2.5 0-3.5 1.5-3.6 3.4C4.300 18 3.500 19 2.800 19.500 6 20.500 11 20 11 16"/></svg>';
  b.setAttribute('aria-pressed', String(hand.brush));
  b.addEventListener('click', () => {
    b.blur();
    setAway(false);
    hand.brush = !hand.brush;
    if (!hand.brush) hand.tint = 0;
    refreshStrip();
  });
  return b;
}

/** @param {string} label @param {string} color @param {boolean} on_ @param {() => void} act */
function swatch(label, color, on_, act) {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'build__swatch'));
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-pressed', String(on_));
  b.style.setProperty('--dye', color);
  b.addEventListener('click', () => { b.blur(); act(); });
  return b;
}

// ── Pictures of the pieces ────────────────────────────────────

/** @type {Map<string, string>} */
const pictures = new Map();
/** @type {Array<{ t: number, m: number, into: HTMLElement }>} */
const queue = [];
/** @type {{ target: THREE.WebGLRenderTarget, scene: THREE.Scene, mesh: THREE.Mesh, camera: THREE.OrthographicCamera, canvas: HTMLCanvasElement, pixels: Uint8Array } | null} */
let studio = null;
let painted = false;
/** Rough linear colour of each surface. */
const TONES = {
  wood: [0.2, 0.125, 0.07], plaster: [0.5, 0.47, 0.41], concrete: [0.27, 0.265, 0.25], brick: [0.27, 0.115, 0.08], steel: [0.36, 0.38, 0.4],
  slate: [0.32, 0.32, 0.32], brass: [0.46, 0.3, 0.1], glass: [0.34, 0.42, 0.45],
};

/** @param {number} t @param {number} m @param {HTMLElement} into */
function icon(t, m, into) {
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  into.prepend(img);
  const known = pictures.get(`${t}:${m}`);
  if (known) img.src = known;
  else queue.push({ t, m, into: img });
}

/** Fingers have no B: on ground you can build on, one more button beside the board. */
function offerTools(/** @type {number} */ delta) {
  if (!state.isTouchDevice || (idle += delta) < 0.4) return;
  idle = 0;
  const can = !state.buildMode && !!within();
  if (can === offering) return;
  offering = can;
  if (!tools) {
    tools = touchButton('open', 'Build', '<path d="m13.5 9.5-8.8 8.8a1.8 1.8 0 0 0 2.5 2.5L16 12M11 6.5l3-3c2.2-.6 4.4 0 6 1.6l-1.6 1.7 1.8 1.8-3.4 3.4z"/>', toggleBuild);
    document.body.append(tools);
  }
  tools.hidden = !can;
}

/** Two a frame, with the game's own renderer. */
export function updateStrip(/** @type {number} */ delta) {
  offerTools(delta);
  seeOff(delta);
  if (!house) return;
  still += delta;
  if (dear > 0 && (dear -= delta) <= 0) tally();
  if (quiet !== still > QUIET_AFTER) {
    quiet = !quiet;
    root?.classList.toggle('is-quiet', quiet);
  }
  friend(delta);
  // What you're looking at first; what you've already left behind can wait until it's asked for again.
  for (let i = queue.length - 1; i >= 0; i--) if (!queue[i].into.isConnected) queue.splice(i, 1);
  for (let n = 0; n < 2 && queue.length; n++) if (!paint(queue[0])) return;
}

/** @param {{ t: number, m: number, into: HTMLElement }} job @returns {boolean} false: nothing came out, try again */
function paint(job) {
  const { renderer } = state;
  if (!renderer) return false;
  if (!studio) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: 'attribute vec4 aColor; varying vec3 vN; varying vec3 vC; void main() { vN = normal; vC = aColor.rgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // Overcast light and lifted blacks: shapes to recognise, not little photographs.
      fragmentShader: `varying vec3 vN; varying vec3 vC; void main() {
        vec3 n = normalize(vN);
        float shade = 0.66 + 0.26 * n.y + 0.1 * n.z - 0.08 * n.x;
        vec3 c = mix(vec3(0.2, 0.19, 0.175), min(vC, vec3(0.62)), 0.72) * shade;
        gl_FragColor = vec4(pow(c * 1.25, vec3(0.4545)), 1.0); }`,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.frustumCulled = false;
    mesh.onAfterRender = () => { painted = true; };
    const scene = new THREE.Scene();
    scene.add(mesh);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = ICON;
    studio = { target: new THREE.WebGLRenderTarget(ICON, ICON, { samples: 4 }), scene, mesh, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400), canvas, pixels: new Uint8Array(ICON * ICON * 4) };
  }
  const { target, scene, mesh, camera, canvas, pixels } = studio;
  const g = pieceGeometry(job.t, job.m, TONES);
  g.computeBoundingSphere();
  const s = /** @type {THREE.Sphere} */ (g.boundingSphere);
  mesh.geometry = g;
  const r = s.radius * 1.02;
  Object.assign(camera, { left: -r, right: r, top: r, bottom: -r });
  camera.position.set(s.center.x + 60, s.center.y + 52, s.center.z + 96);
  camera.lookAt(s.center);
  camera.updateProjectionMatrix();
  const before = renderer.getRenderTarget();
  const clear = renderer.getClearAlpha();
  const auto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(target);
  renderer.setClearAlpha(0);
  renderer.clear();
  painted = false;
  renderer.render(scene, camera);
  renderer.readRenderTargetPixels(target, 0, 0, ICON, ICON, pixels);
  renderer.setRenderTarget(before);
  renderer.setClearAlpha(clear);
  renderer.shadowMap.autoUpdate = auto;
  g.dispose();
  // Nothing came out (a skipped frame, a lost context): keep the job and try again.
  if (!painted || !pixels.some((v, i) => i % 4 === 3 && v)) return false;
  queue.shift();
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const out = ctx.createImageData(ICON, ICON);
  for (let y = 0; y < ICON; y++) out.data.set(pixels.subarray((ICON - 1 - y) * ICON * 4, (ICON - y) * ICON * 4), y * ICON * 4);
  ctx.putImageData(out, 0, 0);
  const url = canvas.toDataURL();
  pictures.set(`${job.t}:${job.m}`, url);
  /** @type {HTMLImageElement} */ (job.into).src = url;
  return true;
}

let idle = 0;
let offering = false;
/** @type {HTMLButtonElement | null} */
let tools = null;

// ── Building together ─────────────────────────────────────────

let since = 0;
let offered = '';
/** How long the line stays, in seconds; after that, letting them in is in the menu. */
const OFFER_FOR = 12;
/** Who's visiting, and how much of their line is left. @type {Map<string, number>} */
const visits = new Map();
let round = 0;
/** A visit ends when they walk well away, whether you're building or not. */
function seeOff(/** @type {number} */ delta) {
  if (!visits.size || (round += delta) < 1) return;
  round = 0;
  for (const id of visits.keys()) {
    const r = state.remotePlayers.get(id);
    if (!r || !state.player || r.group.position.distanceTo(state.player.position) > NEAR_FRIEND * 2.5) visits.delete(id);
  }
}
/** Someone's standing on your lot while you build: once a visit, one line lets them join in. */
function friend(/** @type {number} */ delta) {
  since += delta;
  if (since < 0.5 || !house || !state.player) return;
  const passed = since;
  since = 0;
  const rest = leftBehind();
  if (rest) {
    if (offered === `rest:${rest.pid}`) return;
    offered = `rest:${rest.pid}`;
    part.friend.hidden = false;
    part.friend.textContent = `Take away everything ${rest.name || 'they'} added`;
    part.friend.onclick = () => {
      clearLeftBehind();
      part.friend.hidden = true;
    };
    return;
  }
  const p = state.player.position;
  let who = null;
  if (house.lot === home.lot) {
    const crew = new Set((crews.get(house.lot) ?? []).map(([pid]) => pid));
    for (const r of state.remotePlayers.values()) {
      if (crew.has(r.pid) || r.group.position.distanceTo(p) > NEAR_FRIEND) continue;
      const left = (visits.get(r.id) ?? OFFER_FOR) - (offered === r.id ? passed : 0);
      visits.set(r.id, left);
      if (left <= 0) continue;
      who = r;
      break;
    }
  }
  const id = who?.id ?? '';
  if (id === offered) return;
  offered = id;
  part.friend.hidden = !who;
  if (!who) return;
  part.friend.textContent = `Let ${who.name} build here`;
  part.friend.onclick = () => {
    letIn(id);
    part.friend.hidden = true;
  };
}
on('tokens', tally);
on('net:close', () => {
  offered = '';
  visits.clear();
});
