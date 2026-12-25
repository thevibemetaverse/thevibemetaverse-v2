// @ts-check
/**
 * Neon. One texture of tube lettering (plain words, and a script nobody on Earth writes), one mesh of signs,
 * and the same mesh again upside down as its own reflection.
 */
import * as THREE from 'three';
import { WARD, rng } from './neon-ward-plan.js';
import { COMMON_GLSL, uniforms } from './neon-ward-glsl.js';

const W = 2048;
const H = 2048;
/** Room around the lettering for its glow. */
const HALO = 26;

export const HUES = { amber: 0xff8a2a, red: 0xff2b1f, teal: 0x24d6c4, blue: 0x3f8cff, rose: 0xff3d78, white: 0xffe2bd, green: 0x7bdc5a };

const WORDS = [
  'NOODLES', 'ROOMS', 'KEYS CUT', 'BATHS', 'PAWN', 'TEETH', 'OPEN', 'HOT', 'EELS', 'LATE', 'RENT', 'WIRES', 'TEA', 'LAUNDRY',
  'NO SLEEP', 'UMBRELLAS MENDED', 'SOUP', 'DREAMS BOUGHT', 'EXIT', 'PARTS', 'GLASS EYES', 'YESTERDAY’S BREAD', 'RADIO', 'BAR',
];

/** @typedef {{ u0: number, v0: number, u1: number, v1: number, w: number, h: number }} Cell - w, h: size of the ink in texture pixels */
/** @type {Map<string, Cell>} */
const cells = new Map();

/** A letter of the Ward's own script: a spine, a crossing or two, a hook or a dot. */
function glyph(/** @type {CanvasRenderingContext2D} */ c, x, y, s, rand) {
  const p = (/** @type {number} */ i, /** @type {number} */ j) => /** @type {[number, number]} */ ([x + (i / 4) * s, y + (j / 4) * s]);
  const line = (...pts) => { c.beginPath(); pts.forEach(([i, j], n) => (n ? c.lineTo(...p(i, j)) : c.moveTo(...p(i, j)))); c.stroke(); };
  const kind = Math.floor(rand() * 6);
  const flip = rand() < 0.5 ? 1 : -1;
  const m = (/** @type {number} */ i) => 2 + (i - 2) * flip;
  if (kind === 0) { line([m(1), 0], [m(1), 4], [m(3.4), 4]); line([m(1), 1.8], [m(3.6), 1.2]); }
  else if (kind === 1) { line([0.4, 0.6], [3.6, 0.6]); line([2, 0.6], [2, 3], [m(0.6), 4]); line([m(2.9), 2], [m(3.6), 3.6]); }
  else if (kind === 2) { line([m(0.5), 0.3], [m(0.5), 2.4], [m(3.5), 2.4], [m(3.5), 0.3]); line([2, 2.4], [2, 4]); }
  else if (kind === 3) { c.beginPath(); c.arc(...p(2, 1.5), s * 0.29, flip > 0 ? 0.6 : Math.PI + 0.6, flip > 0 ? Math.PI * 1.9 : Math.PI * 2.9); c.stroke(); line([0.4, 3.5], [3.6, 3.5]); }
  else if (kind === 4) { line([m(0.6), 0], [m(3.4), 1.6], [m(0.8), 2.6], [m(3.2), 4]); }
  else { line([0.6, 0.4], [0.6, 3.8]); line([3.4, 0.4], [3.4, 3.8]); line([0.6, m(1.4) * 0.7 + 0.6], [3.4, 2.2]); }
  if (rand() < 0.45) { c.beginPath(); c.arc(...p(m(3.7), 0.2), s * 0.035, 0, 7); c.stroke(); }
}

/** Red channel: the tube. Green: its glow. */
function drawAtlas() {
  const make = () => {
    const el = document.createElement('canvas');
    el.width = W;
    el.height = H;
    const c = /** @type {CanvasRenderingContext2D} */ (el.getContext('2d'));
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = c.fillStyle = '#fff';
    return { el, c };
  };
  const ink = make();
  const { c } = ink;
  const rand = rng(4004);
  let x = 0;
  let y = 0;
  let row = 0;
  const place = (/** @type {string} */ name, /** @type {number} */ w, /** @type {number} */ h) => {
    const fw = Math.ceil(w) + HALO * 2;
    const fh = h + HALO * 2;
    if (x + fw > W) { x = 0; y += row; row = 0; }
    cells.set(name, { u0: x / W, v0: 1 - (y + fh) / H, u1: (x + fw) / W, v1: 1 - y / H, w: fw, h: fh });
    const at = { x: x + HALO, y: y + HALO };
    x += fw;
    row = Math.max(row, fh);
    return at;
  };
  c.font = '600 84px "Helvetica Neue", "Arial Narrow", Arial, sans-serif';
  c.textBaseline = 'alphabetic';
  c.lineWidth = 5;
  for (const word of WORDS) {
    const at = place(word, c.measureText(word).width, 70);
    c.strokeText(word, at.x, at.y + 66);
  }
  x = 0; y += row; row = 0;
  // Tall blades of script, rows of script, and single characters.
  c.lineWidth = 7;
  for (let i = 0; i < 12; i++) {
    const n = 3 + (i % 3);
    const at = place(`blade${i}`, 74, n * 96 - 18);
    for (let k = 0; k < n; k++) glyph(c, at.x, at.y + k * 96, 74, rand);
  }
  x = 0; y += row; row = 0;
  for (let i = 0; i < 10; i++) {
    const n = 3 + (i % 4);
    const at = place(`row${i}`, n * 84 - 16, 66);
    for (let k = 0; k < n; k++) glyph(c, at.x + k * 84, at.y, 66, rand);
  }
  for (let i = 0; i < 6; i++) {
    const at = place(`one${i}`, 120, 120);
    c.lineWidth = 9;
    glyph(c, at.x, at.y, 120, rand);
    c.beginPath();
    c.arc(at.x + 60, at.y + 60, 74, 0, 7);
    c.lineWidth = 4;
    c.stroke();
  }
  const icons = {
    bowl: (/** @type {number} */ X, /** @type {number} */ Y) => { c.beginPath(); c.arc(X + 60, Y + 50, 52, 0, Math.PI); c.closePath(); c.stroke(); for (const d of [30, 60, 90]) { c.beginPath(); c.moveTo(X + d, Y + 38); c.bezierCurveTo(X + d - 14, Y + 24, X + d + 14, Y + 16, X + d, Y); c.stroke(); } },
    arrow: (/** @type {number} */ X, /** @type {number} */ Y) => { c.beginPath(); c.moveTo(X + 60, Y + 4); c.lineTo(X + 60, Y + 112); c.moveTo(X + 16, Y + 70); c.lineTo(X + 60, Y + 114); c.lineTo(X + 104, Y + 70); c.stroke(); },
    tube: (/** @type {number} */ X, /** @type {number} */ Y) => { c.beginPath(); c.moveTo(X, Y + 60); c.lineTo(X + 520, Y + 60); c.stroke(); },
  };
  c.lineWidth = 8;
  icons.bowl(...xy(place('bowl', 120, 110)));
  icons.arrow(...xy(place('arrow', 120, 120)));
  icons.tube(...xy(place('tube', 520, 120)));

  const glow = make();
  glow.c.filter = 'blur(13px)';
  glow.c.drawImage(ink.el, 0, 0);
  glow.c.filter = 'none';
  const a = c.getImageData(0, 0, W, H).data;
  const b = glow.c.getImageData(0, 0, W, H).data;
  const data = new Uint8Array(W * H * 2);
  for (let i = 0; i < W * H; i++) {
    const j = (H - 1 - Math.floor(i / W)) * W + (i % W);
    data[i * 2] = a[j * 4 + 3];
    data[i * 2 + 1] = b[j * 4 + 3];
  }
  const map = new THREE.DataTexture(data, W, H, THREE.RGFormat);
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
const xy = (/** @type {{ x: number, y: number }} */ p) => /** @type {[number, number]} */ ([p.x, p.y]);

/**
 * @typedef {{ x: number, y: number, z: number, nx: number, nz: number, text: string, size: number, color: THREE.ColorRepresentation, power?: number, broken?: boolean, both?: boolean, lit?: boolean }} Sign
 *   size: height of one letter, world units · n: the way it faces
 */

/** Size of a sign's lettering in world units, without its halo. @param {string} text @param {number} size */
export function signSize(text, size) {
  const c = /** @type {Cell} */ (cells.get(text));
  const letter = text.startsWith('blade') ? 74 : text.startsWith('row') ? 66 : text.startsWith('one') || text === 'arrow' || text === 'tube' ? 120 : text === 'bowl' ? 110 : 62;
  const k = size / letter;
  return { w: (c.w - HALO * 2) * k, h: (c.h - HALO * 2) * k, k };
}

const map = drawAtlas();

/** @param {Sign[]} signs @returns {THREE.BufferGeometry} */
export function signGeometry(signs) {
  const position = [];
  const uv = [];
  const color = [];
  const normal = [];
  const seed = [];
  const index = [];
  const hue = new THREE.Color();
  signs.forEach((s, n) => {
    const c = /** @type {Cell} */ (cells.get(s.text));
    const { k } = signSize(s.text, s.size);
    const hw = (c.w * k) / 2;
    const hh = (c.h * k) / 2;
    hue.set(s.color).multiplyScalar(s.power ?? 1);
    for (const side of s.both ? [1, -1] : [1]) {
      const nx = s.nx * side;
      const nz = s.nz * side;
      const at = position.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        // Right of a sign facing n, as its reader sees it.
        position.push(s.x + WARD.x + nz * a * hw + nx * 0.35, s.y + b * hh, s.z + WARD.z - nx * a * hw + nz * 0.35);
        uv.push(a < 0 ? c.u0 : c.u1, b < 0 ? c.v0 : c.v1);
        normal.push(nx, 0, nz);
        color.push(hue.r, hue.g, hue.b);
        seed.push(n * 1.37 + 0.5, s.broken ? 1 : 0);
      }
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

const VERTEX = /* glsl */ `
  attribute vec2 aSeed;
  varying vec3 vP;
  varying vec2 vUv;
  varying vec3 vHue;
  varying vec2 vSeed;
  varying vec3 vN;
  #ifdef MIRROR
    uniform float uPlane;
  #endif
  void main() {
    vP = position; vUv = uv; vHue = color; vSeed = aSeed; vN = normal;
    #ifdef MIRROR
      vP.y = 2.0 * uPlane - position.y;
      vec3 q = mix(cameraPosition, vP, (cameraPosition.y - uPlane) / max(cameraPosition.y - min(vP.y, uPlane), 0.01));
      vec4 g = projectionMatrix * viewMatrix * vec4(q, 1.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      gl_Position.z = (g.z / max(g.w, 0.001) - 0.000005) * gl_Position.w;
    #else
      gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    #endif
  }
`;

const FRAGMENT = /* glsl */ `
  ${COMMON_GLSL}
  uniform sampler2D uAtlas;
  varying vec3 vP;
  varying vec2 vUv;
  varying vec3 vHue;
  varying vec2 vSeed;
  varying vec3 vN;
  #ifdef MIRROR
    uniform float uPlane;
    uniform vec4 uOnly;
  #endif

  /** Most tubes hum steadily. A few are dying, slowly. */
  float power() {
    float hum = 0.96 + 0.04 * sin(uTime * 9.0 + vSeed.x * 5.0);
    float beat = floor(uTime * 2.6 + vSeed.x);
    float dying = step(0.32, hash1(beat + vSeed.x * 3.0)) * 0.85 + 0.1;
    float spell = step(0.6, hash1(floor(uTime * 0.21 + vSeed.x) + vSeed.x));
    return hum * mix(1.0, mix(1.0, dying, spell), vSeed.y);
  }

  void main() {
    vec2 uv = vUv;
    vec3 view = vP - cameraPosition;
    vec3 light;
    #ifdef MIRROR
      if (vP.y > uPlane) discard;
      vec3 q = cameraPosition + view * ((cameraPosition.y - uPlane) / (cameraPosition.y - vP.y));
      if (q.x < uOnly.x || q.x > uOnly.y || q.z < uOnly.z || q.z > uOnly.w) discard;
      if (dot(vec3(view.x, 0.0, view.z), vN) > 0.0) discard;
      float puddle = wetAt(q.xz);
      float gap = distance(vP, q);
      vec2 bend = rippleAt(q.xz, puddle) * min(gap, 40.0) * 0.011;
      // Rough ground drags the light into long streaks: read a blurrier letter, smeared upright.
      float rough = mix(2.6, 0.6, smoothstep(0.45, 1.0, puddle)) + gap * 0.012;
      vec2 t0 = textureLod(uAtlas, uv + bend, rough).rg;
      vec2 t1 = textureLod(uAtlas, uv + bend + vec2(0.0, 0.006 + 0.01 * (1.0 - puddle)), rough + 0.6).rg;
      vec2 t2 = textureLod(uAtlas, uv + bend - vec2(0.0, 0.006 + 0.01 * (1.0 - puddle)), rough + 0.6).rg;
      vec2 ink = (t0 * 2.0 + t1 + t2) * 0.25;
      float graze = 1.0 - clamp((cameraPosition.y - uPlane) / distance(cameraPosition, q), 0.0, 1.0);
      float shine = mix(0.14, 1.0, pow(graze, 2.4)) * mix(0.55, 1.0, puddle) * mix(0.5, 1.0, uRain);
      light = vHue * (ink.r * 3.6 + ink.g * 1.1) * shine * exp(-gap / 130.0) * (1.0 - wardAirAt(q));
    #else
      vec2 ink = texture2D(uAtlas, uv).rg;
      float facing = abs(dot(normalize(view), vN));
      vec3 tube = mix(vHue, vec3(1.0, 0.94, 0.86) * max(vHue.r, max(vHue.g, vHue.b)), 0.45 * smoothstep(0.55, 1.0, ink.r));
      light = tube * ink.r * 2.9 + vHue * ink.g * 0.5 * smoothstep(0.0, 0.25, facing);
      light *= 1.0 - wardAirAt(vP) * 0.75;
    #endif
    gl_FragColor = vec4(light * power(), 0.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const atlas = { value: map };
const share = (/** @type {Record<string, any>} */ more) => ({ ...uniforms, uAtlas: atlas, ...more });

export const signMaterial = new THREE.ShaderMaterial({
  name: 'WardSigns', uniforms: share({}), vertexShader: VERTEX, fragmentShader: FRAGMENT, vertexColors: true,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
});

/** The same signs seen in a floor at height `plane`, only inside `only` (minX, maxX, minZ, maxZ). */
export const signMirror = (/** @type {number} */ plane, /** @type {THREE.Vector4} */ only) => new THREE.ShaderMaterial({
  name: 'WardSignsMirror', uniforms: share({ uPlane: { value: plane }, uOnly: { value: only } }), defines: { MIRROR: 1 },
  vertexShader: VERTEX, fragmentShader: FRAGMENT, vertexColors: true, side: THREE.DoubleSide,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
});
