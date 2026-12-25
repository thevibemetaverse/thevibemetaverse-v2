// @ts-check
import * as THREE from 'three';
import { gltfLoader } from '../loader.js';

/** @type {Promise<THREE.BufferGeometry> | null} */
let made = null;

/** The person everyone starts as, arms out, as plain geometry: 10 tall, feet at the origin, facing +Z. */
export function standingFigure() {
  made ??= gltfLoader.loadAsync('assets/models/metaverse-explorer.glb').then(({ scene }) => {
    scene.updateMatrixWorld(true);
    /** @type {number[]} */ const position = [];
    /** @type {number[]} */ const normal = [];
    /** @type {number[]} */ const index = [];
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const m = new THREE.Matrix3();
    const box = new THREE.Box3();
    scene.traverse((o) => {
      const mesh = /** @type {THREE.SkinnedMesh} */ (o);
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      const base = position.length / 3;
      if (mesh.isSkinnedMesh) mesh.skeleton.update();
      m.getNormalMatrix(mesh.matrixWorld);
      for (let i = 0; i < g.attributes.position.count; i++) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        box.expandByPoint(v);
        position.push(v.x, v.y, v.z);
        n.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(m).normalize();
        normal.push(n.x, n.y, n.z);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) index.push(base + g.index.getX(i));
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setIndex(index);
    const s = 10 / (box.max.y - box.min.y);
    geo.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2).scale(s, s, s);
    return coarser(geo, 0.19);
  });
  return made;
}

/** Merge everything that falls in the same small cell. Plenty for figures nobody touches, at a tenth of the triangles. */
function coarser(/** @type {THREE.BufferGeometry} */ geo, /** @type {number} */ cell) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const index = /** @type {THREE.BufferAttribute} */ (geo.index);
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {number[][]} */
  const sums = [];
  const to = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    // Opposite sides of a thin arm must not collapse into each other.
    const key = [p.getX(i) / cell, p.getY(i) / cell, p.getZ(i) / cell].map(Math.round).join() + (n.getY(i) > 0 ? 'u' : 'd') + (n.getZ(i) > 0 ? 'f' : 'b');
    let k = seen.get(key);
    if (k === undefined) {
      seen.set(key, (k = sums.length));
      sums.push([0, 0, 0, 0, 0, 0, 0]);
    }
    const s = sums[k];
    s[0] += p.getX(i); s[1] += p.getY(i); s[2] += p.getZ(i);
    s[3] += n.getX(i); s[4] += n.getY(i); s[5] += n.getZ(i); s[6]++;
    to[i] = k;
  }
  /** @type {number[]} */ const position = [];
  /** @type {number[]} */ const normal = [];
  for (const s of sums) {
    position.push(s[0] / s[6], s[1] / s[6], s[2] / s[6]);
    const l = Math.hypot(s[3], s[4], s[5]) || 1;
    normal.push(s[3] / l, s[4] / l, s[5] / l);
  }
  /** @type {number[]} */ const faces = [];
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [to[index.getX(t)], to[index.getX(t + 1)], to[index.getX(t + 2)]];
    if (a !== b && b !== c && a !== c) faces.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setIndex(faces);
  return out;
}
