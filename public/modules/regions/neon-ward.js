// @ts-check
/** Neon Ward, as it wakes: builds the streets once, then keeps rain, light, people and sound moving while you're near. */
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { sendNet } from '../net.js';
import { WARD, UPPER } from './neon-ward-plan.js';
import { uniforms } from './neon-ward-glsl.js';
import { Kit } from './neon-ward-kit.js';
import { bakeCover, bakeLight } from './neon-ward-light.js';
import { signGeometry, signMaterial, signMirror } from './neon-ward-signs.js';
import { FACADE_FRAGMENT, FACADE_VERTEX, Faces, towerGeometry } from './neon-ward-skyline.js';
import { buildStreets } from './neon-ward-streets.js';
import { initSolids } from './neon-ward-physics.js';
import { buildClub, buildHall, createLights } from './club-room.js';
import { initClub, updateClub } from './club.js';
import { clubPeople, createCrowd, streetPeople } from './neon-ward-people.js';
import { buildRamen, initRamen, updateRamen } from './ramen.js';
import { createTrain, updateTrain } from './neon-ward-train.js';
import { createHead, updateHead } from './neon-ward-head.js';
import { initFinds, updateFinds } from './neon-ward-finds.js';
import { initCast, updateCast } from './neon-ward-cast.js';
import { sleepSound, updateSound } from './neon-ward-sound.js';
import { createFloor, createRain, createSteam, rainNow, updateFeet } from './neon-ward-weather.js';

export { anchors } from './neon-ward-cast.js';

const root = new THREE.Group();
root.name = 'neon-ward';
/** Reflections are drawn once per floor height, and only the floor you're on. @type {{ plane: number, meshes: THREE.Mesh[] }[]} */
const mirrors = [];
let ready = false;
/** @type {THREE.Object3D} */ let train;
/** @type {THREE.Object3D} */ let club;
/** @type {THREE.Object3D} */ let dancers;
/** @type {THREE.Object3D} */ let strangers;
/** Real lights, for the living only: everything built reads the baked ones. @type {THREE.PointLight[]} */
const lights = [];
/** @type {import('./neon-ward-light.js').Lamp[]} */
let lamps = [];
/** @type {(import('./neon-ward-light.js').Lamp | undefined)[]} */
const nearest = [];
let lookIn = 0;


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
  buildClub(site);
  buildHall(site);
  buildRamen(site);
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
  train = createTrain();
  club = createLights();
  dancers = createCrowd(clubPeople());
  strangers = createCrowd(streetPeople());
  club.add(dancers);
  root.add(train, club, strangers);
  for (let i = 0; i < 3; i++) {
    const l = new THREE.PointLight(0xffffff, 0, 60, 1.4);
    lights.push(l);
    root.add(l);
  }
  lamps = site.lamps;
  initClub();
  initRamen(root);
  sendNet({ type: 'ward_state' });
  initFinds(root);
  initCast(root).then((filled) => {
    // The booth's stand-in steps down when the real one arrives: they are last in the crowd.
    if (filled.includes('dj')) /** @type {THREE.InstancedBufferGeometry} */ (/** @type {THREE.Mesh} */ (dancers).geometry).instanceCount--;
  });
  createHead(root).catch((err) => console.warn('[ward] head', err));
  state.scene?.add(root);
  ready = true;
}

export function update(/** @type {number} */ delta) {
  if (!ready) return;
  // From outside, the skyline is all there is to see.
  root.visible = env.gloom > 0.01;
  if (!root.visible) return;
  const cam = state.camera?.position;
  uniforms.uRain.value += (rainNow() * env.gloom - uniforms.uRain.value) * Math.min(1, delta * 0.5);
  updateFeet();
  updateClub(delta);
  updateRamen(delta);
  updateTrain(train);
  updateHead(delta);
  updateFinds(delta);
  updateCast(delta);
  updateSound(delta);
  const inside = !!cam && inRoom(cam);
  club.visible = !!cam && Math.hypot(cam.x - WARD.x + 80, cam.z - WARD.z + 210) < 110 && cam.y < 60;
  strangers.visible = !inside;
  lightPeople(delta, inside);
  for (const { plane, meshes } of mirrors) {
    const show = !!cam && !inside && cam.y > plane + 0.5 && cam.y < plane + 70 && (plane < 5 || cam.y > UPPER);
    for (const m of meshes) m.visible = show;
  }
}

const inRoom = (/** @type {{ x: number, y: number, z: number }} */ p) => p.x > WARD.x - 152 && p.x < WARD.x - 10 && p.z > WARD.z - 272 && p.z < WARD.z - 155 && p.y < 38;

/** The three lamps that matter most to you follow you around. In the club, the ceiling does it. */
function lightPeople(/** @type {number} */ delta, /** @type {boolean} */ inside) {
  const p = state.player?.position;
  if (!p) return;
  lookIn -= delta;
  if (lookIn <= 0) {
    lookIn = 0.25;
    const x = p.x - WARD.x;
    const z = p.z - WARD.z;
    const weight = (/** @type {import('./neon-ward-light.js').Lamp} */ l) => {
      const d = Math.hypot(l.x - x, l.y - p.y - 6, l.z - z);
      return d > l.reach * 1.3 ? 0 : (l.power * l.reach) / (60 + d * d);
    };
    const best = lamps.map((l) => ({ l, w: weight(l) })).filter((o) => o.w > 0).sort((a, b) => b.w - a.w);
    // Never two from the same spot.
    nearest.length = 0;
    for (const { l } of best) if (nearest.length < 3 && nearest.every((o) => o && Math.hypot(o.x - l.x, o.z - l.z) > 9)) nearest.push(l);
  }
  const c = uniforms.uClub.value;
  const beat = 1 - (uniforms.uBeat.value % 1);
  lights.forEach((light, i) => {
    const l = nearest[i];
    if (inside && inRoom(p) && p.z < WARD.z - 172) {
      const a = uniforms.uBeat.value * 0.3927 + i * 2.1;
      light.position.set(p.x + Math.cos(a) * 14, uniforms.uTubes.value.x - 1, p.z + Math.sin(a) * 14);
      light.color.set(i === 1 ? 0x2fd8cc : 0xff5a22);
      light.distance = 60;
      light.intensity = (30 + 50 * c.x + 70 * c.z * beat + 60 * c.y * (c.y < 0.94 ? 1 : 0)) * (0.5 + 0.5 * beat);
      return;
    }
    const want = l ? 52 * l.power : 0;
    if (l && light.userData.l !== l) {
      // Fade out where it was before it turns up somewhere else.
      light.intensity *= Math.exp(-delta * 9);
      if (light.intensity > 3) return;
      light.userData.l = l;
      light.position.set(l.x + WARD.x + (l.nx ?? 0) * 3, l.y, l.z + WARD.z + (l.nz ?? 0) * 3);
      light.color.set(l.color);
      light.distance = l.reach * 1.5;
    }
    light.intensity += (want - light.intensity) * Math.min(1, delta * 5);
  });
}

export function sleep(/** @type {boolean} */ asleep) {
  root.visible = !asleep;
  sleepSound(asleep);
}
