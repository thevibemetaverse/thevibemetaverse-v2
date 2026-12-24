// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from './utils.js';

/**
 * The sky whale's body: a humpback lofted from profile curves, its swimming
 * motion, and the garden growing on its back. In whale space +Z is the nose, +Y
 * the back and +X the left side. The same functions shape the mesh, move it in
 * the shader and tell riders where its back is.
 */

const NOSE_Z = 62;
export const BODY_LENGTH = 118;
/** Sideways curve of the spine, matching the loop it swims (it always turns right). */
const SPINE_BEND = 0.0026;
const FLUKE_HINGE_Z = -54;

/**
 * Body profile, nose to tail stock: [t, top, bottom, half width, squareness].
 * top/bottom are heights above and below the spine.
 */
const PROFILE = [
  [0.0, -2.0, -2.0, 0.0, 2.0],
  [0.012, 0.9, -5.0, 3.5, 2.0],
  [0.04, 2.3, -8.0, 6.0, 2.1],
  [0.09, 3.7, -11.0, 8.3, 2.2],
  [0.16, 5.5, -13.8, 10.3, 2.3],
  [0.25, 7.9, -15.8, 12.1, 2.4],
  [0.35, 10.1, -15.6, 13.2, 2.5],
  [0.46, 11.3, -13.6, 12.9, 2.5],
  [0.57, 11.2, -10.4, 11.0, 2.4],
  [0.67, 9.8, -7.3, 8.2, 2.2],
  [0.77, 7.6, -4.6, 5.3, 1.9],
  [0.86, 5.5, -2.7, 3.2, 1.75],
  [0.94, 3.9, -1.5, 1.9, 1.8],
  [1.0, 3.0, -0.8, 1.4, 2.0],
];
/** Height of the widest point between bottom (0) and top (1). */
const WAIST = 0.47;
const LUT_SIZE = 256;

/** Sampled against sqrt(t), which is what makes the nose round instead of pointed. */
const profileLut = buildProfileLut();

function buildProfileLut() {
  const lut = new Float32Array((LUT_SIZE + 1) * 4);
  const xs = PROFILE.map((p) => Math.sqrt(p[0]));
  for (let i = 0; i <= LUT_SIZE; i++) {
    const x = i / LUT_SIZE;
    let k = 0;
    while (k < xs.length - 2 && xs[k + 1] < x) k++;
    const h = xs[k + 1] - xs[k];
    const f = (x - xs[k]) / h;
    for (let c = 0; c < 4; c++) lut[i * 4 + c] = hermite(xs, k, c + 1, h, f);
  }
  return lut;
}

/** Cubic through the profile column `c`, on the segment starting at point k. */
function hermite(/** @type {number[]} */ xs, /** @type {number} */ k, /** @type {number} */ c, /** @type {number} */ h, /** @type {number} */ f) {
  const slope = (/** @type {number} */ i) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(xs.length - 1, i + 1);
    return (PROFILE[b][c] - PROFILE[a][c]) / (xs[b] - xs[a]);
  };
  const f2 = f * f;
  const f3 = f2 * f;
  return PROFILE[k][c] * (2 * f3 - 3 * f2 + 1) + slope(k) * h * (f3 - 2 * f2 + f) +
    PROFILE[k + 1][c] * (3 * f2 - 2 * f3) + slope(k + 1) * h * (f3 - f2);
}

const ring = { top: 0, bottom: 0, half: 0, power: 2, waist: 0 };

/** Cross-section at t (0 nose, 1 tail). Returns a shared object. @param {number} t */
export function sectionAt(t) {
  const x = Math.sqrt(Math.min(1, Math.max(0, t))) * LUT_SIZE;
  const i = Math.min(LUT_SIZE - 1, Math.floor(x));
  const f = x - i;
  const at = (/** @type {number} */ c) => profileLut[i * 4 + c] * (1 - f) + profileLut[i * 4 + 4 + c] * f;
  ring.top = at(0);
  ring.bottom = at(1);
  ring.half = Math.max(0.001, at(2));
  ring.power = at(3);
  ring.waist = ring.bottom + (ring.top - ring.bottom) * WAIST;
  return ring;
}

/** @param {number} z */
export function spineX(z) {
  return -SPINE_BEND * z * z;
}

// ── Swimming ──────────────────────────────────────────────────

/** Vertical offset of the body at z. Keep in step with SWIM_GLSL. @param {number} z @param {number} phase */
export function swimY(z, phase) {
  const tail = Math.min(1, Math.max(0, (30 - z) / 96));
  let y = (0.5 + 7.5 * tail * tail) * Math.sin(phase + 0.032 * z);
  const fluke = Math.max(0, FLUKE_HINGE_Z - z);
  y -= ((fluke * fluke) / (fluke + 5)) * 0.55 * Math.cos(phase + 0.032 * z);
  return y;
}

/** aFlap (with HAS_FINS): 0 on the body, ±1 at the fin tips. */
export const SWIM_GLSL = /* glsl */ `
  uniform float uPhase;
  #ifdef HAS_FINS
    attribute float aFlap;
  #endif
  float swimY(float z) {
    float tail = clamp((30.0 - z) / 96.0, 0.0, 1.0);
    float y = (0.5 + 7.5 * tail * tail) * sin(uPhase + 0.032 * z);
    float fluke = max(0.0, ${FLUKE_HINGE_Z.toFixed(1)} - z);
    return y - fluke * fluke / (fluke + 5.0) * 0.55 * cos(uPhase + 0.032 * z);
  }
  void swim(inout vec3 p, inout vec3 n) {
    float slope = swimY(p.z + 0.5) - swimY(p.z - 0.5);
    p.y += swimY(p.z);
    n.z -= slope * n.y;
  #ifdef HAS_FINS
    float reach = abs(aFlap);
    float beat = uPhase * 0.5 - reach * 1.3;
    p.y += sin(beat) * 9.0 * reach * reach;
    p.z -= cos(beat) * 2.5 * reach * reach;
    n.x -= sign(aFlap) * sin(beat) * 0.55 * reach * n.y;
  #endif
    n = normalize(n);
  }
`;

const WALKABLE_HALF = 0.88;

/**
 * Height of the whale's back in whale space, or -Infinity off its edges.
 * @param {number} x @param {number} z @param {number} phase
 */
export function backHeight(x, z, phase) {
  const t = (NOSE_Z - z) / BODY_LENGTH;
  if (t < 0.02 || t > 0.93) return -Infinity;
  const s = sectionAt(t);
  const u = Math.abs(x - spineX(z)) / s.half;
  if (u > WALKABLE_HALF) return -Infinity;
  return s.waist + (s.top - s.waist) * (1 - u ** s.power) ** (1 / s.power) + swimY(z, phase);
}

/**
 * Half width of the body where a horizontal line at height y meets it; 0 when it misses.
 * @param {number} y @param {number} z @param {number} phase
 */
export function flankHalfWidth(y, z, phase) {
  const t = (NOSE_Z - z) / BODY_LENGTH;
  if (t < 0 || t > 1) return 0;
  const s = sectionAt(t);
  const dy = y - swimY(z, phase) - s.waist;
  const v = Math.abs(dy) / (dy > 0 ? s.top - s.waist : s.waist - s.bottom);
  return v >= 1 ? 0 : s.half * (1 - v ** s.power) ** (1 / s.power);
}

// ── Geometry ──────────────────────────────────────────────────

const RINGS = 104;
const SEGMENTS = 64;

/** Point on the skin. angle 0 = left flank, π/2 = back, -π/2 = belly. */
function skinPoint(/** @type {number} */ t, /** @type {number} */ angle, /** @type {THREE.Vector3} */ out) {
  const s = sectionAt(t);
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const e = 2 / s.power;
  const z = NOSE_Z - t * BODY_LENGTH;
  let x = Math.sign(c) * Math.abs(c) ** e * s.half;
  let y = s.waist + Math.abs(n) ** e * (n > 0 ? s.top - s.waist : s.bottom - s.waist);

  // The lower jaw is wider than the slim upper one, with a crease at the lips.
  const head = 1 - THREE.MathUtils.smoothstep(t, 0.16, 0.27);
  const lip = mouthAngle(t);
  const fromLip = Math.asin(n) - lip;
  x *= 1 + head * (0.1 * (1 - THREE.MathUtils.smoothstep(fromLip, -0.1, 0.12)) - 0.13 * Math.exp(-(((fromLip - 0.16) / 0.16) ** 2)));
  // Splash guard in front of the blowhole.
  y += 0.9 * Math.exp(-(((t - 0.185) / 0.018) ** 2) - (((n > 0 ? c : 1) / 0.3) ** 2));
  return out.set(x + spineX(z), y, z);
}

/** Angle of the mouth line at t: it runs back from the nose, then drops below the eye. */
export function mouthAngle(/** @type {number} */ t) {
  return 0.12 - 1.1 * t - 9 * Math.max(0, t - 0.13) ** 1.5;
}

/**
 * aSkin: x = paleness (0 back … 1 belly), y = what it is (SKIN.*), z = glow.
 * uv: (t, belly → left → back → right → belly) on the body.
 */
const SKIN = { body: 0, fin: 1, bump: 2, eye: 3 };

/** Give a part the attributes the body shader needs. */
function finishPart(geo, { flap = () => 0, pale = () => 0, kind = SKIN.bump, glow = 0, uv }) {
  const pos = geo.getAttribute('position');
  const normal = geo.getAttribute('normal');
  const skin = new Float32Array(pos.count * 3);
  const flaps = new Float32Array(pos.count);
  const uvs = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(normal, i);
    skin.set([pale(p, n), kind, glow], i * 3);
    flaps[i] = flap(p);
    uvs.set(uv ? uv(p, i) : [0.3 + p.z * 0.004, 0.5 + p.x * 0.012], i * 2);
  }
  geo.setAttribute('aSkin', new THREE.BufferAttribute(skin, 3));
  geo.setAttribute('aFlap', new THREE.BufferAttribute(flaps, 1));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/** Grid of points → indexed geometry with smooth normals; columns wrap around when `closed`. */
export function gridGeometry(rows, cols, pointAt, closed) {
  const pos = new Float32Array((rows + 1) * (cols + 1) * 3);
  const index = [];
  const p = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      pointAt(r / rows, c / cols, p);
      p.toArray(pos, (r * (cols + 1) + c) * 3);
      if (r === rows || c === cols) continue;
      const a = r * (cols + 1) + c;
      const b = a + cols + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  if (closed) weldSeam(geo.getAttribute('normal'), rows, cols);
  return geo;
}

function weldSeam(normal, rows, cols) {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) {
    const first = r * (cols + 1);
    a.fromBufferAttribute(normal, first).add(b.fromBufferAttribute(normal, first + cols)).normalize();
    normal.setXYZ(first, a.x, a.y, a.z);
    normal.setXYZ(first + cols, a.x, a.y, a.z);
  }
}

function buildBody() {
  const geo = gridGeometry(RINGS, SEGMENTS, (r, c, p) => skinPoint(r * r, -Math.PI / 2 + c * Math.PI * 2, p), true);
  return finishPart(geo, {
    kind: SKIN.body,
    uv: (_p, i) => [(Math.floor(i / (SEGMENTS + 1)) / RINGS) ** 2, (i % (SEGMENTS + 1)) / SEGMENTS],
  });
}

/**
 * A fin as a loft of thin teardrop sections.
 * @param {(s: number) => { x: number, y: number, lead: number, trail: number, thick: number }} shape - s: 0 root … 1 tip
 */
function finGeometry(shape, { rows, side, flap }) {
  const cols = 14;
  const geo = gridGeometry(rows, cols, (s, c, p) => {
    const f = shape(s);
    const a = c * Math.PI * 2;
    const chord = 0.5 + 0.5 * Math.cos(a); // 1 leading edge, 0 trailing edge
    const y = Math.sin(a) * f.thick * (0.35 + 0.65 * Math.sqrt(chord));
    p.set(side * f.x, f.y + y, f.trail + (f.lead - f.trail) * chord);
    p.x += spineX(p.z);
  }, true);
  if (side < 0) flipWinding(geo);
  return finishPart(geo, {
    kind: SKIN.fin,
    flap: flap ? (p) => side * flap(Math.abs(p.x - spineX(p.z))) : undefined,
    pale: (_p, n) => 0.5 - 0.5 * n.y,
  });
}

function flipWinding(geo) {
  const index = geo.getIndex();
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  const n = geo.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
}

const PEC_ROOT_X = 9;
const PEC_SPAN = 36;

/** Long wing-like flippers with a knobbly leading edge: the humpback's signature. */
function pectoral(s) {
  const knobs = 0.55 * Math.abs(Math.sin(s * Math.PI * 7)) * (1 - s * 0.4);
  const width = 11 * (1 - s) ** 0.42 * (0.75 + 0.45 * Math.sin(Math.min(1, s * 1.5) * Math.PI)) * 0.78 + 0.3;
  const mid = 25 - 9 * s - 15 * s * s;
  return {
    x: PEC_ROOT_X + PEC_SPAN * s * (1 - 0.06 * s),
    y: -7.5 - 7 * s + 5 * s * s,
    lead: mid + width * 0.5 + knobs,
    trail: mid - width * 0.5,
    thick: 1.35 * (1 - s) ** 0.6 + 0.12,
  };
}

function fluke(s) {
  const serration = 0.3 * Math.sin(s * 40) * s * (1 - s);
  const lead = -48.5 - 23 * s ** 1.7;
  return {
    x: 25 * s * (1 - 0.08 * s * s),
    y: 1.1 + 1.6 * s * s,
    lead,
    trail: Math.min(lead - 0.25, -58.6 - 10.5 * s ** 0.62 - 3.4 * s ** 4 + serration),
    thick: 1.5 * (1 - s) ** 0.8 + 0.1,
  };
}

function buildDorsal() {
  const base = sectionAt(0.7).top;
  const geo = gridGeometry(8, 12, (h, c, p) => {
    const a = c * Math.PI * 2;
    const chord = 0.5 + 0.5 * Math.cos(a);
    const length = 13 * (1 - h) ** 0.9;
    const z = -21 - 5.5 * h ** 1.3 + length * (chord - 0.35);
    p.set(Math.sin(a) * 1.7 * (1 - h) ** 0.7 + spineX(z), base - 1.9 + 4.9 * h, z);
  }, true);
  flipWinding(geo);
  return finishPart(geo, { kind: SKIN.fin });
}

/** Skin position + outward normal, for sticking things onto the body. */
function skinFrame(t, angle) {
  const p = skinPoint(t, angle, new THREE.Vector3());
  const du = skinPoint(t + 0.004, angle, new THREE.Vector3()).sub(p);
  const dv = skinPoint(t, angle + 0.02, new THREE.Vector3()).sub(p);
  const n = dv.cross(du).negate().normalize();
  const centre = new THREE.Vector3(spineX(p.z), 0, p.z);
  if (n.dot(centre.sub(p)) > 0) n.negate();
  return { p, n };
}

const UP = new THREE.Vector3(0, 1, 0);

/** Stand a part up on the skin along its normal. */
function plant(geo, { p, n }, scale, sink = 0) {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, n);
  const m = new THREE.Matrix4().compose(p.clone().addScaledVector(n, -sink), q, new THREE.Vector3().setScalar(scale));
  return geo.clone().applyMatrix4(m);
}

/** Bumps along the snout and jaw, each with a sensory hair in life and a small light here. */
function buildTubercles() {
  const dome = new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  const rows = [
    ...[0.03, 0.055, 0.08, 0.105, 0.13, 0.155].map((t) => [t, Math.PI / 2]),
    ...[0.022, 0.045, 0.068, 0.092, 0.118, 0.145].flatMap((t) => [[t, 0.85], [t, Math.PI - 0.85]]),
    ...[0.03, 0.055, 0.08, 0.105, 0.135].flatMap((t) => [[t, 0.42], [t, Math.PI - 0.42]]),
    ...[0.02, 0.042, 0.064, 0.088, 0.112, 0.14, 0.17].flatMap((t) => [[t, -0.3 - t], [t, Math.PI + 0.3 + t]]),
  ];
  return rows.map(([t, a], i) => {
    const size = 0.36 + 0.2 * ((i * 0.618) % 1) + t;
    const onJaw = Math.sin(a) < 0;
    return finishPart(plant(dome, skinFrame(t, a), size, size * 0.3), { kind: SKIN.bump, glow: 1, pale: () => (onJaw ? 0.75 : 0) });
  });
}

const EYE_T = 0.212;
const EYE_ANGLE = -0.16;

/** A dark, wet, kindly eye on each side, under a soft brow. */
function buildEyes() {
  return [EYE_ANGLE, Math.PI - EYE_ANGLE].flatMap((a) => {
    const frame = skinFrame(EYE_T, a);
    const ball = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const lid = new THREE.TorusGeometry(1.12, 0.3, 7, 20).rotateX(Math.PI / 2);
    return [
      finishPart(plant(ball, frame, 1.05, 0.42), { kind: SKIN.eye, uv: (_p, i) => [Math.floor(i / 17) / 10, 0] }),
      finishPart(plant(lid, frame, 1.05, 0.12), { kind: SKIN.bump }),
    ];
  });
}

/** Barnacle clusters where they gather in life: chin, flipper roots, the edges of the garden. */
function buildBarnacles() {
  const rand = seededRandom(77);
  const cone = new THREE.CylinderGeometry(0.45, 1, 0.9, 6, 1, true).translate(0, 0.35, 0);
  const clusters = [[0.05, -1.1, 7], [0.09, Math.PI + 0.9, 6], [0.3, 0.75, 9], [0.62, 2.35, 8], [0.2, 2.0, 5], [0.7, 0.9, 6]];
  const parts = [];
  for (const [t, a, count] of clusters) {
    for (let i = 0; i < count; i++) {
      const frame = skinFrame(t + (rand() - 0.5) * 0.045, a + (rand() - 0.5) * 0.32);
      parts.push(finishPart(plant(cone, frame, 0.3 + rand() * 0.5), { kind: SKIN.bump, pale: () => 1 }));
    }
  }
  return parts;
}

/** The whole animal as one geometry (~18k triangles). */
export function buildWhaleGeometry() {
  const pecFlap = (/** @type {number} */ x) => THREE.MathUtils.clamp((x - PEC_ROOT_X - 2) / PEC_SPAN, 0, 1);
  const parts = [
    buildBody(),
    finGeometry(pectoral, { rows: 42, side: 1, flap: pecFlap }),
    finGeometry(pectoral, { rows: 42, side: -1, flap: pecFlap }),
    finGeometry(fluke, { rows: 26, side: 1 }),
    finGeometry(fluke, { rows: 26, side: -1 }),
    buildDorsal(),
    ...buildTubercles(),
    ...buildEyes(),
    ...buildBarnacles(),
  ];
  const merged = mergeGeometries(parts);
  // Generous: the swim moves the tail well outside the rest pose.
  merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 92);
  return merged;
}

/** Where mist trails start, in whale space (rest pose), with their flap weight. */
export const TRAIL_POINTS = [
  { p: tipOf(pectoral, 1), flap: 1 },
  { p: tipOf(pectoral, -1), flap: -1 },
  { p: tipOf(fluke, 1), flap: 0 },
  { p: tipOf(fluke, -1), flap: 0 },
];

function tipOf(shape, side) {
  const f = shape(1);
  return new THREE.Vector3(side * f.x + spineX(f.trail), f.y, f.trail);
}

/** Same motion as the shader's fin beat, for the trails. @param {number} flap @param {number} phase */
export function flapY(flap, phase) {
  const reach = Math.abs(flap);
  return Math.sin(phase * 0.5 - reach * 1.3) * 9 * reach * reach;
}

export const BLOWHOLE = skinPoint(0.205, Math.PI / 2, new THREE.Vector3()).clone();

/** Rest-pose height of the back at (x offset from spine, z). For planting the garden. */
export function restBackHeight(/** @type {number} */ dx, /** @type {number} */ z) {
  const s = sectionAt((NOSE_Z - z) / BODY_LENGTH);
  const u = Math.min(0.999, Math.abs(dx) / s.half);
  return s.waist + (s.top - s.waist) * (1 - u ** s.power) ** (1 / s.power);
}
