// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { addDockButton, closePanel, el, onKey, toast } from './ui.js';
import { groundHeightAt } from './physics.js';
import { renderFrame } from './postfx.js';
import { playSfx } from './audio.js';
import { playEmote } from './emotes.js';
import { PLAYER_TARGET_HEIGHT } from './constants.js';
import { setNametagsHidden } from './nametag.js';
import { FILTERS, bakeFilter, cssFilter } from './photo-filters.js';
import { placeNameAt } from './places.js';

/**
 * Photo mode: the world keeps moving, the HUD steps aside and the camera is yours.
 * Drives the camera through `state.cameraOverride`.
 */

const ICON = '<svg viewBox="0 0 24 24"><path d="M4 8.5h3.2L8.8 6h6.400l1.600 2.500H20V18.500H4Z"/><circle cx="12" cy="13.2" r="3.3"/></svg>';
const POSES = [['wave', 'Wave'], ['dance', 'Dance'], ['sit', 'Sit']];
const FOV_MIN = 18;
const FOV_MAX = 90;
const DIST_MIN = 5;
const DIST_MAX = 110;
const PITCH_MIN = -1.1;
const PITCH_MAX = 1.45;
const PAN_MAX = 45;
const FOLLOW = 10;
/** Saved pictures are rendered at least this tall, however low the live resolution has dropped. */
const MIN_PHOTO_HEIGHT = 1080;
const MAX_PHOTO_SIDE = 3200;
/** Frame thickness and caption height, as fractions of the picture's shorter side. */
const FRAME_EDGE = 0.026;
const FRAME_FOOT = 0.1;
const PAPER = '#fff6ee';
const INK = '#2b2145';
const FONT = "ui-rounded, 'SF Pro Rounded', Quicksand, Nunito, 'Segoe UI Variable Display', system-ui, sans-serif";

/** @type {HTMLElement | null} */
let root = null;
/** @type {HTMLElement} */
let frameEl;
/** @type {HTMLElement} */
let flashEl;
/** @type {HTMLInputElement} */
let lens;
let filter = FILTERS[0];
let framed = true;
let savedFov = 60;
let place = '';

/** Where the camera wants to be; `shown` eases toward it. */
const goal = { yaw: 0, pitch: 0.25, dist: 28, fov: 60 };
const shown = { ...goal };
const pan = new THREE.Vector3();
const shownPan = new THREE.Vector3();
const _target = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/** @type {Map<number, { x: number, y: number }>} */
const pointers = new Map();

// ── Camera ────────────────────────────────────────────────────

/** Start from exactly what the player was looking at. @param {THREE.PerspectiveCamera} camera */
function adoptView(camera) {
  if (!state.player) return;
  _target.copy(state.player.position);
  _target.y += PLAYER_TARGET_HEIGHT * 0.55;
  const offset = _right.copy(camera.position).sub(_target);
  goal.dist = THREE.MathUtils.clamp(offset.length(), DIST_MIN, DIST_MAX);
  goal.yaw = Math.atan2(offset.x, offset.z);
  goal.pitch = THREE.MathUtils.clamp(Math.asin(offset.y / Math.max(offset.length(), 0.01)), PITCH_MIN, PITCH_MAX);
  goal.fov = THREE.MathUtils.clamp(camera.fov, FOV_MIN, FOV_MAX);
  pan.set(0, 0, 0);
  shownPan.set(0, 0, 0);
  Object.assign(shown, goal);
}

/** @param {THREE.PerspectiveCamera} camera @param {number} delta */
function driveCamera(camera, delta) {
  if (!state.player) return;
  const k = 1 - Math.exp(-FOLLOW * delta);
  shown.yaw += (goal.yaw - shown.yaw) * k;
  shown.pitch += (goal.pitch - shown.pitch) * k;
  shown.dist += (goal.dist - shown.dist) * k;
  shown.fov += (goal.fov - shown.fov) * k;
  shownPan.lerp(pan, k);

  _target.copy(state.player.position).add(shownPan);
  _target.y += PLAYER_TARGET_HEIGHT * 0.55;
  const flat = Math.cos(shown.pitch) * shown.dist;
  camera.position.set(
    _target.x + Math.sin(shown.yaw) * flat,
    _target.y + Math.sin(shown.pitch) * shown.dist,
    _target.z + Math.cos(shown.yaw) * flat,
  );
  const floor = groundHeightAt(camera.position.x, camera.position.z, camera.position.y + 4) + 1.2;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(_target);
  if (Math.abs(camera.fov - shown.fov) > 0.01) {
    camera.fov = shown.fov;
    camera.updateProjectionMatrix();
  }
}

/** Screen-space drag → move the subject around the picture. @param {number} dx @param {number} dy */
function panBy(dx, dy) {
  const camera = state.camera;
  if (!camera) return;
  const unitsPerPx = (2 * goal.dist * Math.tan((goal.fov * Math.PI) / 360)) / window.innerHeight;
  _right.setFromMatrixColumn(camera.matrixWorld, 0);
  _up.setFromMatrixColumn(camera.matrixWorld, 1);
  pan.addScaledVector(_right, -dx * unitsPerPx).addScaledVector(_up, dy * unitsPerPx).clampLength(0, PAN_MAX);
}

/** @param {number} dx @param {number} dy */
function orbitBy(dx, dy) {
  const speed = 0.005 * (goal.fov / 60);
  goal.yaw -= dx * speed;
  goal.pitch = THREE.MathUtils.clamp(goal.pitch + dy * speed, PITCH_MIN, PITCH_MAX);
}

/** @param {number} factor */
function zoomBy(factor) {
  goal.dist = THREE.MathUtils.clamp(goal.dist * factor, DIST_MIN, DIST_MAX);
}

function pinchState() {
  const [a, b] = pointers.values();
  return { gap: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** One finger or left-drag orbits; two fingers or right-drag pans; pinch and wheel zoom. @param {HTMLElement} stage */
function bindStage(stage) {
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  stage.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const before = pointers.size === 2 ? pinchState() : null;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (before) {
      const after = pinchState();
      zoomBy(before.gap / Math.max(after.gap, 1));
      panBy(after.x - before.x, after.y - before.y);
    } else if (e.buttons & 2 || e.shiftKey) panBy(dx, dy);
    else orbitBy(dx, dy);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    stage.addEventListener(type, (e) => pointers.delete(/** @type {PointerEvent} */ (e).pointerId));
  }
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomBy(Math.exp(THREE.MathUtils.clamp(e.deltaY, -120, 120) * 0.0016));
  }, { passive: false });
}

// ── Picture ───────────────────────────────────────────────────

/** Render once at print resolution and copy the pixels out before the browser clears them. */
function grabFrame() {
  const renderer = /** @type {THREE.WebGLRenderer} */ (state.renderer);
  const liveRatio = renderer.getPixelRatio();
  const wanted = Math.max(liveRatio, window.devicePixelRatio || 1, MIN_PHOTO_HEIGHT / window.innerHeight);
  const ratio = Math.min(wanted, MAX_PHOTO_SIDE / Math.max(window.innerWidth, window.innerHeight));
  const resize = (/** @type {number} */ r) => {
    renderer.setPixelRatio(r);
    emit('resize');
  };
  const canvas = document.createElement('canvas');
  try {
    resize(ratio);
    renderFrame(0);
    canvas.width = renderer.domElement.width;
    canvas.height = renderer.domElement.height;
    canvas.getContext('2d')?.drawImage(renderer.domElement, 0, 0);
  } finally {
    resize(liveRatio);
    renderFrame(0); // never show a blank frame between resolutions
  }
  return canvas;
}

/** @param {CanvasRenderingContext2D} ctx */
function drawFrame(ctx) {
  const { width: w, height: h } = ctx.canvas;
  const edge = Math.min(w, h) * FRAME_EDGE;
  const foot = Math.min(w, h) * FRAME_FOOT;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, edge);
  ctx.fillRect(0, 0, edge, h);
  ctx.fillRect(w - edge, 0, edge, h);
  ctx.fillRect(0, h - foot, w, foot);
  ctx.fillStyle = INK;
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${foot * 0.38}px ${FONT}`;
  ctx.fillText(place, edge * 1.6, h - foot / 2);
  ctx.textAlign = 'right';
  ctx.globalAlpha = 0.62;
  ctx.font = `500 ${foot * 0.27}px ${FONT}`;
  ctx.fillText('thevibemetaverse', w - edge * 1.6, h - foot / 2);
}

function flash() {
  flashEl.classList.remove('is-on');
  void flashEl.offsetWidth; // restart the animation
  flashEl.classList.add('is-on');
}

function shoot() {
  if (!root || root.querySelector('.photo__review')) return;
  playSfx('shutter');
  const canvas = grabFrame();
  flash();
  const ctx = canvas.getContext('2d');
  if (ctx) {
    bakeFilter(ctx, filter);
    if (framed) drawFrame(ctx);
  }
  emit('quest', { id: 'photo' });
  canvas.toBlob((jpeg) => {
    if (jpeg && root) showReview(canvas, jpeg);
  }, 'image/jpeg', 0.92);
}

/** @param {string} text @param {string} className @param {() => void} onClick */
function button(text, className, onClick) {
  const b = /** @type {HTMLButtonElement} */ (el('button', className, text));
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** @param {HTMLCanvasElement} canvas @param {Blob} jpeg */
function showReview(canvas, jpeg) {
  const url = URL.createObjectURL(jpeg);
  const fileName = `vibe-${place.toLowerCase().replace(/[^a-z]+/g, '-')}.jpg`;
  const file = new File([jpeg], fileName, { type: 'image/jpeg' });
  const review = el('div', 'photo__review');
  const print = /** @type {HTMLImageElement} */ (el('img', 'photo__print'));
  print.src = url;
  print.alt = `Your photo: ${place}`;

  const back = () => {
    review.remove();
    URL.revokeObjectURL(url);
  };
  const save = () => {
    const a = /** @type {HTMLAnchorElement} */ (el('a'));
    a.href = url;
    a.download = fileName;
    a.click();
    toast('Saved to your downloads', { kind: 'good' });
  };
  const share = async () => {
    try {
      await navigator.share({ files: [file], title: 'The Vibe Metaverse' });
    } catch (err) {
      if (/** @type {Error} */ (err).name !== 'AbortError') save();
    }
  };
  const copy = async () => {
    try {
      // Safari only allows clipboard writes that start inside the click, so hand it the promise.
      const png = new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png');
      });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': /** @type {Promise<Blob>} */ (png) })]);
      toast('Copied. Paste it anywhere', { kind: 'good' });
    } catch {
      toast("Your browser won't let us copy pictures. Save it instead");
    }
  };

  const actions = el('div', 'photo__actions');
  const canShare = navigator.canShare?.({ files: [file] }) ?? false;
  if (canShare) actions.append(button('Share', 'btn', share));
  actions.append(
    button('Save', canShare ? 'btn btn--quiet' : 'btn', save),
    button('Copy', 'btn btn--quiet', copy),
    button('Take another', 'btn btn--quiet', back),
  );
  review.append(print, actions);
  root?.appendChild(review);
}

// ── Interface ─────────────────────────────────────────────────

/** @param {HTMLElement[]} group @param {HTMLElement} chosen */
function press(group, chosen) {
  for (const b of group) b.setAttribute('aria-pressed', String(b === chosen));
}

function filterRow() {
  const row = el('div', 'photo__row photo__filters');
  const options = FILTERS.map((f) => {
    const b = button(f.name, 'photo__opt', () => {
      filter = f;
      press(options, b);
      if (state.renderer) state.renderer.domElement.style.filter = cssFilter(f);
    });
    return b;
  });
  press(options, options[FILTERS.indexOf(filter)]);
  row.append(...options);
  return row;
}

function applyFramePreview() {
  frameEl.hidden = !framed;
  const side = Math.min(window.innerWidth, window.innerHeight);
  const foot = side * FRAME_FOOT;
  frameEl.style.borderWidth = `${side * FRAME_EDGE}px ${side * FRAME_EDGE}px ${foot}px`;
  frameEl.parentElement?.style.setProperty('--foot', framed ? `${foot}px` : '0px');
  const caption = /** @type {HTMLElement} */ (frameEl.firstElementChild);
  caption.style.height = `${foot}px`;
  caption.style.fontSize = `${foot * 0.38}px`;
}

/** @param {string} id */
function pose(id) {
  // Emotes only play while exploring; photo mode is the one other place they belong.
  state.gameState = 'EXPLORING';
  playEmote(id);
  state.gameState = 'PROMPTING';
  showFace();
}

/** Swing round to the front if the camera is looking at someone's back. */
function showFace() {
  if (!state.player) return;
  const off = THREE.MathUtils.euclideanModulo(state.player.rotation.y - goal.yaw + Math.PI, Math.PI * 2) - Math.PI;
  if (Math.abs(off) < 1.2) return;
  goal.yaw += off - Math.sign(off) * 0.4;
  goal.dist = Math.min(goal.dist, 18);
  goal.pitch = Math.min(goal.pitch, 0.18);
}

function mainRow() {
  const row = el('div', 'photo__row');
  const poses = el('div', 'photo__side');
  for (const [id, name] of POSES) poses.appendChild(button(name, 'photo__opt', () => pose(id)));
  const shutter = button('', 'photo__shutter', shoot);
  shutter.setAttribute('aria-label', 'Take photo');
  const right = el('div', 'photo__side');
  const frameToggle = button('Frame', 'photo__opt', () => {
    framed = !framed;
    frameToggle.setAttribute('aria-pressed', String(framed));
    applyFramePreview();
  });
  frameToggle.setAttribute('aria-pressed', String(framed));
  right.append(frameToggle, button('Done', 'photo__opt', exitPhotoMode));
  row.append(poses, shutter, right);
  return row;
}

function lensRow() {
  const label = el('label', 'photo__lens');
  lens = /** @type {HTMLInputElement} */ (el('input'));
  lens.type = 'range';
  // Slider runs wide → tele, the way people think about zoom.
  lens.min = String(-FOV_MAX);
  lens.max = String(-FOV_MIN);
  lens.value = String(-goal.fov);
  lens.setAttribute('aria-label', 'Lens');
  lens.addEventListener('input', () => { goal.fov = -Number(lens.value); });
  label.append(el('span', '', 'Wide'), lens, el('span', '', 'Close-up'));
  return label;
}

function buildUi() {
  const ui = el('div', 'photo');
  const stage = el('div', 'photo__stage');
  bindStage(stage);
  frameEl = el('div', 'photo__frame');
  const caption = el('div', 'photo__caption');
  caption.append(el('span', '', place), el('span', '', 'thevibemetaverse'));
  frameEl.appendChild(caption);
  flashEl = el('div', 'photo__flash');
  const bar = el('div', 'photo__bar');
  bar.append(filterRow(), lensRow(), mainRow());
  const help = state.isTouchDevice ? 'Drag to look, pinch to zoom, two fingers to move' : 'Drag to look, scroll to zoom, right-drag to move, Space to shoot';
  ui.append(stage, frameEl, flashEl, el('div', 'photo__help', help), bar);
  return ui;
}

/** The game's own shortcuts are off while posing, so photo mode listens for itself. @param {KeyboardEvent} e */
function onPhotoKey(e) {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const review = root?.querySelector('.photo__review');
  if (e.code === 'Escape' || e.code === 'KeyP') {
    e.preventDefault();
    if (review) /** @type {HTMLElement} */ (review.querySelector('.photo__actions .btn:last-child')).click();
    else exitPhotoMode();
  } else if ((e.code === 'Space' || e.code === 'Enter') && !review && !(document.activeElement instanceof HTMLButtonElement)) {
    e.preventDefault();
    shoot();
  }
}

function enterPhotoMode() {
  if (root || !state.camera || !state.player || !state.renderer) return;
  if (state.gameState !== 'EXPLORING' || state.renderer.xr.isPresenting) return;
  closePanel();
  state.gameState = 'PROMPTING'; // movement keys and shortcuts rest until we're done
  state.keys = {};
  state.isPointerDown = false;
  state.moveInput.x = 0;
  state.moveInput.z = 0;
  place = placeNameAt(state.player.position);
  savedFov = state.camera.fov;
  adoptView(state.camera);
  state.cameraOverride = driveCamera;
  setNametagsHidden(true);
  root = buildUi();
  document.body.classList.add('photo-mode');
  document.body.appendChild(root);
  state.renderer.domElement.style.filter = cssFilter(filter);
  applyFramePreview();
  window.addEventListener('keydown', onPhotoKey);
  window.addEventListener('resize', applyFramePreview);
}

function exitPhotoMode() {
  if (!root || !state.camera || !state.renderer) return;
  window.removeEventListener('keydown', onPhotoKey);
  window.removeEventListener('resize', applyFramePreview);
  root.remove();
  root = null;
  pointers.clear();
  document.body.classList.remove('photo-mode');
  state.renderer.domElement.style.filter = '';
  state.cameraOverride = null;
  state.camera.fov = savedFov;
  state.camera.updateProjectionMatrix();
  state.orbitAngle = goal.yaw;
  setNametagsHidden(false);
  // Next tick: the key that closed photo mode must not also reach the game's shortcuts.
  setTimeout(() => { state.gameState = 'EXPLORING'; });
}

export function initPhotoMode() {
  addDockButton({ id: 'photo', icon: ICON, label: 'Take a photo', key: 'P', onClick: enterPhotoMode });
  onKey('KeyP', enterPhotoMode);
}

export function updatePhotoMode() {}
