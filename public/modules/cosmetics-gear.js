// @ts-check
import * as THREE from 'three';
import { itemById } from '../shared/catalog.js';

/**
 * Recolours hoverboards and gliders by swapping in a repainted copy of their geometry.
 * Materials stay shared, and each colour is painted once however many people ride it.
 */

/** @type {Map<string, THREE.BufferGeometry>} */
const painted = new Map();
const from = new THREE.Color();
const main = new THREE.Color();
const accent = new THREE.Color();

/** Dark parts take the main colour, light parts the accent; glowing parts keep glowing. */
function repaint(/** @type {THREE.BufferGeometry} */ source, /** @type {number[]} */ colors) {
  const geo = source.clone();
  const attr = geo.attributes.color;
  main.set(colors[0]);
  accent.set(colors[1]);
  for (let i = 0; i < attr.count; i++) {
    from.fromBufferAttribute(attr, i);
    const light = from.r * 0.3 + from.g * 0.5 + from.b * 0.2;
    const mix = THREE.MathUtils.smoothstep(light, 0.35, 0.95);
    const shade = Math.max(1, light) * (0.72 + 0.28 * mix);
    from.lerpColors(main, accent, mix * 0.85).multiplyScalar(shade);
    attr.setXYZ(i, from.r, from.g, from.b);
  }
  return geo;
}

/**
 * @param {THREE.Object3D} gear - group from gear.js
 * @param {string | undefined} itemId - undefined restores the original colours
 */
export function tintGear(gear, itemId) {
  if (gear.userData.tint === itemId) return;
  gear.userData.tint = itemId;
  gear.traverse((o) => {
    const mesh = /** @type {THREE.Mesh} */ (o);
    if (!mesh.isMesh) return;
    const original = (mesh.userData.originalGeometry ??= mesh.geometry);
    const colors = itemById(itemId)?.colors;
    if (!colors) {
      mesh.geometry = original;
      return;
    }
    const key = `${itemId}:${original.uuid}`;
    let geo = painted.get(key);
    if (!geo) painted.set(key, (geo = repaint(original, colors)));
    mesh.geometry = geo;
  });
}
