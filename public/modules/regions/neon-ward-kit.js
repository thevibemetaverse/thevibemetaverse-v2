// @ts-check
/** Pushes boxes, pipes and slabs into a few big meshes, using the shared surfaces plus the Ward's baked neon light. */
import * as THREE from 'three';
import { material } from '../materials.js';
import { WARD } from './neon-ward-plan.js';
import { COMMON_GLSL, uniforms } from './neon-ward-glsl.js';

/** Meshes are split so whole corners of the Ward can be culled. */
const CHUNK = 260;
const tint = new THREE.Color();
/** @type {Map<string, THREE.Material>} */
const made = new Map();

/** A shared surface that also catches neon, glows where `aEmit` says so, and fades into the Ward's air. */
export function wardSurface(/** @type {import('../materials.js').MaterialName} */ name, /** @type {import('../materials.js').MaterialOptions} */ options = {}) {
  const id = name + JSON.stringify(options);
  const known = made.get(id);
  if (known) return known;
  // The odd scale makes this instance ours alone.
  const m = material(name, { vertexColors: true, scale: 1.0007, ...options });
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    Object.assign(shader.uniforms, uniforms, { uWet: uniforms.uRain });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEmit;\nvarying float vEmit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = aEmit;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vEmit;\n${COMMON_GLSL}`)
      .replace('#include <opaque_fragment>', /* glsl */ `
        vec3 bright = glowAt(vLoad + facing * 2.5);
        vec3 sight = normalize(cameraPosition - vLoad);
        // Wet edges pick up the street: a cheap highlight from whatever glows on the far side.
        float wetShine = pow(1.0 - clamp(dot(sight, facing), 0.0, 1.0), 4.0) * (0.25 + 0.75 * uRain);
        outgoingLight += diffuseColor.rgb * bright * 2.6 + glowAt(vLoad + reflect(-sight, facing) * 9.0) * wetShine * (1.0 - roughnessFactor * 0.8) * 0.5;
        if (inClub(vLoad)) outgoingLight += diffuseColor.rgb * clubLight(vLoad, facing) * 1.5;
        outgoingLight = mix(outgoingLight, vColor.rgb * vEmit, step(0.001, vEmit));
        outgoingLight = mix(outgoingLight, wardAir(vLoad), wardAirAt(vLoad) * uGloom);
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>', '');
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `ward:${key()}`;
  made.set(id, m);
  return m;
}

class Batch {
  position = /** @type {number[]} */ ([]);
  normal = /** @type {number[]} */ ([]);
  color = /** @type {number[]} */ ([]);
  emit = /** @type {number[]} */ ([]);
  index = /** @type {number[]} */ ([]);
}

const SIDES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

export class Kit {
  /** @type {Map<string, Batch>} */
  batches = new Map();

  #batch(name, x, z) {
    const id = `${name}|${Math.floor((x + CHUNK / 2) / CHUNK)}|${Math.floor((z + CHUNK / 2) / CHUNK)}`;
    let b = this.batches.get(id);
    if (!b) this.batches.set(id, (b = new Batch()));
    return b;
  }

  /**
   * A box by centre and size. `turn` spins it around y, `tip` leans it around its own long axis (x) first.
   * @param {string} name @param {number} x @param {number} y @param {number} z @param {number} w @param {number} h @param {number} d
   * @param {THREE.ColorRepresentation} [color] @param {{ emit?: number, turn?: number, tip?: number, roll?: number }} [o]
   */
  box(name, x, y, z, w, h, d, color = 0xffffff, { emit = 0, turn = 0, tip = 0, roll = 0 } = {}) {
    const b = this.#batch(name, x, z);
    tint.set(color);
    const cy = Math.cos(turn), sy = Math.sin(turn), cx = Math.cos(tip), sx = Math.sin(tip), cr = Math.cos(roll), sr = Math.sin(roll);
    const spin = (/** @type {number} */ px, /** @type {number} */ py, /** @type {number} */ pz) => {
      const rx = px * cr - py * sr;
      const ry = px * sr + py * cr;
      const ty = ry * cx - pz * sx;
      const tz = ry * sx + pz * cx;
      return [rx * cy + tz * sy, ty, -rx * sy + tz * cy];
    };
    for (const [n, u, v] of SIDES) {
      const at = b.position.length / 3;
      const nn = spin(n[0], n[1], n[2]);
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = spin(((n[0] + u[0] * a + v[0] * c) * w) / 2, ((n[1] + u[1] * a + v[1] * c) * h) / 2, ((n[2] + u[2] * a + v[2] * c) * d) / 2);
        b.position.push(x + p[0] + WARD.x, y + p[1], z + p[2] + WARD.z);
        b.normal.push(...nn);
        b.color.push(tint.r, tint.g, tint.b);
        b.emit.push(emit);
      }
      b.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
  }

  /** A box by its corners, standing on y0. */
  span(name, x0, x1, y0, y1, z0, z1, color, o) {
    this.box(name, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, color, o);
  }

  /** A round bar from a to b: pipes, posts, cables. @param {number[]} a @param {number[]} c */
  bar(name, a, c, r, color = 0xffffff, { emit = 0, sides = 7, r2 = r, caps = false } = {}) {
    const b = this.#batch(name, a[0], a[2]);
    tint.set(color);
    const dir = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize();
    const u = new THREE.Vector3(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0).cross(dir).normalize();
    const v = dir.clone().cross(u);
    const at = b.position.length / 3;
    const push = (/** @type {number[]} */ o, /** @type {number} */ R, /** @type {number} */ s, /** @type {number} */ k, /** @type {THREE.Vector3 | null} */ flat) => {
      const nx = u.x * k + v.x * s, ny = u.y * k + v.y * s, nz = u.z * k + v.z * s;
      b.position.push(o[0] + nx * R + WARD.x, o[1] + ny * R, o[2] + nz * R + WARD.z);
      b.normal.push(...(flat ? [flat.x, flat.y, flat.z] : [nx, ny, nz]));
      b.color.push(tint.r, tint.g, tint.b);
      b.emit.push(emit);
    };
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      push(a, r, Math.sin(t), Math.cos(t), null);
      push(c, r2, Math.sin(t), Math.cos(t), null);
      if (i < sides) b.index.push(at + i * 2, at + i * 2 + 2, at + i * 2 + 1, at + i * 2 + 1, at + i * 2 + 2, at + i * 2 + 3);
    }
    if (!caps) return;
    const top = b.position.length / 3;
    for (let i = 0; i < sides; i++) push(c, r2, Math.sin((i / sides) * Math.PI * 2), Math.cos((i / sides) * Math.PI * 2), dir);
    for (let i = 1; i < sides - 1; i++) b.index.push(top, top + i, top + i + 1);
  }

  /** A cable hanging between two points. */
  hang(a, c, sag, r = 0.12, color = 0x14161a, pieces = 7) {
    let last = a;
    for (let i = 1; i <= pieces; i++) {
      const t = i / pieces;
      const next = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - Math.sin(t * Math.PI) * sag, a[2] + (c[2] - a[2]) * t];
      this.bar('paint', last, next, r, color, { sides: 3 });
      last = next;
    }
  }

  /** @returns {THREE.Group} */
  build() {
    const group = new THREE.Group();
    for (const [id, b] of this.batches) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.position, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.normal, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.color, 3));
      g.setAttribute('aEmit', new THREE.Float32BufferAttribute(b.emit, 1));
      g.setIndex(b.index);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, wardSurface(/** @type {any} */ (id.split('|')[0])));
      mesh.name = `ward-${id}`;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    this.batches.clear();
    return group;
  }
}
