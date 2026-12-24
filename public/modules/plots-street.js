// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { PLOTS } from './constants.js';
import { env } from './env.js';
import { MAT, PLOT_COUNT, PLOT_HALF } from '../shared/plots-codec.js';
import { GeometryWriter, HEDGE, LAWN, MATERIALS, PAVING } from './plots-geometry.js';
import { createBlockMaterial } from './plots-material.js';
import { plotFrames, plotInfo, plotToWorld } from './plots-data.js';
import { addPost } from './plots-physics.js';

/**
 * Everything between the plots: streets, hedges, lamps, mailboxes, name signs
 * and the two gates. Static geometry is one mesh; all sign faces share one
 * canvas atlas and one mesh.
 */

const INK = MATERIALS[MAT.INK];
const OAK = MATERIALS[MAT.OAK];
const WALNUT = MATERIALS[MAT.WALNUT];
const STONE = MATERIALS[MAT.STONE];
const WHITE = MATERIALS[MAT.WHITE];
const CORAL = MATERIALS[MAT.CORAL];
const GLOW = MATERIALS[MAT.GLOW];
const LEAVES = MATERIALS[MAT.LEAF];
const BLOSSOM = MATERIALS[MAT.BLOSSOM];

const NORTH_EDGE = PLOTS.STREET_Z[0] - PLOTS.STREET_WIDTH / 2;
const SOUTH_EDGE = PLOTS.STREET_Z[1] + PLOTS.STREET_WIDTH / 2;
const WEST = 90;
const EAST = 250;
/** Side lanes joining the two streets: [x centre, width]. */
const LANES = [[94, 6], [155, 4], [246, 6]];
const PAVING_Y = 0.12;
const LAWN_Y = 0.06;
const TOP_ONLY = 0b111011;

/** Sign and mailbox, plot-local (the front edge is at z = PLOT_HALF). */
const SIGN = { x: -8.6, z: PLOT_HALF + 1.1, y: 5.1, w: 6.4, h: 3.2 };
const MAILBOX = { x: -4.2, z: PLOT_HALF + 1.1 };
const GATE = { x: 90.6, y: 16.2, w: 15, h: 3.75 };
const LAMP_HEIGHT = 13.5;

/** @type {THREE.Vector3[]} */
const lampSpots = [];

/** @param {number} p @param {number} [reach] - distance into the street @returns {THREE.Vector3} */
export function doorstep(p, reach = 4) {
  return plotToWorld(p, new THREE.Vector3(3, 0, PLOT_HALF + reach));
}

/** @param {number} p @returns {THREE.Vector3} */
export function mailboxPosition(p) {
  return plotToWorld(p, new THREE.Vector3(MAILBOX.x, 0, MAILBOX.z));
}

// ── Static geometry ───────────────────────────────────────────

/** Box given in plot-local coordinates. */
function plotBox(/** @type {GeometryWriter} */ out, /** @type {number} */ p, /** @type {number[]} */ lo, /** @type {number[]} */ hi, /** @type {any} */ m, skip = 8) {
  const f = plotFrames[p];
  const xs = [f.x + lo[0] * f.sign, f.x + hi[0] * f.sign].sort((a, b) => a - b);
  const zs = [f.z + lo[2] * f.sign, f.z + hi[2] * f.sign].sort((a, b) => a - b);
  out.box(xs[0], lo[1], zs[0], xs[1], hi[1], zs[1], m, skip);
}

function writeGround(/** @type {GeometryWriter} */ out) {
  for (const z of PLOTS.STREET_Z) {
    const half = PLOTS.STREET_WIDTH / 2 - 0.4;
    out.box(WEST, 0, z - half, EAST, PAVING_Y, z + half, PAVING, TOP_ONLY);
  }
  for (const [x, w] of LANES) {
    out.box(x - w / 2, 0, PLOTS.STREET_Z[0] + 4, x + w / 2, PAVING_Y - 0.02, PLOTS.STREET_Z[1] - 4, PAVING, TOP_ONLY);
  }
  for (let p = 0; p < PLOT_COUNT; p++) {
    plotBox(out, p, [-PLOT_HALF, 0, -PLOT_HALF], [PLOT_HALF, LAWN_Y, PLOT_HALF], LAWN, TOP_ONLY);
  }
}

function writeLot(/** @type {GeometryWriter} */ out, /** @type {number} */ p) {
  const e = PLOT_HALF + 0.15;
  const t = 1.1;
  const h = 1.7;
  plotBox(out, p, [-e - t, 0, -e - t], [e + t, h, -e], HEDGE);
  plotBox(out, p, [-e - t, 0, -e], [-e, h, e - 1], HEDGE);
  plotBox(out, p, [e, 0, -e], [e + t, h, e - 1], HEDGE);
  for (const side of [-1, 1]) {
    const x = side * (e + t / 2);
    plotBox(out, p, [x - 0.75, 0, e - 1], [x + 0.75, 2.6, e + 0.5], STONE);
    plotBox(out, p, [x - 0.95, 2.6, e - 1.2], [x + 0.95, 3, e + 0.7], WHITE, 0);
  }
  // Sign on two legs.
  for (const side of [-1, 1]) {
    const x = SIGN.x + side * (SIGN.w / 2 - 0.5);
    plotBox(out, p, [x - 0.2, 0, SIGN.z - 0.2], [x + 0.2, SIGN.y + SIGN.h / 2 + 0.5, SIGN.z + 0.2], WALNUT);
  }
  plotBox(out, p, [SIGN.x - SIGN.w / 2, SIGN.y - SIGN.h / 2, SIGN.z - 0.3], [SIGN.x + SIGN.w / 2, SIGN.y + SIGN.h / 2, SIGN.z + 0.3], WALNUT, 0);
  // Mailbox with its flag up.
  const { x, z } = MAILBOX;
  plotBox(out, p, [x - 0.2, 0, z - 0.2], [x + 0.2, 3, z + 0.2], WALNUT);
  plotBox(out, p, [x - 0.75, 3, z - 1.1], [x + 0.75, 4.3, z + 1.1], CORAL, 0);
  plotBox(out, p, [x - 0.6, 4.3, z - 1.1], [x + 0.6, 4.6, z + 1.1], CORAL);
  plotBox(out, p, [x + 0.75, 4, z - 0.6], [x + 0.9, 5.2, z - 0.4], WHITE, 0);
  plotBox(out, p, [x + 0.75, 4.8, z - 0.4], [x + 0.9, 5.2, z + 0.2], WHITE, 0);
}

function writeLamp(/** @type {GeometryWriter} */ out, /** @type {number} */ x, /** @type {number} */ z) {
  const b = (/** @type {number} */ r, /** @type {number} */ y0, /** @type {number} */ y1, /** @type {any} */ m, skip = 0) => out.box(x - r, y0, z - r, x + r, y1, z + r, m, skip);
  b(0.7, 0, 0.8, INK);
  b(0.22, 0.8, LAMP_HEIGHT - 2.2, INK);
  b(0.55, LAMP_HEIGHT - 2.2, LAMP_HEIGHT - 1.9, INK);
  b(0.62, LAMP_HEIGHT - 1.9, LAMP_HEIGHT - 0.4, GLOW);
  b(0.95, LAMP_HEIGHT - 0.4, LAMP_HEIGHT - 0.05, INK);
  b(0.4, LAMP_HEIGHT - 0.05, LAMP_HEIGHT + 0.3, INK);
  addPost(x, z, 0.5);
  lampSpots.push(new THREE.Vector3(x, LAMP_HEIGHT - 1.2, z));
}

/** Lamps alternate sides down each street, tucked into the gaps between plots. */
function writeLamps(/** @type {GeometryWriter} */ out) {
  PLOTS.STREET_Z.forEach((z, s) => {
    for (let i = 0; i < 6; i++) {
      const x = 95 + i * PLOTS.PITCH_X;
      const side = (i + s) % 2 ? 1 : -1;
      writeLamp(out, x, z + side * (PLOTS.STREET_WIDTH / 2 + 0.2));
    }
  });
}

function writeGates(/** @type {GeometryWriter} */ out) {
  for (const z of PLOTS.STREET_Z) {
    for (const side of [-1, 1]) {
      const pz = z + side * 5.6;
      out.box(GATE.x - 0.9, 0, pz - 0.9, GATE.x + 0.9, 3, pz + 0.9, STONE);
      out.box(GATE.x - 0.5, 3, pz - 0.5, GATE.x + 0.5, 19.4, pz + 0.5, WALNUT);
      out.box(GATE.x - 1.2, 11.6, pz - side * 1.5 - 0.35, GATE.x + 0.4 - 1.2, 12.9, pz - side * 1.5 + 0.35, GLOW, 0);
      addPost(GATE.x, pz, 0.9);
    }
    out.box(GATE.x - 0.6, 18.6, z - 8.4, GATE.x + 0.6, 19.6, z + 8.4, OAK, 0);
    out.box(GATE.x - 0.35, 13.7, z - 6.4, GATE.x + 0.35, 14.3, z + 6.4, OAK, 0);
    out.box(GATE.x - 0.3, GATE.y - GATE.h / 2, z - GATE.w / 2, GATE.x + 0.3, GATE.y + GATE.h / 2, z + GATE.w / 2, WALNUT, 0);
  }
}

/** Round trees in the gaps between lots: [x, z, scale]. */
const TREES = [[125, 60, 1], [185, 60, 1], [215, 60, 0.9], [125, 5, 0.75], [185, 5, 0.75], [155, 115, 0.75], [215, 115, 0.75]];

function writeTrees(/** @type {GeometryWriter} */ out) {
  const ball = new THREE.IcosahedronGeometry(1, 2);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  TREES.forEach(([x, z, scale], i) => {
    const leaves = i % 2 ? BLOSSOM : LEAVES;
    const h = (9 + ((i * 2.3) % 3)) * scale;
    out.box(x - 0.45, 0, z - 0.45, x + 0.45, h, z + 0.45, WALNUT);
    for (const [dx, dy, dz, r] of [[0, 2.4, 0, 4], [2.2, 0.6, 1.2, 2.8], [-2.1, 0.9, -1.1, 3], [0.6, 4.6, -0.8, 2.6]]) {
      m.compose(new THREE.Vector3(x + dx * scale, h + dy * scale, z + dz * scale), q, new THREE.Vector3(r, r * 0.86, r).multiplyScalar(scale));
      out.mesh(ball, m, leaves);
    }
    addPost(x, z, 0.6);
  });
  ball.dispose();
}

// ── Signs ─────────────────────────────────────────────────────

const TILE_W = 384;
const TILE_H = 192;
const ATLAS_COLS = 4;
const ATLAS_ROWS = 6;
/** The gate sign spans the last row. */
const GATE_TILE = { col: 0, row: 5, cols: 2 };

/** @type {CanvasRenderingContext2D} */
let pen;
/** @type {THREE.CanvasTexture} */
let atlas;

/** Four corners of a sign face in atlas uv. */
function tileUv(/** @type {number} */ col, /** @type {number} */ row, cols = 1) {
  const x0 = col / ATLAS_COLS;
  const x1 = (col + cols) / ATLAS_COLS;
  const y1 = 1 - row / ATLAS_ROWS;
  const y0 = 1 - (row + 1) / ATLAS_ROWS;
  return [x0, y0, x1, y0, x1, y1, x0, y1];
}

/** Two-sided boards for every plot and gate, merged. */
function createSignMesh() {
  /** @type {number[]} */ const pos = [];
  /** @type {number[]} */ const nor = [];
  /** @type {number[]} */ const uv = [];
  /** @type {number[]} */ const index = [];
  const face = (/** @type {THREE.Vector3} */ c, /** @type {number[]} */ right, /** @type {number[]} */ n, /** @type {number} */ w, /** @type {number} */ h, /** @type {number[]} */ uvs) => {
    const first = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(c.x + (right[0] * a * w) / 2, c.y + (b * h) / 2, c.z + (right[1] * a * w) / 2);
      nor.push(n[0], 0, n[1]);
    }
    uv.push(...uvs);
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  const c = new THREE.Vector3();
  for (let p = 0; p < PLOT_COUNT; p++) {
    const s = plotFrames[p].sign;
    const uvs = tileUv(p % ATLAS_COLS, Math.floor(p / ATLAS_COLS));
    for (const side of [1, -1]) {
      plotToWorld(p, c.set(SIGN.x, SIGN.y, SIGN.z + side * 0.33));
      face(c, [s * side, 0], [0, s * side], SIGN.w - 0.5, SIGN.h - 0.5, uvs);
    }
  }
  const gateUv = tileUv(GATE_TILE.col, GATE_TILE.row, GATE_TILE.cols);
  for (const z of PLOTS.STREET_Z) {
    face(c.set(GATE.x - 0.33, GATE.y, z), [0, 1], [-1, 0], GATE.w - 0.6, GATE.h - 0.6, gateUv);
    face(c.set(GATE.x + 0.33, GATE.y, z), [0, -1], [1, 0], GATE.w - 0.6, GATE.h - 0.6, gateUv);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);

  const canvas = document.createElement('canvas');
  canvas.width = TILE_W * ATLAS_COLS;
  canvas.height = TILE_H * ATLAS_ROWS;
  pen = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  const material = new THREE.MeshLambertMaterial({
    map: atlas, emissiveMap: atlas, emissive: 0xffdcb0, emissiveIntensity: 0,
    // The boards behind are part of the street mesh, which is itself pulled forward.
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  return { mesh: new THREE.Mesh(geo, material), material };
}

/** Largest font size that fits, down to a floor; anything still too long is squeezed. */
function fitText(/** @type {string} */ text, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ max, /** @type {number} */ size) {
  const font = (/** @type {number} */ px) => `800 ${px}px ui-rounded, "SF Pro Rounded", Quicksand, Nunito, "Segoe UI", system-ui, sans-serif`;
  let px = size;
  pen.font = font(px);
  while (px > 28 && pen.measureText(text).width > max) pen.font = font((px -= 4));
  pen.fillText(text, x, y, max);
}

function drawHeart(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ s) {
  pen.beginPath();
  pen.moveTo(x, y + s * 0.9);
  pen.bezierCurveTo(x - s * 1.4, y - s * 0.1, x - s * 0.7, y - s, x, y - s * 0.3);
  pen.bezierCurveTo(x + s * 0.7, y - s, x + s * 1.4, y - s * 0.1, x, y + s * 0.9);
  pen.fill();
}

const BOARDS = {
  home: { paper: '#fbf1dc', ink: '#43335f', soft: '#9a7f77' },
  show: { paper: '#e8654f', ink: '#fff6ee', soft: '#ffd9c9' },
  free: { paper: '#8bb377', ink: '#fbfff2', soft: '#e3f2cf' },
};

/** @param {number} p */
function drawSign(p) {
  const { owner, name, hearts, show } = plotInfo[p];
  const board = owner ? BOARDS.home : show ? BOARDS.show : BOARDS.free;
  const x = (p % ATLAS_COLS) * TILE_W;
  const y = Math.floor(p / ATLAS_COLS) * TILE_H;
  pen.save();
  pen.beginPath();
  pen.rect(x, y, TILE_W, TILE_H);
  pen.clip();
  pen.fillStyle = board.paper;
  pen.fillRect(x, y, TILE_W, TILE_H);
  pen.strokeStyle = board.soft;
  pen.lineWidth = 4;
  pen.beginPath();
  pen.roundRect(x + 12, y + 12, TILE_W - 24, TILE_H - 24, 18);
  pen.stroke();
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = board.ink;
  const title = owner ? name || 'Someone' : show ? 'Show home' : 'Free plot';
  fitText(title, x + TILE_W / 2, y + 74, TILE_W - 56, 64);
  if (owner) {
    const label = String(hearts);
    pen.font = '800 42px system-ui, sans-serif';
    const w = pen.measureText(label).width;
    pen.fillStyle = '#e8506b';
    drawHeart(x + TILE_W / 2 - w / 2 - 14, y + 136, 19);
    pen.fillStyle = board.ink;
    pen.fillText(label, x + TILE_W / 2 + 20, y + 138);
  } else {
    pen.fillStyle = board.soft;
    fitText(show ? 'Move in, it’s free' : 'Build your home here', x + TILE_W / 2, y + 136, TILE_W - 56, 34);
  }
  pen.restore();
}

function drawGateSign() {
  const free = plotInfo.filter((i) => !i.owner).length;
  const x = GATE_TILE.col * TILE_W;
  const y = GATE_TILE.row * TILE_H;
  const w = TILE_W * GATE_TILE.cols;
  pen.fillStyle = '#fbf1dc';
  pen.fillRect(x, y, w, TILE_H);
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = '#43335f';
  fitText('The Neighborhood', x + w / 2, y + 74, w - 80, 76);
  pen.fillStyle = '#c4523f';
  fitText(free ? `${free} ${free === 1 ? 'plot' : 'plots'} free` : 'Come and visit', x + w / 2, y + 142, w - 80, 40);
}

let signsDirty = true;
/** @type {Set<number>} */
const staleSigns = new Set();

/** @param {number} p */
export function refreshSign(p) {
  staleSigns.add(p);
  signsDirty = true;
}

// ── Lamplight ─────────────────────────────────────────────────

/** Warm pools on the paving under each lamp, visible after dark. */
function createLightPools() {
  const size = 26;
  const plane = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(plane, new THREE.ShaderMaterial({
    uniforms: { uStrength: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        float d = clamp(1.0 - length(vUv), 0.0, 1.0);
        gl_FragColor = vec4(vec3(1.0, 0.58, 0.24) * d * d * uStrength, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  }), lampSpots.length);
  const m = new THREE.Matrix4();
  lampSpots.forEach((spot, i) => mesh.setMatrixAt(i, m.makeTranslation(spot.x, PAVING_Y + 0.05, spot.z)));
  mesh.computeBoundingSphere();
  mesh.renderOrder = 1;
  mesh.name = 'plots-lamplight';
  return mesh;
}

/** @type {THREE.InstancedMesh} */
let pools;
/** @type {THREE.MeshLambertMaterial} */
let signMaterial;

export function initStreet() {
  const out = new GeometryWriter(16384);
  writeGround(out);
  for (let p = 0; p < PLOT_COUNT; p++) {
    writeLot(out, p);
    const sign = plotToWorld(p, new THREE.Vector3(SIGN.x, 0, SIGN.z));
    addPost(sign.x - SIGN.w / 2 + 0.5, sign.z, 0.3);
    addPost(sign.x + SIGN.w / 2 - 0.5, sign.z, 0.3);
    const box = mailboxPosition(p);
    addPost(box.x, box.z, 0.7);
    staleSigns.add(p);
  }
  writeLamps(out);
  writeGates(out);
  writeTrees(out);
  const street = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (out.build()), createBlockMaterial({ ground: true }));
  street.receiveShadow = state.quality !== 'low';
  street.matrixAutoUpdate = false;
  street.name = 'plots-street';

  const signs = createSignMesh();
  signMaterial = signs.material;
  signs.mesh.name = 'plots-signs';
  pools = createLightPools();
  state.scene?.add(street, signs.mesh, pools);
}

export function updateStreet() {
  signMaterial.emissiveIntensity = 0.12 + env.night * 0.3;
  pools.visible = env.night > 0.02;
  /** @type {THREE.ShaderMaterial} */ (pools.material).uniforms.uStrength.value = env.night * 0.55;
  if (!signsDirty) return;
  signsDirty = false;
  for (const p of staleSigns) drawSign(p);
  staleSigns.clear();
  drawGateSign();
  atlas.needsUpdate = true;
}
