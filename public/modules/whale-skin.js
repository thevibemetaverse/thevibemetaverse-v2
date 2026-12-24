// @ts-check
import * as THREE from 'three';
import { BODY_LENGTH, mouthAngle, sectionAt } from './whale-model.js';
import { seededRandom } from './utils.js';

/** The whale's skin, painted onto a canvas: a night sky with constellations, and rows of glowing freckles. */

/** Star patterns in whale units: points plus the lines joining them. */
const CONSTELLATIONS = [
  { p: [[0, 0], [3, 1], [5.5, 0.6], [8, -0.6], [8.6, -3], [12.4, -3.4], [12.6, -0.4]], l: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
  { p: [[0, 0], [2.4, 3.2], [4.8, 0.6], [7.4, 3.4], [9.6, 0.4]], l: [[0, 1], [1, 2], [2, 3], [3, 4]] },
  { p: [[0, 5], [4.6, 4.6], [1.6, 0.5], [2.6, 0.2], [3.6, -0.1], [0.4, -5], [5, -4.4]], l: [[0, 2], [2, 5], [5, 6], [6, 4], [4, 1], [1, 0], [2, 3], [3, 4]] },
  { p: [[0, 0], [3.4, 0.4], [6.6, 0.8], [10, 1.1], [5.8, 4.6], [7.4, -3.4]], l: [[0, 1], [1, 2], [2, 3], [4, 2], [2, 5]] },
  // A small whale, for whoever looks closely.
  { p: [[0, 0], [2.4, 2], [6, 2.2], [9, 0.6], [11.6, 2], [12, -0.6], [6, -1.6], [2, -1.6]], l: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 3], [3, 6], [6, 7], [7, 0]] },
  { p: [[0, 0], [2, 2.2], [4, 1.2], [6, 2.2], [8, 0], [4, -4]], l: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]] },
];

/** [which, t, v, turn] — v .25 is the left flank, .5 the spine, .75 the right flank. */
const CONSTELLATION_SPOTS = [
  [0, 0.2, 0.3, 0.1], [3, 0.36, 0.23, -0.3], [4, 0.5, 0.31, 0.05], [2, 0.66, 0.29, 0.2], [1, 0.76, 0.36, 0],
  [2, 0.24, 0.7, -0.1], [1, 0.33, 0.77, 0.2], [0, 0.45, 0.7, -0.1], [5, 0.6, 0.72, 0.1], [3, 0.7, 0.66, 0.2],
  [1, 0.12, 0.44, 0.1], [3, 0.82, 0.5, 0], [5, 0.26, 0.5, 1.4],
];

/**
 * R: stars and constellations. G: glowing freckles. B: skin mottling.
 * @param {number} width
 */
export function createSkinMap(width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = width / 2;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const rand = seededRandom(2024);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.globalCompositeOperation = 'lighter';
  const pen = skinPen(ctx, width);
  paintMottling(pen, rand);
  paintStars(pen, rand);
  for (const spot of CONSTELLATION_SPOTS) paintConstellation(pen, spot);
  paintFreckles(pen, rand);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

/** Draws in body coordinates (t, v) with sizes in whale units, undoing the map's stretch around the girth. */
function skinPen(ctx, width) {
  const height = width / 2;
  const girth = (/** @type {number} */ t) => {
    const s = sectionAt(t);
    return Math.PI * (s.half + (s.top - s.bottom) / 2);
  };
  const perUnitX = width / BODY_LENGTH;
  return {
    ctx,
    girth,
    at: (t, v) => [t * width, v * height],
    /** Soft dot. */
    dot(t, v, radius, color, hardness = 0) {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(${color},1)`);
      if (hardness) g.addColorStop(hardness, `rgba(${color},.9)`);
      g.addColorStop(1, `rgba(${color},0)`);
      ctx.save();
      ctx.translate(t * width, v * height);
      ctx.scale(radius * perUnitX, (radius * height) / girth(t));
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    },
    /** Four-pointed sparkle. */
    glint(t, v, radius) {
      const rx = radius * perUnitX;
      const ry = (radius * height) / girth(t);
      ctx.fillStyle = 'rgba(150,0,0,1)';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = i % 2 ? 0.09 : 1;
        ctx.lineTo(t * width + Math.cos(a) * rx * r, v * height + Math.sin(a) * ry * r);
      }
      ctx.fill();
    },
    line(a, b, thickness, style) {
      ctx.strokeStyle = style;
      ctx.lineWidth = thickness * perUnitX;
      ctx.beginPath();
      ctx.moveTo(...this.at(a[0], a[1]));
      ctx.lineTo(...this.at(b[0], b[1]));
      ctx.stroke();
    },
  };
}

function paintMottling(pen, rand) {
  for (let i = 0; i < 900; i++) {
    const size = 0.8 + rand() ** 3 * 9;
    pen.ctx.globalAlpha = 0.1 + 0.12 * rand();
    pen.dot(rand(), rand(), size, '0,0,255');
  }
  pen.ctx.globalAlpha = 1;
}

function paintStars(pen, rand) {
  for (let i = 0; i < 1500; i++) {
    // Two drifting bands along the flanks, like the Milky Way, over a thin scatter.
    const inBand = rand() < 0.62;
    const t = 0.07 + rand() * 0.9;
    const side = rand() < 0.5 ? 0 : 1;
    const wander = 0.33 + 0.05 * Math.sin(t * 7 + side * 2) + (rand() + rand() + rand() - 1.5) * 0.09;
    const v = inBand ? (side ? 1 - wander : wander) : 0.14 + rand() * 0.72;
    const size = 0.09 + rand() ** 9 * 0.3;
    pen.ctx.globalAlpha = 0.35 + rand() * 0.65;
    pen.dot(t, v, size * 1.7, '255,0,0', 0.25);
  }
  pen.ctx.globalAlpha = 1;
}

function paintConstellation(pen, [which, t, v, turn]) {
  const { p, l } = CONSTELLATIONS[which];
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const spots = p.map(([x, y]) => {
    const pt = t + (x * c - y * s) / BODY_LENGTH;
    // Up on the whale is toward the spine, v = 0.5, from either side.
    const up = (x * s + y * c) / pen.girth(pt);
    return [pt, v < 0.5 ? v + up : v - up];
  });
  for (const [a, b] of l) {
    pen.line(spots[a], spots[b], 0.34, 'rgba(26,0,0,1)');
    pen.line(spots[a], spots[b], 0.11, 'rgba(105,0,0,1)');
  }
  spots.forEach(([a, b], i) => {
    const size = i % 3 === 0 ? 1 : 0.7;
    pen.dot(a, b, 1.5 * size, '70,0,0');
    pen.dot(a, b, 0.42 * size, '255,0,0', 0.5);
    pen.glint(a, b, 1.9 * size);
  });
}

/** Rows of light along the jaw, the throat and the flanks, like a deep-sea fish. */
function paintFreckles(pen, rand) {
  const both = (/** @type {number} */ t, /** @type {number} */ v, /** @type {number} */ r) => {
    for (const side of [v, 1 - v]) {
      pen.dot(t, side, r * 2.6, '0,60,0');
      pen.dot(t, side, r, '0,255,0', 0.45);
    }
  };
  for (let t = 0.24; t < 0.96; t += 0.0125) {
    both(t, 0.215 + 0.03 * Math.sin(t * 9), 0.3 + 0.16 * Math.sin(t * 60) ** 2);
    if (t < 0.8) both(t + 0.006, 0.18 + 0.03 * Math.sin(t * 9 + 0.5), 0.2);
  }
  for (let t = 0.02; t < 0.2; t += 0.01) both(t, 0.25 + mouthAngle(t) / (Math.PI * 2) - 0.022, 0.2 + t * 0.6);
  for (let i = 0; i < 90; i++) {
    const t = 0.2 + rand() * 0.7;
    both(t, 0.2 + (rand() + rand() - 1) * 0.09, 0.1 + rand() * 0.16);
  }
}
