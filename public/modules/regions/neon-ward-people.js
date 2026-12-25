// @ts-check
/** The Ward's crowd: a few hundred strangers in one draw call each for the streets and the club, animated on the GPU. */
import * as THREE from 'three';
import { CLUB } from '../../shared/ward.js';
import { sightline } from '../load-field.js';
import { UPPER, WARD, rng } from './neon-ward-plan.js';
import { COMMON_GLSL, uniforms } from './neon-ward-glsl.js';

/** Body parts the shader can swing. */
const PART = { body: 0, head: 1, armL: 2, armR: 3, legL: 4, legR: 5, umbrella: 6, coat: 7, hat: 8 };
/** @typedef {{ x: number, y?: number, z: number, x2?: number, z2?: number, face?: number, mode: 0 | 1 | 2 | 3, umbrella?: number }} Stranger mode: walk, stand, dance, sit */

/** One person, ten units tall, facing +z. */
function person() {
  const position = [], normal = [], part = [], index = [];
  const tube = (/** @type {number[][]} */ rings, /** @type {number} */ id, sides = 9, flat = 1, x = 0, z = 0) => {
    const at = position.length / 3;
    rings.forEach(([y, r], i) => {
      const next = rings[Math.min(i + 1, rings.length - 1)];
      const last = rings[Math.max(i - 1, 0)];
      const slope = (last[1] - next[1]) / Math.max(0.001, Math.abs(next[0] - last[0]));
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        position.push(x + Math.sin(a) * r, y, z + Math.cos(a) * r * flat);
        const n = new THREE.Vector3(Math.sin(a), slope * Math.sign(next[0] - last[0]), Math.cos(a) / flat).normalize();
        normal.push(n.x, n.y, n.z);
        part.push(id);
      }
    });
    const w = sides + 1;
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) {
      const a = at + i * w + k;
      if (rings[i + 1][0] > rings[i][0]) index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      else index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  };
  tube([[4.6, 0.92], [5.6, 0.86], [7, 1.12], [7.9, 1.15], [8.35, 0.75], [8.6, 0.36], [8.8, 0.34]], PART.body, 10, 0.62);
  tube([[3.1, 1.16], [4.6, 1.02], [5.8, 0.94]], PART.coat, 10, 0.72);
  tube([[8.7, 0.3], [8.9, 0.52], [9.25, 0.6], [9.6, 0.56], [9.9, 0.3], [9.98, 0.02]], PART.head, 10, 1.1);
  tube([[9.35, 0.65], [9.7, 0.63], [10, 0.4], [10.1, 0.02]], PART.hat, 10, 1.12, 0, -0.08);
  for (const [id, x] of [[PART.armL, 1.22], [PART.armR, -1.22]]) tube([[4.7, 0.02], [4.8, 0.26], [6, 0.3], [7.5, 0.4], [8.05, 0.38], [8.2, 0.05]], id, 7, 1, x);
  for (const [id, x] of [[PART.legL, 0.5], [PART.legR, -0.5]]) {
    tube([[0.3, 0.3], [2.4, 0.38], [4.7, 0.55], [5, 0.3]], id, 7, 1, x);
    tube([[0, 0.38], [0.35, 0.36], [0.5, 0.02]], id, 7, 1.7, x, 0.22);
  }
  tube([[10.6, 4], [11.5, 3], [12.1, 1.5], [12.35, 0.02]], PART.umbrella, 8, 1, -0.9, 0.7);
  tube([[6.6, 0.08], [12.6, 0.08]], PART.umbrella, 4, 1, -0.9, 0.7);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(index);
  return g;
}

const VERTEX = /* glsl */ `
  ${COMMON_GLSL}
  attribute float aPart;
  attribute vec4 aFrom; // where they are; w: heading
  attribute vec4 aTo;   // where they walk to (x, z); mode; umbrella
  attribute vec4 aSelf; // seed, height, hat, coat
  uniform float uYield;
  uniform vec4 uSightline;
  flat varying float vThere;
  varying vec3 vP;
  varying vec3 vN;
  varying float vPart;
  varying float vHair;
  varying vec3 vRest;
  flat varying vec4 vSelf;

  void turnX(inout vec3 p, inout vec3 n, float y, float a) { float c = cos(a), s = sin(a); p.y -= y; p.yz = mat2(c, s, -s, c) * p.yz; p.y += y; n.yz = mat2(c, s, -s, c) * n.yz; }
  void turnZ(inout vec3 p, inout vec3 n, vec2 o, float a) { float c = cos(a), s = sin(a); p.xy -= o; p.xy = mat2(c, s, -s, c) * p.xy; p.xy += o; n.xy = mat2(c, s, -s, c) * n.xy; }
  void turnY(inout vec3 p, inout vec3 n, float a) { float c = cos(a), s = sin(a); p.xz = mat2(c, -s, s, c) * p.xz; n.xz = mat2(c, -s, s, c) * n.xz; }

  void main() {
    vec3 p = position, n = normal;
    float seed = aSelf.x, mode = aTo.z;
    vPart = aPart; vSelf = aSelf; vRest = position;
    // Hair at the back and over the top.
    vHair = smoothstep(0.12, -0.02, position.z - (9.38 - position.y) * 0.7) * step(8.95, position.y + max(0.0, -position.z) * 0.4);
    bool on = true;
    if (aPart == 6.0) on = aTo.w > 0.5 && uRain > 0.25;
    if (aPart == 7.0) on = aSelf.w > 0.5;
    if (aPart == 8.0) on = aSelf.z > 0.35;
    float side = aPart == 2.0 || aPart == 4.0 ? 1.0 : -1.0;
    float arm = step(1.5, aPart) * step(aPart, 3.5), leg = step(3.5, aPart) * step(aPart, 5.5);
    vec3 at = aFrom.xyz;
    float face = aFrom.w;
    float lift = 0.0;
    float hold = aTo.w > 0.5 && uRain > 0.25 && aPart == 3.0 ? 1.0 : 0.0;

    if (mode < 0.5) {
      // Up the street and back, stopping a while at either end.
      vec2 way = aTo.xy - aFrom.xz;
      float len = length(way);
      float speed = 11.0 + 7.0 * fract(seed * 7.3);
      float lap = len / speed + 6.0 + 9.0 * fract(seed * 3.1);
      float t = mod(uTime + seed * 311.0, lap * 2.0);
      float back = step(lap, t);
      float go = clamp((t - back * lap) * speed / len, 0.0, 1.0);
      float walking = smoothstep(0.0, 0.01, go) * smoothstep(1.0, 0.99, go);
      at.xz += way * mix(go, 1.0 - go, back);
      face = atan(way.x, way.y) + back * 3.14159 * step(0.0005, go) + (1.0 - step(0.0005, go)) * (1.0 - back) * 3.14159;
      float s = sin(go * len * 0.62 + seed * 9.0);
      if (leg > 0.5) turnX(p, n, 5.0, -s * side * 0.52 * walking);
      if (arm > 0.5 && hold < 0.5) turnX(p, n, 8.0, s * side * 0.4 * walking);
      lift = abs(s) * -0.12 * walking;
      p.z += smoothstep(3.0, 9.0, p.y) * 0.35 * walking;
    } else if (mode < 1.5) {
      float shift = sin(uTime * 0.5 + seed * 40.0);
      p.x += shift * 0.12 * smoothstep(0.0, 8.0, p.y);
      if (aPart == 1.0 || aPart == 8.0) turnY(p, n, shift * 0.6 * sin(uTime * 0.23 + seed * 11.0));
      if (arm > 0.5 && hold < 0.5 && fract(seed * 13.0) < 0.4 && aPart == 2.0) turnX(p, n, 6.4, -1.5 * smoothstep(6.6, 6.0, p.y));
    } else if (mode < 2.5) {
      // Dancing: everyone has their own way of being on the same beat.
      float will = clamp(0.35 + uClub.x * 0.7 + uClub.z * 0.8, 0.0, 1.0) * step(fract(seed * 5.7), 0.55 + uClub.x * 0.5 + uClub.y + uClub.z);
      float freeze = smoothstep(0.93, 0.96, uClub.y);
      float beat = uBeat;
      float f = fract(beat);
      float hit = pow(1.0 - f, 2.0) * mix(0.3, 1.0, uTubes.y) * (1.0 - freeze);
      float swing = sin(beat * 3.14159 + floor(seed * 7.0) * 1.57) * (1.0 - freeze);
      float bounce = 1.0 - hit * will;
      lift = -0.42 * (1.0 - bounce) + 0.5 * uClub.z * will * sin(min(f * 1.6, 1.0) * 3.14159) * uTubes.y;
      p.x += swing * will * 0.35 * smoothstep(1.0, 8.0, p.y);
      if (leg > 0.5) { p.z += 0.5 * hit * will * smoothstep(0.0, 2.4, p.y) * smoothstep(4.8, 2.4, p.y); turnX(p, n, 5.0, -max(0.0, swing * side) * 0.3 * will); }
      if (aPart == 1.0 || aPart == 8.0) turnX(p, n, 8.6, hit * will * 0.28 - 0.4 * freeze);
      if (arm > 0.5) {
        float up = clamp(step(fract(seed * 3.7), 0.25 + uClub.z * 0.6) * will + uClub.y * will, 0.0, 1.0);
        turnX(p, n, 6.4, -1.3 * smoothstep(6.7, 6.0, position.y) * (1.0 - up));
        turnX(p, n, 8.0, -up * (2.5 + hit * 0.35) - 0.25);
        turnZ(p, n, vec2(1.2 * side, 8.0), side * (0.15 + 0.2 * swing * side + 0.15 * up));
      }
      face += swing * 0.12 * will + sin(uTime * 0.1 + seed * 30.0) * 0.5;
    } else {
      if (leg > 0.5) { turnX(p, n, 2.6, 1.35 * smoothstep(2.7, 2.2, position.y)); turnX(p, n, 4.9, -1.45); }
      if (arm > 0.5) { turnX(p, n, 6.4, -1.0 * smoothstep(6.7, 6.0, position.y)); turnX(p, n, 8.0, -0.6); }
    }
    if (hold > 0.5) { turnX(p, n, 6.4, -1.9 * smoothstep(6.7, 6.0, position.y)); turnX(p, n, 8.0, -0.35); }

    p.y += lift * step(0.6, p.y);
    p *= aSelf.y;
    turnY(p, n, -face);
    // Strangers make room.
    for (int i = 0; i < 8; i++) {
      vec2 d = at.xz - uFeet[i].xy;
      float near_ = length(d);
      at.xz += d / max(near_, 0.01) * smoothstep(5.0, 1.0, near_) * 3.0 * uFeet[i].w * uYield * step(abs(at.y - uFeet[i].z), 6.0);
    }
    vP = at + p;
    // Whoever stands against the lens, or between it and you, thins out: all of them at once, never a head left over.
    vec3 chest = at + vec3(0.0, 6.0, 0.0) - cameraPosition;
    vec2 to = uSightline.xz - cameraPosition.xz;
    float reach = max(length(to), 0.01);
    float along = dot(chest.xz, to / reach);
    float across = length(chest.xz - to / reach * along);
    bool level = abs(at.y + 6.0 - uSightline.y) < 9.0;
    vThere = smoothstep(6.0, 11.0, length(chest));
    if (level) vThere *= 1.0 - uSightline.w * (1.0 - smoothstep(1.8, 3.4, across)) * smoothstep(-2.0, 1.0, along) * smoothstep(1.2, 3.0, reach - along);
    if (vThere < 0.06) on = false;
    vN = n;
    gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
    if (!on) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  ${COMMON_GLSL}
  flat varying float vThere;
  varying vec3 vP;
  varying vec3 vN;
  varying float vPart;
  varying float vHair;
  varying vec3 vRest;
  flat varying vec4 vSelf;
  void main() {
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
    float grain = fract(52.9829 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711, 0.00584))));
    if (grain > vThere) discard;
    vec3 sight = normalize(cameraPosition - vP);
    float seed = vSelf.x;
    float dark = fract(seed * 17.0);
    vec3 cloth = mix(vec3(0.05, 0.055, 0.065), mix(vec3(0.16, 0.12, 0.09), vec3(0.09, 0.13, 0.14), step(0.5, dark)), fract(seed * 23.0));
    vec3 skin = mix(vec3(0.42, 0.27, 0.19), vec3(0.16, 0.09, 0.06), fract(seed * 31.0));
    vec3 c = cloth;
    vec2 around_ = vec2(atan(vRest.x, vRest.z) * 0.9, vRest.y);
    // Creases that run down a sleeve and across a back.
    float crease = texture2D(uNoise, around_ * vec2(0.31, 0.085) + seed * 7.0).r - 0.5;
    float weave = texture2D(uNoise, around_ * 1.3 + seed).g - 0.5;
    c *= 1.0 + crease * 1.1 + weave * 0.35;
    n = normalize(n + vec3(crease * 0.7, 0.0, crease * 0.5) * step(vPart, 7.5) * step(0.1, abs(vPart - 1.0)));
    if (vPart > 3.5 && vPart < 5.5) c = mix(c * 0.45, vec3(0.012), step(vRest.y, 0.5));
    if (vPart > 1.5 && vPart < 3.5) c = mix(skin, c, smoothstep(5.1, 5.16, vRest.y));
    // A shirt in the opening of a coat, and a collar turned up against the rain.
    float open_ = smoothstep(0.0, 0.05, (vRest.y - 6.9) * 0.24 - abs(vRest.x)) * step(0.0, vRest.z);
    if (vPart < 0.5) c = mix(mix(c, vec3(0.2, 0.19, 0.17) * (0.3 + fract(seed * 61.0)), open_), c * 0.5, step(8.12, vRest.y) * step(0.4, fract(seed * 71.0)));
    if ((vPart < 0.5 || (vPart > 6.5 && vPart < 7.5)) && vRest.z > 0.0) c *= 1.0 - 0.6 * smoothstep(0.045, 0.015, abs(vRest.x)) * (1.0 - open_);
    if (vPart > 0.5 && vPart < 1.5) {
      // Enough of a face to be somebody: brow, eyes in shadow, nose, mouth.
      vec2 f = vec2(abs(vRest.x), vRest.y) * step(0.0, vRest.z);
      float socket = exp(-dot((f - vec2(0.21, 9.34)) * vec2(7.0, 11.0), (f - vec2(0.21, 9.34)) * vec2(7.0, 11.0)));
      float mouth = exp(-pow((f.y - 9.0) * 34.0, 2.0)) * smoothstep(0.2, 0.1, f.x);
      float nose = smoothstep(0.13, 0.05, f.x) * smoothstep(9.36, 9.16, f.y) * smoothstep(9.08, 9.14, f.y);
      float jaw = smoothstep(9.05, 8.85, f.y);
      c = skin * (1.0 - socket * 0.78) * (1.0 - mouth * 0.5) * (1.0 + nose * 0.3) * (1.0 - jaw * 0.4);
      c = mix(c, mix(vec3(0.02, 0.016, 0.014), vec3(0.12, 0.11, 0.1), step(0.85, fract(seed * 53.0))) * (1.0 + crease * 1.4), vHair);
    }
    if (vPart > 7.5) c = mix(vec3(0.03, 0.025, 0.022), cloth, step(0.7, vSelf.z));
    if (vPart > 5.5 && vPart < 6.5) c = mix(vec3(0.03), mix(vec3(0.12, 0.022, 0.02), vec3(0.075, 0.085, 0.09), step(0.5, dark)), step(0.6, fract(seed * 41.0)));
    // Light comes from the signs and doorways, so it lands on one side. The other stays dark.
    vec3 light = uAmbient * (0.45 + 0.55 * n.y) * 0.55 + glowAt(vP + n * 7.0) * 1.7;
    light *= 0.55 + 0.45 * smoothstep(0.0, 6.0, vRest.y);
    light /= 1.0 + 1.1 * max(light.r, max(light.g, light.b));
    float rim = pow(1.0 - clamp(dot(n, sight), 0.0, 1.0), 3.0);
    vec3 color = c * light + glowAt(vP - sight * 7.0 + n * 3.0) * rim * 0.32;
    if (inClub(vP)) color += c * clubLight(vP, n) * 1.15 + clubLight(vP, vec3(0.0, 1.0, 0.0)) * rim * 0.24;
    gl_FragColor = vec4(mix(color, wardAir(vP), wardAirAt(vP)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** @param {Stranger[]} list */
export function createCrowd(list, yields = 1) {
  const rand = rng(77 + list.length);
  const g = person();
  const from = new Float32Array(list.length * 4);
  const to = new Float32Array(list.length * 4);
  const self = new Float32Array(list.length * 4);
  list.forEach((s, i) => {
    from.set([s.x + WARD.x, s.y ?? 0.1, s.z + WARD.z, s.face ?? rand() * 6.28], i * 4);
    to.set([(s.x2 ?? s.x) + WARD.x, (s.z2 ?? s.z) + WARD.z, s.mode, s.umbrella ?? 0], i * 4);
    self.set([rand(), 0.93 + rand() * 0.13, rand(), rand()], i * 4);
  });
  g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 4));
  g.setAttribute('aTo', new THREE.InstancedBufferAttribute(to, 4));
  g.setAttribute('aSelf', new THREE.InstancedBufferAttribute(self, 4));
  g.instanceCount = list.length;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'WardCrowd', uniforms: { ...uniforms, uYield: { value: yields }, uSightline: { value: sightline } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

/** @returns {Stranger[]} */
export function streetPeople() {
  const rand = rng(303);
  /** @type {Stranger[]} */
  const out = [];
  const walk = (n, x0, x1, z0, z1, x2, x3, z2, z3, y = 0.1) => {
    for (let i = 0; i < n; i++) out.push({ x: x0 + rand() * (x1 - x0), z: z0 + rand() * (z1 - z0), x2: x2 + rand() * (x3 - x2), z2: z2 + rand() * (z3 - z2), y, mode: 0, umbrella: rand() < 0.62 ? 1 : 0 });
  };
  walk(9, -39, -34, 86, 100, -39, -34, 176, 200);
  walk(8, 0, 5, 224, 240, 0, 5, 316, 345);
  walk(9, -300, -140, -23, -19, -90, -66, -23, -19);
  walk(6, -300, -140, 19, 23, -90, -66, 19, 23);
  walk(8, -48, -36, -40, 60, 10, 24, -60, 70);
  walk(6, 50, 80, -60, -30, 56, 82, 30, 72);
  walk(8, 100, 200, -14, -10, 260, 410, -14, -10);
  walk(8, 100, 200, 10, 14, 260, 410, 10, 14);
  walk(7, -146, -110, -140, -128, -60, 100, -140, -128, UPPER);
  walk(5, -40, 50, 350, 440, -40, 50, 350, 440);
  const stand = (x, z, face, y = 0.1, umbrella = 0) => out.push({ x, z, face, y, mode: 1, umbrella });
  // Under the awnings, under the line, at the rail with a cigarette's worth of time.
  for (const [x, z, f] of [[-42, 128, -1.4], [-43.5, 162, -1.7], [7, 254, 1.5], [6.4, 273, 1.7], [40, -18, 0.4], [43, -14, -2.4], [26, 44, 2], [-14, 26, 0.2], [-8, 25, -0.2], [-88, 17, 0.1], [-206, -17, 3], [76, 30, -1]]) stand(x, z, f);
  for (const [x, z, f] of [[52, -83, 0], [-44, -83, 0.3], [-34, -147, 2.7], [-30, -143, 2.4], [-37, -141, 1.6]]) stand(x, z, f, UPPER, x > 0 ? 1 : 0);
  return out;
}

/** @returns {Stranger[]} */
export function clubPeople() {
  const rand = rng(808);
  const f = { x: CLUB.floor.x - WARD.x, z: CLUB.floor.z - WARD.z };
  /** @type {Stranger[]} */
  const out = [];
  for (let tries = 0; out.length < 38 && tries < 900; tries++) {
    const a = rand() * Math.PI * 2;
    const r = 0.28 + Math.sqrt(rand()) * 0.72;
    const x = f.x + Math.cos(a) * r * 31;
    const z = f.z + Math.sin(a) * r * 23;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 4.4)) continue;
    // Most of them face the booth.
    out.push({ x, z, y: 0.3, face: Math.PI + (rand() - 0.5) * 1.6, mode: 2 });
  }
  for (const [x, z, face] of [[-138, -214, -1.5], [-137.6, -206, -1.3], [-137, -232, -1.9], [-60, -190, 0.6], [-64, -187, 3.4], [-128, -186, 1.2], [-124, -188, -1.6]]) out.push({ x, z, y: 0.3, face, mode: 1 });
  return out;
}
