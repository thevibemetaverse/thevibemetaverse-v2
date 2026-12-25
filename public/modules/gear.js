// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The hoverboard and the glider. Geometry and materials are built once and
 * shared; every avatar gets its own lightweight mesh instances.
 */

const BOARD_HALF_LENGTH = 4.4;
const BOARD_HALF_WIDTH = 1.45;
const CANOPY_RADIUS = 9;
const CANOPY_SPREAD = 1.02; // radians either side of centre
const CANOPY_CHORD = 5;
const CANOPY_HEIGHT = 6.6;
const CANOPY_CELLS = 12;
/** The two handles hang this far either side of centre. */
export const GRIP_HALF_WIDTH = 2.5;

const INK = new THREE.Color(0x1b1430);
const NOSE_GLOW = new THREE.Color(0x35d6ff);
const TAIL_GLOW = new THREE.Color(0xffd9a0);
/** Sailcloth: unbleached in the middle, weathered toward the tips. */
const CANVAS = [0xc9bfa8, 0xc2b69c, 0xb0a386, 0x94876c].map((c) => new THREE.Color(c));

const _c = new THREE.Color();

/** @type {{ deck: THREE.BufferGeometry, glow: THREE.BufferGeometry, deckMat: THREE.Material, glowMat: THREE.Material } | null} */
let boardParts = null;
/** @type {{ canopy: THREE.BufferGeometry, lines: THREE.BufferGeometry, canopyMat: THREE.Material, lineMat: THREE.Material } | null} */
let gliderParts = null;

/**
 * Indexed grid from a function of (u, v) in 0..1.
 * @param {number} nu @param {number} nv
 * @param {(u: number, v: number, pos: THREE.Vector3, color: THREE.Color) => void} fn
 */
function grid(nu, nv, fn) {
  const pos = new THREE.Vector3();
  const color = new THREE.Color();
  const positions = [];
  const colors = [];
  const index = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      fn(i / nu, j / nv, pos, color);
      positions.push(pos.x, pos.y, pos.z);
      colors.push(color.r, color.g, color.b);
      if (i === nu || j === nv) continue;
      const a = i * (nv + 1) + j;
      index.push(a, a + 1, a + nv + 1, a + 1, a + nv + 2, a + nv + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** Half width of the deck at t in -1 (tail) .. 1 (nose). */
const deckWidth = (/** @type {number} */ t) =>
  BOARD_HALF_WIDTH * Math.pow(Math.max(0, 1 - Math.abs(t) ** 3.2), 0.5) * (1 - 0.1 * t);
/** Nose and tail kick upward. */
const deckRise = (/** @type {number} */ t) => Math.max(0, Math.abs(t) - 0.55) ** 2 * 3.4;

function buildBoard() {
  const deck = grid(36, 16, (u, v, p, c) => {
    const t = u * 2 - 1;
    const a = v * Math.PI * 2;
    const w = deckWidth(t);
    p.set(Math.cos(a) * w, deckRise(t) - 0.2 + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.6 * 0.2, t * BOARD_HALF_LENGTH);
    const top = Math.sin(a) > 0.2;
    c.copy(INK).lerp(_c.set(0x4a3a86), top ? 0.55 : 0.1);
    // Racing stripe down the middle of the grip.
    if (top && Math.abs(p.x) < 0.42) c.copy(CANVAS[1]).lerp(CANVAS[2], u);
  });

  const glowAt = (/** @type {number} */ u, /** @type {THREE.Color} */ c, /** @type {number} */ k) =>
    c.copy(TAIL_GLOW).lerp(NOSE_GLOW, u).multiplyScalar(k);
  const rail = (/** @type {number} */ side) => grid(36, 6, (u, v, p, c) => {
    const t = u * 2 - 1;
    const a = v * Math.PI * 2;
    p.set(side * deckWidth(t) + Math.cos(a) * 0.1, deckRise(t) - 0.22 + Math.sin(a) * 0.1, t * BOARD_HALF_LENGTH);
    glowAt(u, c, 1.7);
  });
  // Soft pool of light on whatever is underneath.
  const pool = grid(12, 24, (u, v, p, c) => {
    const a = v * Math.PI * 2;
    p.set(Math.cos(a) * u * 4, -1.35, Math.sin(a) * u * 6.4);
    glowAt(0.5 + Math.sin(a) * u * 0.5, c, 0.42 * (1 - u) ** 1.6);
  });

  boardParts = {
    deck,
    glow: /** @type {THREE.BufferGeometry} */ (mergeGeometries([rail(1), rail(-1), pool])),
    deckMat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    glowMat: new THREE.MeshBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, fog: false,
    }),
  };
  return boardParts;
}

/** Deck top sits at y = 0, nose toward +Z. */
export function createBoard() {
  const { deck, glow, deckMat, glowMat } = boardParts ?? buildBoard();
  const group = new THREE.Group();
  group.name = 'hoverboard';
  const body = new THREE.Mesh(deck, deckMat);
  body.castShadow = true;
  const light = new THREE.Mesh(glow, glowMat);
  light.renderOrder = 4;
  group.add(body, light);
  return group;
}

/** Point on the canopy's underside: s across the span (-1..1), v from leading (0) to trailing (1) edge. */
function canopyPoint(/** @type {number} */ s, /** @type {number} */ v, /** @type {number} */ thickness, /** @type {THREE.Vector3} */ out) {
  const angle = s * CANOPY_SPREAD;
  const chord = CANOPY_CHORD * Math.sqrt(1 - 0.78 * s * s);
  const puff = Math.abs(Math.sin(((s + 1) / 2) * CANOPY_CELLS * Math.PI)) * 0.28;
  const foil = thickness * Math.sin(Math.PI * v ** 0.62) * 0.75;
  const r = CANOPY_RADIUS + foil + (thickness > 0 ? puff * Math.sin(Math.PI * Math.min(1, v * 1.4 + 0.1)) : 0);
  return out.set(Math.sin(angle) * r, Math.cos(angle) * r - CANOPY_RADIUS + CANOPY_HEIGHT, (0.42 - v) * chord);
}

function canopySurface(/** @type {number} */ thickness) {
  const perCell = 4;
  return grid(CANOPY_CELLS * perCell, 8, (u, v, p, c) => {
    canopyPoint(u * 2 - 1, v, thickness, p);
    const cell = Math.min(CANOPY_CELLS - 1, Math.floor(u * CANOPY_CELLS));
    const out = Math.abs((cell + 0.5) / CANOPY_CELLS - 0.5) * 2 * (CANVAS.length - 1);
    const i = Math.min(CANVAS.length - 2, Math.floor(out));
    c.copy(CANVAS[i]).lerp(CANVAS[i + 1], out - i);
    if (cell % 2) c.multiplyScalar(0.84);
    if (v < 0.13) c.lerp(_c.set(0x6f6552), 0.8);
  });
}

function buildGlider() {
  const handles = [-1, 1].map((side) => {
    const g = new THREE.CapsuleGeometry(0.13, 0.7, 3, 6).rotateX(Math.PI / 2).translate(side * GRIP_HALF_WIDTH, 0, 0);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 3).fill(0.85), 3));
    g.deleteAttribute('uv');
    return g;
  });

  const linePositions = [];
  const p = new THREE.Vector3();
  for (const side of [-1, 1]) {
    for (const s of [0.16, 0.42, 0.68, 0.94]) {
      for (const v of [0.18, 0.72]) {
        canopyPoint(s * side, v, 0, p);
        linePositions.push(side * GRIP_HALF_WIDTH, 0, 0, p.x, p.y, p.z);
      }
    }
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));

  const canopyMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // Sunlight through thin fabric, and still readable at night.
  canopyMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      'totalEmissiveRadiance += diffuseColor.rgb * 0.08;'
    );
  };
  gliderParts = {
    canopy: /** @type {THREE.BufferGeometry} */ (mergeGeometries([canopySurface(1), canopySurface(0), ...handles])),
    lines,
    canopyMat,
    lineMat: new THREE.LineBasicMaterial({ color: 0xfff6ee, transparent: true, opacity: 0.55 }),
  };
  return gliderParts;
}

/** Handles at y = 0 (put them in the hands), canopy above. */
export function createGlider() {
  const { canopy, lines, canopyMat, lineMat } = gliderParts ?? buildGlider();
  const group = new THREE.Group();
  group.name = 'glider';
  const wing = new THREE.Mesh(canopy, canopyMat);
  wing.castShadow = true;
  group.add(wing, new THREE.LineSegments(lines, lineMat));
  return group;
}

/** Wingtip positions relative to the glider, for trails. */
export const WINGTIPS = [
  canopyPoint(-0.98, 0.7, 0, new THREE.Vector3()),
  canopyPoint(0.98, 0.7, 0, new THREE.Vector3()),
];
