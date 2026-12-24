// @ts-check
import * as THREE from 'three';
import { itemById } from '../shared/catalog.js';
import { burst } from './fx.js';

/** Trails: particle puffs dropped by distance travelled, or a real ribbon for the rainbow. */

/** Longest gap a single frame may fill, so a teleport doesn't draw a line across the map. */
const MAX_FILL = 14;

/**
 * @typedef {Object} PuffStyle
 * @property {number} every - units travelled between puffs
 * @property {number} count
 * @property {number} speed
 * @property {number} size
 * @property {number} life
 * @property {number} gravity
 * @property {number} height - above the owner's feet
 */

/** @type {Record<string, PuffStyle>} */
const PUFFS = {
  'trail-sparks': { every: 2.2, count: 3, speed: 5, size: 0.58, life: 0.7, gravity: 14, height: 1 },
  'trail-petals': { every: 3, count: 3, speed: 3, size: 0.98, life: 1.9, gravity: 2.4, height: 4.5 },
  'trail-bubbles': { every: 3.2, count: 3, speed: 2.2, size: 1.1, life: 2, gravity: -3.4, height: 2.5 },
  'trail-embers': { every: 1.9, count: 3, speed: 3.4, size: 0.72, life: 1.2, gravity: -6, height: 1.4 },
  'trail-stars': { every: 2.6, count: 3, speed: 1.2, size: 0.7, life: 2.4, gravity: 0, height: 4 },
  'trail-ice': { every: 2.4, count: 3, speed: 2.8, size: 0.64, life: 1.6, gravity: 5, height: 5 },
};

const spot = new THREE.Vector3();

/** Particles are additive and bright at heart, so pastel inks need deepening to keep their hue. */
const deepen = (/** @type {number} */ hex) => {
  const c = new THREE.Color(hex);
  return c.setRGB(c.r ** 2.4, c.g ** 2.4, c.b ** 2.4);
};

export class PuffTrail {
  /** @param {string} id @param {PuffStyle} style @param {number[]} colors */
  constructor(id, style, colors) {
    this.id = id;
    this.style = style;
    this.last = new THREE.Vector3(NaN, 0, 0);
    this.puff = { position: spot, spread: 1, color: colors.map(deepen), ...style };
  }

  /** @param {THREE.Vector3} at - owner's feet */
  update(at) {
    const { last, style } = this;
    const gap = last.distanceTo(at);
    if (!(gap <= MAX_FILL)) {
      last.copy(at);
      return;
    }
    if (gap < style.every) return;
    const steps = Math.floor(gap / style.every);
    for (let i = 1; i <= steps; i++) {
      spot.lerpVectors(last, at, i / steps);
      spot.y += style.height;
      burst(this.puff);
    }
    last.copy(at);
  }

  dispose() {}
}

const SAMPLES = 44;
const SAMPLE_GAP = 1.3;
const RIBBON_LIFE = 1.15;
const RIBBON_WIDTH = 1.5;

/** @type {THREE.ShaderMaterial | null} */
let ribbonMaterial = null;

/** @param {number[]} colors */
function getRibbonMaterial(colors) {
  ribbonMaterial ??= new THREE.ShaderMaterial({
    uniforms: { uBands: { value: colors.map((c) => new THREE.Color(c)) } },
    vertexShader: /* glsl */ `
      attribute vec2 aRibbon; // across 0..1, freshness 1..0
      varying vec2 vRibbon;
      void main() {
        vRibbon = aRibbon;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBands[6];
      varying vec2 vRibbon;
      void main() {
        float x = clamp(vRibbon.x, 0.0, 0.999) * 6.0;
        int i = int(x);
        vec3 c = uBands[i];
        float edge = smoothstep(0.0, 0.06, vRibbon.x) * smoothstep(1.0, 0.94, vRibbon.x);
        float fade = smoothstep(0.0, 0.55, vRibbon.y);
        gl_FragColor = vec4(c * 1.25, fade * edge * 0.92);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return ribbonMaterial;
}

/** A strip that remembers where its owner has been. Samples live in a ring, newest last. */
export class RibbonTrail {
  /** @param {string} id @param {number[]} colors @param {THREE.Scene} scene */
  constructor(id, colors, scene) {
    this.id = id;
    /** x, y, z, age, sideX, sideZ per sample */
    this.samples = new Float32Array(SAMPLES * 6);
    this.count = 0;
    this.last = new THREE.Vector3(NaN, 0, 0);
    const geo = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(SAMPLES * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.ribbon = new THREE.BufferAttribute(new Float32Array(SAMPLES * 4), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.positions);
    geo.setAttribute('aRibbon', this.ribbon);
    const index = [];
    for (let i = 0; i < SAMPLES - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, getRibbonMaterial(colors));
    this.mesh.frustumCulled = false; // it spans wherever the owner has been; there are only a handful
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** @param {THREE.Vector3} at @param {number} t @param {number} delta */
  update(at, t, delta) {
    const { last, samples } = this;
    const gap = last.distanceTo(at);
    if (!(gap <= MAX_FILL)) {
      this.count = 0;
      last.copy(at);
    } else if (gap >= SAMPLE_GAP) {
      this.push(at, t);
      last.copy(at);
    }
    for (let i = 0; i < this.count; i++) samples[i * 6 + 3] += delta;
    this.expire();
    this.write();
  }

  /** @param {THREE.Vector3} at @param {number} t */
  push(at, t) {
    const { samples, last } = this;
    if (this.count === SAMPLES) {
      samples.copyWithin(0, 6);
      this.count--;
    }
    const dx = at.x - last.x;
    const dz = at.z - last.z;
    const len = Math.hypot(dx, dz);
    const o = this.count * 6;
    // Straight up or down has no sideways: keep the previous one.
    const sideX = len > 0.05 ? -dz / len : this.count ? samples[o - 2] : 1;
    const sideZ = len > 0.05 ? dx / len : this.count ? samples[o - 1] : 0;
    samples[o] = at.x;
    samples[o + 1] = at.y + 3.2 + Math.sin(t * 7) * 0.25;
    samples[o + 2] = at.z;
    samples[o + 3] = 0;
    samples[o + 4] = sideX;
    samples[o + 5] = sideZ;
    this.count++;
  }

  expire() {
    const { samples } = this;
    let dead = 0;
    while (dead < this.count && samples[dead * 6 + 3] > RIBBON_LIFE) dead++;
    if (!dead) return;
    samples.copyWithin(0, dead * 6, this.count * 6);
    this.count -= dead;
  }

  write() {
    const { samples, count, positions, ribbon, mesh } = this;
    mesh.visible = count > 1;
    if (!mesh.visible) return;
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      const fresh = 1 - samples[o + 3] / RIBBON_LIFE;
      const w = RIBBON_WIDTH * (0.55 + 0.45 * fresh);
      const sx = samples[o + 4] * w;
      const sz = samples[o + 5] * w;
      positions.setXYZ(i * 2, samples[o] - sx, samples[o + 1], samples[o + 2] - sz);
      positions.setXYZ(i * 2 + 1, samples[o] + sx, samples[o + 1], samples[o + 2] + sz);
      ribbon.setXY(i * 2, 0, fresh);
      ribbon.setXY(i * 2 + 1, 1, fresh);
    }
    positions.needsUpdate = true;
    ribbon.needsUpdate = true;
    mesh.geometry.setDrawRange(0, (count - 1) * 6);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

/** @param {string} id @param {THREE.Scene} scene */
export function createTrail(id, scene) {
  const item = itemById(id);
  if (!item) return null;
  if (id === 'trail-rainbow') return new RibbonTrail(id, item.colors, scene);
  return PUFFS[id] ? new PuffTrail(id, PUFFS[id], item.colors) : null;
}
