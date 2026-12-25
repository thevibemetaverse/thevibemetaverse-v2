// @ts-check
/** Neon Ward, as it wakes: builds the streets once, then keeps rain, light, people and sound moving while you're near. */
import * as THREE from 'three';
import { state } from '../state.js';
import { WARD, UPPER } from './neon-ward-plan.js';
import { uniforms } from './neon-ward-glsl.js';
import { Kit } from './neon-ward-kit.js';
import { bakeCover, bakeLight } from './neon-ward-light.js';
import { signGeometry, signMaterial, signMirror } from './neon-ward-signs.js';
import { FACADE_FRAGMENT, FACADE_VERTEX, Faces, towerGeometry } from './neon-ward-skyline.js';
import { buildStreets } from './neon-ward-streets.js';
import { initSolids } from './neon-ward-physics.js';
import { createFloor, createRain, createSteam, rainNow, updateFeet } from './neon-ward-weather.js';

const root = new THREE.Group();
root.name = 'neon-ward';
/** Reflections are drawn once per floor height, and only the floor you're on. @type {{ plane: number, meshes: THREE.Mesh[] }[]} */
const mirrors = [];
let ready = false;

const breathe = () => /** @type {Promise<void>} */ (new Promise((ok) => setTimeout(ok, 0)));

function facadeMirror(/** @type {number} */ plane, /** @type {THREE.Vector4} */ only) {
  return new THREE.ShaderMaterial({
    name: 'WardMirror', uniforms: { ...uniforms, uPlane: { value: plane }, uOnly: { value: only } }, defines: { MIRROR: 1 },
    vertexShader: FACADE_VERTEX, fragmentShader: FACADE_FRAGMENT, side: THREE.BackSide,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
  });
}

function addMirror(plane, only, geometries, signs) {
  const v = new THREE.Vector4(WARD.x + only[0], WARD.x + only[1], WARD.z + only[2], WARD.z + only[3]);
  const wall = facadeMirror(plane, v);
  const meshes = geometries.map((g) => new THREE.Mesh(g, wall));
  meshes.push(new THREE.Mesh(signs, signMirror(plane, v)));
  for (const m of meshes) {
    m.renderOrder = 1;
    m.frustumCulled = false; // Their bounds are where the real thing is, not where its reflection shows.
    root.add(m);
  }
  mirrors.push({ plane, meshes });
}

export async function init() {
  /** @type {import('./neon-ward-streets.js').Site} */
  const site = { kit: new Kit(), signs: [], lamps: [], covers: [], vents: [], shops: [] };
  buildStreets(site);
  await breathe();
  initSolids();
  bakeCover(site.covers);
  await bakeLight(site.lamps, breathe);

  const faces = new Faces();
  for (const s of site.shops) {
    const a = [s.nz, -s.nx];
    const p = (/** @type {number} */ k, /** @type {number} */ y) => [s.x + (a[0] * k * s.w) / 2, y, s.z + (a[1] * k * s.w) / 2];
    faces.quad([p(-1, s.y), p(1, s.y), p(1, s.y + s.h), p(-1, s.y + s.h)], [s.nx, 0, s.nz], s.w, 0, s.h, s.seed + (s.warm > 0.62 ? 0.8 : 0.2), 5, s.h);
  }
  const shops = faces.build();
  root.add(new THREE.Mesh(shops, new THREE.ShaderMaterial({ name: 'WardShops', uniforms, vertexShader: FACADE_VERTEX, fragmentShader: FACADE_FRAGMENT })));
  await breathe();
  root.add(site.kit.build(), createFloor(), createRain(), createSteam(site.vents));
  const signs = signGeometry(site.signs);
  const neon = new THREE.Mesh(signs, signMaterial);
  neon.renderOrder = 3;
  root.add(neon);
  addMirror(0.12, [-460, 460, -460, 460], [towerGeometry(), shops], signs);
  addMirror(UPPER + 0.02, [-170, 130, -156, -80], [shops, towerGeometry()], signs);
  state.scene?.add(root);
  ready = true;
}

export function update(/** @type {number} */ delta) {
  if (!ready) return;
  const cam = state.camera?.position;
  uniforms.uRain.value += (rainNow() - uniforms.uRain.value) * Math.min(1, delta * 0.5);
  updateFeet();
  for (const { plane, meshes } of mirrors) {
    const show = !!cam && cam.y > plane + 0.5 && cam.y < plane + 70 && (plane < 5 || cam.y > UPPER);
    for (const m of meshes) m.visible = show;
  }
}

export function sleep(/** @type {boolean} */ asleep) {
  root.visible = !asleep;
}
