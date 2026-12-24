// @ts-check
/** Everything you can see of the Sky Race: the gate, its leaderboard, the rings and the pointer. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { addCylinder } from './physics.js';
import { GATE, MEDALS, RINGS, RING_RADIUS } from '../shared/race-course.js';
import { crystal, gradient, mergeParts, part, place, roughen } from './sky-island-geometry.js';
import { OUTPUT_GLSL, createGlowMaterial, effectMaterial } from './sky-island-fx.js';

/** Heading of the first stretch; the gate stands square to it. */
export const START_YAW = Math.atan2(RINGS[0].x - GATE.x, RINGS[0].z - GATE.z);
const GATE_RADIUS = RING_RADIUS + 1.6;
const BOARD = { side: -22, forward: 2, width: 14.5, height: 16.3, bottom: 3.6 };

const alongX = Math.cos(START_YAW);
const alongZ = -Math.sin(START_YAW);
const forwardX = Math.sin(START_YAW);
const forwardZ = Math.cos(START_YAW);

// ── Gate ──

function gateGeometry() {
  const stone = gradient(0xb8a2a8, 0xf6e3c8, -2, 14);
  const ring = roughen(new THREE.TorusGeometry(GATE_RADIUS + 1, 1.5, 8, 44), 0.3, 0.45, 2);
  const parts = [
    part(ring.translate(0, GATE.y, 0), stone, { soft: 0.3, glow: 0.08 }),
    part(new THREE.TorusGeometry(GATE_RADIUS - 0.5, 0.5, 8, 64).translate(0, GATE.y, 0), 0xffa64a, { glow: 1 }),
  ];
  // Inlaid arrowheads chase round the stone, both faces.
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2;
    const stud = new THREE.OctahedronGeometry(0.75, 0).scale(0.7, 1.3, 1).translate(GATE_RADIUS + 1, 0, 0).scale(1, 1, 2.6).rotateZ(angle);
    parts.push(part(stud.translate(0, GATE.y, 0), 0xffcf70, { soft: 0, glow: 0.8 }));
  }
  // Checkered start line, flush with the lawn.
  for (let i = 0; i < 20; i++) {
    const tile = new THREE.BoxGeometry(2, 0.12, 2).translate((i % 10) * 2 - 9, 0.16, i < 10 ? -1 : 1);
    parts.push(part(tile, (i + (i < 10 ? 0 : 1)) % 2 ? 0x2a2438 : 0xf4ead8, { soft: 0 }));
  }
  for (const side of [-1, 1]) {
    const plinth = roughen(new THREE.CylinderGeometry(2.4, 3.2, 5, 8, 2).translate(side * 10.6, 1.6, 0), 0.4, 0.4, side);
    parts.push(part(plinth, stone, { soft: 0.2 }));
    for (const [k, [angle, length, broad]] of [[0.98, 15, 1.7], [1.3, 12, 1.5], [1.62, 9, 1.3]].entries()) {
      const feather = new THREE.OctahedronGeometry(1, 2).scale(broad, length / 2, 0.45).translate(0, length / 2 - 0.6, 0);
      const swept = feather.rotateZ(-side * angle).translate(side * (GATE_RADIUS * 0.74 + k * 1.1), GATE.y + GATE_RADIUS * 0.78 - k * 1.5, -k * 0.35);
      parts.push(part(swept, [0xffd9a0, 0xffa877, 0xff7a5c][k], { soft: 0.4, glow: 0.5 }));
    }
  }
  const crown = crystal(5.5, 1.2, 0xffc46b);
  parts.push(place(crown, 0, GATE.y + GATE_RADIUS + 1.4, 0));

  // Leaderboard frame.
  const { side, forward, width, height, bottom } = BOARD;
  const mid = bottom + height / 2;
  const frame = [
    new THREE.BoxGeometry(width + 1.6, 0.9, 1.2).translate(0, bottom + height + 0.4, 0),
    new THREE.BoxGeometry(width + 1.6, 0.9, 1.2).translate(0, bottom - 0.4, 0),
    new THREE.BoxGeometry(0.9, height, 1.2).translate(-width / 2 - 0.4, mid, 0),
    new THREE.BoxGeometry(0.9, height, 1.2).translate(width / 2 + 0.4, mid, 0),
    new THREE.BoxGeometry(1.1, bottom + 1, 0.9).translate(-width / 2 + 1.5, bottom / 2 - 0.6, 0),
    new THREE.BoxGeometry(1.1, bottom + 1, 0.9).translate(width / 2 - 1.5, bottom / 2 - 0.6, 0),
    new THREE.BoxGeometry(width, height, 0.4).translate(0, mid, -0.3),
  ].map((g) => part(g, 0x8a5b3f, { soft: 0 }));
  for (const g of frame) parts.push(place(g, side, 0, forward, 0));
  return mergeParts(parts);
}

// ── Signs ──

const FONT = "ui-rounded, 'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Quicksand, Nunito, 'Segoe UI', system-ui, sans-serif";
const MEDAL_COLORS = { gold: '#ffd977', silver: '#d9e2f2', bronze: '#e6a06f' };
const PAGE = { width: 640, height: 720 };

/** @param {number} ms */
export function formatTime(ms) {
  const cs = Math.floor(ms / 10);
  const seconds = Math.floor(cs / 100);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

/** @type {CanvasRenderingContext2D | null} */
let page = null;
/** @type {THREE.CanvasTexture | null} */
let pageTexture = null;

function text(/** @type {string} */ value, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size, fill = '#fff6ee', align = 'left', weight = 700, maxWidth = 0) {
  if (!page) return;
  page.font = `${weight} ${size}px ${FONT}`;
  page.fillStyle = fill;
  page.textAlign = /** @type {CanvasTextAlign} */ (align);
  while (maxWidth && value.length > 2 && page.measureText(value).width > maxWidth) value = `${value.slice(0, -2)}…`;
  page.fillText(value, x, y);
}

/**
 * Repaint the billboard. Call only when the numbers change.
 * @param {{ daily: { pid: string, name: string, ms: number }[], allTime: { pid: string, name: string, ms: number }[], best: number, pid: string }} o
 */
export function drawLeaderboard({ daily, allTime, best, pid }) {
  if (!page || !pageTexture) return;
  const { width, height } = PAGE;
  const sky = page.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#2b1f52');
  sky.addColorStop(1, '#171029');
  page.fillStyle = sky;
  page.fillRect(0, 0, width, height);
  text('Sky Race', 40, 88, 62, '#ffd977', 'left', 800);
  text('Fastest today', width - 40, 84, 26, 'rgba(255,246,238,0.7)', 'right', 600);
  page.fillStyle = 'rgba(255,236,220,0.18)';
  page.fillRect(40, 112, width - 80, 2);

  for (let i = 0; i < 5; i++) {
    const y = 176 + i * 70;
    const row = daily[i];
    if (row && row.pid === pid) {
      page.fillStyle = 'rgba(255,157,108,0.24)';
      page.beginPath();
      page.roundRect(26, y - 45, width - 52, 62, 16);
      page.fill();
    }
    text(String(i + 1), 44, y, 34, i === 0 ? '#ffd977' : 'rgba(255,246,238,0.55)');
    text(row ? row.name : 'Open', 96, y, 36, row ? '#fff6ee' : 'rgba(255,246,238,0.3)', 'left', row ? 700 : 500, 330);
    if (row) text(formatTime(row.ms), width - 44, y, 36, i === 0 ? '#ffd977' : '#fff6ee', 'right');
  }
  page.fillStyle = 'rgba(255,236,220,0.18)';
  page.fillRect(40, 506, width - 80, 2);
  text('All time', 44, 556, 28, 'rgba(255,246,238,0.7)', 'left', 600);
  text(allTime[0] ? `${allTime[0].name}  ${formatTime(allTime[0].ms)}` : 'Nobody yet', width - 44, 556, 30, '#fff6ee', 'right', 700, 400);
  text('Your best', 44, 606, 28, 'rgba(255,246,238,0.7)', 'left', 600);
  text(best ? formatTime(best) : 'Not flown yet', width - 44, 606, 30, best ? '#ff9d6c' : 'rgba(255,246,238,0.6)', 'right');
  MEDALS.forEach((m, i) => {
    const x = 44 + i * 196;
    page.fillStyle = MEDAL_COLORS[/** @type {keyof typeof MEDAL_COLORS} */ (m.id)];
    page.beginPath();
    page.arc(x + 14, 664, 14, 0, Math.PI * 2);
    page.fill();
    text(`${formatTime(m.ms).slice(0, -3)}`, x + 40, 675, 30, 'rgba(255,246,238,0.85)', 'left', 600);
  });
  pageTexture.needsUpdate = true;
}

function createPage() {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE.width;
  canvas.height = PAGE.height;
  page = canvas.getContext('2d');
  pageTexture = new THREE.CanvasTexture(canvas);
  pageTexture.colorSpace = THREE.SRGBColorSpace;
  pageTexture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.width, BOARD.height), new THREE.MeshBasicMaterial({ map: pageTexture }));
  mesh.position.set(BOARD.side, BOARD.bottom + BOARD.height / 2, BOARD.forward + 0.05);
  return mesh;
}

/** Gate, start line and billboard, standing at the start. */
export function createGate() {
  const gate = new THREE.Group();
  gate.name = 'race-gate';
  gate.position.set(GATE.x, 0, GATE.z);
  gate.rotation.y = START_YAW;
  const mesh = new THREE.Mesh(gateGeometry(), createGlowMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  gate.add(mesh, createPage());
  gate.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  state.scene?.add(gate);
  for (const side of [-1, 1]) {
    addCylinder({ x: GATE.x + alongX * 11.6 * side, z: GATE.z + alongZ * 11.6 * side, r: 2.2, minY: 0, maxY: 30 });
  }
  for (const offset of [-6, 0, 6]) {
    const side = BOARD.side + offset;
    addCylinder({
      x: GATE.x + alongX * side + forwardX * BOARD.forward, z: GATE.z + alongZ * side + forwardZ * BOARD.forward,
      r: 2.4, minY: 0, maxY: BOARD.bottom + BOARD.height,
    });
  }
}

// ── Rings ──

/** How a ring looks: 0 hidden, then these. */
export const RING_LOOK = Object.freeze({ PREVIEW: 0.3, LATER: 0.45, NEXT: 1 });

/** @type {THREE.InstancedBufferAttribute | null} */
let ringState = null;
const look = RINGS.map(() => ({ shown: 0, goal: 0, passed: -1 }));

/** All rings in one draw. Per instance: how lit it is, and progress of its "flown through" burst. */
export function createRings() {
  const torus = new THREE.TorusGeometry(RING_RADIUS, 0.62, 8, 56);
  const halo = new THREE.RingGeometry(RING_RADIUS * 0.05, RING_RADIUS - 0.3, 56, 1);
  for (const [geo, disc] of /** @type {const} */ ([[torus, 0], [halo, 1]])) {
    geo.setAttribute('aDisc', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(disc), 1));
  }
  const geometry = mergeGeometries([torus, halo]);
  ringState = new THREE.InstancedBufferAttribute(new Float32Array(RINGS.length * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aState', ringState);
  const rings = new THREE.InstancedMesh(geometry, effectMaterial({
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aDisc;
      attribute vec2 aState;
      varying vec3 vLocal;
      varying float vDisc, vLit, vPassed, vFacing;
      #include <fog_pars_vertex>
      void main() {
        vLocal = position;
        vDisc = aDisc;
        vLit = aState.x;
        vPassed = aState.y;
        if (vLit <= 0.001 && vPassed <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec3 p = position * (1.0 + vPassed * 0.9);
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vFacing = abs(dot(normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal), normalize(mvPosition.xyz)));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying vec3 vLocal;
      varying float vDisc, vLit, vPassed, vFacing;
      #include <fog_pars_fragment>
      void main() {
        float next = smoothstep(0.6, 1.0, vLit);
        float r = length(vLocal.xy) / ${RING_RADIUS.toFixed(1)};
        float a = atan(vLocal.y, vLocal.x);
        vec3 calm = vec3(0.3, 0.95, 1.7);
        vec3 hot = vec3(2.1, 0.95, 0.28);
        vec3 c = mix(calm, hot, next);
        float alpha;
        if (vDisc > 0.5) {
          // Ripples fall into the middle of the ring you want.
          float wave = pow(0.5 + 0.5 * sin(r * 16.0 + uTime * 6.0), 4.0);
          alpha = (0.05 + 0.2 * wave * r) * r * next + 0.03 * vLit;
        } else {
          float chase = pow(0.5 + 0.5 * sin(a * 3.0 - uTime * 5.0), 6.0);
          c += chase * next * vec3(1.3, 1.0, 0.7);
          // A tube of light: bright filament, soft falloff toward the edges.
          float filament = pow(vFacing, 3.0);
          c = mix(c, c * 1.5 + 0.35, filament);
          alpha = mix(vLit * (0.25 + 0.75 * filament) * (0.7 + 0.5 * chase), 0.55 + 0.45 * filament, next);
        }
        float burst = step(0.0001, vPassed);
        c = mix(c, vec3(2.4, 2.0, 1.3), burst);
        alpha = mix(alpha, (1.0 - vPassed) * (vDisc > 0.5 ? 0.35 : 1.0), burst);
        gl_FragColor = vec4(c * mix(1.0, 0.85, uNight), alpha);
        ${OUTPUT_GLSL}
      }
    `,
  }), RINGS.length);
  const o = new THREE.Object3D();
  RINGS.forEach((ring, i) => {
    const before = i ? RINGS[i - 1] : GATE;
    const after = RINGS[Math.min(i + 1, RINGS.length - 1)];
    o.position.set(ring.x, ring.y, ring.z);
    o.lookAt(ring.x + after.x - before.x, ring.y + after.y - before.y, ring.z + after.z - before.z);
    o.updateMatrix();
    rings.setMatrixAt(i, o.matrix);
  });
  rings.computeBoundingSphere();
  rings.name = 'race-rings';
  rings.renderOrder = 3;
  state.scene?.add(rings);
}

/** @param {number} i @param {number} goal - one of RING_LOOK, or 0 to hide */
export function lightRing(i, goal) {
  look[i].goal = goal;
}

export function popRing(/** @type {number} */ i) {
  look[i].goal = 0;
  look[i].shown = 0;
  look[i].passed = 0.001;
}

function updateRings(/** @type {number} */ delta) {
  if (!ringState) return;
  let changed = false;
  for (let i = 0; i < look.length; i++) {
    const l = look[i];
    if (l.passed >= 0) {
      l.passed += delta * 2.2;
      if (l.passed >= 1) l.passed = -1;
      changed = true;
    }
    if (l.shown !== l.goal) {
      l.shown += Math.sign(l.goal - l.shown) * Math.min(Math.abs(l.goal - l.shown), delta * 2.5);
      changed = true;
    }
    if (changed) ringState.setXY(i, l.shown, Math.max(0, l.passed));
  }
  if (changed) ringState.needsUpdate = true;
}

// ── Pointer ──

/** @type {THREE.Mesh | null} */
let pointer = null;
let pointerSize = 0;
const toRing = new THREE.Vector3();
const screen = new THREE.Vector3();

export function createPointer() {
  const shape = new THREE.Shape([[0, 3], [2.3, -1.4], [0, -0.3], [-2.3, -1.4]].map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 1 })
    .translate(0, 0, -0.25).rotateX(Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a3c).multiplyScalar(1.7), depthTest: false, transparent: true });
  pointer = new THREE.Mesh(geometry, material);
  pointer.name = 'race-pointer';
  pointer.renderOrder = 10;
  pointer.visible = false;
  state.scene?.add(pointer);
}

/** Hovers over the player and swings toward the next ring whenever it is out of view. */
function updatePointer(/** @type {number} */ delta, /** @type {number} */ next) {
  if (!pointer || !state.player || !state.camera) return;
  let wanted = 0;
  if (next >= 0) {
    const ring = RINGS[next];
    toRing.set(ring.x, ring.y, ring.z);
    screen.copy(toRing).project(state.camera);
    if (screen.z > 1 || Math.abs(screen.x) > 0.86 || Math.abs(screen.y) > 0.86) wanted = 1;
  }
  pointerSize += (wanted - pointerSize) * (1 - Math.exp(-10 * delta));
  pointer.visible = pointerSize > 0.02;
  if (!pointer.visible) return;
  const p = state.player.position;
  pointer.position.set(p.x, p.y + 14.5 + Math.sin(env.shaderTime * 5) * 0.4, p.z);
  if (next >= 0) pointer.lookAt(toRing);
  pointer.scale.setScalar(pointerSize);
}

/** @param {number} delta @param {number} next - index of the ring to point at, or -1 */
export function updateRaceProps(delta, next) {
  updateRings(delta);
  updatePointer(delta, next);
}
