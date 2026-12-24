// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { emit, on } from './bus.js';
import { onNet, sendNet, serverNow } from './net.js';
import { addInteractable } from './interact.js';
import { addCylinder, groundHeightAt } from './physics.js';
import { burst } from './fx.js';
import { toast } from './ui.js';
import { playSfx } from './audio.js';
import {
  LAKE_LEVEL, LANTERN_READ_DIST, LANTERN_RISE_SECONDS, LANTERN_SKY_COUNT, LANTERN_STAND, PLAYER_TARGET_HEIGHT, ZONES,
} from './constants.js';
import { isMuted } from './relations.js';
import { LANTERN_COLORS, closeComposer, hideWishCard, isWishCardHovered, openComposer, setNextWishAt, showWishCard } from './lantern-ui.js';

/**
 * Wish lanterns. Each one's flight path is a pure function of its id and the
 * shared clock, evaluated on the GPU for drawing and by `lanternPosition` here
 * for reading and tapping. The two must stay in step.
 *
 * @typedef {Object} Wish
 * @property {number} id
 * @property {string} text
 * @property {string} name
 * @property {string} pid - '' for the world's own wishes
 * @property {number} color - index into LANTERN_COLORS
 * @property {number} t - released at, epoch ms
 * @property {number} hearts
 * @property {boolean} lit - you already lit it
 *
 * @typedef {Object} Flight
 * @property {number} cx
 * @property {number} cz
 * @property {number} r
 * @property {number} phase
 * @property {number} y
 * @property {number} period - seconds per lap; must divide CLOCK_WRAP
 * @property {number} bob - seconds per bob; must divide CLOCK_WRAP
 * @property {number} scale
 * @property {number[]} from - where it was let go
 *
 * @typedef {{ wish: Wish, flight: Flight }} Lantern
 */

const CAPACITY = 160;
/** Shared-clock seconds wrap here for float precision; every period divides it, so nothing jumps. */
const CLOCK_WRAP = 3600;
const PERIODS = [450, 600, 720, 900, 1200];
const BOBS = [8, 9, 10, 12];
const MIN_Y = 25;
const MAX_Y = 70;
const BOB_HEIGHT = 1.3;
const LANTERN_SIZE = 2;
const TAP_SLOP_PX = 8;
const TAP_RADIUS_PX = 34;
/** How long a tapped, far-away lantern keeps its card up. */
const PINNED_MS = 9_000;
const SCAN_SECONDS = 0.2;

/** @type {Map<number, Lantern>} */
const lanterns = new Map();
/** Lanterns hanging at the stand: same mesh, no orbit. @type {Lantern[]} */
let display = [];
/** Wordless ones that keep the sky full, dropped one by one as real wishes arrive. @type {Lantern[]} */
let plain = [];

/** @type {THREE.InstancedBufferGeometry[]} */
const geometries = [];
/** @type {Record<string, THREE.InstancedBufferAttribute>} */
let attrs;
const uniforms = {
  uClock: { value: 0 },
  uAge: { value: 0 },
  uNight: { value: 0 },
  uTime: { value: 0 },
};
/** Release times are stored relative to page load to stay precise as floats. */
let epoch = 0;
/** @type {THREE.Mesh | null} */
let halos = null;
/** @type {THREE.Mesh | null} */
let reflections = null;

/** @type {Lantern | null} the one whose card is up */
let reading = null;
let pinnedUntil = 0;
let sinceScan = 0;
const readingPosition = new THREE.Vector3(0, -1e6, 0);
const _p = new THREE.Vector3();
const _chest = new THREE.Vector3();

// ── Flight paths ──────────────────────────────────────────────

/** Small seeded generator (mulberry32) so every client agrees. @param {number} seed */
function seeded(seed) {
  let a = (seed * 0x9e3779b1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {Wish} wish @param {number[]} [from] @returns {Flight} */
function planFlight(wish, from) {
  const rnd = seeded(wish.id);
  const overLake = rnd() < 0.5;
  const home = overLake ? ZONES.LAKE : ZONES.PLAZA;
  const pick = (/** @type {number[]} */ list) => list[Math.floor(rnd() * list.length)];
  return {
    cx: home.x + (rnd() - 0.5) * 30,
    cz: home.z + (rnd() - 0.5) * 30,
    r: 8 + Math.sqrt(rnd()) * (overLake ? 42 : 66),
    phase: rnd() * Math.PI * 2,
    y: MIN_Y + rnd() ** 1.4 * (MAX_Y - MIN_Y),
    period: pick(PERIODS),
    bob: pick(BOBS),
    scale: LANTERN_SIZE * (0.85 + rnd() * 0.35),
    from: from ?? [LANTERN_STAND.x, 9, LANTERN_STAND.z],
  };
}

/** Wordless lanterns fly higher and wider than the ones worth reading. @returns {Lantern[]} */
function createPlainLanterns() {
  return Array.from({ length: LANTERN_SKY_COUNT }, (_, i) => {
    const wish = { id: -100 - i, text: '', name: '', pid: '', color: i % LANTERN_COLORS.length, t: 0, hearts: 0, lit: false };
    const flight = planFlight(wish);
    const rnd = seeded(5000 + i);
    flight.y = 42 + rnd() ** 1.5 * 95;
    flight.r = 20 + Math.sqrt(rnd()) * 105;
    flight.scale *= 0.62 + rnd() * 0.3;
    return { wish, flight };
  });
}

/** @param {number} t */
const smooth = (t) => t * t * (3 - 2 * t);

/** Mirrors `drift()` in the shader. @param {Lantern} l @param {THREE.Vector3} out */
function lanternPosition({ wish, flight: f }, out) {
  const clock = uniforms.uClock.value;
  const a = f.phase + ((clock / f.period) % 1) * Math.PI * 2;
  const rise = THREE.MathUtils.clamp((uniforms.uAge.value - (wish.t - epoch) / 1000) / LANTERN_RISE_SECONDS, 0, 1);
  const across = smooth(rise);
  const up = 1 - (1 - rise) ** 2;
  const y = f.y + Math.sin((clock / f.bob) * Math.PI * 2 + f.phase * 3) * BOB_HEIGHT;
  return out.set(
    f.from[0] + (f.cx + Math.cos(a) * f.r - f.from[0]) * across,
    f.from[1] + (y - f.from[1]) * up,
    f.from[2] + (f.cz + Math.sin(a) * f.r * 0.8 - f.from[2]) * across,
  );
}

const DRIFT_GLSL = /* glsl */ `
  attribute vec4 aOrbit;  // centre x, centre z, radius, phase
  attribute vec4 aDrift;  // height, lap seconds, bob seconds, scale
  attribute vec4 aFrom;   // release point, release time
  attribute vec4 aTint;   // color, brightness
  uniform float uClock, uAge;
  const float TAU = 6.2831853;
  vec3 drift() {
    float a = aOrbit.w + fract(uClock / aDrift.y) * TAU;
    float rise = clamp((uAge - aFrom.w) / ${LANTERN_RISE_SECONDS.toFixed(1)}, 0.0, 1.0);
    float bob = aOrbit.z > 0.0 ? ${BOB_HEIGHT} : 0.12;
    vec3 p = vec3(
      aOrbit.x + cos(a) * aOrbit.z,
      aDrift.x + sin(fract(uClock / aDrift.z) * TAU + aOrbit.w * 3.0) * bob,
      aOrbit.y + sin(a) * aOrbit.z * 0.8);
    float up = 1.0 - (1.0 - rise) * (1.0 - rise);
    float across = rise * rise * (3.0 - 2.0 * rise);
    return mix(aFrom.xyz, p, vec3(across, up, across));
  }
`;

const FLICKER_GLSL = /* glsl */ `
  float flicker(float seed) {
    return 0.86 + 0.1 * sin(uTime * 5.3 + seed * 17.0) * sin(uTime * 3.1 + seed * 7.0) + 0.04 * sin(uTime * 13.0 + seed * 31.0);
  }
`;

// ── Meshes ────────────────────────────────────────────────────

/** @param {THREE.BufferGeometry} base */
function instanced(base) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const [name, attr] of Object.entries(base.attributes)) geo.setAttribute(name, attr);
  for (const [name, attr] of Object.entries(attrs)) geo.setAttribute(name, attr);
  geo.instanceCount = 0;
  // Fixed bounds around every possible flight path.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(-80, 65, 68), 260);
  geometries.push(geo);
  return geo;
}

function createPaperMesh() {
  const profile = [[0.6, -1.05], [0.78, -0.55], [0.9, 0.05], [0.94, 0.55], [0.8, 0.95], [0.45, 1.17], [0, 1.24]];
  const base = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 12);
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    fog: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${DRIFT_GLSL}
      uniform float uTime;
      ${FLICKER_GLSL}
      varying vec4 vTint;
      varying vec3 vLocal;
      varying float vFacing, vFlicker;
      #include <fog_pars_vertex>
      void main() {
        float s = aDrift.w;
        float tilt = sin(uTime * 0.7 + aOrbit.w * 5.0) * 0.09;
        vec3 q = position;
        q.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * q.xy;
        vec4 mvPosition = viewMatrix * vec4(drift() + q * s, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vLocal = position;
        vTint = aTint;
        vFlicker = flicker(aOrbit.w);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mvPosition.xyz)));
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec4 vTint;
      varying vec3 vLocal;
      varying float vFacing, vFlicker;
      #include <fog_pars_fragment>
      void main() {
        // Flame sits at the open bottom: paper is brightest there and falls off toward the crown.
        float h = clamp((vLocal.y + 1.05) / 2.3, 0.0, 1.0);
        float flame = exp(-h * 2.4) * vFlicker;
        float ribs = 0.86 + 0.14 * smoothstep(0.0, 0.25, abs(sin(atan(vLocal.z, vLocal.x + 0.0001) * 3.0)));
        vec3 paper = vTint.rgb * mix(0.62, 1.0, vFacing) * ribs;
        vec3 deep = vTint.rgb * vTint.rgb; // light through dyed paper is more saturated than the paper
        vec3 hot = mix(deep, vec3(1.0, 0.72, 0.34), 0.35);
        vec3 col = mix(paper * 0.8, deep * 0.55, uNight) + (hot * flame * 1.5 + deep * 0.3) * mix(0.3, 1.1, uNight) * vTint.a;
        if (!gl_FrontFacing) col = mix(hot, vec3(1.0, 0.8, 0.45), 0.4) * (0.7 + 1.5 * flame) * mix(0.6, 1.1, uNight);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  Object.assign(material.uniforms, uniforms);
  const mesh = new THREE.Mesh(instanced(base), material);
  mesh.name = 'lanterns';
  return mesh;
}

/** Soft light around each lantern; only drawn after dark. */
function createHaloMesh() {
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${DRIFT_GLSL}
      uniform float uTime;
      ${FLICKER_GLSL}
      varying vec2 vUv;
      varying vec3 vGlow;
      void main() {
        vec4 mv = viewMatrix * vec4(drift() - vec3(0.0, 0.3, 0.0), 1.0);
        float far = exp(-dot(mv.xyz, mv.xyz) * 0.0000022);
        mv.xy += position.xy * aDrift.w * 8.5;
        gl_Position = projectionMatrix * mv;
        vUv = position.xy * 2.0;
        vGlow = mix(aTint.rgb * aTint.rgb, vec3(1.0, 0.55, 0.22), 0.3) * flicker(aOrbit.w) * aTint.a * far;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec2 vUv;
      varying vec3 vGlow;
      void main() {
        float d = length(vUv);
        float g = pow(max(0.0, 1.0 - d), 2.6);
        gl_FragColor = vec4(vGlow * 0.55 * uNight, g);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(instanced(new THREE.PlaneGeometry(1, 1)), material);
  mesh.renderOrder = 3;
  mesh.name = 'lantern-halos';
  return mesh;
}

/**
 * Light trails on the lake. Each quad lies where the mirrored lantern would be
 * seen from the camera, stretched toward the viewer the way ripples smear light.
 */
function createReflectionMesh() {
  const { x, z, r } = ZONES.LAKE;
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${DRIFT_GLSL}
      varying vec2 vUv;
      varying vec2 vWorld;
      varying vec3 vGlow;
      const float WATER = ${(LAKE_LEVEL + 0.35).toFixed(2)};
      void main() {
        vec3 p = drift();
        // A true mirror would put these at the viewer's feet; flattening the sky brings them onto the lake.
        p.y = WATER + (p.y - WATER) * 0.24;
        float eye = max(cameraPosition.y - WATER, 0.5);
        float k = eye / (eye + p.y - WATER);
        vec2 hit = mix(cameraPosition.xz, p.xz, k);
        vec2 dir = normalize(p.xz - cameraPosition.xz + 0.0001);
        float reach = length(hit - cameraPosition.xz);
        vec2 w = hit + dir * position.y * (5.0 + reach * 0.16) + vec2(-dir.y, dir.x) * position.x * (2.6 + reach * 0.018);
        gl_Position = projectionMatrix * viewMatrix * vec4(w.x, WATER, w.y, 1.0);
        vUv = position.xy * 2.0;
        vWorld = w;
        vGlow = mix(aTint.rgb * aTint.rgb, vec3(1.0, 0.55, 0.22), 0.3) * aTint.a * step(1.0, aOrbit.z); // not the ones at the stand
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight, uTime;
      varying vec2 vUv;
      varying vec2 vWorld;
      varying vec3 vGlow;
      void main() {
        float shore = 1.0 - smoothstep(${(r - 9).toFixed(1)}, ${(r - 3).toFixed(1)}, distance(vWorld, vec2(${x.toFixed(1)}, ${z.toFixed(1)})));
        float ripple = 0.6 + 0.4 * sin(vWorld.x * 1.9 + uTime * 1.7) * sin(vWorld.y * 2.3 - uTime * 1.3);
        float across = vUv.x + 0.22 * sin(vUv.y * 11.0 + uTime * 2.0);
        float g = exp(-across * across * 6.0) * (1.0 - smoothstep(0.1, 1.0, abs(vUv.y)));
        gl_FragColor = vec4(vGlow * 1.3, g * ripple * shore * uNight);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(instanced(new THREE.PlaneGeometry(1, 1)), material);
  mesh.renderOrder = 4;
  mesh.name = 'lantern-reflections';
  return mesh;
}

/** @param {THREE.BufferGeometry} geo @param {number} hex @param {number} [shade] - darkens the lower half */
function painted(geo, hex, shade = 0.85) {
  const color = new THREE.Color(hex);
  const pos = geo.attributes.position;
  geo.computeBoundingBox();
  const { min, max } = /** @type {THREE.Box3} */ (geo.boundingBox);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = shade + (1 - shade) * ((pos.getY(i) - min.y) / Math.max(0.01, max.y - min.y));
    colors.set([color.r * k, color.g * k, color.b * k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo.index ? geo.toNonIndexed() : geo;
}

/** A little market stall: counter, two posts, a scalloped cloth roof and a beam to hang lanterns from. */
function createStand(/** @type {number} */ groundY) {
  const box = (/** @type {number[]} */ [w, h, d], /** @type {number[]} */ [x, y, z], hex = 0x8a5a3c) =>
    painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
  const parts = [
    box([10, 0.5, 3.6], [0, 4, 0], 0xb67a4e),
    box([9.2, 3.8, 0.4], [0, 1.9, 1.2], 0x6b4531),
    box([0.4, 3.8, 2.6], [-4.5, 1.9, 0], 0x6b4531),
    box([0.4, 3.8, 2.6], [4.5, 1.9, 0], 0x6b4531),
    box([0.55, 13, 0.55], [-4.9, 6.5, -1.4]),
    box([0.55, 13, 0.55], [4.9, 6.5, -1.4]),
    box([0.45, 11.4, 0.45], [-4.9, 5.7, 1.9]),
    box([0.45, 11.4, 0.45], [4.9, 5.7, 1.9]),
    box([10.6, 0.4, 0.4], [0, 11.2, 1.9]),
  ];
  const stripes = 7;
  const w = 12 / stripes;
  for (let i = 0; i < stripes; i++) {
    const x = (i - (stripes - 1) / 2) * w;
    const hex = i % 2 ? 0xfff0de : 0xe8735a;
    parts.push(painted(new THREE.BoxGeometry(w, 0.22, 6).rotateX(0.38).translate(x, 12.35, 0.5), hex, 1));
    // Scallop along the front edge.
    parts.push(painted(new THREE.CylinderGeometry(w / 2, w / 2, 0.22, 10, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI).translate(x, 11.2, 3.3), hex, 1));
  }
  // Folded paper waiting to become lanterns.
  LANTERN_COLORS.forEach((c, i) => {
    parts.push(painted(new THREE.BoxGeometry(1.2, 0.5, 1.4).rotateY(i * 0.4).translate(-3.3 + i * 1.65, 4.5, 0.2), c.hex, 0.75));
  });

  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.position.set(LANTERN_STAND.x, groundY, LANTERN_STAND.z);
  mesh.rotation.y = LANTERN_STAND.yaw;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'lantern-stand';
  state.scene?.add(mesh);
  addCylinder({ x: LANTERN_STAND.x, z: LANTERN_STAND.z, r: 3.6, minY: groundY, maxY: groundY + 4.2 });

  mesh.updateMatrixWorld();
  display = [-3.2, 0, 3.2].map((x, i) => {
    const p = new THREE.Vector3(x, 9.4 - (i % 2) * 0.5, 1.9).applyMatrix4(mesh.matrixWorld);
    return {
      wish: { id: -1 - i, text: '', name: '', pid: '', color: i * 2, t: 0, hearts: 0, lit: false },
      flight: { cx: p.x, cz: p.z, r: 0, phase: i * 2.1, y: p.y, period: 600, bob: 9, scale: 1.05, from: [p.x, p.y, p.z] },
    };
  });
}

// ── Instance data ─────────────────────────────────────────────

const _color = new THREE.Color();

function writeInstances() {
  const wishes = [...lanterns.values()].filter((l) => !isMuted(l.wish.pid));
  const drawn = [...display, ...wishes, ...plain.slice(0, Math.max(0, LANTERN_SKY_COUNT - wishes.length))].slice(0, CAPACITY);
  drawn.forEach((l, i) => {
    const { wish, flight: f } = l;
    const focused = l === reading;
    attrs.aOrbit.setXYZW(i, f.cx, f.cz, f.r, f.phase);
    attrs.aDrift.setXYZW(i, f.y, f.period, f.bob, f.scale * (focused ? 1.35 : 1));
    attrs.aFrom.setXYZW(i, f.from[0], f.from[1], f.from[2], (wish.t - epoch) / 1000);
    _color.set(LANTERN_COLORS[wish.color]?.hex ?? LANTERN_COLORS[0].hex);
    const bright = (f.r ? 1 : 0.55) + Math.min(wish.hearts, 10) * 0.07 + (focused ? 0.5 : 0);
    attrs.aTint.setXYZW(i, _color.r, _color.g, _color.b, bright);
  });
  for (const attr of Object.values(attrs)) attr.needsUpdate = true;
  for (const geo of geometries) geo.instanceCount = drawn.length;
}

// ── Reading ───────────────────────────────────────────────────

/** @param {Lantern | null} l */
function read(l) {
  if (reading === l) return;
  reading = l;
  writeInstances();
  if (!l) return hideWishCard();
  showCard(l.wish);
  emit('quest', { id: 'readwish' });
}

/** @param {Wish} wish */
function showCard(wish) {
  showWishCard(wish, {
    mine: wish.pid !== '' && wish.pid === state.wallet.pid,
    onLight: () => light(wish),
    onReport: () => {
      sendNet({ type: 'lantern_report', id: wish.id });
      drop([wish.id]);
    },
  });
}

/** @param {Wish} wish */
function light(wish) {
  if (wish.lit || !sendNet({ type: 'lantern_light', id: wish.id })) return;
  wish.lit = true;
  const l = lanterns.get(wish.id);
  if (l) burst({ position: lanternPosition(l, _p), count: 40, color: [0xffd977, LANTERN_COLORS[wish.color].hex], speed: 14, size: 0.9, life: 1.4, gravity: -4 });
  playSfx('heart');
  emit('quest', { id: 'lightwish' });
}

function nearestReadable() {
  if (!state.player) return null;
  _chest.copy(state.player.position);
  _chest.y += PLAYER_TARGET_HEIGHT * 0.6;
  let best = LANTERN_READ_DIST;
  let found = null;
  for (const l of lanterns.values()) {
    if (isMuted(l.wish.pid)) continue;
    // Whoever is being read stays readable a little longer, so the card doesn't flicker at the edge.
    const dist = lanternPosition(l, _p).distanceTo(_chest) * (l === reading ? 0.72 : 1);
    if (dist >= best) continue;
    best = dist;
    found = l;
  }
  return found;
}

/** @param {number} px @param {number} py */
function lanternAtPoint(px, py) {
  const camera = state.camera;
  if (!camera) return null;
  let best = Infinity;
  let found = null;
  for (const l of lanterns.values()) {
    if (isMuted(l.wish.pid)) continue;
    lanternPosition(l, _p);
    const dist = _p.distanceTo(camera.position);
    _p.project(camera);
    if (_p.z > 1) continue;
    const dx = (_p.x * 0.5 + 0.5) * window.innerWidth - px;
    const dy = (0.5 - _p.y * 0.5) * window.innerHeight - py;
    const sizePx = (l.flight.scale * window.innerHeight) / dist;
    if (Math.hypot(dx, dy) > Math.max(TAP_RADIUS_PX, sizePx) || dist >= best) continue;
    best = dist;
    found = l;
  }
  return found;
}

function listenForTaps() {
  let x = 0;
  let y = 0;
  const onWorld = (/** @type {PointerEvent} */ e) => e.target === state.renderer?.domElement;
  window.addEventListener('pointerdown', (e) => {
    if (onWorld(e)) [x, y] = [e.clientX, e.clientY];
  });
  window.addEventListener('pointerup', (e) => {
    if (!onWorld(e) || state.gameState !== 'EXPLORING' || Math.hypot(e.clientX - x, e.clientY - y) > TAP_SLOP_PX) return;
    const l = lanternAtPoint(e.clientX, e.clientY);
    if (l) pinnedUntil = performance.now() + PINNED_MS;
    else pinnedUntil = 0;
    read(l);
  });
}

// ── Network ───────────────────────────────────────────────────

/** @param {Wish} wish @param {number[]} [from] */
function add(wish, from) {
  lanterns.set(wish.id, { wish, flight: planFlight(wish, from) });
}

/** @param {number[]} ids */
function drop(ids) {
  for (const id of ids) lanterns.delete(id);
  if (reading && !lanterns.has(reading.wish.id)) read(null);
  else writeInstances();
}

/** @param {{ lantern: Wish, by?: string, from?: number[] }} msg */
function onReleased({ lantern, by, from }) {
  const hands = from ? [from[0], from[1] + PLAYER_TARGET_HEIGHT + 2.5, from[2]] : undefined;
  add(lantern, hands);
  // The server drops the oldest past its cap without saying so.
  if (lanterns.size > CAPACITY - display.length) lanterns.delete(Math.min(...lanterns.keys()));
  writeInstances();
  if (hands) {
    const position = { x: hands[0], y: hands[1], z: hands[2] };
    burst({ position, count: 36, color: [0xffd977, LANTERN_COLORS[lantern.color].hex], speed: 7, size: 0.8, life: 1.8, gravity: -7, spread: 2 });
    playSfx('lantern', { position });
  }
  if (by && by === state.localPlayerId) {
    closeComposer();
    toast('There it goes. Your wish will be up there for a week', { kind: 'good', ms: 5000 });
    emit('quest', { id: 'lantern' });
  }
}

/** @param {{ id: number, hearts: number, by: string }} msg */
function onHearts({ id, hearts, by }) {
  const l = lanterns.get(id);
  if (!l) return;
  l.wish.hearts = hearts;
  if (by === state.localPlayerId) l.wish.lit = true;
  else if (l.wish.pid && l.wish.pid === state.wallet.pid) toast('Someone lit up your wish', { kind: 'good' });
  writeInstances();
  if (reading === l) showCard(l.wish);
}

function subscribe() {
  onNet('welcome', (msg) => {
    lanterns.clear();
    reading = null;
    hideWishCard();
    for (const wish of msg.lanterns ?? []) add(wish);
    setNextWishAt(msg.nextWishAt ?? 0);
    writeInstances();
  });
  onNet('lantern_new', onReleased);
  onNet('lantern_hearts', onHearts);
  onNet('lantern_gone', (msg) => drop(msg.ids));
  onNet('lantern_wait', (msg) => setNextWishAt(msg.nextWishAt));
  on('relations', () => {
    if (reading && isMuted(reading.wish.pid)) read(null);
    else writeInstances();
  });
}

// ── Lifecycle ─────────────────────────────────────────────────

function openStand() {
  openComposer((text, color) => sendNet({ type: 'lantern_release', text, color }));
}

export function initLanterns() {
  if (!state.scene) return;
  epoch = serverNow();
  const attribute = () => new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  attrs = { aOrbit: attribute(), aDrift: attribute(), aFrom: attribute(), aTint: attribute() };

  const groundY = groundHeightAt(LANTERN_STAND.x, LANTERN_STAND.z);
  createStand(groundY);
  plain = createPlainLanterns();
  halos = createHaloMesh();
  reflections = createReflectionMesh();
  state.scene.add(createPaperMesh(), halos, reflections);
  writeInstances();

  subscribe();
  listenForTaps();
  addInteractable({
    position: { x: LANTERN_STAND.x, y: groundY, z: LANTERN_STAND.z },
    radius: 13,
    label: 'Send up a wish',
    onInteract: openStand,
  });
  addInteractable({
    position: readingPosition,
    radius: LANTERN_READ_DIST * 1.6,
    label: 'Light it up',
    enabled: () => reading !== null && !reading.wish.lit && reading.wish.pid !== state.wallet.pid,
    onInteract: () => {
      if (!reading) return;
      light(reading.wish);
      showCard(reading.wish);
    },
  });
}

/** @param {number} delta */
export function updateLanterns(delta) {
  const now = serverNow();
  uniforms.uClock.value = (now / 1000) % CLOCK_WRAP;
  uniforms.uAge.value = (now - epoch) / 1000;
  uniforms.uNight.value = env.night;
  uniforms.uTime.value = env.shaderTime;
  const dark = env.night > 0.02;
  if (halos) halos.visible = dark;
  if (reflections) reflections.visible = dark;

  if (reading) lanternPosition(reading, readingPosition);
  sinceScan += delta;
  if (sinceScan < SCAN_SECONDS) return;
  sinceScan = 0;
  if (performance.now() > pinnedUntil && !isWishCardHovered()) read(nearestReadable());
}
