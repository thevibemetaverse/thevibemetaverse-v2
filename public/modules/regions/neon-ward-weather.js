// @ts-check
/** Rain that catches the neon it falls through, steam from the grates, and the black wet floor under it all. */
import * as THREE from 'three';
import { state } from '../state.js';
import { serverNow } from '../net.js';
import { WARD, rng } from './neon-ward-plan.js';
import { COMMON_GLSL, uniforms } from './neon-ward-glsl.js';

const DROPS = 3400;
const BOX = 110;
const TALL = 74;

/** Rain comes and goes on the shared clock: mostly it rains. @returns {number} 0..1 */
export function rainNow() {
  const t = (serverNow() / 1000) % 86_400;
  const swell = Math.sin(t / 97) * 0.55 + Math.sin(t / 41 + 1.3) * 0.25 + Math.sin(t / 211 + 4) * 0.35;
  return THREE.MathUtils.smoothstep(swell, -0.75, -0.2) * (0.6 + 0.4 * THREE.MathUtils.smoothstep(swell, 0, 0.7));
}

export function createRain() {
  const rand = rng(12);
  const at = new Float32Array(DROPS * 4 * 3);
  const corner = new Float32Array(DROPS * 4 * 2);
  const index = new Uint32Array(DROPS * 6);
  for (let i = 0; i < DROPS; i++) {
    const p = [rand() * BOX, rand() * TALL, rand() * BOX];
    for (let k = 0; k < 4; k++) {
      at.set(p, (i * 4 + k) * 3);
      corner.set([k === 1 || k === 2 ? 1 : -1, k > 1 ? 1 : 0], (i * 4 + k) * 2);
    }
    index.set([0, 1, 2, 0, 2, 3].map((n) => i * 4 + n), i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'WardRain', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${COMMON_GLSL}
      attribute vec2 aCorner;
      varying vec3 vLight;
      varying float vLong;
      void main() {
        const vec3 box = vec3(${BOX.toFixed(1)}, ${TALL.toFixed(1)}, ${BOX.toFixed(1)});
        float own = hash1(position.x * 3.1 + position.z);
        vec3 p = position;
        p.y -= uTime * (92.0 + own * 40.0);
        p.xz += vec2(0.09, 0.05) * p.y;
        vec3 low = cameraPosition - box * vec3(0.5, 0.42, 0.5);
        p = low + mod(p - low, box);
        float shown = step(coverAt(p.xz), p.y) * step(hash1(own * 71.0), uRain) * step(0.0, p.y);
        float d = distance(p, cameraPosition);
        vec3 fall = normalize(vec3(-0.09, -1.0, -0.05));
        vec3 side = normalize(cross(fall, p - cameraPosition));
        p += side * aCorner.x * (0.018 + d * 0.00055) - fall * aCorner.y * (2.4 + own * 2.6);
        vLong = aCorner.y;
        vLight = (uAmbient * 0.5 + vec3(0.012, 0.016, 0.02) + glowAt(p) * 0.55) * shown * smoothstep(${(BOX / 2).toFixed(1)}, 24.0, d) * smoothstep(3.0, 9.0, d);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        if (shown < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vLight;
      varying float vLong;
      void main() {
        gl_FragColor = vec4(vLight * (1.0 - vLong) * 1.5, 0.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false; // Wrapped around the camera in the shader.
  mesh.renderOrder = 6;
  mesh.name = 'ward-rain';
  return mesh;
}

/** @typedef {{ x: number, y: number, z: number, size: number, tall: number }} Vent */
/** @param {Vent[]} vents */
export function createSteam(vents) {
  const PUFFS = 5;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = [];
  const own = [];
  vents.forEach((v, i) => {
    for (let k = 0; k < PUFFS; k++) {
      at.push(v.x + WARD.x, v.y, v.z + WARD.z);
      own.push(v.size, v.tall, k / PUFFS, i * 0.37);
    }
  });
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 3));
  g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(new Float32Array(own), 4));
  g.instanceCount = vents.length * PUFFS;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'WardSteam', uniforms, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      ${COMMON_GLSL}
      attribute vec3 aAt;
      attribute vec4 aOwn;
      varying vec2 vUv;
      varying vec3 vLight;
      varying float vAge;
      varying float vSeed;
      void main() {
        vAge = fract(uTime * 0.13 + aOwn.z + aOwn.w);
        vSeed = aOwn.w * 7.0 + aOwn.z * 3.0;
        vUv = position.xy;
        vec3 p = aAt + vec3(0.55, 0.0, 0.3) * vAge * vAge * aOwn.y * 0.5;
        p.y += vAge * aOwn.y;
        float s = aOwn.x * (0.45 + vAge * 1.5);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 away = p - cameraPosition;
        vLight = glowAt(p) * 0.5 + uAmbient * 0.35 + 0.004;
        vLight *= 1.0 - wardAirAt(p);
        p += right * position.x * s + vec3(0.0, 1.0, 0.0) * position.y * s * 1.25;
        vAge = smoothstep(0.0, 0.15, vAge) * pow(1.0 - vAge, 1.4) * smoothstep(5.0, 16.0, length(away));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vLight;
      varying float vAge;
      varying float vSeed;
      void main() {
        float n = texture2D(uNoise, vUv * 0.13 + vec2(vSeed * 0.31, vSeed * 0.17 - uTime * 0.02)).r;
        float m = texture2D(uNoise, vUv * 0.31 + vec2(vSeed, -uTime * 0.03)).g;
        float a = smoothstep(1.0, 0.1, length(vUv)) * smoothstep(0.32, 0.8, n * 0.75 + m * 0.4) * vAge * 0.62;
        gl_FragColor = vec4(vLight * a, a * 0.55);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'ward-steam';
  return mesh;
}

/** Setts in the alleys, slabs on the squares, tar on the avenue, black water in the channel. */
export function createFloor() {
  const g = new THREE.CircleGeometry(458, 72).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'WardFloor', uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() {
        vP = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON_GLSL}
      varying vec3 vP;
      vec2 joint(vec2 p, vec2 size, float gap) {
        p.x += size.x * 0.5 * step(1.0, mod(p.y / size.y, 2.0));
        vec2 f = abs(fract(p / size) - 0.5) * size;
        vec2 w = fwidth(p) + 0.01;
        vec2 l = smoothstep(size * 0.5 - gap - w, size * 0.5 - gap, f);
        return vec2(max(l.x, l.y), hash2(floor(p / size)));
      }
      void main() {
        vec2 xz = vP.xz;
        vec2 at = xz - vec2(${WARD.x.toFixed(1)}, ${WARD.z.toFixed(1)});
        float away = distance(vP, cameraPosition);
        float channel = channelAt(xz);
        float puddle = wetAt(xz);
        float alley = step(at.x, 17.0) * step(-53.0, at.x) * step(80.0, at.y) + step(at.x, -149.0) * step(-171.0, at.x) * step(at.y, -28.0);
        float road = step(90.0, at.x);
        vec2 j = alley > 0.5 ? joint(at.yx, vec2(3.4, 2.2), 0.1) : road > 0.5 ? vec2(0.0, 0.5) : joint(at, vec2(11.0, 7.0), 0.09);
        float broad = textureLod(uNoise, xz / 61.0, 0.0).r;
        float grit = texture2D(uNoise, xz / 6.0).b;
        vec3 stone = vec3(0.05, 0.052, 0.056) * (0.6 + broad * 0.5 + grit * 0.35 + (j.y - 0.5) * 0.35);
        stone *= 1.0 - j.x * 0.6 * (1.0 - smoothstep(60.0, 180.0, away));
        // Water fills the low places first and darkens everything.
        stone *= mix(1.0, 0.42, smoothstep(0.4, 0.9, puddle) * (0.4 + 0.6 * uRain));
        stone = mix(stone, vec3(0.004, 0.006, 0.007), channel);
        vec2 r = rippleAt(xz, puddle);
        vec3 n = normalize(vec3(-r.x * 1.6, 1.0, -r.y * 1.6));
        vec3 sight = normalize(cameraPosition - vP);
        float graze = pow(1.0 - clamp(dot(sight, n), 0.0, 1.0), 4.0);
        vec3 neon = glowAt(vP + vec3(r.x, 0.12, r.y) * 24.0);
        // Everything too soft to be mirrored exactly arrives as a sheen: the light volume, read where the ray goes.
        vec3 ray = reflect(-sight, n);
        vec3 sheen = glowAt(vP + ray * 10.0) * 0.5 + glowAt(vP + ray * 28.0) * 0.5;
        vec3 color = stone * (uAmbient * 0.8 + neon * 3.0);
        color += (sheen * 0.34 + wardAir(vP + ray * 260.0) * 0.5) * mix(0.035, 0.75, graze) * mix(0.3, 1.0, puddle) * (0.45 + 0.55 * uRain);
        for (int i = 0; i < 8; i++) {
          vec2 d = xz - uFeet[i].xy;
          color *= 1.0 - uFeet[i].w * 0.72 * exp(-dot(d, d) * 0.22) * step(abs(uFeet[i].z), 3.0);
        }
        gl_FragColor = vec4(mix(color, wardAir(vP), wardAirAt(vP)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.position.set(WARD.x, 0.1, WARD.z);
  mesh.name = 'ward-floor';
  return mesh;
}

/** Tell the floor where people stand, so nobody floats. */
export function updateFeet() {
  const list = uniforms.uFeet.value;
  const p = state.player?.position;
  let n = 0;
  if (p) list[n++].set(p.x, p.z, p.y, 1);
  for (const r of state.remotePlayers.values()) {
    if (n >= list.length) break;
    const q = r.group.position;
    if (p && Math.hypot(q.x - p.x, q.z - p.z) < 160) list[n++].set(q.x, q.z, q.y, 1);
  }
  for (; n < list.length; n++) list[n].w = 0;
}
