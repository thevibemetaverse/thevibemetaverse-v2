// @ts-check
/** Grows tree geometry in code: tapered limbs, and sprays of leaves on cards cut from one small drawn atlas. */
import * as THREE from 'three';
import { seededRandom } from './utils.js';

/**
 * @typedef {'oak' | 'ash' | 'birch' | 'pine' | 'shrub' | 'ancient'} Species
 * @typedef {{
 *   height: number, bare: number, radius: number, limbs: number, twigs: number, length: number, spread: number, lift: number,
 *   gnarl: number, leaf: number, sprays: number, bark: number, lean?: number, taper?: number
 * }} Habit
 * height: of the trunk. bare: share of the trunk without limbs. spread: limb angle from the trunk, radians. lift: how
 * strongly limbs turn up toward the light. leaf: spray size. sprays: per twig. bark: brightness.
 */

/** @type {Record<Exclude<Species, 'pine'>, Habit>} */
const HABITS = {
  oak: { height: 19, bare: 0.36, radius: 1.35, limbs: 9, twigs: 5, length: 16, spread: 1.05, lift: 0.1, gnarl: 0.3, leaf: 6.4, sprays: 3, bark: 0.75 },
  ash: { height: 27, bare: 0.36, radius: 1.0, limbs: 10, twigs: 4, length: 12.5, spread: 0.78, lift: 0.2, gnarl: 0.2, leaf: 5.6, sprays: 3, bark: 0.95 },
  birch: { height: 31, bare: 0.3, radius: 0.55, limbs: 13, twigs: 2, length: 8, spread: 0.72, lift: -0.06, gnarl: 0.2, leaf: 4.6, sprays: 2, bark: 3.4, lean: 0.06 },
  shrub: { height: 1.6, bare: 0, radius: 0.26, limbs: 8, twigs: 2, length: 4, spread: 0.95, lift: 0.12, gnarl: 0.4, leaf: 3.3, sprays: 2, bark: 0.7 },
  ancient: { height: 20, bare: 0.4, radius: 3.4, limbs: 13, twigs: 8, length: 27, spread: 1.2, lift: 0.05, gnarl: 0.5, leaf: 6.6, sprays: 4, bark: 0.62, lean: 0.16, taper: 0.55 },
};

/** Corners of the atlas: leaves, needles, and a solid patch for bark. */
const LEAVES = [0.01, 0.51, 0.49, 0.99];
const NEEDLES = [0.51, 0.51, 0.99, 0.99];
const SOLID = [0.2, 0.2];

class Builder {
  /** @type {number[]} */ position = [];
  /** @type {number[]} */ normal = [];
  /** @type {number[]} */ uv = [];
  /** leaf 0..1, how far it swings, shade @type {number[]} */ part = [];
  /** @type {number[]} */ index = [];

  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 3));
    geo.setIndex(this.index);
    return geo;
  }

  /** @param {THREE.Vector3[]} points @param {number[]} radii */
  tube(points, radii, sides = 6, shade = 1, flare = 0) {
    const from = this.position.length / 3;
    const along = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const n = new THREE.Vector3();
    points.forEach((p, i) => {
      along.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]).normalize();
      a.set(1, 0, 0);
      if (Math.abs(along.x) > 0.8) a.set(0, 0, 1);
      b.crossVectors(along, a).normalize();
      a.crossVectors(b, along);
      for (let s = 0; s <= sides; s++) {
        const t = (s / sides) * Math.PI * 2;
        // Roots: the foot of an old trunk opens out in ridges.
        const r = radii[i] * (1 + (i === 0 ? flare * (0.6 + 0.4 * Math.cos(t * 5)) : i === 1 ? flare * 0.16 : 0));
        n.copy(a).multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
        this.position.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
        this.normal.push(n.x, n.y, n.z);
        this.uv.push(SOLID[0], SOLID[1]);
        this.part.push(0, Math.min(1, p.y / 60) ** 2 * 0.6, shade);
      }
    });
    for (let i = 0; i < points.length - 1; i++) {
      for (let s = 0; s < sides; s++) {
        const q = from + i * (sides + 1) + s;
        this.index.push(q, q + 1, q + sides + 1, q + 1, q + sides + 2, q + sides + 1);
      }
    }
  }

  /** A flat spray with its stem at p, reaching along `out`. */
  card(/** @type {THREE.Vector3} */ p, /** @type {THREE.Vector3} */ out, /** @type {THREE.Vector3} */ side, /** @type {number} */ w, /** @type {number} */ h, cell = LEAVES, shade = 1, back = 0.2) {
    const from = this.position.length / 3;
    for (const [u, v] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
      this.position.push(p.x + side.x * u * w + out.x * (v - back) * h, p.y + side.y * u * w + out.y * (v - back) * h, p.z + side.z * u * w + out.z * (v - back) * h);
      this.normal.push(0, 1, 0);
      this.uv.push(u < 0 ? cell[0] : cell[2], v ? cell[3] : cell[1]);
      this.part.push(1, 0.45 + v * 0.55, shade);
    }
    this.index.push(from, from + 1, from + 2, from, from + 2, from + 3);
  }

  /** Leaves shade as one soft mass: normals point out of the crown, and its inside is dark. */
  puff() {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i < this.position.length; i += 3) if (this.part[i]) box.expandByPoint(v.fromArray(this.position, i));
    const c = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    c.y -= half.y * 0.35;
    for (let i = 0; i < this.position.length; i += 3) {
      if (!this.part[i]) continue;
      v.fromArray(this.position, i).sub(c).divide(half);
      const d = Math.min(1, v.length());
      this.part[i + 2] *= 0.34 + 0.66 * d * d * (0.8 + 0.2 * Math.max(-1, Math.min(1, v.y)));
      v.y += 0.35;
      v.normalize().toArray(this.normal, i);
    }
  }
}

/**
 * @param {Species} species @param {number} seed
 * @param {boolean} far a tenth of the triangles, same silhouette
 */
export function growTree(species, seed, far = false) {
  const b = new Builder();
  if (species === 'pine') growPine(b, seededRandom(seed), far);
  else growBroadleaf(b, HABITS[species], seededRandom(seed), far, species === 'ancient' ? 11 : 7);
  b.puff();
  return b.build();
}

const UP = new THREE.Vector3(0, 1, 0);

/** @param {Builder} b @param {Habit} h @param {() => number} rand @param {boolean} far @param {number} sides */
function growBroadleaf(b, h, rand, far, sides) {
  const wobble = () => (rand() - 0.5) * 2;
  /** Walks a limb outward, bending as it goes. @returns {{ points: THREE.Vector3[], dirs: THREE.Vector3[] }} */
  const walk = (/** @type {THREE.Vector3} */ from, /** @type {THREE.Vector3} */ dir, /** @type {number} */ length, /** @type {number} */ steps, /** @type {number} */ bend) => {
    const points = [from.clone()];
    const dirs = [dir.clone()];
    const d = dir.clone();
    for (let i = 0; i < steps; i++) {
      d.x += wobble() * bend;
      d.y += wobble() * bend * 0.6 + h.lift;
      d.z += wobble() * bend;
      d.normalize();
      points.push(points[i].clone().addScaledVector(d, length / steps));
      dirs.push(d.clone());
    }
    return { points, dirs };
  };
  const steps = 7;
  const lean = h.lean ?? 0.03;
  const trunk = walk(new THREE.Vector3(0, -1, 0), new THREE.Vector3(wobble() * lean, 1, wobble() * lean).normalize(), h.height, steps, h.gnarl * 0.22);
  b.tube(trunk.points, trunk.points.map((_, i) => h.radius * (1 - (i / steps) * (h.taper ?? 0.72))), far ? 4 : sides, h.bark, 0.55);

  const spin = rand() * 6;
  for (let i = 0; i < h.limbs; i++) {
    const t = h.bare + (1 - h.bare) * ((i + 0.7 * rand()) / h.limbs);
    const at = Math.min(steps - 0.01, t * steps);
    const from = trunk.points[Math.floor(at)].clone().lerp(trunk.points[Math.floor(at) + 1], at % 1);
    const angle = spin + i * 2.4 + wobble() * 0.4;
    // Low limbs reach out, the top ones up; the crown closes over them.
    const open = h.spread * (1.12 - 0.62 * t) + wobble() * 0.12;
    const dir = new THREE.Vector3(Math.cos(angle) * Math.sin(open), Math.cos(open), Math.sin(angle) * Math.sin(open));
    const length = h.length * (1.12 - 0.5 * t) * (0.8 + rand() * 0.4);
    const limb = walk(from, dir, length, 4, h.gnarl);
    const r = h.radius * (0.44 - 0.24 * t);
    b.tube(limb.points, limb.points.map((_, k) => r * (1 - k / 4.6)), far ? 3 : 5, h.bark);
    for (let j = 0; j < h.twigs; j++) {
      const k = 1 + (3 * (j + rand() * 0.6)) / h.twigs;
      const p = limb.points[Math.floor(k)].clone().lerp(limb.points[Math.min(4, Math.floor(k) + 1)], k % 1);
      const out = limb.dirs[Math.floor(k)].clone().add(new THREE.Vector3(wobble(), wobble() * 0.5 + 0.12, wobble()).multiplyScalar(1.05)).normalize();
      const twig = walk(p, out, length * (0.3 + rand() * 0.22), 2, h.gnarl);
      if (!far) b.tube(twig.points, [r * 0.34, r * 0.22, r * 0.08], 3, h.bark);
      for (let s = 0; s < h.sprays; s++) {
        const q = twig.points[1].clone().lerp(twig.points[2], h.sprays > 1 ? s / (h.sprays - 1) : 1);
        spray(b, q, twig.dirs[2], h.leaf * (0.75 + rand() * 0.5), rand, far, s);
      }
    }
    spray(b, limb.points[4], limb.dirs[4], h.leaf * 1.1, rand, far, 0);
  }
  for (let i = 0; i < 3; i++) spray(b, trunk.points[steps], trunk.dirs[steps], h.leaf * 1.15, rand, far, i);
}

const side = new THREE.Vector3();
const reach = new THREE.Vector3();
/** Two crossed cards up close; from afar, one bigger card for every other spray. */
function spray(/** @type {Builder} */ b, /** @type {THREE.Vector3} */ p, /** @type {THREE.Vector3} */ dir, /** @type {number} */ size, /** @type {() => number} */ rand, /** @type {boolean} */ far, /** @type {number} */ nth) {
  reach.set(dir.x + (rand() - 0.5) * 1.3, dir.y + (rand() - 0.5) * 1.1, dir.z + (rand() - 0.5) * 1.3).normalize();
  side.set(rand() - 0.5, (rand() - 0.5) * 0.7, rand() - 0.5).cross(reach).normalize();
  const shade = 0.8 + rand() * 0.4;
  if (far) {
    if (nth % 2 === 0) b.card(p, reach, side, size * 1.45, size * 1.45, LEAVES, shade, 0.35);
    return;
  }
  b.card(p, reach, side, size, size, LEAVES, shade, 0.3);
  b.card(p, reach, side.clone().cross(reach), size * 0.9, size * 0.9, LEAVES, shade * 0.92, 0.3);
}

/** @param {Builder} b @param {() => number} rand @param {boolean} far */
function growPine(b, rand, far) {
  const height = 46;
  const points = [];
  for (let i = 0; i <= 5; i++) points.push(new THREE.Vector3(Math.sin(i * 1.3) * 0.2, -1 + (height * i) / 5, Math.cos(i * 1.7) * 0.2));
  b.tube(points, points.map((_, i) => 1.05 * (1 - i / 5.3)), far ? 4 : 7, 0.8, 0.35);
  const whorls = far ? 13 : 19;
  const out = new THREE.Vector3();
  for (let w = 0; w < whorls; w++) {
    const t = 0.17 + 0.81 * (w / (whorls - 1)) ** 0.92;
    const long = (11.5 * (1 - t) ** 0.8 + 1.3) * (0.82 + rand() * 0.36);
    const n = 6;
    const turn = rand() * 6;
    for (let i = 0; i < n; i++) {
      if (rand() < 0.1) continue; // storms take a few
      const a = turn + (i / n) * Math.PI * 2 + rand() * 0.35;
      const l = long * (0.75 + rand() * 0.4);
      out.set(Math.cos(a), -0.34 + t * 0.65 + rand() * 0.12, Math.sin(a)).normalize();
      side.crossVectors(out, UP).normalize();
      const p = new THREE.Vector3(0, -1 + height * t, 0);
      const shade = 0.75 + rand() * 0.4;
      b.card(p, out, side, l * (far ? 1.15 : 0.66), l, NEEDLES, shade, 0);
      if (!far) b.card(p, out, side.clone().cross(out).lerp(side, 0.35).normalize(), l * 0.42, l * 0.96, NEEDLES, shade * 0.86, 0);
    }
  }
  b.card(new THREE.Vector3(0, height * 0.93, 0), UP, new THREE.Vector3(1, 0, 0), 2.2, 6, NEEDLES, 1.1, 0);
  b.card(new THREE.Vector3(0, height * 0.93, 0), UP, new THREE.Vector3(0, 0, 1), 2.2, 6, NEEDLES, 1.1, 0);
}

/** Drawn once: a leafy spray, a needle bough, a solid patch. Red is light and shade, alpha is the outline. */
export function leafAtlas() {
  const size = 512;
  const half = size / 2;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
  const rand = seededRandom(404);
  const tone = (/** @type {number} */ v) => `rgb(${v | 0},${v | 0},${v | 0})`;

  // Leaves, back to front: the ones in front are lighter.
  g.strokeStyle = tone(70);
  g.lineWidth = 3;
  for (let i = 0; i < 7; i++) {
    g.beginPath();
    g.moveTo(half / 2, half);
    g.quadraticCurveTo(half / 2 + (i - 3) * 8, half * 0.7, half / 2 + (i - 3) * 30, half * (0.24 + 0.05 * Math.abs(i - 3)));
    g.stroke();
  }
  for (let i = 0; i < 190; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 108;
    const x = half / 2 + Math.cos(a) * r;
    const y = half / 2 + Math.sin(a) * r * 0.96;
    const l = 9 + rand() * 7;
    g.save();
    g.translate(x, y);
    g.rotate(Math.atan2(y - half * 0.85, x - half / 2) + (rand() - 0.5) * 1.6);
    g.fillStyle = tone(84 + i * 0.5 + rand() * 48);
    g.beginPath();
    g.moveTo(-l, 0);
    g.quadraticCurveTo(-l * 0.1, -l * 0.62, l, 0);
    g.quadraticCurveTo(-l * 0.1, l * 0.62, -l, 0);
    g.fill();
    g.restore();
  }

  // A bough: a stem with needles sweeping forward along it, and side shoots.
  g.lineCap = 'round';
  const shoot = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ angle, /** @type {number} */ length, /** @type {number} */ needle) => {
    for (let t = 0; t < length; t += 2.4) {
      const px = x + Math.cos(angle) * t;
      const py = y + Math.sin(angle) * t;
      for (const s of [-1, 1]) {
        const na = angle + s * (0.75 + rand() * 0.3);
        const nl = needle * (0.7 + rand() * 0.5) * Math.min(1, (length - t) / 26 + 0.35);
        g.strokeStyle = tone(84 + rand() * 110);
        g.lineWidth = 2.1;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
        g.stroke();
      }
    }
  };
  const cx = half * 1.5;
  for (let i = 0; i < 9; i++) {
    const y = half - 14 - i * 25;
    const reachOut = 98 * (1 - i / 10.5);
    for (const s of [-1, 1]) shoot(cx, y, -Math.PI / 2 + s * 0.92, reachOut * (0.85 + rand() * 0.25), 17);
  }
  shoot(cx, half - 4, -Math.PI / 2, half - 14, 20);
  g.fillStyle = '#fff';
  g.fillRect(0, half, half, half);

  const pixels = g.getImageData(0, 0, size, size).data;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const to = ((size - 1 - y) * size + x) * 4;
      const a = pixels[from + 3];
      // Fill the gaps with mid grey so leaf edges don't darken in the small mip levels.
      data[to] = data[to + 1] = data[to + 2] = a > 8 ? pixels[from] : 128;
      data[to + 3] = a;
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
