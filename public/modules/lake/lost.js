// @ts-check
/** What people lost, as it comes out of the water. Each is a group standing on y = 0, facing +Z. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { material } from '../materials.js';
import { patchLoad } from '../load-field.js';
import { chance } from '../../shared/lake.js';

/** @param {THREE.BufferGeometry[]} parts @param {THREE.Material} mat */
function solid(parts, mat) {
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (!mat.userData.uv) g.deleteAttribute('uv');
    return g;
  }))), mat);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
const box = (/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** A soft light around something that shines, always facing you. */
const haloMaterial = (/** @type {number} */ color) => new THREE.SpriteMaterial({ map: haloMap(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
/** @type {THREE.Texture | null} */
let halo = null;
function haloMap() {
  if (halo) return halo;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [s, a] of [[0, 1], [0.12, 0.5], [0.35, 0.14], [0.7, 0.03], [1, 0]]) r.addColorStop(s, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return (halo = new THREE.CanvasTexture(c));
}

/** @typedef {{ group: THREE.Group, height: number, update?: (delta: number, t: number, night: number) => void }} Lost */

/** Written, sealed, never sent. */
function letter() {
  const group = new THREE.Group();
  const paper = material('paint', { tint: 0xe9e0c8, local: true, rough: 1.2 });
  const dark = material('paint', { tint: 0xc9bd9e, local: true, rough: 1.2 });
  const flap = new THREE.Shape([new THREE.Vector2(-0.98, 0.62), new THREE.Vector2(0.98, 0.62), new THREE.Vector2(0.07, -0.1), new THREE.Vector2(-0.07, -0.1)]);
  const side = (/** @type {number} */ s) => new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(s, 0.64), new THREE.Vector2(s, -0.64), new THREE.Vector2(s * 0.12, -0.04)]), { depth: 0.012, bevelEnabled: false }).translate(0, 0, 0.045);
  const seal = new THREE.CylinderGeometry(0.17, 0.19, 0.06, 11).rotateX(Math.PI / 2).translate(0.01, -0.07, 0.1);
  const p = seal.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXY(i, p.getX(i) * (1 + 0.16 * Math.sin(i * 2.4)), p.getY(i) * (1 + 0.1 * Math.sin(i * 1.7)));
  const wax = new THREE.Mesh(seal, patchLoad(new THREE.MeshStandardMaterial({ color: 0x7c1d18, roughness: 0.3 })));
  group.add(solid([box(2, 1.3, 0.07)], paper), solid([side(-1), side(1)], dark), solid([new THREE.ExtrudeGeometry(flap, { depth: 0.014, bevelEnabled: false }).translate(0, 0, 0.062)], paper), wax);
  for (const o of group.children) o.position.y = 0.65;
  return { group, height: 1.3 };
}

/** One slice, one candle, still lit. */
function birthday() {
  const group = new THREE.Group();
  const wedge = (/** @type {number} */ r, /** @type {number} */ h, /** @type {number} */ y) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0).lineTo(Math.cos(1.2) * r, Math.sin(1.2) * r).absarc(0, 0, r, 1.2, 1.94, false).lineTo(0, 0);
    return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2).translate(0, y, 1.15);
  };
  const sponge = material('sand', { tint: 0xf0d3a0, local: true, scale: 0.15 });
  const cream = material('paint', { tint: 0xf4ebdc, local: true, rough: 0.9 });
  const jam = patchLoad(new THREE.MeshStandardMaterial({ color: 0x7a1a20, roughness: 0.25 }));
  const plate = material('paint', { tint: 0xe8e6e0, local: true, rough: 0.5 });
  const wax = patchLoad(new THREE.MeshStandardMaterial({ color: 0xdfe3e4, roughness: 0.45 }));
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10).scale(1, 2.1, 1).translate(0, 0.16, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 2.1, 0.7) }));
  const glow = new THREE.Sprite(haloMaterial(0xff9a48));
  const candle = new THREE.CylinderGeometry(0.055, 0.055, 0.9, 10).translate(0, 1.85, -0.3);
  group.add(
    solid([new THREE.CylinderGeometry(1.25, 0.85, 0.12, 36).translate(0, 0.06, 0), new THREE.TorusGeometry(1.22, 0.035, 8, 40).rotateX(Math.PI / 2).translate(0, 0.13, 0)], plate),
    solid([wedge(1.95, 0.46, 0.14), wedge(1.95, 0.46, 0.7)], sponge), solid([wedge(1.96, 0.1, 0.6)], jam),
    solid([wedge(2.02, 0.14, 1.16), ...[-0.32, 0, 0.32].map((x) => new THREE.SphereGeometry(0.15, 10, 8).scale(1, 0.8, 1).translate(x, 1.33, -0.58 - 0.06 * (x ? 0 : 1)))], cream),
    solid([candle], wax), flame, glow,
  );
  flame.position.set(0, 2.32, -0.3);
  glow.position.set(0, 2.5, -0.3);
  return {
    group, height: 2.5,
    update(_d, t, night) {
      const f = 0.85 + 0.1 * Math.sin(t * 11) + 0.06 * Math.sin(t * 23.7);
      flame.scale.set(1, f, 1);
      flame.rotation.z = Math.sin(t * 3.1) * 0.09;
      glow.scale.setScalar((2.4 + night * 4.2) * (0.94 + 0.06 * f));
      glow.material.opacity = 0.35 + night * 0.4;
    },
  };
}

/** Red, worn thin on one side, with a brass tag. The rest of him is somewhere behind you. */
function collar() {
  const group = new THREE.Group();
  const strap = new THREE.CylinderGeometry(0.72, 0.72, 0.3, 44, 1, true, 0.12, Math.PI * 2 - 0.24);
  const inner = new THREE.CylinderGeometry(0.68, 0.68, 0.3, 44, 1, true, 0.12, Math.PI * 2 - 0.24);
  const edges = [-0.15, 0.15].map((y) => new THREE.TorusGeometry(0.7, 0.024, 6, 44, Math.PI * 2 - 0.24).rotateX(Math.PI / 2).rotateY(-Math.PI / 2 - 0.12 + Math.PI).translate(0, y, 0));
  const red = patchLoad(new THREE.MeshStandardMaterial({ color: 0x8f2017, roughness: 0.62, side: THREE.DoubleSide }));
  const brass = patchLoad(new THREE.MeshStandardMaterial({ color: 0xc79a45, roughness: 0.28, metalness: 0.9 }));
  const buckle = new THREE.TorusGeometry(0.17, 0.034, 6, 4).rotateZ(Math.PI / 4).scale(1.1, 1.1, 1).translate(0, 0, 0.71);
  const tag = new THREE.CylinderGeometry(0.2, 0.2, 0.035, 24).rotateX(Math.PI / 2).translate(0, -0.4, 0.74);
  const ring = new THREE.TorusGeometry(0.07, 0.015, 6, 14).translate(0, -0.2, 0.74);
  const studs = Array.from({ length: 11 }, (_, i) => new THREE.SphereGeometry(0.035, 6, 5).translate(Math.sin(0.55 + i * 0.52) * 0.73, 0, Math.cos(0.55 + i * 0.52) * 0.73));
  group.add(solid([strap, inner, ...edges], red), solid([buckle, ring, tag, ...studs], brass));
  for (const o of group.children) o.position.y = 0.62;
  group.scale.setScalar(1.15);
  return { group, height: 0.9 };
}

/** Somebody's kitchen, late, and the light left on. */
function kitchenWindow(/** @type {number} */ seed) {
  const group = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  const wall = g.createRadialGradient(150, 96, 8, 140, 130, 260);
  wall.addColorStop(0, '#fff0c4');
  wall.addColorStop(0.18, '#ffc877');
  wall.addColorStop(0.6, '#d9843a');
  wall.addColorStop(1, '#7c3f1c');
  g.fillStyle = wall;
  g.fillRect(0, 0, 256, 320);
  // A lamp on a cord, a shelf, a kettle that has just been put on.
  g.fillStyle = '#4c2612';
  g.fillRect(148, 0, 3, 66);
  g.beginPath();
  g.moveTo(126, 88); g.quadraticCurveTo(149, 44, 173, 88); g.fill();
  g.fillStyle = '#8a4a22';
  g.fillRect(16, 150, 84, 5);
  for (let i = 0; i < 6; i++) g.fillRect(20 + i * 13, 150 - 16 - chance(seed + i) * 16, 9, 34);
  g.fillStyle = '#5a2f17';
  g.fillRect(0, 262, 256, 58);
  g.beginPath(); g.ellipse(184, 246, 25, 19, 0, 0, 7); g.fill();
  g.fillRect(178, 220, 12, 9);
  g.lineWidth = 5; g.strokeStyle = '#5a2f17';
  g.beginPath(); g.arc(184, 232, 21, 3.4, 6); g.stroke();
  g.beginPath(); g.moveTo(206, 246); g.lineTo(224, 230); g.stroke();
  g.fillRect(56, 240, 20, 24);
  g.lineWidth = 3; g.beginPath(); g.arc(78, 251, 7, -1.4, 1.4); g.stroke();
  // Net curtains.
  for (const s of [0, 1]) {
    const x = s ? 256 : 0;
    const cloth = g.createLinearGradient(x, 0, s ? 192 : 64, 0);
    cloth.addColorStop(0, 'rgba(255,236,204,.8)');
    cloth.addColorStop(1, 'rgba(255,220,170,.28)');
    g.fillStyle = cloth;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(s ? 160 : 96, 0); g.quadraticCurveTo(s ? 200 : 56, 150, s ? 214 : 42, 262); g.lineTo(x, 262); g.fill();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const lit = patchLoad(new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.12, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.5 }));
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 3.1).translate(0, 2, 0.02), lit);
  const back = pane.clone();
  back.rotation.y = Math.PI;
  const wood = material('paint', { tint: 0x7f9088, local: true, rough: 1.3 });
  const frame = [
    box(0.28, 3.7, 0.34, -1.36, 2, 0), box(0.28, 3.7, 0.34, 1.36, 2, 0), box(3, 0.28, 0.34, 0, 3.72, 0), box(3.3, 0.24, 0.72, 0, 0.3, 0.06),
    box(0.1, 3.1, 0.14, 0, 2, 0), box(2.5, 0.1, 0.14, 0, 2.35, 0),
  ];
  const glow = new THREE.Sprite(haloMaterial(0xff9d50));
  glow.position.set(0, 2.1, 0);
  group.add(solid(frame, wood), pane, back, glow);
  return {
    group, height: 3.8,
    update(_d, t, night) {
      lit.emissiveIntensity = 1.1 + night * 0.7 + 0.03 * Math.sin(t * 17);
      glow.scale.setScalar(6 + night * 6);
      glow.material.opacity = 0.07 + night * 0.26;
    },
  };
}

/** @type {THREE.Texture | null} */
let picture = null;
/** People in front of a house with its windows open, one hot afternoon. */
function paintPicture() {
  if (picture) return picture;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#efe7d3';
  g.fillRect(0, 0, 512, 384);
  g.save();
  g.beginPath(); g.rect(22, 22, 468, 318); g.clip();
  const sky = g.createLinearGradient(0, 20, 0, 240);
  sky.addColorStop(0, '#8fa9ad'); sky.addColorStop(1, '#e8d9ae');
  g.fillStyle = sky; g.fillRect(0, 0, 512, 384);
  g.fillStyle = '#6f7a4e'; g.fillRect(0, 232, 512, 152);
  g.fillStyle = '#8b9160'; g.fillRect(0, 232, 512, 10);
  g.fillStyle = '#c9a57a'; g.fillRect(120, 96, 270, 150);
  g.fillStyle = '#7a4a38'; g.beginPath(); g.moveTo(100, 100); g.lineTo(255, 34); g.lineTo(412, 100); g.fill();
  g.fillStyle = '#4b3a32';
  for (const x of [146, 318]) { g.fillRect(x, 130, 44, 54); g.fillStyle = '#efe2c0'; g.fillRect(x - 16, 126, 14, 62); g.fillRect(x + 46, 126, 14, 62); g.fillStyle = '#4b3a32'; }
  g.fillRect(232, 150, 44, 96);
  g.fillStyle = '#596b43'; g.beginPath(); g.ellipse(452, 128, 62, 92, 0, 0, 7); g.fill(); g.fillRect(446, 180, 10, 70);
  // Everyone who was there. Somebody waves; somebody's elbow gets in.
  const coats = ['#a24a35', '#3f5a68', '#d6c9a4', '#5a6b46', '#7b5470', '#c08a3c', '#394150', '#b9b2a0'];
  const skin = ['#d8a882', '#8a5a40', '#f0c9a6', '#6b4230', '#c48e68'];
  for (let i = 0; i < 11; i++) {
    const x = 62 + i * 39 + chance(i) * 12;
    const y = 232 + chance(i + 40) * 30 + (i % 2) * 16;
    const h = 74 + chance(i + 90) * 26;
    g.fillStyle = '#2e2b2c'; g.fillRect(x - 9, y + h * 0.4, 7, h * 0.6); g.fillRect(x + 2, y + h * 0.4, 7, h * 0.6);
    g.fillStyle = coats[i % 8]; g.beginPath(); g.roundRect(x - 13, y, 26, h * 0.56, 8); g.fill();
    g.strokeStyle = coats[i % 8]; g.lineWidth = 8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x + 10, y + 8); g.lineTo(x + 22, i === 6 ? y - 26 : y + 30); g.moveTo(x - 10, y + 8); g.lineTo(x - 19, y + 32); g.stroke();
    g.fillStyle = skin[i % 5]; g.beginPath(); g.arc(x, y - 10, 10.5, 0, 7); g.fill();
    g.fillStyle = ['#2a211c', '#6b4a2a', '#b9b0a4', '#4a2c20'][i % 4]; g.beginPath(); g.arc(x, y - 13, 11, Math.PI, 0); g.fill();
  }
  // And a dog, who moved.
  g.fillStyle = 'rgba(170,120,66,.85)'; g.beginPath(); g.ellipse(286, 330, 27, 12, -0.1, 0, 7); g.fill(); g.beginPath(); g.arc(314, 318, 10, 0, 7); g.fill();
  g.fillStyle = 'rgba(170,120,66,.35)'; g.beginPath(); g.ellipse(272, 331, 32, 12, -0.1, 0, 7); g.fill();
  g.fillStyle = '#d8a882'; g.beginPath(); g.moveTo(512, 190); g.quadraticCurveTo(438, 214, 512, 262); g.fill();
  g.restore();
  g.fillStyle = 'rgba(150,104,48,.13)'; g.fillRect(0, 0, 512, 384);
  picture = new THREE.CanvasTexture(c);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 4;
  return picture;
}

/** @param {number} seed - odd: the right half @param {boolean} whole */
function photograph(seed, whole) {
  const group = new THREE.Group();
  const W = 2.6;
  const H = 1.95;
  const s = new THREE.Shape();
  const tear = Array.from({ length: 13 }, (_, i) => new THREE.Vector2((chance((seed >> 1) * 31 + i) - 0.5) * 0.24 + (i - 6) * 0.03, -H / 2 + (i / 12) * H));
  if (whole) s.moveTo(-W / 2, -H / 2).lineTo(W / 2, -H / 2).lineTo(W / 2, H / 2).lineTo(-W / 2, H / 2);
  else {
    const edge = seed % 2 ? W / 2 : -W / 2;
    s.moveTo(edge, -H / 2);
    for (const p of tear) s.lineTo(p.x, p.y);
    s.lineTo(edge, H / 2);
  }
  const face = new THREE.ShapeGeometry(s);
  const uv = face.attributes.uv;
  const p = face.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / W + 0.5, p.getY(i) / H + 0.5);
  const front = new THREE.Mesh(face.clone().translate(0, H / 2, 0.012), patchLoad(new THREE.MeshStandardMaterial({ map: paintPicture(), roughness: 0.4 })));
  const back = new THREE.Mesh(face.translate(0, H / 2, 0), patchLoad(new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 0.9, side: THREE.BackSide })));
  front.castShadow = true;
  group.add(front, back);
  if (whole) {
    const wood = material('wood', { tint: 0x9a7a56, local: true });
    const y = H / 2;
    group.add(solid([box(W + 0.4, 0.2, 0.16, 0, 0, 0), box(W + 0.4, 0.2, 0.16, 0, H, 0), box(0.2, H, 0.16, -W / 2 - 0.1, y, 0), box(0.2, H, 0.16, W / 2 + 0.1, y, 0), box(0.16, 1.5, 0.1).rotateX(0.42).translate(0, 0.62, -0.36)], wood));
  }
  return { group, height: H };
}

/** @param {string} kind @param {number} seed @param {boolean} whole @returns {Lost} */
export function createLost(kind, seed, whole) {
  if (kind === 'letter') return letter();
  if (kind === 'birthday') return birthday();
  if (kind === 'collar') return collar();
  if (kind === 'window') return kitchenWindow(seed);
  return photograph(seed, whole);
}
