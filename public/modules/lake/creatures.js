// @ts-check
/**
 * Fish that could be real, and fish somebody started. One mesh each, nose toward +X, length 1.
 * The material swims them, and draws whatever hasn't loaded as survey lines.
 */
import * as THREE from 'three';
import { patchLoad } from '../load-field.js';
import { env } from '../env.js';
import { chance } from '../../shared/lake.js';

const { lerp, clamp } = THREE.MathUtils;
/** GLSL's, which also runs downhill. */
const smoothstep = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const RINGS = 34;
const SIDES = 18;

/** @typedef {[number, number][]} Curve value by position along the body, 0 nose .. 1 root of the tail */
/**
 * @typedef {Object} Shape
 * @property {Curve} top @property {Curve} under @property {Curve} wide
 * @property {(t: number, up: number, side: number, out: THREE.Color, seed: number) => void} skin - up: -1 belly .. 1 back
 * @property {(fin: Fin) => void} fins
 * @property {number} eye - size @property {[number, number]} eyeAt - along, height share
 * @property {number} root - where the body ends and the tail fin starts, along the length
 */
/** @typedef {(o: { from: number[][], to: number[][], color: THREE.Color, tip?: THREE.Color, rays?: number, notch?: number }) => void} Fin */

/** Smooth curve through points. */
function at(/** @type {Curve} */ c, /** @type {number} */ t) {
  let i = 0;
  while (i < c.length - 2 && t > c[i + 1][0]) i++;
  const [x0, a] = c[i];
  const [x1, b] = c[i + 1];
  const k = clamp((t - x0) / (x1 - x0), 0, 1);
  const before = c[Math.max(0, i - 1)];
  const after = c[Math.min(c.length - 1, i + 2)];
  const m0 = i ? ((b - before[1]) / (x1 - before[0])) * (x1 - x0) : (b - a) * 1.6;
  const m1 = i < c.length - 2 ? ((after[1] - a) / (after[0] - x0)) * (x1 - x0) : b - a;
  const k2 = k * k;
  const k3 = k2 * k;
  return (2 * k3 - 3 * k2 + 1) * a + (k3 - 2 * k2 + k) * m0 + (-2 * k3 + 3 * k2) * b + (k3 - k2) * m1;
}

const hex = (/** @type {number} */ h) => new THREE.Color(h);
const noise = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ s) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smoothstep(x - xi, 0, 1);
  const fy = smoothstep(y - yi, 0, 1);
  const h = (/** @type {number} */ a, /** @type {number} */ b) => chance(a * 127 + b * 311 + s * 7);
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), fx), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), fx), fy);
};

/** @type {Record<string, Shape>} */
const SHAPES = {
  // Olive back, dark bars, red fins.
  perch: {
    top: [[0, 0.012], [0.1, 0.075], [0.28, 0.16], [0.42, 0.165], [0.7, 0.085], [0.9, 0.04], [1, 0.043]],
    under: [[0, 0.02], [0.1, 0.07], [0.3, 0.125], [0.5, 0.12], [0.72, 0.065], [0.9, 0.036], [1, 0.043]],
    wide: [[0, 0.016], [0.12, 0.058], [0.3, 0.078], [0.6, 0.052], [0.9, 0.018], [1, 0.008]],
    root: 0.82, eye: 0.021, eyeAt: [0.13, 0.3],
    skin(t, up, side, out, seed) {
      out.copy(GOLDEN).lerp(OLIVE, smoothstep(up, -0.1, 0.75)).lerp(CREAM, smoothstep(up, -0.35, -0.85));
      const bar = Math.abs(((t * 7.4 + Math.sin(up * 3 + seed) * 0.16) % 1) - 0.5);
      if (t > 0.24) out.lerp(MURK, (1 - smoothstep(bar, 0.12, 0.26)) * smoothstep(up, -0.75, 0.1) * 0.78);
      if (t < 0.25 && t > 0.22) out.multiplyScalar(0.72);
    },
    fins(fin) {
      fin({ from: [[0.27, 0.148], [0.36, 0.165], [0.46, 0.158], [0.54, 0.132]], to: [[0.27, 0.215], [0.32, 0.29], [0.44, 0.27], [0.6, 0.165]], color: hex(0x4f4f2c), tip: hex(0x77763f), rays: 13, notch: 0.24 });
      fin({ from: [[0.58, 0.115], [0.7, 0.068]], to: [[0.61, 0.185], [0.77, 0.115]], color: hex(0x6b5a2c), rays: 10 });
      fin({ from: [[0.6, -0.085], [0.7, -0.055]], to: [[0.64, -0.165], [0.76, -0.1]], color: hex(0x8f3013), tip: hex(0xb8481c), rays: 9 });
      fin({ from: [[0.31, -0.118], [0.36, -0.118]], to: [[0.4, -0.215], [0.48, -0.17]], color: hex(0x9a3212), tip: hex(0xc25222), rays: 7 });
      tail(fin, 0.82, 0.04, 0.18, 0.12, 0.09, hex(0x7a3416), hex(0xad4a1e));
    },
  },
  // A dinner plate of old bronze.
  bream: {
    top: [[0, 0.015], [0.1, 0.09], [0.24, 0.2], [0.4, 0.245], [0.62, 0.165], [0.88, 0.052], [1, 0.05]],
    under: [[0, 0.02], [0.12, 0.09], [0.36, 0.18], [0.55, 0.16], [0.78, 0.07], [0.9, 0.046], [1, 0.05]],
    wide: [[0, 0.016], [0.14, 0.055], [0.34, 0.068], [0.65, 0.042], [0.9, 0.015], [1, 0.007]],
    root: 0.8, eye: 0.022, eyeAt: [0.105, 0.22],
    skin(t, up, side, out, seed) {
      out.copy(BRONZE).lerp(hex(0x3c3524), smoothstep(up, 0.05, 0.9)).lerp(hex(0xb59a68), smoothstep(up, -0.1, -0.8));
      scales(t, side, out, 30, 11, 0.2, seed);
      if (t < 0.225 && t > 0.2) out.multiplyScalar(0.7);
    },
    fins(fin) {
      fin({ from: [[0.38, 0.235], [0.5, 0.21]], to: [[0.42, 0.36], [0.62, 0.21]], color: hex(0x2f2b23), rays: 11 });
      fin({ from: [[0.52, -0.155], [0.66, -0.105], [0.78, -0.062]], to: [[0.55, -0.27], [0.68, -0.165], [0.83, -0.105]], color: hex(0x332d24), rays: 17 });
      fin({ from: [[0.33, -0.178], [0.37, -0.178]], to: [[0.42, -0.27], [0.49, -0.22]], color: hex(0x4a3526), rays: 7 });
      tail(fin, 0.8, 0.045, 0.24, 0.21, 0.1, hex(0x2c2720), hex(0x453c2e));
    },
  },
  // All jaw and patience.
  pike: {
    top: [[0, 0.012], [0.1, 0.028], [0.2, 0.05], [0.34, 0.078], [0.6, 0.082], [0.84, 0.05], [0.95, 0.03], [1, 0.034]],
    under: [[0, 0.016], [0.1, 0.03], [0.22, 0.05], [0.36, 0.072], [0.62, 0.072], [0.84, 0.04], [0.95, 0.028], [1, 0.034]],
    wide: [[0, 0.024], [0.1, 0.03], [0.22, 0.044], [0.4, 0.056], [0.66, 0.05], [0.9, 0.02], [1, 0.008]],
    root: 0.87, eye: 0.013, eyeAt: [0.155, 0.62],
    skin(t, up, side, out, seed) {
      out.copy(hex(0x57603a)).lerp(hex(0x272d1d), smoothstep(up, 0.1, 0.85)).lerp(hex(0xc4bd98), smoothstep(up, -0.3, -0.85));
      const flank = 1 - smoothstep(Math.abs(up - 0.05), 0.45, 0.85);
      const spot = noise(t * 26 + side * 3, (up + 1) * 4.2, seed);
      if (t > 0.21) out.lerp(hex(0xb9b27a), smoothstep(spot, 0.6, 0.72) * flank * 0.85);
      if (t < 0.17 && up < 0.12 && up > -0.05) out.multiplyScalar(0.35); // the mouth
    },
    fins(fin) {
      // Everything at the back, like a dart.
      fin({ from: [[0.7, 0.073], [0.82, 0.05]], to: [[0.72, 0.155], [0.89, 0.125]], color: hex(0x5a3a1e), tip: hex(0x8a5a2c), rays: 13 });
      fin({ from: [[0.71, -0.062], [0.81, -0.042]], to: [[0.75, -0.14], [0.88, -0.105]], color: hex(0x6a3f20), tip: hex(0x93602f), rays: 12 });
      fin({ from: [[0.5, -0.07], [0.54, -0.07]], to: [[0.57, -0.13], [0.63, -0.105]], color: hex(0x6a3f20), rays: 7 });
      tail(fin, 0.87, 0.03, 0.125, 0.11, 0.06, hex(0x553820), hex(0x8a5a2c));
    },
  },
  eel: {
    top: [[0, 0.008], [0.06, 0.018], [0.15, 0.027], [0.5, 0.027], [0.85, 0.016], [1, 0.003]],
    under: [[0, 0.01], [0.06, 0.018], [0.15, 0.027], [0.5, 0.026], [0.85, 0.014], [1, 0.003]],
    wide: [[0, 0.012], [0.08, 0.021], [0.2, 0.024], [0.6, 0.02], [1, 0.002]],
    root: 1, eye: 0.0056, eyeAt: [0.045, 0.5],
    skin(t, up, side, out) {
      out.copy(hex(0x23241c)).lerp(hex(0x8d8351), smoothstep(up, -0.05, -0.75));
    },
    fins(fin) {
      fin({ from: [[0.34, 0.025], [0.7, 0.022], [1, 0.002]], to: [[0.36, 0.04], [0.7, 0.046], [1.02, 0.004]], color: hex(0x2c2c22), rays: 40 });
      fin({ from: [[0.42, -0.024], [0.7, -0.02], [1, -0.002]], to: [[0.44, -0.038], [0.72, -0.042], [1.02, -0.004]], color: hex(0x55502f), rays: 36 });
    },
  },
  // Something between a carp and a decision nobody made.
  drawn: {
    top: [[0, 0.015], [0.1, 0.07], [0.27, 0.13], [0.45, 0.145], [0.7, 0.09], [0.9, 0.04], [1, 0.04]],
    under: [[0, 0.02], [0.1, 0.06], [0.3, 0.11], [0.5, 0.11], [0.75, 0.06], [0.9, 0.035], [1, 0.04]],
    wide: [[0, 0.02], [0.13, 0.066], [0.33, 0.088], [0.6, 0.06], [0.9, 0.02], [1, 0.008]],
    root: 0.76, eye: 0.019, eyeAt: [0.12, 0.28],
    skin(t, up, side, out, seed) {
      out.copy(hex(0xa8a595)).lerp(hex(0x3d4a50), smoothstep(up, 0.0, 0.8)).lerp(hex(0xe2dccb), smoothstep(up, -0.2, -0.8));
      const blotch = noise(t * 5 + side, (up + 1) * 1.7, seed);
      out.lerp(hex(0xb04a22), smoothstep(blotch, 0.54, 0.63) * smoothstep(up, -0.5, 0.1));
      scales(t, side, out, 24, 9, 0.16, seed);
    },
    fins(fin) {
      const veil = hex(0x8a8f8c);
      const edge = hex(0xd9d6c8);
      fin({ from: [[0.3, 0.13], [0.42, 0.145], [0.6, 0.118]], to: [[0.36, 0.265], [0.52, 0.25], [0.72, 0.165]], color: veil, tip: edge, rays: 16 });
      fin({ from: [[0.31, -0.108], [0.36, -0.11]], to: [[0.46, -0.24], [0.54, -0.18]], color: veil, tip: edge, rays: 9 });
      fin({ from: [[0.62, -0.09], [0.7, -0.07]], to: [[0.7, -0.19], [0.78, -0.14]], color: veil, tip: edge, rays: 9 });
      tail(fin, 0.76, 0.036, 0.27, 0.23, 0.13, veil, edge);
    },
  },
};
const OLIVE = hex(0x3f4a26);
const GOLDEN = hex(0x9a8a45);
const CREAM = hex(0xd9d2b4);
const MURK = hex(0x1b2114);
const BRONZE = hex(0x7d6638);

function scales(/** @type {number} */ t, /** @type {number} */ side, /** @type {THREE.Color} */ out, /** @type {number} */ n, /** @type {number} */ m, /** @type {number} */ depth, /** @type {number} */ seed) {
  if (t < 0.24) return;
  out.multiplyScalar(1 - depth / 2 + depth * chance(Math.floor(t * n) * 57 + Math.floor(side * m) * 13 + seed));
}

/** @param {Fin} fin */
function tail(fin, /** @type {number} */ x, /** @type {number} */ h, /** @type {number} */ reach, /** @type {number} */ spread, /** @type {number} */ fork, /** @type {THREE.Color} */ color, /** @type {THREE.Color} */ tip) {
  fin({
    from: [[x - 0.01, h], [x, h * 0.3], [x, -h * 0.3], [x - 0.01, -h]],
    to: [[x + reach, spread], [x + reach - fork, spread * 0.3], [x + reach - fork, -spread * 0.3], [x + reach, -spread]], color, tip, rays: 22,
  });
}

/** @type {Map<string, THREE.BufferGeometry>} */
const made = new Map();

/** @param {string} id @param {number} seed */
export function fishGeometry(id, seed) {
  const key = `${id}:${seed % 4}`;
  const old = made.get(key);
  if (old) return old;
  const s = SHAPES[id];
  /** @type {number[]} */ const position = [];
  /** @type {number[]} */ const color = [];
  /** @type {number[]} */ const grid = [];
  /** @type {number[]} */ const index = [];
  const c = new THREE.Color();
  const put = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {THREE.Color} */ col, /** @type {number} */ u, /** @type {number} */ v) => {
    position.push(0.5 - x, y, z);
    color.push(col.r, col.g, col.b);
    grid.push(u, v);
    return position.length / 3 - 1;
  };
  const w = SIDES + 1;
  for (let i = 0; i <= RINGS; i++) {
    const t = (i / RINGS) ** 1.25;
    for (let k = 0; k <= SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      const up = Math.cos(a);
      const side = Math.sin(a);
      s.skin(t, up, k / SIDES, c, seed % 4);
      const y = up > 0 ? up * at(s.top, t) : up * at(s.under, t);
      put(t * s.root, y, Math.sign(side) * Math.abs(side) ** 0.9 * at(s.wide, t), c, (i / RINGS) * 15, (k / SIDES) * 10);
      if (i && k) {
        const o = i * w + k;
        index.push(o - w - 1, o - w, o - 1, o - w, o, o - 1);
      }
    }
  }
  const along = (/** @type {number[][]} */ line, /** @type {number} */ t) => {
    const f = clamp(t, 0, 0.9999) * (line.length - 1);
    const i = Math.floor(f);
    return [lerp(line[i][0], line[i + 1][0], f - i), lerp(line[i][1], line[i + 1][1], f - i)];
  };
  s.fins(({ from, to, color: base, tip = base, rays = 10, notch = 0.1 }) => {
    // Two strips per ray: the ray, and the thinner skin between that stops short of it.
    let last = [-1, -1];
    const n = rays * 2;
    for (let i = 0; i <= n; i++) {
      const [ax, ay] = along(from, i / n);
      const [bx, by] = along(to, i / n);
      const ray = i % 2 === 0;
      const k = ray ? 1 : 1 - notch;
      const shade = ray ? 0.7 : 1.15;
      const a = put(ax, ay, 0, c.copy(base).multiplyScalar(shade * 0.8), ray ? 0 : 0.5, 0.2);
      const b = put(lerp(ax, bx, k), lerp(ay, by, k), Math.sin(i * 1.7) * 0.004, c.copy(tip).multiplyScalar(shade), ray ? 0 : 0.5, 0.8);
      if (i) index.push(last[0], last[1], a, last[1], b, a);
      last = [a, b];
    }
  });
  // Pectorals stand off the body a little; so do the eyes.
  const [ex, ey] = s.eyeAt;
  for (const side of [-1, 1]) {
    const z = at(s.wide, ex / s.root) * Math.sqrt(1 - ey * ey) * side * 0.93;
    const y = at(s.top, ex / s.root) * ey;
    const start = position.length / 3;
    const ball = new THREE.SphereGeometry(s.eye, 14, 9).rotateX((side * Math.PI) / 2);
    const p = ball.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const out = (p.getZ(i) * side) / s.eye;
      c.set(out > 0.8 ? 0x050505 : out > 0.42 ? 0xb58a3a : 0x2a2a20);
      put(ex + p.getX(i), y + p.getY(i), z + p.getZ(i) * 0.7, c, 0.5, 0.5);
    }
    for (const v of /** @type {THREE.BufferAttribute} */ (ball.index).array) index.push(v + start);
    if (id === 'eel') continue;
    const px = ex + 0.12;
    const pw = at(s.wide, px / s.root) * 0.9 * side;
    let last = [-1, -1];
    for (let i = 0; i <= 10; i++) {
      const k = i / 10;
      c.set(id === 'perch' ? 0xa8742c : id === 'drawn' ? 0xb5b3a6 : 0x4d3d28).multiplyScalar(i % 2 ? 1.1 : 0.75);
      const a = put(px, -0.018 - k * 0.022, pw, c, i % 2 ? 0.5 : 0, 0.2);
      const b = put(px + 0.09 - k * 0.03, -0.03 - k * 0.06, pw + side * 0.045, c, i % 2 ? 0.5 : 0, 0.8);
      if (i) index.push(last[0], last[1], a, last[1], b, a);
      last = [a, b];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('aGrid', new THREE.Float32BufferAttribute(grid, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  made.set(key, g);
  return g;
}

/**
 * uCut: how much of it has loaded, from the nose. uWag: how hard it swims. uBend: which way it is curled.
 * @param {{ cut?: number, water?: boolean }} o water: made of rain
 */
export function fishMaterial({ cut = 1, water = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: water ? 0.04 : 0.34, metalness: water ? 0 : 0.18, side: THREE.DoubleSide, transparent: water, depthWrite: !water });
  const uniforms = { uCut: { value: cut * 1.2 - 0.1 }, uWag: { value: 0.2 }, uBeat: { value: 0 }, uBend: { value: 0 }, uNight: { value: 0 }, uWire: { value: 1 } };
  if (water) m.defines = { ...m.defines, OF_RAIN: 1 };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aGrid;
        uniform float uWag, uBeat, uBend;
        varying vec2 vGrid;
        varying float vAlong;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float along = 0.5 - position.x;
        vGrid = aGrid; vAlong = along;
        transformed.z += sin(uBeat - along * 5.0) * uWag * (0.04 + 0.2 * along * along) + uBend * along * along * 0.4;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uCut, uBeat, uNight, uWire;
        varying vec2 vGrid;
        varying float vAlong;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float past = vAlong - uCut + (fract(sin(dot(floor(vGrid * 2.0), vec2(12.9898, 78.233))) * 43758.5) - 0.5) * 0.09;
        if (past > 0.0) {
          vec2 gw = fwidth(vGrid) * 0.9 + 0.012;
          vec2 g = abs(fract(vGrid - 0.5) - 0.5);
          if (min(g.x / gw.x, g.y / gw.y) > 1.0) discard;
        }
        // Too small to tell line from gap: draw the average instead.
        float dense = past > 0.0 ? smoothstep(0.12, 0.45, max(fwidth(vGrid.x), fwidth(vGrid.y))) : 0.0;
        #ifdef OF_RAIN
          diffuseColor.rgb = vec3(0.32, 0.42, 0.46);
        #endif`)
      .replace('#include <opaque_fragment>', `
        if (past > 0.0) outgoingLight = vec3(0.30, 0.50, 0.60) * uWire * (1.0 - 0.62 * dense) * (0.9 + 0.5 * uNight) * (0.8 + 0.2 * sin(uBeat * 0.7 - vAlong * 9.0));
        outgoingLight += vec3(1.0, 0.56, 0.24) * exp(-abs(past) * 60.0) * step(0.02, uCut) * step(uCut, 1.02) * 1.6;
        #ifdef OF_RAIN
          float rim = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
          diffuseColor.a = 0.16 + 0.75 * rim * rim;
          outgoingLight = outgoingLight * 1.1 + vec3(0.5, 0.6, 0.66) * rim * rim * rim * 0.45;
        #endif
        #include <opaque_fragment>`);
  };
  patchLoad(m);
  m.userData.fish = uniforms;
  return m;
}

/** @param {string} kind @param {number} seed @param {boolean} [whole] - somebody finished it */
export function createFish(kind, seed, whole = false) {
  const shape = kind in SHAPES ? kind : 'drawn';
  const mesh = new THREE.Mesh(fishGeometry(shape, seed), fishMaterial({ cut: whole || !['halfling', 'outline'].includes(kind) ? 1 : kind === 'outline' ? 0 : 0.42 + chance(seed) * 0.16, water: kind === 'rainfish' }));
  mesh.castShadow = kind !== 'rainfish' && kind !== 'outline';
  mesh.name = kind;
  const u = mesh.material.userData.fish;
  let wag = 0.2;
  let beat = seed;
  return {
    mesh,
    /** Finish it, nose to tail. */
    load(/** @type {number} */ delta) { u.uCut.value = Math.min(1.1, u.uCut.value + delta * 0.55); },
    /** @param {number} delta @param {number} effort - 0 still, 1 fighting for it @param {number} [bend] */
    swim(delta, effort, bend = 0) {
      wag += (effort - wag) * Math.min(1, delta * 6);
      beat = (beat + delta * (3 + wag * 24)) % 6283.185;
      u.uWag.value = 0.25 + wag * 0.9;
      u.uBeat.value = beat;
      u.uBend.value += (bend - u.uBend.value) * Math.min(1, delta * 4);
      u.uNight.value = env.night;
    },
    dispose() { mesh.material.dispose(); },
  };
}
