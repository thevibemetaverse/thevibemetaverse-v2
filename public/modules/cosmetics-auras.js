// @ts-check
import * as THREE from 'three';
import { itemById } from '../shared/catalog.js';

/**
 * Auras: shader-only shells around the avatar, parented to the player group (feet at the origin).
 * Every aura of a kind shares one geometry and one material.
 */

const time = { value: 0 };
/** Half the drawing buffer's height in pixels: turns world-sized points into pixels. */
const halfHeight = { value: 400 };
const TAIL = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

/** @param {number[]} colors */
function palette(colors) {
  return { uA: { value: new THREE.Color(colors[0]) }, uB: { value: new THREE.Color(colors[1] ?? colors[0]) }, uTime: time, uHalfHeight: halfHeight };
}

/** @param {number[]} colors @param {string} vertexShader @param {string} fragmentShader */
function glowMaterial(colors, vertexShader, fragmentShader) {
  return new THREE.ShaderMaterial({
    uniforms: palette(colors),
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/** Points that look right at any distance: size is in world units. */
const POINT_VERTEX_TAIL = /* glsl */ `
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(size * projectionMatrix[1][1] * uHalfHeight / -mv.z, 1.5, 96.0);`;

const POINT_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = exp(-d * d * 14.0) * 2.2 + exp(-d * d * 3.0) * 0.45;
    gl_FragColor = vec4(vColor * core * (1.0 - smoothstep(0.8, 1.0, d)), 1.0);
    ${TAIL}
  }`;

const UV_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

/** @param {number} n - points carrying a random seed vector in `position` */
function seededPoints(n) {
  const seeds = new Float32Array(n * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 6, 0), 10);
  return geo;
}

/** Star positions around the avatar and the line segments joining neighbours. */
function constellation() {
  const stars = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    const r = 5.2 + Math.sin(i * 2.7) * 0.9;
    stars.push(new THREE.Vector3(Math.cos(a) * r, 5.6 + Math.sin(i * 1.9) * 3.6, Math.sin(a) * r));
  }
  const points = new THREE.BufferGeometry().setFromPoints(stars);
  /** @type {THREE.Vector3[]} */
  const ends = [];
  stars.forEach((s, i) => {
    if (i % 4 !== 3) ends.push(s, stars[(i + 1) % stars.length]);
  });
  const lines = new THREE.BufferGeometry().setFromPoints(ends);
  return { points, lines };
}

/** @type {Record<string, (colors: number[]) => () => THREE.Object3D>} */
const AURAS = {
  'aura-fireflies': (colors) => {
    const geo = seededPoints(26);
    const mat = glowMaterial(colors, /* glsl */ `
      uniform float uTime, uHalfHeight;
      uniform vec3 uA, uB;
      varying vec3 vColor;
      void main() {
        float t = uTime * (0.35 + position.x * 0.5) + position.y * 40.0;
        float r = 2.6 + position.z * 3.6 + sin(t * 1.7) * 0.6;
        vec3 p = vec3(cos(t) * r, 1.2 + position.y * 9.5 + sin(t * 2.3) * 0.9, sin(t) * r);
        float blink = pow(0.5 + 0.5 * sin(uTime * (1.5 + position.x * 2.0) + position.z * 30.0), 2.0);
        vColor = mix(uA, uB, position.x) * (0.25 + blink * 1.8);
        float size = 0.6 + blink * 0.4;
        ${POINT_VERTEX_TAIL}
      }`, POINT_FRAGMENT);
    return () => new THREE.Points(geo, mat);
  },

  'aura-moonring': (colors) => {
    const geo = new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2);
    const mat = glowMaterial(colors, UV_VERTEX, /* glsl */ `
      uniform float uTime;
      uniform vec3 uA, uB;
      varying vec2 vUv;
      float band(float d, float r, float w) { return exp(-pow((d - r) / w, 2.0)); }
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        float a = atan(p.y, p.x);
        float tide = 0.55 + 0.45 * sin(a * 2.0 - uTime * 1.4);
        float ticks = smoothstep(0.75, 1.0, cos(a * 24.0 + uTime * 0.6)) * band(d, 0.74, 0.035);
        float moons = 0.0;
        for (int i = 0; i < 3; i++) {
          float m = uTime * 0.5 + float(i) * 2.0944;
          vec2 q = p - vec2(cos(m), sin(m)) * 0.6;
          float disc = smoothstep(0.075, 0.06, length(q));
          float bite = smoothstep(0.075, 0.06, length(q - vec2(0.035)));
          moons += disc * (1.0 - bite);
        }
        float glow = band(d, 0.6, 0.014) * (0.5 + tide) + band(d, 0.85, 0.01) * 0.7 + ticks * 0.8 + moons * 2.2;
        float haze = band(d, 0.6, 0.2) * 0.13 * tide;
        gl_FragColor = vec4(mix(uA, uB, moons + ticks) * glow * 1.6 + uA * haze, 1.0);
        ${TAIL}
      }`);
    return () => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.35;
      return mesh;
    };
  },

  'aura-aurora': (colors) => {
    const geo = new THREE.CylinderGeometry(5.4, 4.2, 12, 40, 1, true).translate(0, 6, 0);
    const mat = glowMaterial(colors, UV_VERTEX, /* glsl */ `
      uniform float uTime;
      uniform vec3 uA, uB;
      varying vec2 vUv;
      void main() {
        float x = vUv.x * 6.28318;
        float fold = sin(x * 3.0 + uTime * 0.7) + 0.6 * sin(x * 7.0 - uTime * 1.1);
        float base = 0.14 + 0.09 * sin(x * 2.0 + uTime * 0.5);
        float rise = smoothstep(base - 0.1, base + 0.08, vUv.y) * pow(1.0 - vUv.y, 1.7);
        float rays = 0.6 + 0.4 * sin(x * 34.0 + fold * 2.4 + uTime * 0.9);
        float body = rise * rays * (0.55 + 0.32 * fold);
        gl_FragColor = vec4(mix(uA, uB, smoothstep(0.1, 0.8, vUv.y + fold * 0.08)) * max(body, 0.0) * 0.6, 1.0);
        ${TAIL}
      }`);
    return () => new THREE.Mesh(geo, mat);
  },

  'aura-constellation': (colors) => {
    const { points, lines } = constellation();
    const pointMat = glowMaterial(colors, /* glsl */ `
      uniform float uTime, uHalfHeight;
      uniform vec3 uA, uB;
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        float twinkle = 0.7 + 0.5 * sin(uTime * 2.0 + p.x * 5.0);
        vColor = uA * twinkle * 1.5;
        float size = 0.75;
        ${POINT_VERTEX_TAIL}
      }`, POINT_FRAGMENT);
    const lineMat = new THREE.LineBasicMaterial({ color: colors[1], transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    return () => {
      const group = new THREE.Group();
      group.add(new THREE.Points(points, pointMat), new THREE.LineSegments(lines, lineMat));
      group.userData.turn = 0.22;
      return group;
    };
  },
};

/** @type {Map<string, () => THREE.Object3D>} */
const factories = new Map();

/** @param {string} id @returns {THREE.Object3D | null} */
export function createAura(id) {
  const item = itemById(id);
  if (!AURAS[id] || !item) return null;
  let make = factories.get(id);
  if (!make) factories.set(id, (make = AURAS[id](item.colors)));
  const aura = make();
  aura.renderOrder = 4;
  return aura;
}

/** @param {number} t - seconds @param {number} bufferHeight - of whatever is being drawn into, in pixels */
export function setAuraFrame(t, bufferHeight) {
  time.value = t;
  halfHeight.value = bufferHeight / 2;
}
