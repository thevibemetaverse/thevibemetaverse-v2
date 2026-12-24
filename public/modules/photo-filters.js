// @ts-check
/**
 * Photo filters. Each is a list of CSS filter steps, used as-is for the live
 * preview and compiled to one color matrix for the saved picture (canvas
 * `ctx.filter` isn't available everywhere).
 *
 * @typedef {[('saturate' | 'contrast' | 'brightness' | 'sepia' | 'hue-rotate'), number]} Step
 * @typedef {{ name: string, steps: Step[] }} Filter
 */

/** @type {Filter[]} */
export const FILTERS = [
  { name: 'Natural', steps: [] },
  { name: 'Golden', steps: [['sepia', 0.3], ['saturate', 1.45], ['contrast', 1.06], ['brightness', 1.05]] },
  { name: 'Dream', steps: [['hue-rotate', -14], ['saturate', 1.25], ['contrast', 0.86], ['brightness', 1.14]] },
  { name: 'Candy', steps: [['saturate', 1.75], ['contrast', 1.08]] },
  { name: 'Dusk', steps: [['hue-rotate', 18], ['saturate', 0.85], ['contrast', 1.16], ['brightness', 0.9]] },
  { name: 'Noir', steps: [['saturate', 0], ['contrast', 1.32]] },
];

/** @param {Filter} filter */
export function cssFilter(filter) {
  return filter.steps.map(([fn, v]) => `${fn}(${fn === 'hue-rotate' ? `${v}deg` : v})`).join(' ');
}

/**
 * Row-major 3×4 matrices from the Filter Effects spec (offsets in 0..1).
 * @param {Step} step
 * @returns {number[]}
 */
function stepMatrix([fn, v]) {
  if (fn === 'brightness') return [v, 0, 0, 0, 0, v, 0, 0, 0, 0, v, 0];
  if (fn === 'contrast') {
    const o = 0.5 - 0.5 * v;
    return [v, 0, 0, o, 0, v, 0, o, 0, 0, v, o];
  }
  if (fn === 'saturate') {
    return [
      0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v, 0,
      0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v, 0,
      0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v, 0,
    ];
  }
  if (fn === 'sepia') {
    const k = 1 - v;
    return [
      0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0,
      0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0,
      0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0,
    ];
  }
  const c = Math.cos((v * Math.PI) / 180);
  const s = Math.sin((v * Math.PI) / 180);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0,
  ];
}

/** `b` after `a`. @param {number[]} a @param {number[]} b */
function compose(a, b) {
  const out = new Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      out[r * 4 + c] = b[r * 4] * a[c] + b[r * 4 + 1] * a[4 + c] + b[r * 4 + 2] * a[8 + c] + (c === 3 ? b[r * 4 + 3] : 0);
    }
  }
  return out;
}

/**
 * Apply a filter to everything drawn on `ctx` so far.
 * @param {CanvasRenderingContext2D} ctx @param {Filter} filter
 */
export function bakeFilter(ctx, filter) {
  if (!filter.steps.length) return;
  const m = filter.steps.map(stepMatrix).reduce(compose);
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const d = image.data; // Uint8ClampedArray: clamps and rounds for us
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    d[i] = m[0] * r + m[1] * g + m[2] * b + m[3] * 255;
    d[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7] * 255;
    d[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11] * 255;
  }
  ctx.putImageData(image, 0, 0);
}
