// @ts-check
/** A rod that bends, a line that lies on the water, and a float. Placed in the world, held by whoever's hand it's in. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from '../state.js';
import { env } from '../env.js';
import { palette } from '../sky.js';
import { patchLoad } from '../load-field.js';
import { J } from '../avatar-poses.js';
import { WATER_Y } from '../../shared/lake.js';

export const ROD = 10.5;
const SEGMENTS = 44;
const UP = new THREE.Vector3(0, 1, 0);

const tint = (/** @type {THREE.BufferGeometry} */ g, /** @type {number} */ hex) => {
  const geo = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  geo.deleteAttribute('uv');
  geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: geo.attributes.position.count * 3 }, (_, i) => c.toArray()[i % 3]), 3));
  return geo;
};

/** @type {{ rod: THREE.BufferGeometry, float: THREE.BufferGeometry, line: THREE.BufferGeometry } | null} */
let shared = null;
export function rodGeometry() {
  if (shared) return shared;
  const rings = [2.2, 3.7, 5.2, 6.6, 7.9, 9.1, 10.1].flatMap((y) => [
    tint(new THREE.TorusGeometry(0.1 - y * 0.004, 0.016, 5, 10).rotateY(Math.PI / 2).translate(0, y, 0.12), 0xb8b09a),
    tint(new THREE.CylinderGeometry(0.09 - y * 0.006, 0.09 - y * 0.006, 0.16, 7).translate(0, y, 0), 0x5b2a1c),
  ]);
  const rod = mergeGeometries([
    tint(new THREE.CylinderGeometry(0.018, 0.085, ROD, 8, 24).translate(0, ROD / 2, 0), 0x6e4322),
    tint(new THREE.CylinderGeometry(0.13, 0.15, 1.7, 12).translate(0, 0.15, 0), 0xb98d5f),
    tint(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 12).translate(0, 1.06, 0), 0xc9a45c),
    tint(new THREE.CylinderGeometry(0.33, 0.33, 0.2, 20).rotateZ(Math.PI / 2).translate(0, 1.35, 0.36), 0x2c2b29),
    tint(new THREE.CylinderGeometry(0.25, 0.25, 0.24, 20).rotateZ(Math.PI / 2).translate(0, 1.35, 0.36), 0xc9a45c),
    tint(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6).rotateZ(Math.PI / 2).translate(0.28, 1.5, 0.36), 0xc9a45c),
    ...rings,
  ]);
  const float = mergeGeometries([
    tint(new THREE.CylinderGeometry(0.045, 0.03, 1.5, 8).translate(0, 0.35, 0), 0x2b2620),
    tint(new THREE.SphereGeometry(0.3, 16, 12).scale(1, 1.35, 1), 0xb58a58),
    tint(new THREE.CylinderGeometry(0.31, 0.31, 0.12, 16).translate(0, 0.1, 0), 0x7a2418),
  ]);
  const line = new THREE.BufferGeometry();
  const p = new Float32Array((SEGMENTS + 1) * 6);
  const index = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    p.set([i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0], i * 6);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  line.setAttribute('position', new THREE.BufferAttribute(p, 3));
  line.setIndex(index);
  return (shared = { rod: /** @type {any} */ (rod), float: /** @type {any} */ (float), line });
}

export function rodMaterial(bend = new THREE.Vector3()) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uBend = { value: bend };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBend;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float up = clamp(position.y / ${ROD.toFixed(1)}, 0.0, 1.0);
        // Stiff in the hand, quick at the tip; bending uses up length.
        transformed += uBend * up * up * up * 0.55 + uBend * up * up * 0.45;
        transformed.y -= dot(uBend.xz, uBend.xz) * up * up * 0.045;`);
  };
  return patchLoad(m);
}

function lineMaterial() {
  return new THREE.ShaderMaterial({
    name: 'FishingLine', transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uFrom: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector3() }, uSlack: { value: 1 }, uHum: { value: 0 }, uTime: { value: 0 }, uTint: { value: new THREE.Color() }, uPixel: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform vec3 uFrom, uTo;
      uniform float uSlack, uHum, uTime, uPixel;
      vec3 at(float t) {
        vec3 p = mix(uFrom, uTo, t);
        // Slack line falls off the tip and lies down on the water.
        p.y = mix(uTo.y, uFrom.y, pow(1.0 - t, 1.0 + uSlack * 1.7));
        p.y = max(p.y, min(${(WATER_Y + 0.06).toFixed(2)}, uTo.y));
        vec2 side = normalize(vec2(uTo.z - uFrom.z, uFrom.x - uTo.x) + 1e-4);
        float lies = smoothstep(0.3, 0.8, t) * (1.0 - t) * uSlack;
        p.xz += side * (sin(t * 7.0 + uTime * 0.4) * lies * 1.5);
        p += vec3(side.x, 0.3, side.y) * sin(t * 40.0) * sin(uTime * 90.0) * uHum * 0.07 * t * (1.0 - t) * 4.0;
        return p;
      }
      void main() {
        float t = position.x;
        vec4 a = projectionMatrix * viewMatrix * vec4(at(t), 1.0);
        vec4 b = projectionMatrix * viewMatrix * vec4(at(t + 0.01), 1.0);
        vec2 dir = normalize(b.xy / max(b.w, 0.01) - a.xy / max(a.w, 0.01) + 1e-6);
        a.xy += vec2(-dir.y, dir.x) * position.y * uPixel * a.w;
        gl_Position = a;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      void main() {
        gl_FragColor = vec4(uTint, 0.62);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const dir = new THREE.Vector3();
const local = new THREE.Vector3();
const inverse = new THREE.Quaternion();

/** The bone at the end of someone's right arm. @param {import('../avatar-rig.js').Avatar | null} avatar */
export const handOf = (avatar) => avatar?.bones.find((b) => b.joint === J.HAND_R)?.node ?? null;

export class Rig {
  constructor() {
    const g = rodGeometry();
    this.bend = new THREE.Vector3();
    this.bendGoal = new THREE.Vector3();
    this.bendVel = new THREE.Vector3();
    this.rod = new THREE.Mesh(g.rod, rodMaterial(this.bend));
    this.rod.castShadow = true;
    this.line = new THREE.Mesh(g.line, lineMaterial());
    this.line.frustumCulled = false; // placed by uniforms
    this.line.renderOrder = 2;
    this.float = new THREE.Mesh(g.float, patchLoad(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })));
    this.ember = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8).scale(1, 1.6, 1).translate(0, 1.12, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.float.add(this.ember);
    this.tip = new THREE.Vector3();
    /** Where the line ends. */
    this.end = new THREE.Vector3();
    for (const o of [this.rod, this.line, this.float]) { o.visible = false; state.scene?.add(o); }
  }

  /** @param {boolean} rod @param {boolean} line */
  show(rod, line, float = line) {
    this.rod.visible = rod;
    this.line.visible = line;
    this.float.visible = float;
  }

  /**
   * @param {{ delta: number, hand: THREE.Vector3, yaw: number, pitch: number, tension: number, slack: number, whip?: number }} o
   *   pitch: 0 level, π/2 straight up, more leans back; whip: how fast the rod is being swung
   */
  update({ delta, hand, yaw, pitch, tension, slack, whip = 0 }) {
    const { rod } = this;
    dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    rod.position.copy(hand).addScaledVector(dir, -0.35);
    rod.quaternion.setFromUnitVectors(UP, dir);
    inverse.copy(rod.quaternion).invert();
    // The tip goes where the line pulls it, sideways to the rod only.
    if (this.line.visible) local.copy(this.end).sub(rod.position).normalize(); else local.set(0, -1, 0);
    local.applyQuaternion(inverse);
    local.y = 0;
    this.bendGoal.copy(local).multiplyScalar(0.25 + tension * 5.6);
    local.set(Math.sin(yaw) * Math.sin(pitch), -Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)).applyQuaternion(inverse);
    this.bendGoal.addScaledVector(local, -whip * 0.42);
    // A light spring, so it quivers when it's let go.
    const steps = Math.max(1, Math.ceil(delta * 120));
    const h = delta / steps;
    for (let i = 0; i < steps; i++) {
      this.bendVel.addScaledVector(local.copy(this.bendGoal).sub(this.bend), 620 * h).multiplyScalar(Math.exp(-13 * h));
      this.bend.addScaledVector(this.bendVel, h);
    }
    if (this.bend.length() > 7) this.bend.setLength(7);
    this.tip.set(0, ROD - (this.bend.x ** 2 + this.bend.z ** 2) * 0.045, 0).add(this.bend).applyQuaternion(rod.quaternion).add(rod.position);
    if (!this.line.visible) return;
    const u = this.line.material.uniforms;
    u.uFrom.value.copy(this.tip);
    u.uTo.value.copy(this.end);
    u.uSlack.value += (slack - u.uSlack.value) * Math.min(1, delta * 7);
    u.uHum.value = tension > 0.5 ? (tension - 0.5) * 2 : 0;
    u.uTime.value = env.shaderTime;
    u.uPixel.value = 0.62 / window.innerHeight;
    u.uTint.value.copy(palette.horizon).multiplyScalar(0.8 + env.night * 1.4).addScalar(0.05 + 0.25 * (1 - env.night));
    this.float.position.copy(this.end);
    // Far off, it would be less than a pixel.
    this.ember.scale.setScalar(1 + this.end.distanceTo(this.tip) / 32);
    const glow = 0.25 + env.night * 3.4;
    this.ember.material.color.setRGB(1.6 * glow, 0.42 * glow, 0.1 * glow);
  }

  dispose() {
    for (const o of [this.rod, this.line, this.float]) { o.removeFromParent(); /** @type {THREE.Material} */ (o.material).dispose(); }
    this.ember.geometry.dispose();
    this.ember.material.dispose();
  }
}
