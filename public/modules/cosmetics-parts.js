// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Toy-box kit for hats and pets: paint primitives with vertex colours, merge them into one
 * mesh, and share a single material across every cosmetic in the world.
 */

/** @type {THREE.MeshLambertMaterial | null} */
let toyMaterial = null;

/** Lambert plus a soft rim and a per-vertex glow, so one draw call can mix felt, gold and light. */
export function getToyMaterial() {
  if (toyMaterial) return toyMaterial;
  toyMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  toyMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        float rim = pow(1.0 - saturate(abs(dot(normal, normalize(vViewPosition)))), 3.0);
        totalEmissiveRadiance += vColor * (vGlow + rim * 0.22 + 0.06);`
      );
  };
  return toyMaterial;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler();
const color = new THREE.Color();

/**
 * Colour and place one primitive.
 * @param {THREE.BufferGeometry} geometry - consumed
 * @param {THREE.ColorRepresentation} tint
 * @param {{ at?: [number, number, number], turn?: [number, number, number], size?: number | [number, number, number], glow?: number }} [o]
 *   turn: radians XYZ; glow: 0 matte, above 1 it blooms
 */
export function part(geometry, tint, { at = [0, 0, 0], turn = [0, 0, 0], size = 1, glow = 0 } = {}) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  if (geo !== geometry) geometry.dispose();
  const scale = typeof size === 'number' ? new THREE.Vector3(size, size, size) : new THREE.Vector3(...size);
  matrix.compose(new THREE.Vector3(...at), quaternion.setFromEuler(euler.set(...turn)), scale);
  geo.applyMatrix4(matrix);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  color.set(tint);
  for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(count).fill(glow), 1));
  geo.deleteAttribute('uv');
  return geo;
}

/** @param {THREE.BufferGeometry[]} parts @returns {THREE.BufferGeometry} */
export function merge(parts) {
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

export const sphere = (r = 1, w = 18, h = 12) => new THREE.SphereGeometry(r, w, h);
export const cone = (r = 1, h = 1, seg = 18) => new THREE.ConeGeometry(r, h, seg);
export const tube = (top = 1, bottom = 1, h = 1, seg = 22, open = false) =>
  new THREE.CylinderGeometry(top, bottom, h, seg, 1, open);
/** Lies flat (axis up). */
export const hoop = (r = 1, thickness = 0.1, seg = 28) => new THREE.TorusGeometry(r, thickness, 8, seg).rotateX(Math.PI / 2);
/** @param {[number, number][]} profile - [radius, y] from bottom to top */
export const lathe = (profile, seg = 24) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);

/** Flat star with a little depth, facing +Z. */
export function star(r = 1, depth = 0.15) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const d = i % 2 ? r * 0.45 : r;
    if (i) shape.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    else shape.moveTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}

/** Tapered tube along a curve (horns, tails). @param {[number, number, number][]} points @param {number} r0 @param {number} r1 */
export function horn(points, r0, r1, seg = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, seg, 1, 8);
  const pos = geo.attributes.position;
  const centre = new THREE.Vector3();
  const v = new THREE.Vector3();
  const rows = seg + 1;
  for (let row = 0; row < rows; row++) {
    const t = row / seg;
    curve.getPointAt(t, centre);
    for (let i = 0; i < 9; i++) {
      const k = row * 9 + i;
      v.fromBufferAttribute(pos, k).sub(centre).multiplyScalar(r0 + (r1 - r0) * t).add(centre);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  return geo;
}

/** @param {THREE.BufferGeometry} geometry */
export function toyMesh(geometry) {
  const mesh = new THREE.Mesh(geometry, getToyMaterial());
  mesh.castShadow = true;
  return mesh;
}
