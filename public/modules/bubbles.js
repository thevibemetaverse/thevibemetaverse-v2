// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { on } from './bus.js';
import { BUBBLE_SECONDS, LABEL_FADE_END } from './constants.js';
import { NAMETAG_HEIGHT, NAMETAG_Y, createLabelSprite, disposeLabelSprite, labelOpacity, labelScale } from './nametag.js';

/** Speech bubbles above people's heads. */

const FONT_PX = 40;
const FONT = `600 ${FONT_PX}px ui-rounded, 'SF Pro Rounded', Quicksand, Nunito, 'Segoe UI Variable Display', system-ui, sans-serif`;
const LINE_H = 50;
const PAD_X = 34;
const PAD_Y = 24;
const TAIL_H = 22;
const MAX_TEXT_W = 560;
const MAX_LINES = 6;
/** World units per canvas pixel at arm's length. */
const UNITS_PER_PX = 0.0165;
const POP_SECONDS = 0.28;
const FADE_SECONDS = 0.35;

/** Key for your own bubble; everyone else is keyed by connection id. */
export const LOCAL_BUBBLE = 'local';

/** @type {Map<string, { sprite: THREE.Sprite, width: number, height: number, age: number }>} */
const bubbles = new Map();
const _camera = new THREE.Vector3();
const _head = new THREE.Vector3();

/**
 * Greedy word wrap that also breaks words wider than a line.
 * @param {CanvasRenderingContext2D} ctx @param {string} text
 */
function wrap(ctx, text) {
  /** @type {string[]} */
  const lines = [];
  let line = '';
  const push = () => {
    if (line) lines.push(line);
    line = '';
  };
  for (const word of text.split(' ')) {
    const joined = line ? `${line} ${word}` : word;
    if (ctx.measureText(joined).width <= MAX_TEXT_W) {
      line = joined;
      continue;
    }
    push();
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > MAX_TEXT_W) push();
      line += ch;
    }
  }
  push();
  if (lines.length <= MAX_LINES) return lines;
  return [...lines.slice(0, MAX_LINES - 1), `${lines[MAX_LINES - 1].slice(0, -1)}…`];
}

/** @param {string} text */
function drawBubble(text) {
  const canvas = document.createElement('canvas');
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.font = FONT;
  const lines = wrap(ctx, text);
  const w = Math.ceil(Math.max(90, ...lines.map((l) => ctx.measureText(l).width)) + PAD_X * 2);
  const h = lines.length * LINE_H + PAD_Y * 2;
  canvas.width = w + 8;
  canvas.height = h + TAIL_H + 8;

  ctx.translate(4, 4);
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, Math.min(38, h / 2));
  ctx.moveTo(w / 2 - 20, h - 1);
  ctx.quadraticCurveTo(w / 2 - 4, h + TAIL_H * 0.5, w / 2, h + TAIL_H);
  ctx.quadraticCurveTo(w / 2 + 4, h + TAIL_H * 0.5, w / 2 + 20, h - 1);
  ctx.fillStyle = '#fff6ee';
  ctx.fill();

  ctx.font = FONT; // resizing the canvas reset it
  ctx.fillStyle = '#2b2145';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, w / 2, PAD_Y + LINE_H * (i + 0.5) + 2));
  return canvas;
}

/** @param {string} key */
function remove(key) {
  const b = bubbles.get(key);
  if (!b) return;
  disposeLabelSprite(b.sprite);
  bubbles.delete(key);
}

/**
 * @param {string} key
 * @param {THREE.Object3D} parent - the player's root group
 * @param {string} text
 */
export function showBubble(key, parent, text) {
  remove(key);
  const canvas = drawBubble(text);
  const sprite = createLabelSprite(canvas);
  sprite.renderOrder = 1000;
  sprite.scale.setScalar(0.001);
  parent.add(sprite);
  bubbles.set(key, { sprite, width: canvas.width * UNITS_PER_PX, height: canvas.height * UNITS_PER_PX, age: 0 });
}

export function initBubbles() {
  on('remote:remove', (r) => remove(r.id));
}

/** Overshoots a little, then settles. @param {number} t */
function easeOutBack(t) {
  const u = Math.min(1, t) - 1;
  return 1 + 2.7 * u * u * u + 1.7 * u * u;
}

/** @param {number} delta */
export function updateBubbles(delta) {
  if (!bubbles.size || !state.camera) return;
  state.camera.getWorldPosition(_camera);
  for (const [key, b] of bubbles) {
    b.age += delta;
    if (b.age > BUBBLE_SECONDS) {
      remove(key);
      continue;
    }
    b.sprite.parent?.getWorldPosition(_head);
    const dist = _camera.distanceTo(_head);
    const grow = labelScale(dist);
    const pop = Math.max(0.001, easeOutBack(b.age / POP_SECONDS));
    b.sprite.visible = dist < LABEL_FADE_END;
    // Nothing to clear over your own head: you don't see your own nametag.
    b.sprite.position.y = NAMETAG_Y + (key === LOCAL_BUBBLE ? 0 : (NAMETAG_HEIGHT + 0.25) * grow);
    b.sprite.scale.set(b.width * grow * pop, b.height * grow * pop, 1);
    b.sprite.material.opacity = labelOpacity(dist) * Math.min(1, (BUBBLE_SECONDS - b.age) / FADE_SECONDS);
  }
}
