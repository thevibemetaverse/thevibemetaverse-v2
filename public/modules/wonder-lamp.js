// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { home, lots } from './land.js';
import { flag } from './story.js';
import { lampOf, segmentAt } from '../shared/land.js';
import { seen } from './wonder.js';

export const name = 'lamp';
const MAX = 32;
const ARM = 5;
const HEIGHT = 23;
/** From the bulb: people this close throw a shadow, and shadows this far off are worth drawing. */
const REACH = 26;
const VIEW = 190;
const CUPS = 7;

/** @type {THREE.Mesh} */
let shadows;
/** @type {THREE.InstancedBufferAttribute} */
let from;
/** @type {THREE.InstancedBufferAttribute} */
let who;
/** @type {THREE.InstancedMesh} */
let cups;
/** @type {THREE.Mesh} */
let steam;
const uniforms = { uMap: { value: /** @type {THREE.Texture | null} */ (null) } };
const steamUniforms = { uTime: { value: 0 }, uLight: { value: 1 } };
let since = 1;
/** @type {number[]} lamps near enough, nearest first */
let near = [];

/** Two people cut out of soft paper: arms down, arms out. Red is how much light they stop. */
function silhouettes() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineCap = g.lineJoin = 'round';
  g.filter = 'blur(1.6px)';
  for (const [cx, arms] of [[128, 0], [384, 1]]) {
    const X = (/** @type {number} */ u) => cx + u * 21;
    const Y = (/** @type {number} */ h) => 246 - h * 21.8;
    const limb = (/** @type {number[][]} */ pts, /** @type {number} */ w) => {
      g.lineWidth = w * 21;
      g.beginPath();
      pts.forEach(([u, h], i) => (i ? g.lineTo(X(u), Y(h)) : g.moveTo(X(u), Y(h))));
      g.stroke();
    };
    g.beginPath();
    g.ellipse(X(0), Y(9.3), 0.85 * 21, 0.8 * 21, 0, 0, 7);
    g.fill();
    limb([[0, 8.6], [0, 7.6]], 0.7);
    for (const s of [-1, 1]) {
      limb([[s * 0.44, 4.6], [s * 0.52, 2.4], [s * 0.55, 0.2]], 0.72);
      limb(arms ? [[s * 0.8, 7.75], [s * 2.8, 7.95], [s * 4.8, 8.1]] : [[s * 1.02, 7.6], [s * 1.3, 5.9], [s * 1.34, 4.3]], arms ? 0.55 : 0.5);
    }
    g.beginPath();
    for (const [i, [u, h]] of [[-1.15, 7.9], [1.15, 7.9], [0.84, 4.3], [-0.84, 4.3]].entries()) g[i ? 'lineTo' : 'moveTo'](X(u), Y(h));
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

export function init() {
  const base = new THREE.PlaneGeometry(1, 1, 2, 14).translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('aFrom', from = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4));
  geo.setAttribute('aWho', who = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4));
  from.setUsage(THREE.DynamicDrawUsage);
  who.setUsage(THREE.DynamicDrawUsage);
  uniforms.uMap.value = silhouettes();
  shadows = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    name: 'Cast', uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    vertexShader: /* glsl */ `
      // xyz: the bulb. w: how strong. / xz: feet. z: heading. w: arms.
      attribute vec4 aFrom, aWho;
      varying vec2 vUv;
      varying float vPower;
      void main() {
        vec2 out_ = aWho.xy - aFrom.xz;
        float d = max(length(out_), 0.01);
        vec2 f = out_ / d;
        vec2 side = vec2(-f.y, f.x);
        // Square on they're broad, edge on they're not.
        float face = dot(vec2(sin(aWho.z), cos(aWho.z)), f);
        float wide = mix(0.45, 1.0, abs(face)) * (face < 0.0 ? -1.0 : 1.0);
        float up = position.y * 11.0;
        // Straight on from the bulb, through them, to the ground.
        float k = aFrom.y / (aFrom.y - up);
        vec2 at = aFrom.xz + (aWho.xy + side * position.x * 11.8 * wide - aFrom.xz) * k;
        // A little overlap at the shoes.
        at -= f * 0.35;
        vUv = vec2((position.x * 11.8 * 21.0 + 128.0 + aWho.w * 256.0) / 512.0, (10.0 + up * 21.8) / 256.0);
        vPower = aFrom.w * (1.0 - 0.45 * position.y) * smoothstep(${REACH.toFixed(1)}, ${(REACH * 0.6).toFixed(1)}, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(at.x, 0.09, at.y, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying float vPower;
      void main() {
        // Softer the further it is from the feet.
        float s = textureLod(uMap, vUv, vUv.y * 2.4).r;
        gl_FragColor = vec4(vec3(0.006, 0.009, 0.02), smoothstep(0.08, 0.85, s) * vPower);
        #include <colorspace_fragment>
      }`,
  }));
  shadows.name = 'cast';
  shadows.frustumCulled = false; // instances by the lamps
  shadows.renderOrder = 1;
  shadows.visible = false;

  const tube = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ h, open = false) => new THREE.CylinderGeometry(a, b, h, 18, 1, open);
  const paint = (/** @type {THREE.BufferGeometry} */ g, /** @type {string} */ c) => {
    const k = new THREE.Color(c);
    return g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [k.r, k.g, k.b]).flat(), 3));
  };
  cups = new THREE.InstancedMesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries([
    paint(tube(0.4, 0.34, 0.8, true).translate(0, 0.4, 0), '#e6dccb'),
    paint(tube(0.35, 0.3, 0.74, true).translate(0, 0.44, 0).scale(-1, 1, 1), '#cfc3ae'),
    paint(new THREE.TorusGeometry(0.375, 0.026, 6, 20).rotateX(Math.PI / 2).translate(0, 0.8, 0), '#8a4a34'),
    paint(new THREE.TorusGeometry(0.2, 0.05, 6, 12, Math.PI * 1.1).rotateZ(-Math.PI * 0.55).translate(0.38, 0.42, 0), '#e6dccb'),
    paint(new THREE.CircleGeometry(0.35, 18).rotateX(-Math.PI / 2).translate(0, 0.85, 0), '#2a1a10'),
  ])), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide }), CUPS);
  cups.name = 'cups';
  cups.count = 0;
  cups.visible = false;
  cups.castShadow = true;

  steam = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3, 1, 1).translate(0, 1.5, 0), new THREE.ShaderMaterial({
    name: 'Steam', uniforms: steamUniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 o = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - o.xyz));
        gl_Position = projectionMatrix * viewMatrix * vec4(o.xyz + side * position.x + vec3(0.0, position.y, 0.0), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uLight;
      varying vec2 vUv;
      void main() {
        float y = vUv.y;
        float a = 0.0;
        for (int i = 0; i < 3; i++) {
          float n = float(i);
          float x = 0.5 + (n - 1.0) * 0.1 + sin(y * (5.0 + n) - uTime * (1.5 + n * 0.2) + n * 2.4) * 0.17 * y + sin(y * 11.0 - uTime * 2.3 + n) * 0.05 * y;
          a += exp(-pow((vUv.x - x) / (0.035 + y * 0.07), 2.0)) * (0.55 + 0.45 * sin(y * 7.0 - uTime * 1.9 + n * 1.7));
        }
        gl_FragColor = vec4(vec3(0.9, 0.88, 0.85) * uLight, a * 0.2 * smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.35, 1.0, y)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  steam.visible = false;
  const all = new THREE.Group();
  all.add(shadows, cups, steam);
  state.scene?.add(all);
  return all;
}

const lit = (/** @type {number} */ i) => (i === home.lot ? home.lit : lots.has(i));

function lookRound(/** @type {THREE.Vector3} */ p) {
  /** @type {{ i: number, d: number }[]} */
  const list = [];
  for (const i of new Set([...seen.shades.keys(), segmentAt(p.x, p.z)])) {
    if (i < 0 || !lit(i)) continue;
    const { x, z } = lampOf(i);
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < VIEW) list.push({ i, d });
  }
  near = list.sort((a, b) => a.d - b.d).slice(0, 8).map((l) => l.i);
  layCups(p);
}

/** Someone has been by. */
function layCups(/** @type {THREE.Vector3} */ p) {
  const n = home.lit && home.lot >= 0 && flag('mika_lit') ? Math.min(CUPS, seen.away) : 0;
  const { x, z } = n ? lampOf(home.lot) : { x: 0, z: 0 };
  cups.visible = n > 0 && Math.hypot(x - p.x, z - p.z) < 160;
  steam.visible = cups.visible && Math.hypot(x - p.x, z - p.z) < 70;
  if (!cups.visible || cups.count === n) return;
  cups.count = n;
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    // Set down one evening at a time, round the foot of the post; the newest nearest the street.
    const a = 1.35 - (n - 1 - i) * 0.5;
    const r = 1.75 + ((i * 7) % 3) * 0.12;
    const at = [x + Math.cos(a) * r, 0.05, z + Math.sin(a) * r];
    m.makeRotationY(i * 2.1 + 0.4).setPosition(at[0], at[1], at[2]);
    cups.setMatrixAt(i, m);
    if (i === n - 1) steam.position.set(at[0], 0.72, at[2]);
  }
  cups.instanceMatrix.needsUpdate = true;
  cups.computeBoundingSphere();
}

export function update(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p) return;
  since += delta;
  if (since > 0.5) {
    since = 0;
    lookRound(p);
  }
  if (steam.visible) {
    steamUniforms.uTime.value += delta;
    steamUniforms.uLight.value = 1 - env.night * 0.55;
  }
  const dusk = env.night * (1 - env.unloaded);
  let n = 0;
  if (dusk > 0.05) {
    for (const i of near) {
      const lamp = lampOf(i);
      const x = lamp.x + ARM;
      const cast = (/** @type {number} */ px, /** @type {number} */ pz, /** @type {number} */ ry, /** @type {boolean} */ arms, /** @type {number} */ power) => {
        if (n >= MAX) return;
        from.setXYZW(n, x, HEIGHT, lamp.z, power * dusk);
        who.setXYZW(n++, px, pz, ry, arms ? 1 : 0);
      };
      const far = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - p.x, lamp.z - p.z), VIEW * 0.6, VIEW);
      for (const [dx, dz, ry, arms] of seen.shades.get(i) ?? []) cast(lamp.x + dx, lamp.z + dz, ry, arms === 1, 0.85 * far);
      // Everyone here now has one too.
      if (state.player && p.y < 1.5 && Math.hypot(x - p.x, lamp.z - p.z) < REACH) cast(p.x, p.z, state.player.rotation.y, state.avatar?.emote?.id === 'broadcast', 0.85);
      for (const r of state.remotePlayers.values()) {
        const q = r.group.position;
        if (q.y < 1.5 && Math.hypot(x - q.x, lamp.z - q.z) < REACH) cast(q.x, q.z, r.group.rotation.y, r.avatar?.emote?.id === 'broadcast', 0.85 * far);
      }
    }
  }
  shadows.visible = n > 0;
  if (!n) return;
  /** @type {THREE.InstancedBufferGeometry} */ (shadows.geometry).instanceCount = n;
  from.needsUpdate = who.needsUpdate = true;
}
