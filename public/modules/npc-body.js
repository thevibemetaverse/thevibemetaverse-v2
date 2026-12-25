// @ts-check
import * as THREE from 'three';
import { gltfLoader } from './loader.js';
import { facing, patchLoad } from './load-field.js';
import { PIECES, PROPS } from './npc-clothes.js';

/**
 * People, tailored in code. One human body (the Explorer's, thinned to 9K triangles by assets/models/people.bin)
 * is cut into skin, shirt, trousers and shoes. Clothes are the same surfaces dyed, let out and extended, so
 * they always fit. All that a person wears or holds is one skinned mesh: two draw calls, hair included.
 *
 * Rest pose: arms out, 10 units tall, facing +Z, left is +X.
 *
 * @typedef {Object} Face - 0 is the original, ±1 a lot
 * @property {number} [jaw] width of the jaw
 * @property {number} [chin]
 * @property {number} [eyes] width across the eyes
 * @property {number} [wide] cheeks
 * @property {number} [hollow] under the cheekbones
 * @property {number} [long] from the eyes down
 * @property {number} [ridge] over the eyes
 * @property {number} [gap] between the eyes
 * @property {number} [size] of the eyes
 * @property {number} [nose] how far it sticks out
 * @property {number} [nosew] its width
 * @property {number} [drop] its length
 * @property {number} [mouth] its width
 * @property {number} [lips] their fullness
 * @property {number} [brow] thickness of the eyebrows, 0..1
 * @property {number} [arch] their slant: up at the outer end, or down
 * @property {string} [browColor] if not the hair's
 * @property {number} [iris] 0 nearly black, 0.4 brown, 0.7 green, 1 gray-blue
 * @property {number} [age] 0..1 lines; below 0, freckles
 *
 * @typedef {Object} Look
 * @property {number} [height] - 1 is the player's height
 * @property {number} [width]
 * @property {string} [skin] - multiplies the skin; white leaves it as it is
 * @property {Face} [face]
 * @property {string} [hair] - color
 * @property {'crop' | 'slick' | 'buzz' | 'bun' | 'long' | 'bald'} [cut]
 * @property {string} [beard] - color
 * @property {{ color: string, sleeves?: 'short' | 'rolled' | 'long', rough?: number, loose?: number, open?: number, inner?: string }} top
 *   open: how wide the front hangs open, showing `inner`
 * @property {string} [legs]
 * @property {string} [shoes]
 * @property {{ color: string, hem: number, open?: number, flare?: number, rough?: number }} [coat] - a skirt from the waist down to height `hem`
 * @property {Array<[string, string?, string?]>} [wear] - [piece, color, second color], see PIECES in npc-clothes.js
 * @property {string} [prop] - what they carry, see PROPS
 */

const HEIGHT = 10;
/** The source meshes in file order, as people.bin lists them, and how bright the dyed ones' textures are. */
const PARTS = ['hair', 'shirt', 'shoes', 'jeans', 'arms', 'head', 'nails'];
const LUMA = { shirt: 0.226, shoes: 0.274, jeans: 0.0175 };
/** How a surface takes its color: over the texture, over its shading only, or as plain cloth. */
const TINT = 0;
const DYE = 1;
const PLAIN = 2;

/** @typedef {{ p: Float32Array, n: Float32Array, uv: Float32Array, si: Uint16Array, sw: Float32Array, tri: Uint16Array }} Part */
/** @typedef {{ parts: Record<string, Part>, bones: { name: string, parent: number, at: THREE.Matrix4 }[], index: Record<string, number>, map: THREE.Texture, hairMap: THREE.Texture }} Source */
/** @typedef {{ color: THREE.Color, mode?: number, luma?: number, rough?: number, glow?: number, open?: number[], face?: number[], look?: number[] }} Paint */

/** @type {Promise<Source> | null} */
let source = null;

const shortName = (/** @type {string} */ n) => n.replace(/^mixamorig:?/, '').replace(/_\d+$/, '');
const { sin, cos, abs, max, min, PI, exp } = Math;
export const ramp = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => {
  const t = max(0, min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** @returns {Promise<Source>} */
async function load() {
  const [gltf, list] = await Promise.all([
    gltfLoader.loadAsync('assets/models/metaverse-explorer.glb'),
    fetch('assets/models/people.bin').then((r) => r.arrayBuffer()).then((b) => new Uint16Array(b)),
  ]);
  const { scene } = gltf;
  scene.updateMatrixWorld(true);
  /** @type {THREE.SkinnedMesh[]} */
  const meshes = [];
  scene.traverse((o) => { if (/** @type {any} */ (o).isSkinnedMesh) meshes.push(/** @type {any} */ (o)); });
  const bounds = new THREE.Box3().setFromObject(scene);
  const scale = HEIGHT / (bounds.max.y - bounds.min.y);
  const fit = new THREE.Matrix4().makeScale(scale, scale, scale).setPosition(0, -bounds.min.y * scale, 0.2);

  /** @type {Source['bones']} */
  const bones = [];
  /** @type {Record<string, number>} */
  const index = {};
  const seat = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  scene.traverse((o) => {
    if (!(/** @type {any} */ (o).isBone) || o.name === '_rootJoint') return;
    const name = shortName(o.name);
    // Four meshes, four copies of the skeleton in the packed file: the first will do.
    if (name in index) return;
    fit.clone().multiply(o.matrixWorld).decompose(seat, turn, size);
    index[name] = bones.length;
    bones.push({ name, parent: index[shortName(o.parent?.name ?? '')] ?? -1, at: new THREE.Matrix4().compose(seat, turn, one) });
  });
  for (const side of ['Left', 'Right']) {
    const parent = index[`${side}Hand`];
    seat.setFromMatrixPosition(bones[parent].at).add(size.set(side === 'Left' ? 0.42 : -0.42, -0.12, 0.05));
    index[`${side}Prop`] = bones.length;
    bones.push({ name: `${side}Prop`, parent, at: new THREE.Matrix4().setPosition(seat) });
  }

  /** @type {Record<string, Part>} */
  const parts = {};
  let read = PARTS.length;
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  meshes.forEach((mesh, m) => {
    const { position, normal, uv, skinIndex, skinWeight } = /** @type {Record<string, THREE.BufferAttribute>} */ (mesh.geometry.attributes);
    const count = position.count;
    const map = mesh.skeleton.bones.map((b) => index[shortName(b.name)] ?? 0);
    const part = {
      p: new Float32Array(count * 3), n: new Float32Array(count * 3), uv: new Float32Array(count * 2),
      si: new Uint16Array(count * 4), sw: new Float32Array(count * 4), tri: list.slice(read, (read += list[m] * 3)),
    };
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(position, i);
      w.fromBufferAttribute(normal, i).multiplyScalar(0.001).add(v);
      mesh.applyBoneTransform(i, v);
      mesh.applyBoneTransform(i, w);
      v.applyMatrix4(mesh.matrixWorld).applyMatrix4(fit);
      w.applyMatrix4(mesh.matrixWorld).applyMatrix4(fit).sub(v).normalize();
      v.toArray(part.p, i * 3);
      w.toArray(part.n, i * 3);
      part.uv[i * 2] = uv.getX(i);
      part.uv[i * 2 + 1] = uv.getY(i);
      for (let k = 0; k < 4; k++) {
        part.si[i * 4 + k] = map[skinIndex.getComponent(i, k)];
        part.sw[i * 4 + k] = skinWeight.getComponent(i, k);
      }
    }
    parts[PARTS[m]] = part;
  });
  const material = (/** @type {number} */ i) => /** @type {any} */ (meshes[i].material);
  return { parts, bones, index, map: material(1).map, hairMap: material(0).map };
}

// -- Materials --

/** @type {THREE.MeshStandardMaterial | null} */
let clothMaterial = null;
/** @type {Map<string, THREE.MeshStandardMaterial>} */
const hairMaterials = new Map();

const NOISE_GLSL = /* glsl */ `
  float clothHash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float clothNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(clothHash(i), clothHash(i + vec3(1,0,0)), f.x), mix(clothHash(i + vec3(0,1,0)), clothHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(clothHash(i + vec3(0,0,1)), clothHash(i + vec3(1,0,1)), f.x), mix(clothHash(i + vec3(0,1,1)), clothHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

/**
 * A face over the one in the file: its own features are softened away, and this person's are drawn in where they'd be.
 * vFace: where on the unshaped head, and age. vLook: eyebrows (1 + thickness), their slant, iris, lips. vOpen: the eyebrows' color.
 */
const FACE_GLSL = /* glsl */ `
  vec3 faceOf(vec3 worn, vec3 soft, inout float rough) {
    float x = abs(vFace.x), y = vFace.y, front = smoothstep(0.1, 0.32, vFace.z), age = max(vFace.w, 0.0);
    vec2 e = (vec2(x, y) - vec2(0.166, 9.383)) / vec2(0.088, 0.046);
    float eye = front * (1.0 - smoothstep(0.75, 1.25, length(e)));
    float mouth = front * (1.0 - smoothstep(0.7, 1.2, length((vec2(x, y) - vec2(0.0, 9.0)) / vec2(0.125, 0.036))));
    float under = front * (1.0 - smoothstep(0.6, 1.2, length((vec2(x, y) - vec2(0.0, 9.11)) / vec2(0.1, 0.04))));
    vec3 c = mix(soft, worn, max(0.3, max(eye, max(mouth * 0.8, under * 0.8))));
    // Where the old eyebrows were, skin.
    float was = front * smoothstep(9.41, 9.44, y) * (1.0 - smoothstep(9.5, 9.55, y)) * (1.0 - smoothstep(0.3, 0.36, x)) * smoothstep(0.03, 0.07, x);
    c = mix(c, max(c, vec3(0.62, 0.36, 0.25)), was);
    // No hair on this one: the hair in the file goes too.
    if (vLook.w > 5.0) c = mix(vec3(0.6, 0.35, 0.25) * (0.94 + 0.1 * clothNoise(vFace.xyz * 6.0)), c, front * (1.0 - smoothstep(9.5, 9.6, y)) * (1.0 - smoothstep(0.3, 0.4, x)));
    c *= vDye;
    // Iris and pupil.
    float r = length(vec2(x - 0.166, y - 9.386));
    vec3 iris = vLook.z < 0.5 ? mix(vec3(0.012, 0.007, 0.004), vec3(0.16, 0.07, 0.025), vLook.z * 2.0) : mix(vec3(0.075, 0.075, 0.03), vec3(0.08, 0.125, 0.15), vLook.z * 2.0 - 1.0);
    c = mix(c, iris * (0.55 + r * 22.0), front * eye * (1.0 - smoothstep(0.022, 0.027, r)));
    c = mix(c, vec3(0.004), front * eye * (1.0 - smoothstep(0.009, 0.013, r)));
    rough = mix(rough, 0.16, eye * (1.0 - smoothstep(0.026, 0.032, r)));
    // Lips.
    c = mix(c, c * vec3(0.98, 0.62, 0.6), mouth * clamp(0.35 + (vLook.w > 5.0 ? vLook.w - 10.0 : vLook.w) * 0.5, 0.0, 1.0));
    // Eyebrows, hair by hair.
    float s = (x - 0.075) / 0.225;
    float line = 9.462 + vLook.y * (s - 0.35) * 0.05 - (s - 0.55) * (s - 0.55) * 0.05;
    float thick = (0.008 + (vLook.x - 1.0) * 0.03) * smoothstep(-0.05, 0.2, s) * (1.0 - smoothstep(0.55, 1.05, s) * 0.8);
    float hairs = 0.8 + 0.2 * sin((x - y * 0.7) * 620.0);
    float browed = front * step(-0.05, s) * step(s, 1.05) * (1.0 - smoothstep(thick * 0.55, thick * 1.25, abs(y - line)));
    c = mix(c, vOpen.rgb, browed * (0.72 + 0.25 * hairs));
    // Lines come with age: across the forehead, beside the nose, at the corners and under the eyes.
    if (age > 0.0) {
      float w = clothNoise(vFace.xyz * vec3(9.0, 3.0, 9.0)) * 0.03;
      float brow = 0.0;
      for (float k = 0.0; k < 3.0; k++) brow += exp(-pow((y - 9.545 - k * 0.042 - w) / 0.005, 2.0)) * (1.0 - smoothstep(0.12, 0.28, x));
      float fold = exp(-pow((x - 0.085 - (9.1 - y) * 0.5) / 0.009, 2.0)) * smoothstep(8.93, 8.98, y) * (1.0 - smoothstep(9.08, 9.13, y));
      float crow = smoothstep(0.255, 0.275, x) * (1.0 - smoothstep(0.31, 0.35, x)) * smoothstep(0.5, 1.0, sin((y - 9.38) * 210.0 + x * 20.0)) * (1.0 - smoothstep(0.02, 0.05, abs(y - 9.38)));
      float bag = exp(-pow((y - 9.318 - pow(x - 0.166, 2.0) * 3.0) / 0.007, 2.0)) * (1.0 - smoothstep(0.05, 0.09, abs(x - 0.166)));
      c *= 1.0 - front * age * clamp(brow * 0.4 + fold * 0.5 + crow * 0.35 + bag * 0.4, 0.0, 0.6);
    }
    float spots = smoothstep(0.7, 0.8, clothNoise(vFace.xyz * 74.0)) * exp(-pow((y - 9.24) / 0.09, 2.0)) * (1.0 - smoothstep(0.24, 0.36, x));
    return c * (1.0 - front * max(-vFace.w, 0.0) * spots * 0.32);
  }`;

/** A soft light from beside the lens on whoever is talking, only as much as the place itself is short of. */
const FILL_GLSL = /* glsl */ `
  float held = uFacing.w * (1.0 - smoothstep(0.9, 2.6, distance(vLoad, uFacing.xyz)));
  if (held > 0.0) {
    float toward = 0.35 + 0.65 * max(0.0, dot(normal, normalize(normalize(vViewPosition) + vec3(-0.5, 0.35, 0.0))));
    float has = dot(outgoingLight, vec3(0.3, 0.59, 0.11)) / (dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) + 0.02);
    outgoingLight += diffuseColor.rgb * vec3(1.0, 0.86, 0.72) * toward * held * (0.5 + 0.7 * (1.0 - smoothstep(0.0, 0.12, dot(diffuseColor.rgb, vec3(0.33))))) * (1.0 - smoothstep(0.15, 1.0, has));
  }
  #include <opaque_fragment>`;

function cloth(/** @type {THREE.Texture} */ map) {
  if (clothMaterial) return clothMaterial;
  const m = new THREE.MeshStandardMaterial({ map, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uFacing = { value: facing };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aDye; attribute vec3 aWear; attribute vec4 aOpen; attribute vec4 aFace; attribute vec4 aLook;
        varying vec4 vFace; varying vec4 vLook;
        varying vec3 vDye; varying vec3 vWear; varying vec4 vOpen; varying vec3 vRest;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vDye = aDye; vWear = aWear; vOpen = aOpen; vRest = position; vFace = aFace; vLook = aLook;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec4 uFacing;
        varying vec3 vDye; varying vec3 vWear; varying vec4 vOpen; varying vec3 vRest; varying vec4 vFace; varying vec4 vLook;
        ${NOISE_GLSL}
        ${FACE_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 worn = texture2D(map, vMapUv).rgb;
        float shade = vWear.x < 1.5 ? dot(worn, vec3(0.3, 0.59, 0.11)) : 1.0;
        float wearRough = vWear.y;
        vec3 tone = vWear.x < 0.5 ? worn * vDye : vDye * shade;
        if (vLook.x > 0.0) tone = faceOf(worn, texture2D(map, vMapUv, 5.0).rgb, wearRough);
        if (vOpen.w > 0.0 && vRest.z > 0.0) {
          float gap = vOpen.w * (0.5 + 0.5 * smoothstep(5.6, 8.2, vRest.y)) - abs(vRest.x);
          float aa = fwidth(vRest.x) + 0.01;
          float inside = smoothstep(-aa, aa, gap);
          tone = mix(tone, vOpen.rgb, inside);
          tone *= 1.0 - 0.6 * exp(-abs(gap) * 13.0); // the edge of the cloth, and its shadow
          wearRough = mix(wearRough, 0.9, inside);
        }
        if (vWear.x >= 0.5) tone *= 0.84 + 0.4 * clothNoise(vRest * 2.1) * clothNoise(vRest * 7.0 + 3.0) + 0.1 * clothNoise(vRest * 22.0);
        diffuseColor.rgb = tone;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(wearRough + (vWear.x >= 0.5 ? (clothNoise(vRest * 5.0) - 0.5) * 0.18 : 0.0), 0.08, 1.0);')
      // A little of a surface's own color in full shade, so nobody's face goes to ash.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * (0.07 + vWear.z);')
      .replace('#include <opaque_fragment>', FILL_GLSL);
  };
  m.customProgramCacheKey = () => 'npc-cloth';
  clothMaterial = patchLoad(m, true);
  return clothMaterial;
}

function hairMaterial(/** @type {THREE.Texture} */ map, /** @type {string} */ color) {
  let m = hairMaterials.get(color);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.55 });
  const dye = new THREE.Color(color);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDye = { value: dye };
    shader.uniforms.uFacing = { value: facing };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uDye;\nuniform vec4 uFacing;')
      .replace('#include <opaque_fragment>', FILL_GLSL)
      // The strands are nearly black in the file: keep their pattern, lift it, then dye.
      .replace('#include <map_fragment>', `vec4 strand = texture2D(map, vMapUv);
        diffuseColor = vec4(uDye * clamp(0.45 + dot(strand.rgb, vec3(1.0)) * 9.0, 0.0, 1.7), strand.a);`);
  };
  m.customProgramCacheKey = () => 'npc-hair';
  hairMaterials.set(color, patchLoad(m, true));
  return m;
}

// -- Tailoring --

/** Collects everything one person is made of. */
export class Pattern {
  constructor(/** @type {Source} */ src) {
    this.src = src;
    this.count = 0;
    /** @type {Record<string, number[]>} */
    this.a = { position: [], normal: [], uv: [], skinIndex: [], skinWeight: [], aDye: [], aWear: [], aOpen: [], aFace: [], aLook: [] };
    /** @type {number[]} */
    this.tri = [];
  }

  /** Middle of a palm, arms out. @param {'Left' | 'Right'} side */
  hand(side) {
    return new THREE.Vector3().setFromMatrixPosition(this.src.bones[this.src.index[`${side}Prop`]].at);
  }

  #paint(/** @type {Paint} */ { mode = PLAIN, luma = 1, rough = 0.9, glow = 0, color, open, face, look }, /** @type {number[]} */ at) {
    this.a.aDye.push(color.r / luma, color.g / luma, color.b / luma);
    this.a.aWear.push(mode, rough, glow);
    this.a.aOpen.push(...(open ?? [0, 0, 0, 0]));
    this.a.aFace.push(at[0], at[1], at[2], face?.[0] ?? 0);
    this.a.aLook.push(...(look ?? [0, 0, 0, 0]));
  }

  /**
   * Part of the body, let out by `inflate`, painted by `paint(x, y, z)`.
   * @param {string} name
   * @param {{ paint: (x: number, y: number, z: number) => Paint, inflate?: (x: number, y: number, z: number) => number, keep?: (x: number, y: number, z: number) => boolean, shape?: (p: number[]) => void }} o
   */
  body(name, { paint, inflate, keep, shape }) {
    const { p, n, uv, si, sw, tri } = this.src.parts[name];
    /** @type {Map<number, number>} */
    const used = new Map();
    for (let t = 0; t < tri.length; t += 3) {
      if (keep) {
        const [a, b, c] = [tri[t] * 3, tri[t + 1] * 3, tri[t + 2] * 3];
        if (!keep((p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3)) continue;
      }
      for (let k = 0; k < 3; k++) {
        const v = tri[t + k];
        let to = used.get(v);
        if (to === undefined) {
          to = this.count++;
          used.set(v, to);
          const i = v * 3;
          const at = [p[i], p[i + 1], p[i + 2]];
          const out = inflate?.(at[0], at[1], at[2]) ?? 0;
          this.#paint(paint(at[0], at[1], at[2]), at);
          for (let c = 0; c < 3; c++) at[c] += n[i + c] * out;
          shape?.(at);
          this.a.position.push(...at);
          this.a.normal.push(n[i], n[i + 1], n[i + 2]);
          this.a.uv.push(uv[v * 2], uv[v * 2 + 1]);
          for (let c = 0; c < 4; c++) {
            this.a.skinIndex.push(si[v * 4 + c]);
            this.a.skinWeight.push(sw[v * 4 + c]);
          }
        }
        this.tri.push(to);
      }
    }
  }

  /**
   * A made shape bound to bones: one name, or a function giving [bone, weight] pairs.
   * @param {THREE.BufferGeometry} geo
   * @param {string | ((x: number, y: number, z: number) => Array<[string, number]>)} bone
   * @param {{ color: string | THREE.Color, rough?: number, glow?: number }} s
   */
  add(geo, bone, { color, rough = 0.9, glow = 0 }) {
    const start = this.count;
    const { position, normal } = geo.attributes;
    const paint = { color: new THREE.Color(color), rough, glow };
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      this.a.position.push(x, y, z);
      this.a.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      this.a.uv.push(0, 0);
      const bind = typeof bone === 'string' ? /** @type {Array<[string, number]>} */ ([[bone, 1]]) : bone(x, y, z);
      for (let k = 0; k < 4; k++) {
        this.a.skinIndex.push(bind[k] ? this.src.index[bind[k][0]] : 0);
        this.a.skinWeight.push(bind[k]?.[1] ?? 0);
      }
      this.#paint(paint, [x, y, z]);
      this.count++;
    }
    for (let i = 0; i < (geo.index?.count ?? position.count); i++) this.tri.push(start + (geo.index?.getX(i) ?? i));
  }

  build() {
    const geo = new THREE.BufferGeometry();
    for (const [name, list] of Object.entries(this.a)) {
      geo.setAttribute(name, new THREE.BufferAttribute(name === 'skinIndex' ? new Uint16Array(list) : new Float32Array(list), list.length / this.count));
    }
    geo.setIndex(this.tri);
    return geo;
  }
}

/**
 * Cloth hung on rings: `ring(t, angle)` gives the ellipse at t from top (0) to bottom (1). `from`/`to`: the arc it covers, 0 at the front.
 * @param {{ rows: number, cols: number, from?: number, to?: number, ring: (t: number, a: number) => { y: number, rx: number, rz: number, z?: number } }} o
 */
export function loft({ rows, cols, from = 0, to = PI * 2, ring }) {
  const pos = [];
  const tri = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const a = from + (to - from) * (c / cols);
      const { y, rx, rz, z = -0.02 } = ring(r / rows, a);
      pos.push(sin(a) * rx, y, cos(a) * rz + z);
      if (r === rows || c === cols) continue;
      const i = r * (cols + 1) + c;
      tri.push(i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(tri);
  geo.computeVertexNormals();
  return geo;
}

const hairline = (/** @type {number} */ z) => (z > 0.25 ? 9.62 : z > -0.12 ? 9.62 - (0.25 - z) * 1.6 : 8.82);
/** Where hair grows: up from the brow, round behind the ears, down to the nape. */
export const scalp = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, low = 0) => {
  return y > hairline(z) + low && !(abs(x) > 0.54 && y < 9.42 && z > -0.3);
};

/** Skirts and aprons follow the legs more the lower they hang. */
export const hang = (/** @type {number} */ top, /** @type {number} */ hem, share = 0.72) => (/** @type {number} */ x, /** @type {number} */ y) => {
  const k = (1 - ramp(y, hem, top)) * share;
  const left = ramp(x, -0.7, 0.7);
  return /** @type {Array<[string, number]>} */ ([['Hips', 1 - k], ['LeftUpLeg', k * left], ['RightUpLeg', k * (1 - left)]]);
};

/** @param {Look} look @param {Source} src */
function tailor(look, src) {
  const p = new Pattern(src);
  const skin = new THREE.Color(look.skin ?? '#ffffff');
  const { top } = look;
  const topColor = new THREE.Color(top.color);
  const rough = top.rough ?? 0.92;
  const loose = top.loose ?? 0.03;
  const open = top.open ? [...new THREE.Color(top.inner ?? '#c9c4ba').toArray(), top.open] : undefined;
  const cuff = { short: 0, rolled: 2.75, long: 3.72 }[top.sleeves ?? 'short'];

  p.body('shirt', {
    paint: () => ({ color: topColor, mode: DYE, luma: LUMA.shirt, rough, open }),
    // Tucked in where it meets the sleeve, so the join reads as a seam.
    inflate: (x, _y, z) => (open && z > 0 && abs(x) < open[3] * 0.8 ? 0 : loose - (cuff ? ramp(abs(x), 1.78, 1.97) * (loose + 0.04) : 0)),
  });
  p.body('jeans', { paint: () => ({ color: new THREE.Color(look.legs ?? '#23262e'), mode: DYE, luma: LUMA.jeans }) });
  p.body('shoes', { paint: () => ({ color: new THREE.Color(look.shoes ?? '#26231f'), mode: DYE, luma: LUMA.shoes, rough: 0.6 }) });
  p.body('arms', {
    keep: (x) => abs(x) > 1.62,
    paint: (x) => (abs(x) < cuff ? { color: topColor, rough } : { color: skin, mode: TINT, rough: 0.6 }),
    inflate: (x) => (abs(x) < cuff ? loose * 0.9 + 0.05 + (ramp(abs(x), 1.62, 1.9) * 0.1 - 0.08) * (1 - ramp(abs(x), 1.95, 2.5)) + ramp(abs(x), cuff - 0.5, cuff) * 0.03 : 0),
  });
  for (const s of cuff ? [1, -1] : []) {
    const thick = cuff > 3 ? 0.235 : 0.33;
    p.add(new THREE.TorusGeometry(thick + loose * 0.6, 0.075, 6, 18).rotateY(PI / 2).scale(1.5, 0.82, 1).translate(s * cuff, 8.21, cuff > 3 ? -0.26 : -0.29),
      s > 0 ? 'LeftForeArm' : 'RightForeArm', { color: topColor, rough });
  }
  head(p, look, skin);
  if (look.coat) {
    const { hem, flare = 0.45, open: gap = 0.22, color, rough: coatRough = rough } = look.coat;
    p.add(loft({
      rows: 12, cols: 34, from: gap, to: PI * 2 - gap,
      ring: (t, a) => ({
        y: 6.35 - t * (6.35 - hem), z: -0.05,
        rx: 1.07 + loose + t * flare + sin(a * 7) * 0.07 * t, rz: 0.72 + loose + t * flare * 0.9 + cos(a * 6) * 0.07 * t,
      }),
    }), hang(6, hem), { color, rough: coatRough });
    p.add(new THREE.CylinderGeometry(1.1 + loose, 1.1 + loose, 0.24, 30, 1, true).scale(1, 1, 0.69).translate(0, 6.3, -0.05), 'Hips',
      { color: new THREE.Color(color).multiplyScalar(0.7), rough: 0.6 });
  }
  for (const [piece, a = '#888888', b = ''] of look.wear ?? []) PIECES[piece](p, a, b);
  if (look.prop) PROPS[look.prop](p);
  return p.build();
}

/** Face, beard and hair. @param {Pattern} p @param {Look} look @param {THREE.Color} skin */
function head(p, look, skin) {
  const { jaw = 0, nose = 0, chin = 0, eyes = 0, wide = 0, hollow = 0, long = 0, ridge = 0, gap = 0, size = 0, nosew = 0, drop = 0, mouth = 0, lips = 0, brow = 0.4, arch = 0, iris = 0.4, age = 0 } = look.face ?? {};
  const browColor = new THREE.Color(look.face?.browColor ?? look.hair ?? '#2a1d14').multiplyScalar(0.7);
  const features = { open: [...browColor.toArray(), 0], face: [age], look: [1 + brow, arch, iris, lips + (look.cut === 'bald' ? 10 : 0)] };
  /** How much of a bump at (cx, cy) reaches here. */
  const near = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ rx, /** @type {number} */ ry) => exp(-(((abs(x) - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
  const shape = (/** @type {number[]} */ at) => {
    const [x, y, z] = at;
    if (y < 8.55) return;
    const low = exp(-(((y - 8.85) / 0.22) ** 2));
    at[0] = x * (1 + jaw * 0.16 * low + eyes * 0.05 * exp(-(((y - 9.35) / 0.2) ** 2)));
    const tip = exp(-((x / 0.13) ** 2) - ((y - 9.15) / 0.15) ** 2) * ramp(z, 0.45, 0.7);
    at[2] = z + nose * 0.13 * tip + chin * 0.08 * exp(-((x / 0.2) ** 2) - ((y - 8.72) / 0.12) ** 2) * ramp(z, 0.2, 0.5);
    at[1] = y - chin * 0.07 * low * ramp(z, 0.1, 0.5);
    const front = ramp(z, 0.15, 0.45);
    const s = Math.sign(x);
    at[0] += x * wide * 0.13 * exp(-(((y - 9.12) / 0.2) ** 2));
    at[0] -= s * hollow * 0.045 * near(x, y, 0.33, 9.0, 0.14, 0.12);
    at[2] -= hollow * 0.03 * near(x, y, 0.27, 9.02, 0.1, 0.1) * front;
    at[2] += ridge * 0.05 * near(x, y, 0.15, 9.47, 0.16, 0.05) * front;
    const eye = near(x, y, 0.166, 9.383, 0.11, 0.07) * front;
    at[0] += s * gap * 0.035 * eye + (x - s * 0.166) * size * 0.32 * eye;
    at[1] += (y - 9.383) * size * 0.4 * eye;
    const beak = near(x, y, 0, 9.14, 0.13, 0.1) * front;
    at[0] += x * nosew * 0.45 * beak;
    at[1] -= drop * 0.05 * beak;
    const lip = near(x, y, 0, 9.0, 0.15, 0.06) * front;
    at[0] += x * mouth * 0.28 * lip;
    at[1] += (y - 9.0) * lips * 0.6 * lip;
    at[2] += lips * 0.02 * lip;
    at[1] -= long * 0.07 * ramp(-y, -9.33, -8.8) * ramp(y, 8.55, 8.75);
  };
  p.body('head', { paint: () => ({ color: skin, mode: TINT, rough: 0.58, ...features }), shape });
  if (look.beard) {
    const color = new THREE.Color(look.beard);
    p.body('head', {
      keep: (x, y, z) => y < 9.12 - ramp(z, 0.2, 0.6) * 0.08 && y > 8.6 && z > 0.08 && !(abs(x) < 0.15 && y > 8.9),
      // Thin at the edges, so it grows out of the face.
      inflate: (x, y, z) => -0.01 + ramp(z, 0.08, 0.3) * ramp(-y, -9.08, -8.75) * ramp(y, 8.58, 8.68) * 0.2 * (abs(x) < 0.2 ? ramp(-y, -8.93, -8.8) : 1), shape, paint: () => ({ color, rough: 0.95 }),
    });
  }
  const cut = look.cut ?? 'crop';
  if (cut === 'crop' || cut === 'bald') return;
  const hair = { color: new THREE.Color(look.hair ?? '#2a1d14'), rough: 0.6 };
  const thick = { buzz: 0.035, slick: 0.1, bun: 0.12, long: 0.16 }[cut];
  p.body('head', {
    keep: (x, y, z) => scalp(x, y, z, cut === 'slick' ? 0.05 : 0), paint: () => hair, shape,
    inflate: (x, y, z) => -0.012 + ramp(y - hairline(z), 0, 0.16) * thick * (0.75 + 0.5 * ramp(y, 9.3, 9.9))
      + (cut === 'slick' ? 0.1 * ramp(z, -0.1, 0.4) * ramp(y, 9.72, 9.9) + sin(x * 26) * 0.01 : cut === 'buzz' ? 0 : sin(x * 19 + z * 5) * 0.018),
  });
  if (cut === 'bun') {
    p.add(new THREE.SphereGeometry(0.44, 18, 14).scale(1.05, 0.9, 1).translate(0.05, 10.12, -0.52), 'Head', hair);
    p.add(new THREE.TorusGeometry(0.34, 0.1, 6, 16).rotateX(1.0).translate(0.04, 9.96, -0.4), 'Head', hair);
  }
  if (cut === 'long') {
    p.add(loft({
      rows: 9, cols: 26, from: 1.25, to: PI * 2 - 1.25,
      ring: (t, a) => ({ y: 9.88 - t * 2.3 + sin(a * 9) * 0.05 * t, rx: 0.46 + ramp(t, 0, 0.25) * 0.16 + sin(a * 11) * 0.02 + t * 0.1, rz: 0.52 + ramp(t, 0, 0.25) * 0.14 + t * 0.06 + sin(a * 13) * 0.025, z: -0.1 - t * 0.12 }),
    }), (_x, y) => { const k = ramp(-y, -9.1, -7.8) * 0.6; return [['Head', 1 - k], ['Spine2', k]]; }, hair);
  }
}

/** @type {Map<string, THREE.BufferGeometry>} */
const suits = new Map();
/** The Explorer's own short hair, for heads that keep it. @type {THREE.BufferGeometry | null} */
let cropGeometry = null;

/**
 * A person standing with arms out, ready to be animated. Same look, same geometry.
 * @param {Look} look
 */
export async function createBody(look) {
  const src = await (source ??= load());
  const key = JSON.stringify(look);
  let geometry = suits.get(key);
  if (!geometry) suits.set(key, (geometry = tailor(look, src)));
  const bones = src.bones.map(({ name }) => Object.assign(new THREE.Bone(), { name }));
  src.bones.forEach(({ parent, at }, i) => {
    const local = parent < 0 ? at : src.bones[parent].at.clone().invert().multiply(at);
    local.decompose(bones[i].position, bones[i].quaternion, bones[i].scale);
    if (parent >= 0) bones[parent].add(bones[i]);
  });
  const model = new THREE.Group();
  model.name = 'npc';
  const mesh = new THREE.SkinnedMesh(geometry, cloth(src.map));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  model.add(bones[0], mesh);
  model.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);
  const covered = look.wear?.some(([w]) => w === 'beanie' || w === 'headscarf' || w === 'hoodUp');
  if ((look.cut ?? 'crop') === 'crop' && !covered) {
    if (!cropGeometry) {
      const p = new Pattern(src);
      p.body('hair', { paint: () => ({ color: new THREE.Color() }) });
      cropGeometry = p.build();
    }
    const hair = new THREE.SkinnedMesh(cropGeometry, hairMaterial(src.hairMap, look.hair ?? '#2a1d14'));
    model.add(hair);
    hair.bind(skeleton);
  }
  const { height = 1, width = 1 } = look;
  model.scale.set(height * width, height, height * width);
  model.updateMatrixWorld(true);
  for (const o of model.children) {
    const m = /** @type {any} */ (o);
    if (!m.isSkinnedMesh) continue;
    m.computeBoundingSphere();
    m.boundingSphere.radius *= 1.4; // poses and long tools reach past the resting outline
  }
  return { model, props: [bones[src.index.LeftProp], bones[src.index.RightProp]] };
}
