// @ts-check
/**
 * What people left in the Green: a stone court the grass is taking back, a bench under the old tree, and the first
 * mast, two pylons with wires strung between them. The mast is dark. Hold a signal beside it and the lowest wires
 * wake; it takes a crowd to wake them all. Everyone sees everyone's signal, so nothing extra is sent.
 *
 * Bus: `mast:power { power }` when the whole curtain lights or goes dark.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { emit, on } from './bus.js';
import { env } from './env.js';
import { addBox, addCylinder } from './physics.js';
import { seededRandom } from './utils.js';
import { ZONES } from './constants.js';
import { FIRST_MAST, OLD_TREE } from './green-places.js';
import { terrainHeight, paintShade } from './terrain.js';
import { material } from './materials.js';
import { LOAD_GLSL, loadUniforms } from './load-field.js';
import { AIR_GLSL } from './air.js';
import { palette } from './sky.js';

const PYLON = { height: 122, gap: 19 };
const WIRES = 34;
/** Signals it takes to light the whole curtain, and how near they must stand. */
const CROWD = 8;
const NEAR = FIRST_MAST.r + 6;

const wires = {
  uPower: { value: 0 },
  uSway: { value: 0 },
  uDark: { value: palette.cloudShade },
};
let wanted = 0;
let power = 0;
let signalling = false;
let whole = false;

/** 0 dark, 1 every wire alight. Features may hold it up; the signals beside it add to it. */
export function setMastPower(/** @type {number} */ level) {
  wanted = Math.min(1, Math.max(0, level));
}

export function initGreen() {
  layCourt();
  raiseMast();
  placeBench();
  on('broadcast:start', () => { signalling = true; });
  on('broadcast:stop', () => { signalling = false; });
}

const near = (/** @type {{ x: number, z: number }} */ p) => Math.hypot(p.x - FIRST_MAST.x, p.z - FIRST_MAST.z) < NEAR;

export function updateGreen(/** @type {number} */ delta) {
  let signals = signalling && state.player && near(state.player.position) ? 1 : 0;
  for (const r of state.remotePlayers.values()) if (r.avatar?.emote?.id === 'broadcast' && near(r.group.position)) signals++;
  const goal = Math.max(wanted, Math.min(1, signals / CROWD));
  power += (goal - power) * (1 - Math.exp(-delta * (goal > power ? 1.1 : 0.45)));
  wires.uPower.value = power < 0.002 ? 0 : power;
  wires.uSway.value = env.shaderTime;
  if (whole !== power > 0.93) {
    whole = !whole;
    emit('mast:power', { power: whole ? 1 : 0 });
  }
}

/** A box with its edges knocked off, so stone catches light along them. */
function block(/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ d, worn = 0.18) {
  const s = new THREE.Shape();
  const x = w / 2 - worn;
  const z = d / 2 - worn;
  s.moveTo(-x, -z);
  s.lineTo(x, -z);
  s.lineTo(x, z);
  s.lineTo(-x, z);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - worn, bevelEnabled: true, bevelSize: worn, bevelThickness: worn, bevelSegments: 1, bevelOffset: 0 });
  g.rotateX(-Math.PI / 2).deleteAttribute('uv');
  return g;
}

function addMesh(/** @type {string} */ name, /** @type {THREE.BufferGeometry[]} */ parts, /** @type {THREE.Material} */ mat) {
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(parts)), mat);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  state.scene?.add(mesh);
  return mesh;
}

/** Rings of flagstones around an empty middle, heaved by roots, with gaps where some were taken. */
function layCourt() {
  const { x: cx, z: cz } = ZONES.PLAZA;
  const rand = seededRandom(61);
  const parts = [];
  for (const [r, n, w, d] of [[4.6, 8, 3.1, 3], [8.7, 13, 3.8, 3.7], [13.2, 18, 4.2, 3.9]]) {
    for (let i = 0; i < n; i++) {
      if (rand() < 0.16 + r * 0.012) continue;
      const a = (i / n) * Math.PI * 2 + r;
      parts.push(block(w * (0.86 + rand() * 0.14), 0.5, d * (0.88 + rand() * 0.12), 0.1)
        .rotateX((rand() - 0.5) * 0.05).rotateZ((rand() - 0.5) * 0.05).rotateY(-a + Math.PI / 2)
        .translate(cx + Math.cos(a) * r, -0.3 + rand() * 0.12, cz + Math.sin(a) * r));
    }
  }
  // The rim: low curved seats, broken where paths come in.
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    const [x, z] = [cx + Math.cos(a) * 20.5, cz + Math.sin(a) * 20.5];
    const gate = [-Math.PI / 2, Math.PI / 2, 2.85, -0.15].some((g) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.24);
    if (gate || rand() < 0.2) continue;
    const h = 1.5 + rand() * 0.5;
    const sunk = rand() ** 3 * 0.9;
    parts.push(block(5.3, h, 2, 0.16).rotateZ((rand() - 0.5) * 0.07).rotateY(-a + Math.PI / 2).translate(x, -0.2 - sunk, z));
    addCylinder({ x, z, r: 2, minY: -2, maxY: h - 0.2 - sunk });
    paintShade(x, z, 4, 0.35);
  }
  addMesh('court', parts, material('concrete', { tint: 0xe6dcc8 }));
}

/** Out under the old tree, facing everything. */
function placeBench() {
  const x = OLD_TREE.x - 8;
  const z = OLD_TREE.z - 9;
  const y = terrainHeight(x, z);
  const parts = [block(8, 0.7, 2.3, 0.14).translate(0, 1.7, 0), block(1.3, 2.6, 1.9).translate(-2.7, -0.7, 0), block(1.3, 2.6, 1.9).translate(2.7, -0.7, 0)];
  const bench = addMesh('bench', parts, material('rock', { tint: 0xe0dacb }));
  bench.position.set(x, y, z);
  bench.rotation.y = 0.55;
  addCylinder({ x, z, r: 2.6, minY: y - 2, maxY: y + 2.4 });
  paintShade(x, z, 5, 0.35);
}

function raiseMast() {
  const { x, z } = FIRST_MAST;
  const { height, gap } = PYLON;
  const concrete = [];
  const steel = [];
  for (const side of [-1, 1]) {
    // A blade of concrete, thick across the wires, thin along them, leaning out against their pull.
    const blade = new THREE.CylinderGeometry(1.5, 4.6, height, 4, 12).rotateY(Math.PI / 4).scale(1.35, 1, 0.62).toNonIndexed();
    blade.computeVertexNormals();
    blade.deleteAttribute('uv');
    blade.translate(0, height / 2 - 1, 0).rotateX(side * 0.022).translate(x, 0, z + side * gap);
    concrete.push(blade);
    concrete.push(block(15, 3.4, 9, 0.4).toNonIndexed().translate(x, -1.4, z + side * gap));
    for (let i = 0; i < 9; i++) {
      const y = 14 + i * 12;
      const w = 7.2 - i * 0.55;
      steel.push(new THREE.BoxGeometry(w, 0.7, 4.6 - i * 0.3).translate(x, y, z + side * (gap + y * 0.022)));
    }
    steel.push(new THREE.CylinderGeometry(0.16, 0.3, 14, 6).translate(x, height + 5, z + side * (gap + 2.6)));
    // Rungs, for whoever used to look after it.
    for (let i = 0; i < 40; i++) steel.push(new THREE.BoxGeometry(1.5, 0.16, 0.16).translate(x + 5.4 - i * 0.085, 5 + i * 2.4, z + side * (gap + 0.3)));
    // Stays, down to blocks in the grass.
    for (const dx of [-1, 1]) {
      const foot = new THREE.Vector3(x + dx * 20, 0.8, z + side * (gap + 7));
      const top = new THREE.Vector3(x, height * 0.72, z + side * (gap + 1.8));
      steel.push(cable(top, foot, 0.13));
      concrete.push(block(3.4, 2.4, 3.4, 0.25).toNonIndexed().translate(foot.x, -0.9, foot.z));
      addCylinder({ x: foot.x, z: foot.z, r: 1.7, minY: -2, maxY: 1.5 });
    }
    addBox({ minX: x - 7.5, maxX: x + 7.5, minZ: z + side * gap - 4.5, maxZ: z + side * gap + 4.5, minY: -2, maxY: 2 });
    addBox({ minX: x - 5, maxX: x + 5, minZ: z + side * gap - 2.4, maxZ: z + side * gap + 2.4, minY: -2, maxY: height });
    paintShade(x, z + side * gap, 15, 0.5);
  }
  // Eight worn slabs in an arc in front of it, each with room for one person.
  for (let i = 0; i < CROWD; i++) {
    const a = Math.PI - 1.25 + (i / (CROWD - 1)) * 2.5;
    concrete.push(block(3.6, 0.8, 3.6, 0.14).toNonIndexed().rotateY(-a).translate(x + Math.cos(a) * 19, -0.35, z + Math.sin(a) * 19));
  }
  for (const g of steel) if (g.attributes.uv) g.deleteAttribute('uv');
  addMesh('mast', concrete, material('concrete', { tint: 0xcfc8ba, scale: 1.6 }));
  addMesh('mast-steel', steel.map((g) => (g.index ? g.toNonIndexed() : g)), material('steel', { tint: 0x8d7f74 }));
  state.scene?.add(curtain());
}

function cable(/** @type {THREE.Vector3} */ a, /** @type {THREE.Vector3} */ b, /** @type {number} */ r) {
  const l = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, l, 4, 1, true);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyQuaternion(turn).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** Sagging wires, drawn as ribbons that never get thinner than a pixel; they fade instead. */
function curtain() {
  const steps = 16;
  const ribbon = [];
  const index = [];
  for (let i = 0; i <= steps; i++) ribbon.push(i / steps, -1, 0, i / steps, 1, 0);
  for (let i = 0; i < steps; i++) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(ribbon, 3));
  geo.setIndex(index);
  geo.setAttribute('aWire', new THREE.InstancedBufferAttribute(Float32Array.from({ length: WIRES }, (_, i) => i), 1));
  geo.instanceCount = WIRES;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(FIRST_MAST.x, PYLON.height / 2, FIRST_MAST.z), PYLON.height * 0.7);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    name: 'Wires', transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...loadUniforms(), ...wires },
    vertexShader: /* glsl */ `
      attribute float aWire;
      uniform float uPower, uSway;
      varying vec2 vWire;
      varying float vThin;
      varying vec3 vRay;
      varying vec2 vXz;
      void main() {
        float t = position.x;
        float y = 12.0 + aWire * ${((PYLON.height - 18) / (WIRES - 1)).toFixed(3)};
        float half_ = ${PYLON.gap.toFixed(1)} + y * 0.022 - 0.8;
        float sag = 4.0 * t * (1.0 - t);
        vec3 p = vec3(${FIRST_MAST.x.toFixed(1)}, y - sag * 1.5, ${FIRST_MAST.z.toFixed(1)} + (t * 2.0 - 1.0) * half_);
        p.x += sag * sin(uSway * 0.8 + aWire * 0.7) * 0.22;
        vec3 ray = p - cameraPosition;
        float away = length(ray);
        float wide = max(0.09, away * 0.0014);
        vThin = min(1.0, 0.09 / wide + 0.12);
        p.xy += normalize(vec2(-ray.y, ray.x) + 1e-5) * position.y * wide;
        vWire = vec2(t, aWire / ${WIRES}.0);
        vRay = ray;
        vXz = p.xz;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec4 uAtmos[4];
      uniform vec3 uDark;
      uniform float uPower, uSway;
      varying vec2 vWire;
      varying float vThin;
      varying vec3 vRay;
      varying vec2 vXz;
      ${LOAD_GLSL}
      ${AIR_GLSL}
      void main() {
        if (loadedAt(vXz) < 0.0) discard;
        // Wires wake from the ground up; the topmost one is still making up its mind.
        float lit = smoothstep(0.0, 0.03, uPower - vWire.y);
        float edge = exp(-abs(uPower - vWire.y) * 40.0) * step(0.01, uPower);
        float pulse = 0.72 + 0.28 * sin(vWire.x * 21.0 - uSway * 5.0 + vWire.y * 17.0);
        float stutter = step(0.5, fract(sin(floor(uSway * 14.0) + vWire.y * 91.0) * 4375.5)) * edge;
        float glow = max(lit * pulse, stutter * 0.6);
        vec3 c = mix(uDark * 0.12, airColor(normalize(vRay)), airAmount(vRay));
        c += vec3(1.0, 0.62, 0.3) * glow * 7.0;
        gl_FragColor = vec4(c, max(vThin * 0.9, min(glow, 1.0)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.name = 'mast-wires';
  mesh.renderOrder = 3;
  return mesh;
}
