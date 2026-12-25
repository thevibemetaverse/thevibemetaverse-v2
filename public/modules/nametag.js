// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { emit } from './bus.js';
import { onNet } from './net.js';
import { LABEL_FADE_END, LABEL_FADE_START, LABEL_MAX_GROWTH, LABEL_MIN_GROWTH, PLAYER_TARGET_HEIGHT } from './constants.js';

/**
 * Name + level above every player. Text is drawn on a canvas that never changes
 * size, so updates are plain texture uploads.
 *
 * @typedef {{ name: string, level: number, friend: boolean }} Tag
 */

/** Bottom edge of the tag, above the avatar's head. */
export const NAMETAG_Y = PLAYER_TARGET_HEIGHT + 0.8;
/** World height of a tag at arm's length; speech bubbles stack on top of it. */
export const NAMETAG_HEIGHT = 1.4;
/** You only see your own tag right after changing your name; the rest of the time it would cover the view. */
const LOCAL_TAG_MS = 4_000;
const CANVAS_W = 640;
const CANVAS_H = 96;
const FONT_STACK = "ui-rounded, 'SF Pro Rounded', Quicksand, Nunito, 'Segoe UI Variable Display', system-ui, sans-serif";
const NAME_FONT = `700 42px ${FONT_STACK}`;
const MAX_NAME_W = CANVAS_W - 190;
/** Distance at which labels are drawn at their authored size (the default camera distance). */
const REFERENCE_DIST = 28;

const COLORS = { text: '#ece6da', friendText: '#e8b679' };

const NAME_BROADCAST_DEBOUNCE_MS = 300;
const NAME_KEY = 'vibe:name';
const NAMES = ['Petra', 'Ash', 'Soren', 'Kit', 'Ivo', 'Maren', 'Teo', 'Lark', 'Emlyn', 'Cass', 'Rook', 'Ines', 'Bram', 'Sable', 'Fenn', 'Vesper', 'Hollis', 'Idris', 'Linnea', 'Corin', 'Halden', 'Yuna', 'Reeve', 'Mirel'];

/** A name to start with; it's engraved on your streetlight, and you can change it in the menu. */
const randomName = () => NAMES[Math.floor(Math.random() * NAMES.length)];

/**
 * Measured on its own canvas: some browsers mis-report widths on a canvas that backs a WebGL texture.
 */
const measureCtx = document.createElement('canvas').getContext('2d');

/** @param {string} text @param {string} font */
function textWidth(text, font) {
  if (!measureCtx) return 0;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** @param {string} name */
function fitName(name) {
  if (textWidth(name, NAME_FONT) <= MAX_NAME_W) return name;
  const chars = [...name];
  while (chars.length && textWidth(`${chars.join('')}…`, NAME_FONT) > MAX_NAME_W) chars.pop();
  return `${chars.join('')}…`;
}

/** @param {HTMLCanvasElement} canvas @param {Tag} tag */
function drawTag(canvas, { name, friend }) {
  canvas.width = CANVAS_W; // also clears
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx || !name) return;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = NAME_FONT;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = friend ? COLORS.friendText : COLORS.text;
  ctx.fillText(fitName(name), CANVAS_W / 2, CANVAS_H / 2);
}

/**
 * Always-on-top label sprite, anchored at its bottom edge. Shared with chat bubbles.
 * @param {HTMLCanvasElement} canvas
 */
export function createLabelSprite(canvas) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false });
  const sprite = new THREE.Sprite(material);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 999;
  return sprite;
}

/** @param {THREE.Sprite} sprite */
export function disposeLabelSprite(sprite) {
  sprite.removeFromParent();
  sprite.material.map?.dispose();
  sprite.material.dispose();
}

/** @param {number} dist - to the camera */
export function labelScale(dist) {
  return THREE.MathUtils.clamp(dist / REFERENCE_DIST, LABEL_MIN_GROWTH, LABEL_MAX_GROWTH);
}

/** @param {number} dist */
export function labelOpacity(dist) {
  return 1 - THREE.MathUtils.smoothstep(dist, LABEL_FADE_START, LABEL_FADE_END);
}

/**
 * @param {string} name
 * @param {{ level?: number, friend?: boolean }} [o]
 * @returns {THREE.Sprite}
 */
export function createNametagSprite(name, { level = 1, friend = false } = {}) {
  const canvas = document.createElement('canvas');
  const tag = { name, level, friend };
  drawTag(canvas, tag);
  const sprite = createLabelSprite(canvas);
  sprite.userData.tag = tag;
  sprite.scale.set((NAMETAG_HEIGHT * CANVAS_W) / CANVAS_H, NAMETAG_HEIGHT, 1);
  sprite.position.set(0, NAMETAG_Y, 0);
  return sprite;
}

/**
 * Redraw a tag with some fields changed.
 * @param {THREE.Sprite} sprite
 * @param {Partial<Tag>} change
 */
export function updateNametag(sprite, change) {
  const old = /** @type {Tag} */ (sprite.userData.tag);
  const tag = { ...old, ...change };
  if (tag.name === old.name && tag.level === old.level && tag.friend === old.friend) return;
  sprite.userData.tag = tag;
  const map = /** @type {THREE.CanvasTexture} */ (sprite.material.map);
  drawTag(/** @type {HTMLCanvasElement} */ (map.image), tag);
  map.needsUpdate = true;
}

/** @param {THREE.Sprite} sprite @param {string} name */
export function updateNametagText(sprite, name) {
  updateNametag(sprite, { name });
}

/** @type {THREE.Sprite | null} */
let localNametag = null;
let localShownUntil = 0;
let allHidden = false;

/** Clean plates for photo mode. @param {boolean} hidden */
export function setNametagsHidden(hidden) {
  allHidden = hidden;
}

/**
 * Allow or forbid the local nametag (e.g. never in VR first-person). Even when allowed it only shows after a rename.
 * @param {boolean} visible
 */
export function setLocalNametagVisible(visible) {
  if (localNametag) localNametag.visible = visible && !allHidden && performance.now() < localShownUntil;
}

/** @param {number} level */
export function setLocalNametagLevel(level) {
  if (localNametag) updateNametag(localNametag, { level });
}

const _camera = new THREE.Vector3();

/** Fade and scale every other player's tag by distance. */
export function updateNametags() {
  if (!state.camera) return;
  state.camera.getWorldPosition(_camera);
  for (const r of state.remotePlayers.values()) {
    const sprite = r.nametagSprite;
    if (!sprite) continue;
    const dist = _camera.distanceTo(r.group.position);
    sprite.visible = !allHidden && dist < LABEL_FADE_END;
    if (!sprite.visible) continue;
    const h = NAMETAG_HEIGHT * labelScale(dist);
    sprite.scale.set((h * CANVAS_W) / CANVAS_H, h, 1);
    sprite.material.opacity = labelOpacity(dist);
  }
}

/** @param {string} name */
export function rememberName(name) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* storage blocked */
  }
}

/** We made the name up this visit; the server may know them by another. */
let madeUp = false;
export const nameMadeUp = () => madeUp;

function startingName() {
  let saved = '';
  try {
    saved = localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    /* storage blocked */
  }
  // A name handed over by another game's portal wins over the remembered one.
  const name = new URLSearchParams(window.location.search).get('username') || saved;
  if (name) return name.slice(0, 20);
  madeUp = true;
  const fresh = randomName();
  rememberName(fresh);
  return fresh;
}

/** @type {(name: string) => void} */
let onRename = () => {};
/** The server has the last word on names. Bus: `name:ok` · `name:no {name}`, with the one you're left with. */
function listenForVerdict() {
  onNet('named', ({ ok, name }) => {
    if (ok) return emit('name:ok');
    const kept = name || randomName();
    state.localPlayerName = kept;
    if (localNametag) updateNametagText(localNametag, kept);
    rememberName(kept);
    if (!name) onRename(kept);
    emit('name:no', { name: kept });
  });
}

/** Change your name, here and for everyone. @param {string} name */
export function rename(name) {
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById('player-name-input'));
  if (input) input.value = name;
  onRename(name);
}

/**
 * @param {object} opts
 * @param {() => void} opts.onNameChanged - called when the local player name changes (debounced)
 */
export function initNametag({ onNameChanged }) {
  const input = /** @type {HTMLInputElement} */ (document.getElementById('player-name-input'));
  if (!input) return;
  state.localPlayerName = startingName();
  input.value = state.localPlayerName;
  input.setAttribute('aria-label', 'Your name');

  localNametag = createNametagSprite(state.localPlayerName);
  state.player?.add(localNametag);

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let debounce;
  onNet('welcome', ({ name }) => {
    if (!madeUp || !name) return;
    madeUp = false;
    if (name === state.localPlayerName) return;
    state.localPlayerName = input.value = name;
    if (localNametag) updateNametagText(localNametag, name);
    rememberName(name);
  });
  onRename = (typed) => {
    madeUp = false;
    const name = typed.trim();
    state.localPlayerName = name;
    if (localNametag) updateNametagText(localNametag, name);
    localShownUntil = performance.now() + LOCAL_TAG_MS;
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      rememberName(name);
      onNameChanged();
    }, NAME_BROADCAST_DEBOUNCE_MS);
  };
  listenForVerdict();
  input.addEventListener('input', () => onRename(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
  });
}
