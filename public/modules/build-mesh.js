// @ts-check
/**
 * One house on screen: every piece copied into one mesh per surface, so a thousand pieces cost what one does.
 * Adding writes into spare room at the end; removing blanks the piece's triangles and reuses the gap.
 *
 *   near   real pieces, one mesh per surface, plus one plain shell that only casts the shadow
 *   far    the shell itself
 */
import * as THREE from 'three';
import { MATERIALS, PIECES, TINTS, YAWS, isComponent, rotate, tiltOf, yawOf } from '../shared/pieces.js';
import { GLOW, MOVE, TINTED, farTemplate, template } from './build-geometry.js';
import { TABLE, disposeHouse, houseDepth, houseMaterials, houseUniforms } from './build-material.js';
import { applyVolume, lightVolume } from './build-light.js';

/** @typedef {import('../shared/pieces.js').Piece} Piece */

const NEAR = 210;
const NEAR_AGAIN = 190;
/** Milliseconds of copying a frame, across all houses. */
const COPY_MS = 3;
const LIGHT_MS = 2.5;
const PAINTED = 8;

const tintColors = TINTS.map((t) => (t ? new THREE.Color(t).toArray() : [1, 1, 1]));
const farColors = Object.fromEntries(Object.entries(MATERIALS).map(([m, d]) => [m, new THREE.Color(d.color).toArray()]));

/** @typedef {{ n: number, pos: Float32Array, nrm: Float32Array, col: Float32Array, flag: Uint8Array, grain: Uint8Array, idx: Uint32Array }} Packed */
/** @type {WeakMap<object, Packed>} */
const packed = new WeakMap();
/** @param {import('./build-geometry.js').Part} part @returns {Packed} */
function pack(part) {
  let p = packed.get(part);
  if (!p) {
    p = {
      n: part.flag.length, pos: new Float32Array(part.pos), nrm: new Float32Array(part.nrm), col: new Float32Array(part.col),
      flag: new Uint8Array(part.flag), grain: new Uint8Array(part.grain), idx: new Uint32Array(part.idx),
    };
    packed.set(part, p);
  }
  return p;
}

const w = [0, 0, 0];

/** One growing mesh. */
class Batch {
  constructor(/** @type {THREE.Object3D} */ parent, /** @type {THREE.Material} */ material, vertices = 2048, indices = 4096) {
    this.nV = 0;
    this.nI = 0;
    this.dead = 0;
    /** Gaps by size, ready for the same piece again. @type {Map<string, number[][]>} */
    this.gaps = new Map();
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    parent.add(this.mesh);
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 1);
    this.#allocate(vertices, indices);
  }

  #allocate(/** @type {number} */ v, /** @type {number} */ i) {
    const old = this.pos ? this : null;
    const pos = new Float32Array(v * 3);
    const nrm = new Int8Array(v * 4);
    const col = new Uint8Array(v * 4);
    const info = new Uint16Array(v * 2);
    const idx = new Uint32Array(i);
    if (old) {
      pos.set(/** @type {Float32Array} */ (this.pos).subarray(0, this.nV * 3));
      nrm.set(/** @type {Int8Array} */ (this.nrm).subarray(0, this.nV * 4));
      col.set(/** @type {Uint8Array} */ (this.col).subarray(0, this.nV * 4));
      info.set(/** @type {Uint16Array} */ (this.info).subarray(0, this.nV * 2));
      idx.set(/** @type {Uint32Array} */ (this.idx).subarray(0, this.nI));
    }
    Object.assign(this, { pos, nrm, col, info, idx, capV: v, capI: i });
    this.mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    const add = (/** @type {string} */ name, /** @type {any} */ array, /** @type {number} */ size, /** @type {boolean} */ norm) => {
      const a = new THREE.BufferAttribute(array, size, norm);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    };
    add('position', pos, 3, false);
    add('normal', nrm, 4, true);
    add('aColor', col, 4, true);
    add('aInfo', info, 2, false);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = this.sphere;
    g.setDrawRange(0, this.nI);
    this.mesh.geometry = g;
    /** Touched since the last upload. */
    this.lowV = this.lowI = Infinity;
    this.highV = this.highI = 0;
  }

  reserve(/** @type {number} */ v, /** @type {number} */ i) {
    if (this.nV + v > /** @type {any} */ (this).capV || this.nI + i > /** @type {any} */ (this).capI) {
      this.#allocate(Math.ceil((this.nV + v) * 1.35), Math.ceil((this.nI + i) * 1.35));
    }
  }

  /**
   * @param {Packed} t @param {Piece} p @param {number} entry row in the house's table @param {number[] | null} paint
   * @returns {number[]} [first vertex, count, first index, count]
   */
  write(t, p, entry, paint) {
    const key = `${t.n}:${t.idx.length}`;
    const gap = this.gaps.get(key)?.pop();
    let v0;
    let i0;
    if (gap) {
      [v0, , i0] = gap;
      this.dead -= t.idx.length;
    } else {
      this.reserve(t.n, t.idx.length);
      v0 = this.nV;
      i0 = this.nI;
      this.nV += t.n;
      this.nI += t.idx.length;
    }
    const { pos, nrm, col, info, idx } = /** @type {any} */ (this);
    const { turn } = p;
    // Rotation as three columns: one rotate() per axis instead of one per vertex.
    const [ax, ay, az] = rotate(turn, 1, 0, 0, w).slice();
    const [bx, by, bz] = rotate(turn, 0, 1, 0, w).slice();
    const [cx, cy, cz] = rotate(turn, 0, 0, 1, w).slice();
    // Posts, furniture and the like step aside for the lens; walls and floors stop it instead.
    const slim = SLIM.has(PIECES[p.t]?.group) || PIECES[p.t]?.key === 'pergola' ? 255 : 0;
    for (let k = 0; k < t.n; k++) {
      const [x, y, z] = [t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]];
      const o = (v0 + k) * 3;
      pos[o] = p.x + ax * x + bx * y + cx * z;
      pos[o + 1] = p.y + ay * x + by * y + cy * z;
      pos[o + 2] = p.z + az * x + bz * y + cz * z;
      const [u, v, q] = [t.nrm[k * 3], t.nrm[k * 3 + 1], t.nrm[k * 3 + 2]];
      const n = (v0 + k) * 4;
      nrm[n] = (ax * u + bx * v + cx * q) * 127;
      nrm[n + 1] = (ay * u + by * v + cy * q) * 127;
      nrm[n + 2] = (az * u + bz * v + cz * q) * 127;
      const flag = t.flag[k];
      const painted = paint && flag & TINTED;
      let [r, g, b] = [t.col[k * 3], t.col[k * 3 + 1], t.col[k * 3 + 2]];
      if (painted) {
        // Keep the board-to-board variation that was baked in.
        const lift = flag & GLOW ? 1.7 : shadeOf(t, k);
        [r, g, b] = [paint[0] * lift, paint[1] * lift, paint[2] * lift];
      }
      col[n] = Math.min(255, r * 127.5);
      col[n + 1] = Math.min(255, g * 127.5);
      col[n + 2] = Math.min(255, b * 127.5);
      col[n + 3] = slim;
      // Turned pieces carry their boards with them.
      const grain = turn >= 24 ? t.grain[k] : turnGrain(t.grain[k], turn, u, v, q);
      info[(v0 + k) * 2] = (flag & (GLOW | MOVE)) | (painted ? PAINTED : 0) | (grain << 4);
      info[(v0 + k) * 2 + 1] = entry;
    }
    for (let k = 0; k < t.idx.length; k++) idx[i0 + k] = t.idx[k] + v0;
    this.#touch(v0, t.n, i0, t.idx.length);
    return [v0, t.n, i0, t.idx.length];
  }

  /** @param {number[]} r */
  erase(r) {
    /** @type {any} */ (this).idx.fill(0, r[2], r[2] + r[3]);
    this.dead += r[3];
    const key = `${r[1]}:${r[3]}`;
    const list = this.gaps.get(key);
    if (list) list.push(r);
    else this.gaps.set(key, [r]);
    this.#touch(r[0], 0, r[2], r[3]);
  }

  #touch(/** @type {number} */ v0, /** @type {number} */ v, /** @type {number} */ i0, /** @type {number} */ i) {
    if (v) {
      this.lowV = Math.min(this.lowV, v0);
      this.highV = Math.max(this.highV, v0 + v);
    }
    this.lowI = Math.min(this.lowI, i0);
    this.highI = Math.max(this.highI, i0 + i);
  }

  /** Send what changed. */
  flush() {
    const g = this.mesh.geometry;
    if (this.highV > this.lowV) {
      for (const [name, size] of /** @type {Array<[string, number]>} */ ([['position', 3], ['normal', 4], ['aColor', 4], ['aInfo', 2]])) {
        const a = /** @type {THREE.BufferAttribute} */ (g.getAttribute(name));
        a.addUpdateRange(this.lowV * size, (this.highV - this.lowV) * size);
        a.needsUpdate = true;
      }
    }
    if (this.highI > this.lowI) {
      const a = /** @type {THREE.BufferAttribute} */ (g.getIndex());
      a.addUpdateRange(this.lowI, this.highI - this.lowI);
      a.needsUpdate = true;
      g.setDrawRange(0, this.nI);
    }
    this.lowV = this.lowI = Infinity;
    this.highV = this.highI = 0;
    this.mesh.visible = this.nI > this.dead;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

const SLIM = new Set(['frame', 'stairs', 'inside', 'power', 'gift']);

/** How light this vertex was baked compared with the brightest of its part. @param {Packed & { top?: number }} t @param {number} k */
function shadeOf(t, k) {
  if (t.top === undefined) {
    t.top = 0.001;
    for (let i = 0; i < t.n; i++) if (t.flag[i] & TINTED) t.top = Math.max(t.top, t.col[i * 3 + 1]);
  }
  return 0.6 + (0.4 * t.col[k * 3 + 1]) / t.top;
}

/** Which way boards run after a turn. Flat floors swap with quarter turns; everything upright takes care of itself. */
function turnGrain(/** @type {number} */ grain, /** @type {number} */ turn, /** @type {number} */ nx, /** @type {number} */ ny, /** @type {number} */ nz) {
  if (grain === 1) return 1;
  const quarter = Math.round(turn / 6) % 2 === 1;
  if (Math.abs(ny) > 0.6 || Math.abs(nx) + Math.abs(nz) > 0.6) {
    if (Math.abs(ny) > 0.6) return quarter ? (grain === 2 ? 0 : 2) : grain;
  }
  return 0;
}

let copyLeft = 0;
let lightLeft = 0;
/** Call once a frame before any view updates: the time budget is shared. */
export const startFrame = () => { copyLeft = COPY_MS; lightLeft = LIGHT_MS; };

/** @typedef {{ ranges: Array<[string, number[]]>, entry: number }} Placed */

export class BuildView {
  /** @param {THREE.Object3D} parent @param {{ x?: number, z?: number, y?: number, yaw?: number }} [at] */
  constructor(parent, { x = 0, y = 0, z = 0, yaw = 0 } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'build';
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.near = new THREE.Group();
    this.group.add(this.near);
    parent.add(this.group);
    this.group.updateMatrixWorld(true);
    this.house = houseUniforms();
    this.materials = houseMaterials(this.house);
    this.depth = houseDepth(this.house);
    /** @type {Map<string, Batch>} */
    this.batches = new Map();
    /** @type {Map<number, Placed>} */
    this.placed = new Map();
    /** @type {Array<Piece | null>} */
    this.pieces = [];
    this.freeEntries = Array.from({ length: TABLE - 1 }, (_, i) => TABLE - 1 - i);
    /** @type {Array<() => Generator<void>>} */
    this.jobs = [];
    /** @type {Generator<void> | null} */
    this.job = null;
    /** @type {Generator<void, any> | null} */
    this.lightJob = null;
    this.lightWait = Infinity;
    /** @type {import('./build-light.js').Lamp[]} */
    this.lamps = [];
    this.isNear = true;
    this.lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    this.hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    this.centre = new THREE.Vector3(x, y, z);
    this.radius = 1;
    this.count = 0;
  }

  /** @param {string} name */
  batch(name) {
    let b = this.batches.get(name);
    if (b) return b;
    const shadow = name === 'shell' || name === 'small';
    const surface = /** @type {any} */ (shadow ? 'shell' : name === 'farGlass' ? 'glass' : name);
    b = new Batch(name === 'shell' || name === 'farGlass' ? this.group : this.near, this.materials(surface));
    b.sphere.center.set(0, 0, 0);
    b.mesh.name = `build:${name}`;
    if (surface === 'glass') b.mesh.renderOrder = 3;
    if (shadow) {
      const { mesh } = b;
      mesh.castShadow = true;
      // Both faces, or the sun slips through where one slab meets the next.
      /** @type {THREE.Material} */ (mesh.material).shadowSide = THREE.DoubleSide;
      mesh.customDepthMaterial = this.depth;
      const only = b;
      // Near by, this mesh exists for the sun alone.
      mesh.onBeforeRender = () => { if (this.isNear) mesh.geometry.setDrawRange(0, 0); };
      mesh.onAfterRender = () => { mesh.geometry.setDrawRange(0, only.nI); };
    }
    this.batches.set(name, b);
    this.#fit();
    return b;
  }

  /** Every mesh shares one generous bound. */
  #fit() {
    if (this.hi.x < this.lo.x) return;
    const c = new THREE.Vector3().addVectors(this.lo, this.hi).multiplyScalar(0.5);
    this.radius = this.lo.distanceTo(this.hi) / 2 + 26;
    for (const b of this.batches.values()) {
      b.sphere.center.copy(c);
      b.sphere.radius = this.radius;
    }
    this.centre.copy(c).applyMatrix4(this.group.matrixWorld);
  }

  /** Put a piece on screen now. @param {number} slot @param {Piece} p */
  add(slot, p) {
    if (this.placed.has(slot)) this.remove(slot);
    this.pieces[slot] = p;
    this.count++;
    const d = PIECES[p.t];
    const t = template(p.t, p.m);
    let entry = 0;
    if (d.component || d.door) {
      entry = this.freeEntries.pop() ?? 0;
      if (entry) this.#enter(entry, p, t);
    }
    const paint = p.tint ? tintColors[p.tint] : null;
    /** @type {Placed['ranges']} */
    const ranges = [];
    for (const [surface, part] of Object.entries(t.parts)) {
      if (part.idx.length) ranges.push([surface, this.batch(surface).write(pack(part), p, entry, paint)]);
      if ((d.loose || d.door) && surface !== 'glass' && part.idx.length) ranges.push(['small', this.batch('small').write(pack(part), p, entry, paint)]);
    }
    const far = farTemplate(p.t, p.m);
    for (const [surface, part] of Object.entries(far.parts)) {
      if (!part.idx.length) continue;
      const name = surface === 'glass' ? 'farGlass' : 'shell';
      ranges.push([name, this.batch(name).write(farPack(part), p, 0, paint ?? farColors[p.m])]);
    }
    this.placed.set(slot, { ranges, entry });
    const { reach } = d;
    const grew = p.x - reach < this.lo.x || p.x + reach > this.hi.x || p.z - reach < this.lo.z || p.z + reach > this.hi.z || p.y - 4 < this.lo.y || p.y + reach > this.hi.y;
    if (grew) {
      this.lo.min(new THREE.Vector3(p.x - reach, p.y - 4, p.z - reach));
      this.hi.max(new THREE.Vector3(p.x + reach, p.y + reach, p.z + reach));
      this.#fit();
    }
  }

  /** @param {number} slot */
  remove(slot) {
    const placed = this.placed.get(slot);
    if (!placed) return;
    this.placed.delete(slot);
    this.pieces[slot] = null;
    this.count--;
    for (const [name, r] of placed.ranges) this.batches.get(name)?.erase(r);
    if (placed.entry) this.freeEntries.push(placed.entry);
  }

  /** Copy a whole build in over the next frames, from the ground up. @param {Array<Piece | null>} pieces */
  load(pieces) {
    const order = pieces.map((p, i) => i).filter((i) => pieces[i] && !this.placed.has(i))
      .sort((a, b) => /** @type {Piece} */ (pieces[a]).y - /** @type {Piece} */ (pieces[b]).y);
    this.jobs.push(function* (/** @type {BuildView} */ view) {
      // Make room once, not ten times.
      /** @type {Record<string, [number, number]>} */
      const room = {};
      for (const i of order) {
        const p = /** @type {Piece} */ (pieces[i]);
        const d = PIECES[p.t];
        for (const [t, far] of /** @type {Array<[any, boolean]>} */ ([[template(p.t, p.m), false], [farTemplate(p.t, p.m), true]])) {
          for (const [surface, part] of Object.entries(t.parts)) {
            const names = far ? [surface === 'glass' ? 'farGlass' : 'shell'] : (d.loose || d.door) && surface !== 'glass' ? [surface, 'small'] : [surface];
            for (const n of names) {
              const r = (room[n] ??= [0, 0]);
              r[0] += part.flag.length;
              r[1] += part.idx.length;
            }
          }
        }
        yield;
      }
      for (const [n, [v, i]] of Object.entries(room)) if (i) view.batch(n).reserve(v, i);
      yield;
      for (const i of order) {
        // It may have been taken away while we were working.
        if (pieces[i] && !view.placed.has(i)) view.add(i, /** @type {Piece} */ (pieces[i]));
        yield;
      }
      view.relight(0);
    }.bind(null, this));
  }

  /** @param {number} entry @param {Piece} p @param {import('./build-geometry.js').Template} t */
  #enter(entry, p, t) {
    const data = /** @type {Float32Array} */ (this.house.uTable.value.image.data);
    const row = (/** @type {number} */ r) => (r * TABLE + entry) * 4;
    data.fill(0, row(0), row(0) + 4);
    if (t.mover) {
      const [x, y, z] = rotate(p.turn, t.mover.pivot[0], t.mover.pivot[1], t.mover.pivot[2]);
      data.set([p.x + x, p.y + y, p.z + z, 0], row(1));
      data.set([...rotate(p.turn, t.mover.axis[0], t.mover.axis[1], t.mover.axis[2]), 0], row(2));
    }
    this.house.uTable.value.needsUpdate = true;
  }

  /** Glow, 0..1 and a little over. @param {number} slot @param {number} level */
  setLevel(slot, level) {
    this.#write(slot, 0, level);
  }

  /** Door leaf, radians or units along. @param {number} slot @param {number} amount */
  setDoor(slot, amount) {
    const p = this.pieces[slot];
    if (p) this.#write(slot, PIECES[p.t].door === 'slide' ? 2 : 1, amount);
  }

  /** Stand a loose mesh exactly where a piece is, door ajar and all. @param {number} slot @param {THREE.Object3D} mesh */
  poseLike(slot, mesh) {
    const p = this.pieces[slot];
    if (!p) return;
    turned.set((tiltOf(p.turn) / 8) * Math.PI * 2, (yawOf(p.turn) / YAWS) * Math.PI * 2, 0, 'YXZ');
    mesh.matrix.makeRotationFromEuler(turned).setPosition(p.x, p.y, p.z).premultiply(this.group.matrixWorld);
    const entry = this.placed.get(slot)?.entry;
    const { mover } = template(p.t, p.m);
    if (PIECES[p.t].door && entry && mover) {
      const data = /** @type {Float32Array} */ (this.house.uTable.value.image.data);
      const [angle, along] = [data[entry * 4 + 1], data[entry * 4 + 2]];
      const pivot = new THREE.Vector3(...mover.pivot);
      const axis = new THREE.Vector3(...mover.axis);
      mesh.matrix.multiply(step.makeTranslation(pivot.clone().addScaledVector(axis, along)))
        .multiply(step.makeRotationAxis(axis, angle)).multiply(step.makeTranslation(pivot.negate()));
    }
    mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
  }

  /** Radians per second, without a jump. @param {number} slot @param {number} speed */
  setSpin(slot, speed) {
    const entry = this.placed.get(slot)?.entry;
    if (!entry) return;
    const data = /** @type {Float32Array} */ (this.house.uTable.value.image.data);
    const o = entry * 4;
    if (Math.abs(data[o + 3] - speed) < 0.02) return;
    data[o + 1] = (data[o + 1] + (data[o + 3] - speed) * this.house.uSpin.value) % (Math.PI * 2);
    data[o + 3] = speed;
    this.house.uTable.value.needsUpdate = true;
  }

  #write(/** @type {number} */ slot, /** @type {number} */ column, /** @type {number} */ value) {
    const entry = this.placed.get(slot)?.entry;
    if (!entry) return;
    const data = /** @type {Float32Array} */ (this.house.uTable.value.image.data);
    if (Math.abs(data[entry * 4 + column] - value) < 0.003) return;
    data[entry * 4 + column] = value;
    this.house.uTable.value.needsUpdate = true;
  }

  /** Work the light out again, soon. @param {number} [wait] seconds, so a run of edits costs one pass */
  relight(wait = 0.35) {
    this.lightWait = wait;
  }

  /** @param {number} delta @param {THREE.Vector3} eye */
  update(delta, eye) {
    const away = Math.max(0, eye.distanceTo(this.centre) - this.radius);
    this.isNear = away < (this.isNear ? NEAR : NEAR_AGAIN);
    this.near.visible = this.isNear;
    const far = this.batches.get('farGlass');
    while ((this.job ??= this.jobs.shift()?.() ?? null) && copyLeft > 0) {
      const from = performance.now();
      let done = false;
      for (let i = 0; i < 6 && !done; i++) done = Boolean(this.job.next().done);
      if (done) this.job = null;
      // The clock can stand still in a test; count work as well.
      copyLeft -= Math.max(0.05, performance.now() - from);
    }
    for (const b of this.batches.values()) b.flush();
    if (far) far.mesh.visible = !this.isNear && far.nI > far.dead;
    if (this.job) return;
    this.lightWait -= delta;
    if (this.lightWait <= 0) {
      this.lightWait = Infinity;
      this.lightJob = lightVolume(this.pieces, this.lamps);
    }
    while (this.lightJob && lightLeft > 0) {
      const from = performance.now();
      const step = this.lightJob.next();
      if (step.done) {
        this.lightJob = null;
        if (step.value) applyVolume(step.value, this.house);
      }
      lightLeft -= Math.max(0.25, performance.now() - from);
    }
  }

  get busy() { return !!(this.job || this.jobs.length || this.lightJob || this.lightWait < Infinity); }

  dispose() {
    for (const b of this.batches.values()) b.dispose();
    for (const s of this.batches.keys()) this.materials(/** @type {any} */ (s === 'shell' || s === 'small' ? 'shell' : s === 'farGlass' ? 'glass' : s)).dispose();
    this.depth.dispose();
    disposeHouse(this.house);
    this.group.removeFromParent();
  }

  /** One piece by itself, for things in motion. @param {Piece} p @returns {THREE.Group} */
  loosePiece(p) {
    const g = new THREE.Group();
    const c = PIECES[p.t].centre;
    const paint = p.tint ? tintColors[p.tint] : null;
    // Drawn around its own middle, so it can tumble.
    const still = { ...p, x: 0, y: 0, z: 0 };
    const mid = rotate(p.turn, c[0], c[1], c[2]);
    for (const [surface, part] of Object.entries(template(p.t, p.m).parts)) {
      if (!part.idx.length) continue;
      const b = new Batch(g, this.materials(/** @type {any} */ (surface)), part.flag.length, part.idx.length);
      b.write(pack(part), still, 0, paint);
      b.flush();
      b.mesh.position.set(-mid[0], -mid[1], -mid[2]);
      b.mesh.updateMatrix();
      b.sphere.radius = 60;
    }
    g.position.set(p.x + mid[0], p.y + mid[1], p.z + mid[2]);
    this.group.add(g);
    return g;
  }

  /** @param {THREE.Group} g */
  static discard(g) {
    g.removeFromParent();
    g.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
}

/** From across the street everything is one matte surface with the colour painted on. @type {WeakMap<object, Packed>} */
const farPacked = new WeakMap();
function farPack(/** @type {import('./build-geometry.js').Part} */ part) {
  let p = farPacked.get(part);
  if (!p) {
    p = { ...pack(part) };
    p.flag = new Uint8Array(p.n).fill(TINTED);
    farPacked.set(part, p);
  }
  return p;
}

/** Plain geometry of a piece in its own axes, for ghosts and icons. @param {number} type @param {number} mat */
export function pieceGeometry(type, mat, tones) {
  const parts = Object.entries(template(type, mat).parts).filter(([, p]) => p.idx.length);
  const pos = [];
  const nrm = [];
  const col = [];
  const idx = [];
  for (const [surface, p] of parts) {
    const tone = tones?.[surface] ?? [1, 1, 1];
    const base = pos.length / 3;
    for (const v of p.pos) pos.push(v);
    for (const v of p.nrm) nrm.push(v);
    for (let i = 0; i < p.flag.length; i++) col.push(p.col[i * 3] * tone[0], p.col[i * 3 + 1] * tone[1], p.col[i * 3 + 2] * tone[2], 1);
    for (const i of p.idx) idx.push(i + base);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

/** @type {Map<string, THREE.BufferGeometry>} */
const shapes = new Map();
/** The same, made once and shared: for ghosts and marks. Never dispose it. @param {number} type @param {number} mat */
export function sharedGeometry(type, mat) {
  const key = `${type}:${mat}`;
  let g = shapes.get(key);
  if (!g) shapes.set(key, (g = pieceGeometry(type, mat)));
  return g;
}
const turned = new THREE.Euler();
const step = new THREE.Matrix4();

export { isComponent };
