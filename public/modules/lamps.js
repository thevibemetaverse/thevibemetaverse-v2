// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { env } from './env.js';
import { sendNet } from './net.js';
import { addCylinder } from './physics.js';
import { addBroadcastTarget } from './broadcast.js';
import { addCarryable } from './carry.js';
import { home, lots } from './land.js';
import { patchLoad, setPatch } from './load-field.js';
import { burst } from './fx.js';
import { shakeCamera } from './camera.js';
import { streetAt } from './quests.js';
import { LOTS, lampOf } from '../shared/land.js';
import { POCKET } from '../shared/quests.js';

/**
 * Streetlights: one per lot, with the name of whoever lit it. The first task in the game.
 */

const HEIGHT = 23;
const ARM = 5;
const VISIBLE = 900;
const MAX = 64;
/** With no lit streetlight about, a hanging bulb gets the light from this near. */
const BULB_SEEN = 260;
/** Radius of the ground that already exists under an unlit lamp. */
const PATCH = 21;
const WARM = new THREE.Color(1.0, 0.74, 0.42);
const FLAT = new THREE.Color(0.86, 0.9, 1);
/** What each thing in a pocket does to the light outside. @type {Record<string, THREE.Color>} */
const BURNS = Object.fromEntries(Object.entries(POCKET).map(([id, { lamp }]) => [id, new THREE.Color(lamp)]));
/** The light over a street is the color of what its owner kept, or no color, if they've let too much be done for them. */
function glowOf(/** @type {number} */ lot) {
  const { lamp, gray = 0 } = streetAt(lot);
  return gray > 2 ? FLAT : (lamp && BURNS[lamp]) || WARM;
}

/** @type {THREE.InstancedMesh} */
let poles;
/** @type {THREE.InstancedMesh} */
let bulbs;
/** @type {THREE.Mesh} */
let halo;
/** @type {THREE.PointLight} */
let light;
/** @type {THREE.Group} */
let core;
/** @type {THREE.Mesh} */
let plate;
let seated = false;
let flare = 0;
/** A lamp that warms for a moment because someone came to it: which one, and how long ago. */
const swell = { lot: -1, t: 0 };
const SWELL_SECONDS = 7;
export function warmLamp(/** @type {number} */ lot) { Object.assign(swell, { lot, t: 0 }); }
let sinceSort = 1;
/** @type {Set<number>} */
const solid = new Set();
const m = new THREE.Matrix4();
const color = new THREE.Color();

function poleGeometry() {
  const parts = [
    new THREE.CylinderGeometry(0.85, 1.05, 2.4, 12).translate(0, 1.2, 0),
    new THREE.CylinderGeometry(0.3, 0.5, HEIGHT - 2, 12).translate(0, HEIGHT / 2, 0),
    new THREE.TorusGeometry(ARM / 2, 0.26, 8, 16, Math.PI / 2).rotateZ(Math.PI / 2).translate(ARM / 2, HEIGHT - 1.1, 0),
    new THREE.CylinderGeometry(0.24, 0.24, ARM / 2, 8).rotateZ(Math.PI / 2).translate(ARM * 0.75, HEIGHT + 1.4, 0),
    new THREE.CylinderGeometry(0.5, 1.7, 0.9, 16).translate(ARM, HEIGHT + 1.1, 0),
    new THREE.BoxGeometry(1.5, 2.1, 0.3).translate(0, 6.4, 0.5),
  ];
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts.map((g) => g.toNonIndexed())));
}

export function initLamps() {
  const metal = patchLoad(new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.42, metalness: 0.75 }));
  poles = new THREE.InstancedMesh(poleGeometry(), metal, MAX);
  poles.castShadow = true;
  bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1.15, 16, 12), new THREE.MeshBasicMaterial(), MAX);
  bulbs.setColorAt(0, WARM);
  for (const mesh of [poles, bulbs]) {
    mesh.count = 0;
    mesh.frustumCulled = false; // placed around the player; the set is already culled by distance
    state.scene?.add(mesh);
  }
  light = new THREE.PointLight(WARM, 0, 95, 1.5);
  state.scene?.add(light);
  halo = createHalo();
  core = createCore();
  state.scene?.add(halo, core);

  addCarryable({ id: 'core', object: core, label: 'Pick up', palm: true, socket: () => (seated || home.lot < 0 ? null : lampSocket()) });
  addBroadcastTarget({
    get position() { return { y: 0, ...lampOf(Math.max(0, home.lot)) }; },
    radius: 26, label: 'Hold',
    enabled: () => home.lot >= 0 && seated && !home.lit,
    onDone: () => {
      sendNet({ type: 'lamp_light' });
      emit('lamp:lit');
      flare = 1;
      shakeCamera(0.35);
      const { x, z } = lampOf(home.lot);
      burst({ position: { x: x + ARM, y: HEIGHT, z }, count: 36, color: [0xffd9a0, 0x9fe6ff], speed: 26, size: 0.5, life: 1.1, spread: 1, gravity: 12 });
      home.lit = true;
    },
  });
  on('land:ready', placeCore);
  // The wave swallows the patch, then it isn't needed.
  on('land:loaded', ({ by }) => { if (by === state.localPlayerId) setTimeout(() => setPatch(0, 0, 0), 2500); });
  on('land:lot', ({ lot }) => { if (lot.i === home.lot) engrave(lot.name); });
}

function lampSocket() {
  const { x, z } = lampOf(home.lot);
  return {
    position: { x, y: 4, z }, radius: 11, label: 'Fit the light',
    onPlace: () => {
      seated = true;
      core.visible = false;
      emit('lamp:seated');
    },
  };
}

function placeCore() {
  seated = home.lit;
  core.visible = !home.lit && home.lot >= 0;
  if (home.lot < 0) return;
  const { x, z } = lampOf(home.lot);
  if (!home.lit) setPatch(x + 6, z + 8, PATCH);
  core.position.set(x + 17, 1.1, z + 5);
  const lot = lots.get(home.lot);
  if (lot) engrave(lot.name);
  sinceSort = 1;
}

/** A small glass cell with something alive in it. */
function createCore() {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.15, 2),
    new THREE.MeshStandardMaterial({ color: 0xbfd4e6, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.35 }),
  );
  const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.5, 0.7) }));
  g.add(glass, heart);
  g.visible = false;
  return g;
}

function createHalo() {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPower: { value: 0 }, uColor: { value: WARM.clone() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); gl_Position = projectionMatrix * (c + vec4(position.xy * 44.0, 0.0, 0.0)); }',
    fragmentShader: 'uniform float uPower; uniform vec3 uColor; varying vec2 vUv; void main() { float d = length(vUv); gl_FragColor = vec4(uColor * (exp(-d * 9.0) * 0.8 + exp(-d * 3.6) * 0.14) * (1.0 - smoothstep(0.75, 1.0, d)) * uPower, 1.0); }',
  }));
  mesh.frustumCulled = false;
  return mesh;
}

/** The name on the post, while it's being written (whoami.js). Everyone else sees it once the lamp is lit. @param {string} name */
export const drawPlate = (name) => { if (home.lot >= 0) engrave(name); };

/** The name on the post. One plate, for the lamp at home; it's read up close. */
function engrave(/** @type {string} */ name) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#15171c';
  g.fillRect(0, 0, 512, 192);
  g.fillStyle = '#e9dcc6';
  g.textAlign = 'center';
  g.font = '500 68px system-ui, sans-serif';
  g.fillText(name.slice(0, 20), 256, 120, 472);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  if (!plate) {
    plate = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), new THREE.MeshBasicMaterial());
    state.scene?.add(plate);
  }
  const material = /** @type {THREE.MeshBasicMaterial} */ (plate.material);
  material.map?.dispose();
  material.map = map;
  material.needsUpdate = true;
  const { x, z } = lampOf(home.lot);
  plate.position.set(x, 6.4, z + 0.72);
}

/** Show the lamps nearest the player, a few times a second. */
function sort() {
  const p = /** @type {THREE.Group} */ (state.player).position;
  const shown = [...lots.keys()];
  if (home.lot >= 0 && !lots.has(home.lot)) shown.push(home.lot);
  const near = shown
    .map((i) => ({ i, d: Math.hypot(LOTS[i].x - p.x, LOTS[i].z - p.z) }))
    .filter((l) => l.d < VISIBLE).sort((a, b) => a.d - b.d).slice(0, MAX);
  near.forEach(({ i }, n) => {
    const { x, z } = lampOf(i);
    poles.setMatrixAt(n, m.makeTranslation(x, 0, z));
    bulbs.setMatrixAt(n, m.makeTranslation(x + ARM, HEIGHT + 0.5, z));
    if (!solid.has(i)) {
      solid.add(i);
      addCylinder({ x, z, r: 0.9, minY: 0, maxY: HEIGHT });
    }
  });
  poles.count = bulbs.count = near.length;
  poles.instanceMatrix.needsUpdate = bulbs.instanceMatrix.needsUpdate = true;
  return near;
}

/** @type {{ i: number, d: number }[]} */
let near = [];
/** @typedef {{ x: number, y: number, z: number, power?: () => number }} Bulb power: how bright, 0 to 1 and over; without it, it's on at night */
/** @type {Bulb[]} */
const others = [];
/** A bulb somewhere that isn't a lot. */
export function hangBulb(/** @type {Bulb} */ at) { others.push(at); }
/** @param {{ x: number, z: number }} p */
function nearestBulb(p) {
  let best = null;
  let d = Infinity;
  for (const o of others) {
    const far = (o.x - p.x) ** 2 + (o.z - p.z) ** 2;
    if (far < d) { d = far; best = o; }
  }
  return best;
}

/** The one light, and the bloom round its bulb. */
function paint(/** @type {THREE.Color} */ c) {
  light.color.copy(c);
  /** @type {THREE.ShaderMaterial} */ (halo.material).uniforms.uColor.value.copy(c);
}

export function updateLamps(/** @type {number} */ delta) {
  if (!state.player) return;
  sinceSort += delta;
  if (sinceSort > 0.4) {
    sinceSort = 0;
    near = sort();
  }
  flare = Math.max(0, flare - delta * 0.7);
  swell.t += delta;
  const warmth = swell.t < SWELL_SECONDS ? Math.sin((swell.t / SWELL_SECONDS) * Math.PI) ** 2 : 0;
  const dusk = Math.max(env.night, env.unloaded, env.golden * 0.6);
  near.forEach(({ i }, n) => {
    const mine = i === home.lot;
    const lit = mine ? home.lit : lots.has(i);
    // Fitted but not broadcasting yet: it hums and stutters, waiting for you.
    const waiting = mine && seated && !lit ? 0.4 + 0.22 * Math.sin(performance.now() / 90) * Math.sin(performance.now() / 370) : 0;
    const power = lit ? 1.1 + dusk * 2.4 + (mine ? flare * 5 : 0) + (i === swell.lot ? warmth * 3 : 0) : waiting;
    bulbs.setColorAt(n, color.copy(glowOf(i)).multiplyScalar(power).addScalar(0.02));
  });
  if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
  const first = near.find(({ i }) => (i === home.lot ? home.lit : lots.has(i)));
  const lit = first ? lampOf(first.i) : null;
  if (lit) light.position.set(lit.x + ARM, HEIGHT - 1, lit.z);
  paint(first ? glowOf(first.i) : WARM);
  const warm = first && first.i === swell.lot ? warmth : 0;
  light.intensity = lit ? 900 * dusk + flare * 5000 + warm * 1400 : 0;
  // One light is enough for all of them: it goes to whichever you're nearest.
  const p = state.player.position;
  const other = nearestBulb(p);
  const far = other ? (other.x - p.x) ** 2 + (other.z - p.z) ** 2 : Infinity;
  if (other && far < (lit ? (lit.x - p.x) ** 2 + (lit.z - p.z) ** 2 : BULB_SEEN ** 2)) {
    light.position.set(other.x, other.y - 1, other.z);
    paint(WARM);
    const power = other.power?.() ?? env.night;
    light.intensity = 520 * power;
    light.decay = 1.5;
    light.distance = 95;
    halo.visible = power > 0.02;
    halo.position.set(other.x, other.y, other.z);
    /** @type {THREE.ShaderMaterial} */ (halo.material).uniforms.uPower.value = power * 0.6;
    return;
  }
  if (!lit && core.visible) {
    // Until there's a lamp, the light you carry is the only one there is.
    // Held a little high and fading gently, so it finds the grass around you without bleaching your hands.
    light.position.copy(core.position).setY(core.position.y + 3.2);
    light.intensity = 85 + Math.sin(performance.now() / 420) * 8;
  }
  light.decay = lit ? 1.5 : 0.5;
  light.distance = lit ? 95 : 46;
  halo.visible = !!lit;
  if (lit) halo.position.set(lit.x + ARM, HEIGHT + 0.4, lit.z);
  /** @type {THREE.ShaderMaterial} */ (halo.material).uniforms.uPower.value = 0.25 + dusk * 0.8 + flare * 3 + warm * 1.1;
  if (core.visible) core.children[1].scale.setScalar(1 + Math.sin(performance.now() / 420) * 0.12);
}
