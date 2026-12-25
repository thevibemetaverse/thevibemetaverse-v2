// @ts-check
import * as THREE from 'three';

/** Collects many boxes and beams into one mesh. Colors per part, status lights per face. */
export class Mesher {
  constructor() {
    /** @type {number[]} */ this.position = [];
    /** @type {number[]} */ this.normal = [];
    /** @type {number[]} */ this.color = [];
    /** @type {number[]} */ this.led = [];
    /** @type {number[]} */ this.index = [];
    this.frame = new THREE.Matrix4();
    this.spin = new THREE.Matrix3();
  }

  /** Where the following parts are built. */
  at(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, yaw = 0, pitch = 0, roll = 0) {
    this.frame.makeRotationFromEuler(E.set(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
    this.spin.setFromMatrix4(this.frame);
    return this;
  }

  quad(/** @type {THREE.Vector3[]} */ corners, /** @type {THREE.Vector3} */ n, /** @type {number[]} */ color, /** @type {number[]} */ led = NONE) {
    const base = this.position.length / 3;
    N.copy(n).applyMatrix3(this.spin);
    for (let i = 0; i < 4; i++) {
      V.copy(corners[i]).applyMatrix4(this.frame);
      this.position.push(V.x, V.y, V.z);
      this.normal.push(N.x, N.y, N.z);
      this.color.push(color[0], color[1], color[2]);
      // led: [width, height, seed, s0, t0] across the quad
      const s = i === 1 || i === 2 ? led[0] : 0;
      const t = i > 1 ? led[1] : 0;
      this.led.push(s + (led[3] ?? 0), t + (led[4] ?? 0), led[2]);
    }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * A box centred on (x, z) standing on y. `taper` shrinks the top.
   * @param {number} x @param {number} y @param {number} z @param {number} w @param {number} h @param {number} d
   * @param {number | number[]} [shade] grey or rgb @param {{ seed?: number, sides?: string, taper?: number, s0?: number, floor?: boolean }} [o] sides that carry lights: any of 'xXzZ'
   */
  box(x, y, z, w, h, d, shade = 1, { seed = 0, sides = 'xXzZ', taper = 1, s0 = 0, floor = false } = {}) {
    const c = typeof shade === 'number' ? [shade, shade, shade] : shade;
    const a = w / 2;
    const b = d / 2;
    const p = (/** @type {number} */ sx, /** @type {number} */ sy, /** @type {number} */ sz) =>
      new THREE.Vector3(x + sx * a * (sy ? taper : 1), y + sy * h, z + sz * b * (sy ? taper : 1));
    const led = (/** @type {string} */ side, /** @type {number} */ width) => (seed && sides.includes(side) ? [width, h, seed + side.charCodeAt(0) % 7, s0, 0] : NONE);
    this.quad([p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1)], Z, c, led('Z', w));
    this.quad([p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1)], z_, c, led('z', w));
    this.quad([p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1)], X, c, led('X', d));
    this.quad([p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1)], x_, c, led('x', d));
    this.quad([p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)], Y, c);
    if (floor) this.quad([p(-1, 0, -1), p(1, 0, -1), p(1, 0, 1), p(-1, 0, 1)], y_, c);
    return this;
  }

  /** A beam between two points in the current frame. @param {number[]} a @param {number[]} b */
  beam(a, b, thick = 0.4, shade = 1, wide = thick) {
    const keep = this.frame.clone();
    const spin = this.spin.clone();
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz);
    this.frame.multiply(M.makeRotationFromEuler(E.set(-Math.asin(dy / l), Math.atan2(dx, dz), 0, 'YXZ')).setPosition(a[0], a[1], a[2]));
    this.spin.setFromMatrix4(this.frame);
    this.box(0, -thick / 2, l / 2, wide, thick, l, shade, { floor: true });
    this.frame.copy(keep);
    this.spin.copy(spin);
    return this;
  }

  /** Any geometry, in the current frame. */
  add(/** @type {THREE.BufferGeometry} */ geo, shade = 1) {
    const base = this.position.length / 3;
    const g = geo.index ? geo : geo;
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      V.fromBufferAttribute(pos, i).applyMatrix4(this.frame);
      N.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(this.spin);
      this.position.push(V.x, V.y, V.z);
      this.normal.push(N.x, N.y, N.z);
      this.color.push(shade, shade, shade);
      this.led.push(0, 0, 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.index.push(base + g.index.getX(i));
    else for (let i = 0; i < pos.count; i++) this.index.push(base + i);
    return this;
  }

  geometry(leds = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    if (leds) g.setAttribute('aLed', new THREE.Float32BufferAttribute(this.led, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

const NONE = [0, 0, 0];
const V = new THREE.Vector3();
const N = new THREE.Vector3();
const M = new THREE.Matrix4();
const E = new THREE.Euler();
const X = new THREE.Vector3(1, 0, 0);
const x_ = new THREE.Vector3(-1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const y_ = new THREE.Vector3(0, -1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const z_ = new THREE.Vector3(0, 0, -1);
