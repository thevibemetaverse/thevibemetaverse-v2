// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { onVista } from './vista.js';
import { env } from './env.js';
import { gltfLoader } from './loader.js';
import { home } from './land.js';
import { on } from './bus.js';
import { ending, flag } from './story.js';
import { keyDir, palette } from './sky.js';
import { skyColors } from './lighting.js';
import { getNoiseMap } from './terrain.js';
import { REGIONS } from '../shared/land.js';

/**
 * The shape on the horizon: a giant drawn in contour lines who turns to stone as you walk up to him.
 * One mesh and one shader at every distance, so there is never a swap to notice.
 *
 * `setHeadShare(0..1)` how much of him has loaded for good. Up close most of him is always there;
 *   the crown stays open lines until the share reaches 1.
 * `setHeadWake(0..1)`  how much light stands behind his eyes. `stirHead()` one flicker of it, asleep.
 */

export const HEAD = Object.freeze({ x: REGIONS.COLD_STORAGE.x, y: -40, z: REGIONS.COLD_STORAGE.z, height: 820 });
/** The model is centred in a cube two units wide; this is that cube in the world. */
const SCALE = HEAD.height / 2;
const CENTRE = new THREE.Vector3(HEAD.x, HEAD.y + SCALE, HEAD.z);
/** He starts turning to stone at the first distance and has finished at the second. */
const FAR = 1500;
const NEAR = 760;
/** How far up the stone reaches while nobody has loaded the rest. */
const UNFINISHED = 0.79;
const SHADOW_SIZE = 1024;

/** Eyes, in the world: x, y, half width, half height. */
const EYES = [new THREE.Vector4(-117, 459, 34, 15), new THREE.Vector4(15, 460, 33, 15)];

const uniforms = {
  uTime: { value: 0 },
  uFront: { value: 0 },
  uNear: { value: 0 },
  uWake: { value: 0 },
  uVoid: { value: 1 },
  /** He keeps out of sight by day, until you're close. */
  uSeen: { value: 0 },
  uHaze: { value: palette.horizon },
  uSky: { value: palette.mid },
  uSun: { value: skyColors.sun },
  uAmbient: { value: skyColors.ambient },
  uKeyDir: { value: keyDir },
  uNoiseMap: { value: /** @type {THREE.Texture | null} */ (null) },
  uSlopeMap: { value: /** @type {THREE.Texture | null} */ (null) },
  uEyes: { value: EYES },
  uHeadShadow: { value: /** @type {THREE.Texture | null} */ (null) },
  uHeadShadowMatrix: { value: new THREE.Matrix4() },
  uHeadShadowOn: { value: 0 },
};

let share = 0;
let wake = 0;
let wakeNow = 0;
let stir = 0;
/** After he has been asked what he wants: most of the stone goes back to being lines. */
let lighter = 0;
let lighterNow = 0;
let shareNow = 0;
/** @type {THREE.BufferGeometry | null} */
let geometry = null;
/** @type {Promise<void> | null} */
let ready = null;

export function setHeadShare(/** @type {number} */ v) { share = v; }
export function setHeadWake(/** @type {number} */ v) { wake = v; }
export function stirHead(strength = 1) { stir = Math.max(stir, strength); }
export const headState = () => ({ share, wake, seen: uniforms.uSeen.value });

/** Resolves once his geometry is here. The mesh fills a cube two units wide, facing +Z. */
export async function headGeometry() {
  await ready;
  return /** @type {THREE.BufferGeometry} */ (geometry);
}

/** Baked shade per vertex: r sky seen, g how much of the light in his face reaches it. @param {string} code */
export function setHeadShade(code) {
  const bytes = Uint8Array.from(atob(code), (c) => c.charCodeAt(0));
  if (geometry && bytes.length === geometry.attributes.position.count * 2) {
    geometry.setAttribute('aShade', new THREE.BufferAttribute(bytes, 2, true));
  }
}

const VERTEX = /* glsl */ `
  attribute vec2 aShade;
  varying vec3 vP;
  varying vec3 vN;
  varying vec2 vShade;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vP = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vShade = aShade;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

/** Shadow of the whole head, for anything standing in it. */
export const HEAD_SHADOW_GLSL = /* glsl */ `
  uniform highp sampler2D uHeadShadow;
  uniform mat4 uHeadShadowMatrix;
  uniform float uHeadShadowOn;
  float headShadow(vec3 p, float bias) {
    if (uHeadShadowOn < 0.5) return 1.0;
    vec3 s = (uHeadShadowMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
    if (s.x < 0.002 || s.y < 0.002 || s.x > 0.998 || s.y > 0.998) return 1.0;
    float lit = 0.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
      lit += step(s.z - bias, texture2D(uHeadShadow, s.xy + vec2(i, j) * ${(1.4 / SHADOW_SIZE).toFixed(6)}).r);
    return lit / 9.0;
  }`;

export const headShadowUniforms = () => ({
  uHeadShadow: uniforms.uHeadShadow, uHeadShadowMatrix: uniforms.uHeadShadowMatrix, uHeadShadowOn: uniforms.uHeadShadowOn,
});

const FRAGMENT = /* glsl */ `
  uniform vec3 uHaze, uSky, uSun, uAmbient, uKeyDir;
  uniform float uTime, uFront, uNear, uVoid, uWake, uSeen;
  uniform sampler2D uNoiseMap, uSlopeMap;
  uniform vec4 uEyes[2];
  varying vec3 vP;
  varying vec3 vN;
  varying vec2 vShade;
  ${HEAD_SHADOW_GLSL}

  vec4 noise3(vec3 p, vec3 w) {
    return texture2D(uNoiseMap, p.zy) * w.x + texture2D(uNoiseMap, p.xz) * w.y + texture2D(uNoiseMap, p.xy) * w.z;
  }

  /** How the surface tips, from slopes baked beside the noise. Same projection as noise3. */
  vec3 lean3(vec3 p, vec3 w) {
    vec4 x = texture2D(uSlopeMap, p.zy) - 0.5, y = texture2D(uSlopeMap, p.xz) - 0.5, z = texture2D(uSlopeMap, p.xy) - 0.5;
    return vec3(0.0, x.y, x.x) * w.x + vec3(y.x, 0.0, y.y) * w.y + vec3(z.x, z.y, 0.0) * w.z;
  }

  /** x: inside the opening of an eye, y: how high in it. */
  vec2 eye(vec3 p) {
    vec2 best = vec2(0.0);
    for (int i = 0; i < 2; i++) {
      vec2 d = (p.xy - uEyes[i].xy) / uEyes[i].zw;
      float lens = 1.0 - d.x * d.x;
      float m = lens < 0.06 ? 0.0 : (1.0 - smoothstep(0.35, 1.0, abs(d.y) / lens)) * smoothstep(0.06, 0.4, lens) * step(-1650.0, p.z);
      if (m > best.x) best = vec2(m, d.y);
    }
    return best;
  }

  void main() {
    // The corridor goes in through his chest.
    if (abs(vP.x) < 12.5 && vP.y < 31.0 && vP.z > -1880.0) discard;
    bool inside = !gl_FrontFacing;
    vec3 n = normalize(vN);
    vec3 view = cameraPosition - vP;
    float dist = length(view);
    vec3 v = view / dist;
    float up = (vP.y + 40.0) / ${HEAD.height.toFixed(1)};
    vec3 w = pow(abs(n), vec3(4.0));
    w /= w.x + w.y + w.z;
    vec4 broad = noise3(vP / 420.0, w);

    // Contours, like a survey map of a face.
    float c = vP.y / 9.0;
    float cw = fwidth(c);
    float line = (1.0 - smoothstep(0.0, cw * 1.4, abs(fract(c - 0.5) - 0.5))) * (1.0 - smoothstep(0.35, 0.9, cw));

    float edge = up + (broad.r - 0.5) * 0.05 - uFront;
    float solid = 1.0 - step(0.0, edge);

    vec4 mid = noise3(vP / 97.0, w);
    vec4 fine = noise3(vP / 19.0, w);
    // Where he hasn't loaded, up close there is only the line and the sky behind it.
    if (solid < 0.5 && line < 0.45) {
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (inside || dither < uNear) discard;
    }

    vec3 air = mix(uHaze, uSky, clamp(up * 1.2, 0.0, 1.0));
    vec3 fill = normalize(vec3(-0.55, 0.45, 0.7));
    float key = max(dot(n, fill), 0.0);
    float rim = pow(1.0 - abs(dot(n, v)), 2.2);
    float sweep = exp(-abs(fract(uTime * 0.021) * 1.4 - 0.2 - up) * 60.0);
    vec3 wire = air * 0.82 + vec3(0.10, 0.34, 0.44) * (line * (0.18 + key * 0.75) + rim * 0.25 + sweep * 0.5) * mix(0.35, 1.0, uVoid);
    if (inside) wire = air * 0.5 + vec3(0.10, 0.34, 0.44) * line;

    // Weathered stone: broad stains, runs of meltwater, grain up close.
    float runs = texture2D(uNoiseMap, vec2((vP.x + vP.z) / 74.0, vP.y / 900.0)).g;
    float close = 1.0 - smoothstep(120.0, 620.0, dist);
    float h = mid.g * 5.0 + mid.b * 1.6 + fine.g * 1.3 * close + fine.b * 0.5 * close;
    vec3 b = normalize(n - lean3(vP / 97.0, w) * 1.5 - lean3(vP / 19.0, w) * 1.1 * close - lean3(vP / 290.0, w) * 0.9);
    float relief = clamp(0.72 + (h - 3.6) * 0.09, 0.4, 1.2);
    vec3 stone = mix(vec3(0.25, 0.255, 0.265), vec3(0.46, 0.455, 0.44), smoothstep(0.25, 0.8, broad.g * 0.6 + mid.r * 0.4));
    stone *= mix(1.0, 0.62, smoothstep(0.52, 0.78, runs) * (1.0 - abs(n.y)));
    stone *= relief;
    // The survey lines stay on him, as a groove you only find with your nose against it.
    stone *= 1.0 - line * 0.16 * close;

    float sky = vShade.x;
    // Snow lies where it can: brow, lip, collar, the parting of his hair.
    float lie = b.y * 0.35 + n.y * 0.85 + (mid.g - 0.5) * 0.5 + (fine.g - 0.5) * 0.16;
    float snow = smoothstep(0.62, 0.8, lie) * smoothstep(0.35, 0.62, sky + 0.1);
    vec3 albedo = mix(stone, vec3(0.80, 0.84, 0.9), snow);

    float sunlit = max(dot(b, uKeyDir), 0.0) * headShadow(vP + n * 5.0, 0.004);
    float bounced = max(dot(b, fill) * 0.85 + 0.15, 0.0) * mix(0.18, 1.0, vShade.y);
    vec3 glow = mix(uSky, uHaze, 0.6);
    float occ = sky * sky * 0.9 + 0.06;
    vec3 light = uSun * sunlit
      + uAmbient * occ * (0.62 + 0.38 * b.y)
      + (uSun * 0.42 + glow * 0.42) * bounced * mix(0.35, 1.0, sky)
      + glow * pow(1.0 - max(dot(n, v), 0.0), 4.0) * 0.16 * sky;
    // In the dark before anything has loaded, a cold light of his own, or he would only be a hole in the stars.
    light += vec3(0.16, 0.23, 0.31) * bounced * uVoid;
    vec3 rock = albedo * light;

    if (inside) {
      // Hollow. What light there is falls in through the crown that never loaded.
      vec3 to = vec3(-20.0, 760.0, -1880.0) - vP;
      float well = max(dot(-b, normalize(to)), 0.0);
      float reach = smoothstep(-60.0, 700.0, vP.y);
      rock = mix(stone, vec3(0.42, 0.5, 0.58), 0.25) * (uAmbient * 0.35 + uSun * 0.12 + glow * 0.25) * (0.05 + well * (0.18 + 1.3 * reach * reach));
      rock += vec3(0.02, 0.07, 0.09) * line * 0.6;
    }

    // Air between you and him.
    float haze = 0.46 * smoothstep(150.0, 1900.0, dist);
    vec3 done = mix(rock, air, inside ? 0.0 : haze);
    vec3 color = mix(wire, done, solid);
    color += vec3(0.12, 0.5, 0.62) * exp(-abs(edge) * 190.0) * (inside ? 0.25 : 0.55) * mix(0.5, 1.0, uVoid);

    vec2 e = eye(vP);
    if (e.x > 0.0 && n.z > 0.1) {
      float open = smoothstep(0.0, 0.6, uWake);
      // Light behind the stone: it gathers low in the eye first, then fills it.
      float slit = smoothstep(open * 2.0 - 0.75, open * 2.0 - 1.35, e.y);
      vec3 ember = mix(vec3(1.0, 0.36, 0.1), vec3(1.0, 0.62, 0.3), uWake * e.x);
      if (inside) color += (uHaze * 0.5 + uSun * 0.1) * e.x * 0.8;
      else color += ember * e.x * slit * uWake * (0.75 + 0.45 * uVoid) * (0.7 + 0.5 * mid.r);
    }

    // From far away he stands in the haze, not on it.
    if (!inside) color = mix(uHaze, color, max(smoothstep(0.0, 0.22, up), 1.0 - smoothstep(500.0, 1100.0, dist)));
    gl_FragColor = vec4(color, uSeen);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** @type {THREE.Mesh | null} */
let head = null;
/** @type {(() => void)[]} */
const far = [];

/** How far he has come round, from what has been said to him. */
function followStory() {
  const end = ending();
  setHeadWake(end === 'finish' ? 0 : end || flag('head_truth') ? 1 : flag('head_fifth') ? 0.66 : flag('head_2') ? 0.4 : flag('head_1') ? 0.16 : 0);
  setHeadShare(end === 'ask' ? 0 : end ? 1 : flag('head_truth') ? 0.8 : 0);
  lighter = end === 'ask' ? 1 : 0;
  if (lighter) import('./regions/cold-storage-porch.js').then((m) => m.moveIn()).catch((err) => console.warn('[horizon]', err));
}

export function initHorizon() {
  on('story:ready', followStory);
  on('story:beat', followStory);
  // The opening picture hides everything out here, so its own models come first.
  const turn = env.staged ? new Promise((resolve) => onVista(() => resolve(undefined))) : Promise.resolve();
  for (const load of [() => import('./regions/cold-storage-far.js'), () => import('./regions/chip-mesa-far.js')]) {
    turn.then(load).then((m) => { m.initFar(); far.push(m.updateFar); }).catch((err) => console.warn('[horizon]', err));
  }
  ready = turn.then(load);
  return ready;
}

async function load() {
  const gltf = await gltfLoader.loadAsync('assets/models/sol-head.glb');
  uniforms.uNoiseMap.value = getNoiseMap();
  uniforms.uSlopeMap.value = slopeMap();
  gltf.scene.updateMatrixWorld(true);
  const source = /** @type {THREE.Mesh | undefined} */ (gltf.scene.getObjectByProperty('isMesh', true));
  if (!source) return;
  geometry = fitToCube(source);
  geometry.setAttribute('aShade', new THREE.BufferAttribute(new Uint8Array(geometry.attributes.position.count * 2).fill(200), 2, true));
  head = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, transparent: true }));
  head.name = 'horizon-head';
  head.position.copy(CENTRE);
  head.scale.setScalar(SCALE);
  head.updateMatrixWorld();
  head.matrixAutoUpdate = false;
  state.scene?.add(head);
}

/** Slopes of the shared noise, medium and fine octaves added, so stone can be lit without reading its height three times. */
function slopeMap() {
  const { image } = getNoiseMap();
  const size = image.width;
  const from = /** @type {Uint8Array} */ (image.data);
  const at = (/** @type {number} */ x, /** @type {number} */ y) => {
    const i = (((y + size) % size) * size + ((x + size) % size)) * 4;
    return from[i + 1] + from[i + 2] * 0.32;
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i += 4) {
      data[i] = THREE.MathUtils.clamp(128 + (at(x + 1, y) - at(x - 1, y)) * 2.2, 0, 255);
      data[i + 1] = THREE.MathUtils.clamp(128 + (at(x, y + 1) - at(x, y - 1)) * 2.2, 0, 255);
      data[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** The file stores small integers behind a transform; plain floats are easier to reuse. @param {THREE.Mesh} source */
function fitToCube(source) {
  const from = source.geometry;
  if (!from.attributes.normal) from.computeVertexNormals();
  const count = from.attributes.position.count;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const turn = new THREE.Matrix3().getNormalMatrix(source.matrixWorld);
  const v = new THREE.Vector3();
  const box = new THREE.Box3();
  for (let i = 0; i < count; i++) {
    box.expandByPoint(v.fromBufferAttribute(from.attributes.position, i).applyMatrix4(source.matrixWorld));
    v.toArray(position, i * 3);
    v.fromBufferAttribute(from.attributes.normal, i).applyMatrix3(turn).normalize().toArray(normal, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setIndex(from.index);
  const middle = box.getCenter(new THREE.Vector3());
  const s = 2 / (box.max.y - box.min.y);
  geo.translate(-middle.x, -middle.y, -middle.z).scale(s, s, s);
  geo.computeBoundingSphere();
  return geo;
}

// --- His shadow. It covers half the valley, far past what the sun's own shadow map reaches. ---

/** @type {THREE.WebGLRenderTarget | null} */
let shadowTarget = null;
/** @type {THREE.Scene} */
let shadowScene;
const shadowCamera = new THREE.OrthographicCamera(-620, 620, 620, -620, 10, 2600);
const shadowAim = new THREE.Vector3(0, 0, 0);

function updateShadow(/** @type {THREE.Camera} */ camera) {
  const { renderer } = state;
  if (!renderer || !head || camera.position.distanceTo(CENTRE) > 1300) {
    uniforms.uHeadShadowOn.value = 0;
    return;
  }
  uniforms.uHeadShadowOn.value = 1;
  if (shadowTarget && shadowAim.distanceTo(keyDir) < 0.012) return;
  shadowAim.copy(keyDir);
  if (!shadowTarget) {
    shadowTarget = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, { depthTexture: new THREE.DepthTexture(SHADOW_SIZE, SHADOW_SIZE, THREE.UnsignedIntType) });
    uniforms.uHeadShadow.value = shadowTarget.depthTexture;
    shadowScene = new THREE.Scene();
    const caster = new THREE.Mesh(head.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
    caster.matrixAutoUpdate = false;
    caster.matrix.copy(head.matrix);
    shadowScene.add(caster);
  }
  shadowCamera.position.copy(CENTRE).addScaledVector(shadowAim, 1300);
  shadowCamera.up.set(0, Math.abs(shadowAim.y) > 0.98 ? 0 : 1, Math.abs(shadowAim.y) > 0.98 ? 1 : 0);
  shadowCamera.lookAt(CENTRE);
  shadowCamera.updateMatrixWorld();
  uniforms.uHeadShadowMatrix.value.multiplyMatrices(shadowCamera.projectionMatrix, shadowCamera.matrixWorldInverse);
  const target = renderer.getRenderTarget();
  renderer.setRenderTarget(shadowTarget);
  renderer.clear();
  renderer.render(shadowScene, shadowCamera);
  renderer.setRenderTarget(target);
}

export function updateHorizon(delta = 1 / 60) {
  const { camera } = state;
  for (const update of far) update();
  if (!camera || !head) return;
  const away = Math.hypot(camera.position.x - HEAD.x, camera.position.z - HEAD.z);
  // Stays solid for most of the way out, or the moon shows through his cheek.
  const close = 1 - THREE.MathUtils.smoothstep(away, 650, 1000) ** 4;
  uniforms.uSeen.value = env.staged ? 0 : Math.max(close, home.lit ? Math.max(env.night, env.golden * 0.4) : 0);
  head.visible = uniforms.uSeen.value > 0.002;
  if (!head.visible) return;
  uniforms.uTime.value = env.shaderTime;
  uniforms.uVoid.value = Math.max(env.unloaded, env.night);
  const near = 1 - THREE.MathUtils.smoothstep(camera.position.distanceTo(CENTRE), NEAR, FAR);
  uniforms.uNear.value = near;
  shareNow += (share - shareNow) * (1 - Math.exp(-delta * 0.35));
  lighterNow += (lighter - lighterNow) * (1 - Math.exp(-delta * 0.25));
  uniforms.uFront.value = THREE.MathUtils.lerp(Math.max(shareNow * 1.12, near * UNFINISHED * 1.02), 0.27, lighterNow);
  stir = Math.max(0, stir - delta * 0.3);
  wakeNow += (wake - wakeNow) * (1 - Math.exp(-delta * 0.5));
  // Asleep: a flicker behind the stone, like someone dreaming.
  const dream = stir * (0.3 + 0.25 * Math.sin(env.shaderTime * 7.1) * Math.sin(env.shaderTime * 3.3));
  uniforms.uWake.value = Math.max(wakeNow * (0.94 + 0.06 * Math.sin(env.shaderTime * 1.7)), dream);
  updateShadow(camera);
}
