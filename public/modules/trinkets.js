// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchLoad } from './load-field.js';
import { pieceGeometry } from './build-mesh.js';
import { BY_KEY } from '../shared/pieces.js';

/** Small things you find, take and carry. All drawn here, all one material. Each stands on y = 0, facing +Z. */

/** @type {THREE.MeshStandardMaterial | null} */
let shared = null;
/** Vertex colors, a little sheen. Shared by everything small. */
export const trinketMaterial = () => (shared ??= patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide })));

/** @type {THREE.MeshStandardMaterial | null} */
let bright = null;
/** The same, with some light of its own: for finding in the dark. */
export function glowingMaterial() {
  if (bright) return bright;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.62;');
  };
  m.customProgramCacheKey = () => 'trinket-glow';
  return (bright = patchLoad(m));
}

/** @param {THREE.BufferGeometry} g @param {string} hex */
export function dye(g, hex, k = 1) {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const c = new THREE.Color(hex).multiplyScalar(k);
  geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: geo.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return geo;
}
/** @param {THREE.BufferGeometry[]} parts */
export const join = (parts) => /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts));
/** @param {THREE.BufferGeometry} geo */
export function trinket(geo) {
  const mesh = new THREE.Mesh(geo, trinketMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

const box = (w = 1, h = 1, d = 1, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const rod = (r = 0.1, h = 1, seg = 10) => new THREE.CylinderGeometry(r, r, h, seg);
const disc = (r = 1, d = 0.1, seg = 22) => new THREE.CylinderGeometry(r, r, d, seg).rotateX(Math.PI / 2);

// ── What's in the grass beside your light ─────────────────────

/** @type {Record<string, () => THREE.BufferGeometry>} */
export const POCKET_SHAPES = {
  key: () => join([
    dye(new THREE.TorusGeometry(0.62, 0.17, 10, 24).translate(0, 2.6, 0), '#c99a4b'),
    dye(rod(0.16, 2, 12).translate(0, 1, 0), '#c99a4b'),
    dye(box(0.72, 0.24, 0.2, 0.4, 0.18), '#c99a4b'), dye(box(0.5, 0.24, 0.2, 0.32, 0.62), '#c99a4b'),
    // A paper tag, too worn to read.
    dye(box(0.7, 1, 0.05).rotateZ(0.4).translate(-0.86, 2.0, 0.12), '#e6dcc4'),
  ]),
  tape: () => join([
    dye(box(2.7, 1.72, 0.36, 0, 0.9), '#2c2f38'),
    dye(box(2.3, 0.86, 0.4, 0, 1.14), '#e9dfc9'), dye(box(2.3, 0.2, 0.42, 0, 1.42), '#d2694f'),
    dye(box(1.36, 0.4, 0.44, 0, 1.02), '#4c515e'),
    ...[-0.44, 0.44].map((x) => dye(disc(0.17, 0.47).translate(x, 1.02, 0), '#f1ebdc')),
    dye(box(1.7, 0.26, 0.42, 0, 0.18), '#1c1e25'),
  ]),
  ticket: () => join([
    dye(box(3, 1.5, 0.07, 0, 0.8), '#e4d6b1'),
    dye(box(3, 0.32, 0.09, 0, 1.33), '#2f6f62'),
    dye(box(0.05, 1, 0.09, 0.72, 0.62), '#2f6f62'),
    ...[0.9, 0.68, 0.46].map((y, i) => dye(box(1.5 - i * 0.35, 0.09, 0.09, -0.52 - i * 0.17, y), '#5b5443')),
    dye(new THREE.RingGeometry(0.2, 0.3, 18).translate(1.1, 0.62, 0.05), '#b4452f'), dye(new THREE.RingGeometry(0.2, 0.3, 18).rotateY(Math.PI).translate(1.1, 0.62, -0.05), '#b4452f'),
  ]),
  sample: () => join([
    dye(new THREE.CapsuleGeometry(0.72, 0.9, 8, 20).scale(1, 1, 0.62).translate(0, 1.2, 0), '#e8ecef'),
    dye(rod(0.34, 0.4, 18).translate(0, 2.5, 0), '#e8836f'),
    dye(new THREE.TorusGeometry(0.34, 0.06, 8, 24).translate(0, 1.2, 0.44), '#e8836f'),
  ]),
};

// ── What other people dropped ─────────────────────────────────

const torn = '#b7ab93';
/** In the order of LOST in shared/quests.js. @type {Array<() => THREE.BufferGeometry>} */
export const LOST_SHAPES = [
  () => join([dye(new THREE.TorusGeometry(0.5, 0.14, 8, 20).rotateX(1.2).translate(0, 0.4, 0), '#8d3f36'), dye(disc(0.46, 0.1).rotateX(-0.37).translate(0, 0.4, 0), '#a2493e')]),
  () => join([dye(new THREE.SphereGeometry(0.42, 14, 8).scale(1, 0.3, 1.4).translate(0, 0.4, 0.9), '#aab0b5'), dye(box(0.16, 0.1, 1.9, 0, 0.44, -0.5), '#aab0b5')]),
  () => join([dye(new THREE.SphereGeometry(0.42, 18, 12).translate(0, 0.42, 0), '#5f86a8'), dye(new THREE.TorusGeometry(0.3, 0.13, 6, 16).rotateX(0.8).translate(0, 0.42, 0), '#dfe7ea')]),
  () => join([dye(new THREE.TorusGeometry(0.46, 0.14, 8, 20).rotateX(1.2).translate(0, 0.4, -0.3), '#b88c45'), dye(box(0.22, 0.2, 0.7, 0, 0.3, 0.45), '#b88c45')]),
  () => join([dye(box(1.6, 0.06, 0.9).rotateX(0.2).translate(0, 0.3, 0), '#d9c9a0'), dye(box(1.6, 0.08, 0.2).rotateX(0.2).translate(0, 0.36, -0.28), '#8d3f36')]),
  () => join([dye(disc(0.5, 0.2).rotateX(-1.2).translate(0, 0.4, 0), '#b9ad8e'), dye(disc(0.4, 0.23).rotateX(-1.2).translate(0, 0.41, 0), '#f0ead8'), dye(box(0.34, 0.08, 1.7, 0, 0.26, 0), '#5a4030')]),
  () => join([dye(new THREE.CylinderGeometry(0.3, 0.46, 0.3, 16).translate(0, 0.2, 0), '#2a2a2e'), dye(new THREE.CylinderGeometry(0.16, 0.3, 0.7, 14).translate(0, 0.65, 0), '#2a2a2e'), dye(new THREE.SphereGeometry(0.3, 14, 10).translate(0, 1.15, 0), '#2a2a2e')]),
  () => join([dye(box(0.8, 0.8, 0.8, 0, 0.46), '#efe9dc'), ...[[-0.18, -0.18], [0.18, 0.18]].map(([x, z]) => dye(rod(0.09, 0.05).translate(x, 0.87, z), '#1e1e22'))]),
  () => join([dye(new THREE.SphereGeometry(0.5, 14, 8).scale(1, 0.4, 1.2).translate(0, 0.34, 0), '#3f5a50'), ...[-0.3, -0.1, 0.1, 0.3].map((x) => dye(new THREE.CapsuleGeometry(0.11, 0.6, 4, 8).rotateX(Math.PI / 2 - 0.2).translate(x, 0.36, 0.75), '#3f5a50')), dye(new THREE.CapsuleGeometry(0.12, 0.4, 4, 8).rotateX(Math.PI / 2).rotateY(1).translate(0.6, 0.34, 0.1), '#3f5a50')]),
  () => join([dye(rod(0.13, 1.7, 6).rotateX(Math.PI / 2 - 0.12).translate(0, 0.36, 0), '#d8a63a'), ...[1, -1].map((s) => dye(new THREE.ConeGeometry(0.13, 0.34, 6).rotateX(s * Math.PI / 2 - 0.12).translate(0, 0.36 - s * 0.12, s * 1.02), '#d9c3a0'))]),
  () => join([dye(box(1.6, 0.05, 1.1).rotateX(0.25).translate(0, 0.36, 0), '#e6dfcd'), dye(box(0.3, 0.07, 0.34).rotateX(0.25).translate(0.52, 0.45, -0.28), '#8fb0b8'), dye(box(0.7, 0.07, 0.06).rotateX(0.25).translate(-0.3, 0.4, 0), torn)]),
  () => join([dye(new THREE.SphereGeometry(0.42, 16, 12).translate(0, 0.44, 0), '#c9a24b'), dye(box(0.7, 0.08, 0.1, 0, 0.3, 0.36), '#3a2d18'), dye(new THREE.TorusGeometry(0.16, 0.05, 6, 14).translate(0, 0.94, 0), '#c9a24b')]),
];

// ── What people ask you to fetch ──────────────────────────────

/** Carried, so centered on the hands: 0.9 above the ground when it's put down. @type {Record<string, () => THREE.BufferGeometry>} */
export const CARRY_SHAPES = {
  blanket: () => join([['#7a2f2a', 0], ['#c08a3a', 0.42], ['#35506b', 0.84], ['#8a3b30', 1.26]].map(([hex, y], i) =>
    dye(new THREE.CapsuleGeometry(0.24, 2.5 - i * 0.1, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.9, 4.2 - i * 0.2).translate(0, Number(y) - 0.65, 0), String(hex)))),
  boards: () => join([['#8b6a48', 0, 0], ['#5f7a5a', 0.3, 0.06], ['#a98a62', 0.6, -0.05], ['#4a6076', 0.9, 0.03]].map(([hex, y, turn]) =>
    dye(box(5.6, 0.24, 1.15).rotateY(Number(turn)).translate(0, Number(y) - 0.7, 0), String(hex)))),
  buttercups: () => {
    const parts = [];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const r = 0.12 + (i % 3) * 0.26;
      const [x, z, h] = [Math.cos(a) * r, Math.sin(a) * r, 1.3 + ((i * 5) % 4) * 0.2];
      parts.push(dye(rod(0.035, h, 5).rotateZ(-x * 0.4).rotateX(z * 0.4).translate(x * 0.7, h / 2 - 0.9, z * 0.7), '#5c7d3a'));
      parts.push(dye(new THREE.ConeGeometry(0.26, 0.2, 5, 1, true).rotateX(Math.PI).translate(x * 1.15, h - 0.86, z * 1.15), '#f0c62f'), dye(new THREE.SphereGeometry(0.09, 8, 6).translate(x * 1.15, h - 0.86, z * 1.15), '#d99a1f'));
    }
    return join(parts);
  },
};
/** Boards lie long side to the front; a bunch of flowers doesn't need two hands. */
export const PALM = new Set(['buttercups']);

// ── Building pieces, seen on the street ───────────────────────

const TONES = {
  wood: [0.2, 0.125, 0.07], plaster: [0.5, 0.47, 0.41], concrete: [0.27, 0.265, 0.25], brick: [0.27, 0.115, 0.08], steel: [0.36, 0.38, 0.4],
  slate: [0.32, 0.32, 0.32], brass: [0.46, 0.3, 0.1], glass: [0.34, 0.42, 0.45], paint: [1, 1, 1],
};
/** One of the pieces in shared/pieces.js as a single lump, for standing about outside houses. @param {string} key */
export function pieceLump(key, scale = 1) {
  const d = BY_KEY[key];
  const g = pieceGeometry(d.id, d.mats[0], TONES);
  const c = g.attributes.aColor;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: c.count * 3 }, (_, i) => Math.min(1, c.array[Math.floor(i / 3) * 4 + (i % 3)])), 3));
  g.deleteAttribute('aColor');
  return g.scale(scale, scale, scale);
}

/** @type {THREE.Texture | null} */
let soft = null;
/** A round of light with no edge. @param {number | string} color @param {number} size */
export function halo(color, size) {
  if (!soft) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [s, a] of [[0, 0.8], [0.18, 0.4], [0.45, 0.1], [0.75, 0.02], [1, 0]]) r.addColorStop(s, `rgba(255,255,255,${a})`);
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    soft = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.scale.setScalar(size);
  return s;
}
