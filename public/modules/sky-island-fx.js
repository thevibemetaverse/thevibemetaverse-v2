// @ts-check
/** Materials and shader effects for the sky islands: glow, wind columns, falling water, motes, echoes. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ECHOES, ISLANDS, LAUNCH_PADS, UPDRAFTS } from '../shared/sky.js';
import { seededRandom } from './utils.js';
import { env } from './env.js';
import { state } from './state.js';
import { POND } from './sky-island-geometry.js';

const TAU = Math.PI * 2;

/** One set of live values behind every material here. */
const uniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uGlow: { value: 1 },
  /** Pixels per world unit at distance 1, for point sprites. */
  uScale: { value: 600 },
};

export function updateSkyUniforms() {
  uniforms.uTime.value = env.shaderTime;
  uniforms.uNight.value = env.night;
  uniforms.uGlow.value = THREE.MathUtils.lerp(0.85, 1.25, env.night);
  const renderer = state.renderer;
  if (renderer) uniforms.uScale.value = renderer.domElement.height * 0.87;
}

/**
 * Lit, vertex-coloured, with per-vertex self-illumination that strengthens at night.
 * @param {{ spin?: boolean }} [o] - spin: rotate vertices by `aSpin` (tilt, rate), for the orrery
 */
export function createGlowMaterial({ spin = false } = {}) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aGlow;
        varying float vGlow;
        ${spin ? SPIN_GLSL : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        ${spin ? 'objectNormal = spun(objectNormal);' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${spin ? 'transformed = spun(transformed);' : ''}
        vGlow = aGlow;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vColor * vGlow * uGlow;
        // Glowing things make their own light; daylight on top would only bleach them.
        diffuseColor.rgb *= 1.0 - 0.75 * vGlow;`);
  };
  material.customProgramCacheKey = () => (spin ? 'sky-glow-spin' : 'sky-glow');
  return material;
}

const SPIN_GLSL = /* glsl */ `
  attribute vec2 aSpin;
  uniform float uTime;
  vec3 spun(vec3 p) {
    float a = uTime * aSpin.y;
    p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
    p.yz = mat2(cos(aSpin.x), sin(aSpin.x), -sin(aSpin.x), cos(aSpin.x)) * p.yz;
    float drift = uTime * 0.07;
    p.xz = mat2(cos(drift), -sin(drift), sin(drift), cos(drift)) * p.xz;
    return p;
  }
`;

/** @param {{ vertexShader: string, fragmentShader: string, additive?: boolean, side?: THREE.Side }} o */
export function effectMaterial({ vertexShader, fragmentShader, additive = false, side = THREE.FrontSide }) {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    fog: true,
    side,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

const HASH_GLSL = /* glsl */ `
  float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
`;
export const OUTPUT_GLSL = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
`;

// ── Wind ──

/** Updrafts and the beams over launch pads: one instanced draw. */
export function createWind() {
  const shell = (/** @type {number} */ r) => new THREE.CylinderGeometry(r, r, 1, 36, 6, true).translate(0, 0.5, 0);
  const inner = shell(0.6);
  const outer = shell(1);
  for (const [geo, layer] of /** @type {const} */ ([[outer, 0], [inner, 1]])) {
    geo.setAttribute('aLayer', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(layer), 1));
  }
  const columns = [
    ...UPDRAFTS.map((u) => ({ x: u.x, y: u.y0 - 1, z: u.z, r: u.r, h: u.y1 - u.y0 + 6, beam: 0 })),
    ...LAUNCH_PADS.map((p) => ({ x: p.x, y: p.y + 1.4, z: p.z, r: 4.8, h: 26, beam: 1 })),
  ];
  const geometry = mergeGeometries([outer, inner]);
  geometry.setAttribute('aColumn', new THREE.InstancedBufferAttribute(new Float32Array(columns.flatMap((c) => [c.h, c.beam])), 2));
  const mesh = new THREE.InstancedMesh(geometry, effectMaterial({
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aLayer;
      attribute vec2 aColumn;
      varying vec2 vUv;
      varying float vHeight, vLayer, vBeam, vFacing;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vLayer = aLayer;
        vBeam = aColumn.y;
        vHeight = position.y * aColumn.x;
        vec3 p = position;
        // Flares where it leaves the ground and where it lets you go.
        float flare = mix(0.35 * pow(p.y, 6.0) + 0.3 * pow(1.0 - p.y, 5.0), -0.35 * p.y, vBeam);
        p.xz *= 1.0 + flare;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vec3 n = normalize(mat3(modelViewMatrix) * vec3(position.x, 0.0, position.z));
        vFacing = abs(dot(n, normalize(mvPosition.xyz)));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying vec2 vUv;
      varying float vHeight, vLayer, vBeam, vFacing;
      #include <fog_pars_fragment>
      ${HASH_GLSL}
      // Long thin gusts wrapped around the column, each at its own pace.
      float gusts(float lanes, float twist, float speed) {
        float k = vUv.x * lanes + vHeight * twist;
        // Rounded: mod() and varyings are a hair off and the hash would turn that into speckle.
        float id = floor(mod(floor(k), lanes) + 0.5) + step(0.5, vLayer) * 17.0;
        float across = abs(fract(k) - 0.5) * 2.0;
        float r = hash(id);
        float along = fract(vHeight * 0.021 - uTime * speed * (0.7 + 0.6 * r) + r);
        float dash = smoothstep(0.35, 0.75, along) * (1.0 - smoothstep(0.92, 1.0, along));
        return (1.0 - smoothstep(0.0, 0.5 + 0.4 * r, across)) * dash;
      }
      // Two soft ribbons of light winding up out of the spring.
      float swirl() {
        float k = 0.5 + 0.5 * sin(6.28318 * (vUv.x * 2.0 + vHeight * 0.055 - uTime * 0.9));
        float fine = 0.5 + 0.5 * sin(6.28318 * (vUv.x * 5.0 + vHeight * 0.12 - uTime * 1.7));
        return k * k * k * (0.7 + 0.3 * fine);
      }
      void main() {
        float ends = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.8, 1.0, vUv.y));
        float rim = 1.0 - vFacing;
        vec3 tint;
        float alpha;
        if (vBeam > 0.5) {
          tint = mix(vec3(1.25, 0.66, 0.3), vec3(1.9, 0.85, 0.36), uNight);
          float fade = pow(1.0 - vUv.y, 2.4) * smoothstep(0.02, 0.6, vFacing);
          alpha = (0.05 + swirl() * mix(0.45, 0.5, uNight)) * fade * (vLayer > 0.5 ? 0.7 : 1.0);
        } else {
          tint = mix(vec3(0.95, 1.12, 1.2), vec3(0.65, 1.5, 1.9), uNight);
          float g = gusts(9.0, vLayer > 0.5 ? -0.05 : 0.034, vLayer > 0.5 ? 1.0 : 0.62);
          alpha = (g * mix(0.65, 0.45, uNight) + 0.05 + rim * rim * 0.14) * ends;
        }
        gl_FragColor = vec4(tint, alpha);
        ${OUTPUT_GLSL}
      }
    `,
  }), columns.length);
  const m = new THREE.Matrix4();
  columns.forEach((c, i) => mesh.setMatrixAt(i, m.makeScale(c.r, c.h, c.r).setPosition(c.x, c.y, c.z)));
  mesh.computeBoundingSphere();
  mesh.renderOrder = 3;
  mesh.name = 'sky-wind';
  return mesh;
}

// ── Water ──

/** Where water leaves an island: rim point, outward direction, drop. */
const FALLS = [
  { island: 'pond', x: -21.5, y: -0.9, z: 0, dx: -1, dz: 0, width: 6, drop: 62 },
  { island: 'ferns', x: 3, y: -0.2, z: 12.6, dx: 0.25, dz: 1, width: 4.6, drop: 70 },
].map((f) => {
  const home = /** @type {import('../shared/sky.js').Island} */ (ISLANDS.find((i) => i.kind === f.island));
  return { ...f, x: home.x + f.x, y: home.y + f.y, z: home.z + f.z };
});

/** A sheet of water that arcs over the rim and falls. */
function fallSheet(/** @type {typeof FALLS[number]} */ fall, /** @type {number} */ layer) {
  const rows = 26;
  const cols = 6;
  const geo = new THREE.PlaneGeometry(1, 1, cols, rows);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const n = Math.hypot(fall.dx, fall.dz);
  const ox = fall.dx / n;
  const oz = fall.dz / n;
  for (let i = 0; i < pos.count; i++) {
    const across = pos.getX(i); // -0.5..0.5
    const t = 0.5 - pos.getY(i); // 0 at the lip
    const s = t * (fall.drop + 6);
    // First 4 units run flat to the edge, then a parabola that straightens into a curtain.
    const over = Math.max(0, s - 4);
    const out = Math.min(s, 4) + 3.2 * (1 - Math.exp(-over * 0.22)) + layer * 0.9 + Math.cos(across * 3) * 0.7 * Math.min(1, over / 6);
    const w = fall.width * (1 + 0.3 * t) * (layer ? 0.72 : 1);
    pos.setXYZ(i, fall.x + ox * (out - 4) - oz * across * w, fall.y - over - layer * 0.1, fall.z + oz * (out - 4) + ox * across * w);
    uv.setXY(i, across * 2, s);
  }
  return withKind(geo, 1 + layer);
}

function withKind(/** @type {THREE.BufferGeometry} */ geo, /** @type {number} */ kind) {
  geo.deleteAttribute('normal');
  geo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(kind), 1));
  return geo;
}

/** Pond surface and both waterfalls, one draw. */
export function createSkyWater() {
  const home = /** @type {import('../shared/sky.js').Island} */ (ISLANDS.find((i) => i.kind === 'pond'));
  const pond = new THREE.CircleGeometry(POND.r + 1, 40).rotateX(-Math.PI / 2);
  const uv = pond.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 - 1, uv.getY(i) * 2 - 1);
  pond.translate(home.x + POND.x, home.y + POND.level, home.z + POND.z);
  const channel = new THREE.PlaneGeometry(8, 7).rotateX(-Math.PI / 2).translate(home.x - 18, home.y + POND.level - 0.02, home.z);
  channel.attributes.uv.array.fill(0);
  const geometry = mergeGeometries([withKind(pond, 0), withKind(channel, 0), ...FALLS.flatMap((f) => [fallSheet(f, 0), fallSheet(f, 1)])]);
  const mesh = new THREE.Mesh(geometry, effectMaterial({
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aKind;
      varying vec2 vUv;
      varying float vKind;
      varying vec3 vWorld, vView;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vKind = aKind;
        vWorld = position;
        vView = cameraPosition - position;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying vec2 vUv;
      varying float vKind;
      varying vec3 vWorld, vView;
      #include <fog_pars_fragment>
      ${HASH_GLSL}
      float noise1(float x) { float i = floor(x); float f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
      float noise2(vec2 p) {
        float i = floor(p.y);
        float f = fract(p.y);
        return mix(noise1(p.x + i * 37.0), noise1(p.x + (i + 1.0) * 37.0), f * f * (3.0 - 2.0 * f));
      }
      vec4 pond() {
        vec2 p = vWorld.xz;
        float ripple = sin(p.x * 1.3 + uTime * 1.1 + sin(p.y * 0.9 - uTime * 0.7) * 1.4) * sin(p.y * 1.5 - uTime * 0.9);
        float fresnel = pow(1.0 - abs(normalize(vView).y), 2.5);
        vec3 sky = mix(vec3(0.62, 0.87, 1.0), vec3(0.12, 0.2, 0.42), uNight);
        vec3 deep = mix(vec3(0.05, 0.36, 0.42), vec3(0.02, 0.1, 0.2), uNight);
        vec3 c = mix(deep, sky, 0.25 + 0.75 * fresnel) + smoothstep(0.75, 1.0, ripple) * mix(0.45, 0.35, uNight);
        return vec4(c, 0.88);
      }
      vec4 fall() {
        float layer = vKind - 1.0;
        float across = vUv.x * (layer > 0.5 ? 2.1 : 3.0);
        // Falling water stretches: strands lengthen and thin out on the way down.
        float s = sqrt(vUv.y + 6.0) * 5.0;
        float strands = noise2(vec2(across * 3.0 + layer * 9.0, s * 0.5 - uTime * (2.6 + layer)));
        float fine = noise2(vec2(across * 9.0 + 40.0, s * 0.9 - uTime * 4.2));
        float edge = 1.0 - smoothstep(0.55, 1.0, abs(vUv.x) + 0.25 * (strands - 0.5));
        float fade = 1.0 - smoothstep(18.0, 66.0, vUv.y + strands * 16.0);
        float body = smoothstep(0.25, 0.8, strands * 0.65 + fine * 0.45);
        vec3 c = mix(vec3(0.42, 0.74, 0.9), vec3(1.05), body);
        c *= mix(1.0, 0.34, uNight);
        c += vec3(0.05, 0.22, 0.34) * uNight;
        return vec4(c, edge * fade * mix(0.45, 0.95, body));
      }
      void main() {
        gl_FragColor = vKind < 0.5 ? pond() : fall();
        ${OUTPUT_GLSL}
      }
    `,
  }));
  mesh.renderOrder = 1;
  mesh.name = 'sky-water';
  return mesh;
}

// ── Motes ──

const MOTE = { PETAL: 0, FIREFLY: 1, GUST: 2, MIST: 3 };

/** Petals, fireflies, leaves riding the wind and waterfall mist: one animated point cloud. */
export function createMotes() {
  const rand = seededRandom(512);
  const share = state.quality === 'low' ? 0.5 : 1;
  /** @type {number[]} */ const position = [];
  /** @type {number[]} */ const colors = [];
  /** @type {number[]} */ const params = [];
  const color = new THREE.Color();
  const add = (/** @type {number} */ count, /** @type {number} */ kind, /** @type {number[]} */ palette, /** @type {() => number[]} */ spot) => {
    for (let i = 0; i < count * share; i++) {
      const [x, y, z, size, extra] = spot();
      position.push(x, y, z);
      color.set(palette[(rand() * palette.length) | 0]).toArray(colors, colors.length);
      params.push(rand(), kind, size, extra);
    }
  };
  const around = (/** @type {{ x: number, y: number, z: number, r: number }} */ o, /** @type {number} */ lift, size = 1, reach = 1) => () => {
    const angle = rand() * TAU;
    const d = Math.sqrt(rand()) * o.r * reach;
    return [o.x + Math.cos(angle) * d, o.y + lift * (0.3 + rand() * 0.7), o.z + Math.sin(angle) * d, size * (0.7 + rand() * 0.6), 0];
  };
  for (const island of ISLANDS) {
    if (island.kind === 'blossom') add(170, MOTE.PETAL, [0xffb3d1, 0xffd9e8, 0xff8fbd], around(island, 16, 0.75, 1.15));
    add(26, MOTE.FIREFLY, [island.glow, 0xffe9a8], around(island, 9, 0.8));
  }
  for (const u of UPDRAFTS) {
    add(26, MOTE.GUST, [0xffffff, 0xd6f7c4, 0xffe3b0], () => [u.x, u.y0, u.z, 0.55 + rand() * 0.5, u.y1 - u.y0]);
  }
  for (const f of FALLS) {
    add(46, MOTE.MIST, [0xeaf7ff], () => [f.x + f.dx * 3, f.y - 18 - rand() * (f.drop - 22), f.z + f.dz * 3, 9 + rand() * 9, f.width]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aParam', new THREE.Float32BufferAttribute(params, 4));
  const points = new THREE.Points(geometry, effectMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec4 aParam; // seed, kind, size, extra
      uniform float uTime, uNight, uScale;
      varying vec4 vColor;
      varying float vKind, vSpin;
      #include <fog_pars_vertex>
      void main() {
        float seed = aParam.x;
        float t = uTime;
        vec3 p = position;
        float alpha = 1.0;
        float size = aParam.z;
        vec3 tint = aColor * mix(1.0, 0.5, uNight);
        if (aParam.y < 0.5) {
          float k = fract(t * (0.035 + 0.03 * seed) + seed);
          p.y -= k * 30.0;
          p.x += sin(t * 0.7 + seed * 40.0) * 2.0 + k * 7.0;
          p.z += cos(t * 0.6 + seed * 60.0) * 2.0;
          alpha = smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.7, 1.0, k));
        } else if (aParam.y < 1.5) {
          p += vec3(sin(t * 0.5 + seed * 50.0) * 3.0, sin(t * 0.7 + seed * 90.0) * 1.4, cos(t * 0.45 + seed * 70.0) * 3.0);
          alpha = uNight * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * (1.0 + seed) + seed * 80.0), 2.0));
          tint = aColor * 2.4;
        } else if (aParam.y < 2.5) {
          float radius = 2.4 + 4.6 * fract(seed * 13.0);
          float k = fract(t * (0.22 + 0.16 * seed) + seed * 7.0);
          float a = k * 9.0 + seed * 44.0;
          p += vec3(cos(a) * radius, k * aParam.w, sin(a) * radius);
          alpha = smoothstep(0.0, 0.1, k) * (1.0 - smoothstep(0.8, 1.0, k));
        } else {
          float k = fract(t * 0.16 + seed);
          p += vec3((seed - 0.5) * aParam.w * 2.0, -k * 12.0, (fract(seed * 17.0) - 0.5) * aParam.w * 2.0);
          size *= 0.5 + k;
          alpha = 0.16 * sin(k * 3.14159);
          tint = aColor * mix(1.0, 0.3, uNight);
        }
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float px = size * uScale / -mvPosition.z;
        // Below a pixel, fade instead of flickering.
        vColor = vec4(tint, alpha * min(1.0, px * 0.7));
        gl_PointSize = clamp(px, 1.0, 160.0);
        vKind = aParam.y;
        vSpin = t * (1.0 + seed * 2.0) + seed * 30.0;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vColor;
      varying float vKind, vSpin;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float a;
        if (vKind < 0.5) {
          p = mat2(cos(vSpin), -sin(vSpin), sin(vSpin), cos(vSpin)) * p;
          a = 1.0 - smoothstep(0.75, 0.95, length(p * vec2(1.0, 1.7)));
        } else {
          a = 1.0 - smoothstep(0.0, 1.0, length(p));
          a *= a;
        }
        gl_FragColor = vec4(vColor.rgb, vColor.a * a);
        if (gl_FragColor.a < 0.004) discard;
        ${OUTPUT_GLSL}
      }
    `,
  }));
  // The shader moves points well away from their base positions, over most of the sky.
  points.frustumCulled = false;
  points.renderOrder = 4;
  points.name = 'sky-motes';
  return points;
}

// ── Echoes ──

/** Hidden wisps. Set `aFound` per echo to dim it. */
export function createEchoes(/** @type {number[]} */ heights) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(ECHOES.flatMap((e, i) => [e.x, heights[i], e.z]), 3));
  geometry.setAttribute('aFound', new THREE.Float32BufferAttribute(new Float32Array(ECHOES.length), 1));
  const points = new THREE.Points(geometry, effectMaterial({
    vertexShader: /* glsl */ `
      attribute float aFound;
      uniform float uTime, uScale;
      varying float vFound;
      #include <fog_pars_vertex>
      void main() {
        vFound = aFound;
        vec3 p = position;
        p.y += sin(uTime * 1.3 + position.x) * 0.8;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(mix(9.0, 5.0, aFound) * uScale / -mvPosition.z, 2.0, 420.0);
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying float vFound;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = length(p);
        float a = atan(p.y, p.x);
        float core = exp(-d * d * 42.0);
        float halo = exp(-d * d * 7.0) * (1.0 - smoothstep(0.75, 1.0, d));
        // Two sound rings, always leaving the centre.
        float ring = 0.0;
        for (int i = 0; i < 2; i++) {
          float k = fract(uTime * 0.45 + float(i) * 0.5);
          ring += (1.0 - smoothstep(0.0, 0.05, abs(d - k * 0.9))) * (1.0 - k) * (0.7 + 0.3 * sin(a * 6.0 + uTime * 2.0));
        }
        vec3 c = mix(vec3(0.5, 0.2, 1.35), vec3(0.1, 0.85, 1.2), 0.5 + 0.5 * sin(a + uTime));
        c = mix(c, vec3(2.4), core);
        float alpha = clamp(core + halo * 0.85 + ring * 0.8, 0.0, 1.0);
        gl_FragColor = vec4(mix(c, vec3(0.7, 0.75, 0.95), vFound * 0.7), alpha * mix(1.0, 0.22, vFound));
        ${OUTPUT_GLSL}
      }
    `,
  }));
  points.frustumCulled = false; // spread over the whole world, ten vertices
  points.renderOrder = 4;
  points.name = 'echoes';
  return points;
}
