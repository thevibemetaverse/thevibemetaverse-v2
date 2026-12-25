// @ts-check
/**
 * The shared surfaces from materials.js, made to work for houses: paint, wood grain that follows the board, rooms that
 * are actually dark inside, lamps that light them, and doors and wheels that move without a draw call each.
 *
 * Every house has a small volume of light (build-light.js): how much sky reaches a spot, and how much lamplight.
 * Any number of lamps then costs one texture read.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { material } from './materials.js';
import { patchLoad } from './load-field.js';

/** Lamplight, linear. */
export const LAMPLIGHT = new THREE.Color(1.0, 0.7, 0.42);
/** Marks the one helper light that shines on people indoors; houses ignore it, their lamplight is in the volume. */
export const HELPER_DECAY = 1.73;
/** Moving or glowing parts a house can have. */
export const TABLE = 512;

const time = { value: 0 };
/** You, at chest height; w = 0 while a scripted camera isn't looking at you. */
const you = { value: new THREE.Vector4() };
const CHEST = 5;
export function updateBuildMaterials() {
  time.value = env.shaderTime;
  const p = state.player?.position;
  if (p) you.value.set(p.x, p.y + CHEST, p.z, state.cameraOverride ? 0 : 1);
}

/**
 * What the shaders read for one house.
 * light: R sky, G lamplight · boxMin/boxSize: where that volume sits, local · table row 0: level, angle, slide, speed ·
 * row 1: pivot · row 2: axis
 * @typedef {{ uLight: { value: THREE.Data3DTexture }, uBoxMin: { value: THREE.Vector3 }, uBoxSize: { value: THREE.Vector3 },
 *   uTable: { value: THREE.DataTexture }, uLampPower: { value: number }, uSpin: { value: number }, uYou: { value: THREE.Vector4 } }} HouseUniforms
 */

/** @returns {HouseUniforms} */
export function houseUniforms() {
  const table = new THREE.DataTexture(new Float32Array(TABLE * 3 * 4), TABLE, 3, THREE.RGBAFormat, THREE.FloatType);
  table.needsUpdate = true;
  return {
    uLight: { value: openSky() }, uBoxMin: { value: new THREE.Vector3() }, uBoxSize: { value: new THREE.Vector3(1, 1, 1) },
    uTable: { value: table }, uLampPower: { value: 1 }, uSpin: time, uYou: you,
  };
}

/** @type {THREE.Data3DTexture | null} */
let sky = null;
const openSky = () => {
  if (!sky) {
    sky = new THREE.Data3DTexture(new Uint8Array([255, 0]), 1, 1, 1);
    sky.format = THREE.RGFormat;
    sky.needsUpdate = true;
  }
  return sky;
};

const MOTION = /* glsl */ `
  attribute vec4 aColor;
  attribute vec2 aInfo;
  uniform highp sampler2D uTable;
  uniform float uSpin;
  vec3 aboutAxis(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }
`;
/** Bits of aInfo.x, as in build-geometry.js: 1 glow, 2 moves, 8 painted, 16+ grain. */
const MOVE_GLSL = /* glsl */ `
  int buildBits = int(aInfo.x + 0.5);
  vec4 buildRow = texelFetch(uTable, ivec2(int(aInfo.y + 0.5), 0), 0);
`;
const MOVE_POSITION = /* glsl */ `
  if ((buildBits & 2) != 0) {
    vec3 pivot = texelFetch(uTable, ivec2(int(aInfo.y + 0.5), 1), 0).xyz;
    vec3 axis = texelFetch(uTable, ivec2(int(aInfo.y + 0.5), 2), 0).xyz;
    transformed = pivot + aboutAxis(transformed - pivot, axis, buildRow.y + buildRow.w * uSpin) + axis * buildRow.z;
  }
`;
const MOVE_NORMAL = /* glsl */ `
  if ((buildBits & 2) != 0) objectNormal = aboutAxis(objectNormal, texelFetch(uTable, ivec2(int(aInfo.y + 0.5), 2), 0).xyz, buildRow.y + buildRow.w * uSpin);
`;

const VARYINGS = /* glsl */ `
  varying vec3 vPaint;
  flat varying vec3 vBits;
`;
const HOUSE_GLSL = /* glsl */ `
  uniform mediump sampler3D uLight;
  uniform vec3 uBoxMin, uBoxSize;
  uniform float uLampPower;
  uniform vec4 uYou;
  /** x: sky, y: lamplight. Outside the house everything sees the sky. */
  vec2 houseLight(vec3 p) {
    vec3 q = (p - uBoxMin) / uBoxSize;
    vec3 e = min(q, 1.0 - q);
    if (min(e.x, min(e.y, e.z)) < 0.0) return vec2(1.0, 0.0);
    return texture(uLight, q).rg;
  }
`;

const LUMA = 'vec3(0.2126, 0.7152, 0.0722)';
const swap = (/** @type {string} */ source, /** @type {string} */ from, /** @type {string} */ to) => {
  if (!source.includes(from)) console.warn('[build] a surface changed under us:', from.slice(0, 60));
  return source.replace(from, to);
};

/** @param {THREE.MeshStandardMaterial} base @param {HouseUniforms} house @param {'solid' | 'smooth' | 'glass'} kind */
function forHouse(base, house, kind) {
  const m = /** @type {THREE.MeshStandardMaterial} */ (base.clone());
  m.vertexColors = false;
  m.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, house);
    let v = shader.vertexShader;
    v = swap(v, '#include <common>', `#include <common>\n${MOTION}${VARYINGS}`);
    v = swap(v, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${MOVE_GLSL}${MOVE_NORMAL}`);
    v = swap(v, 'vStuck = position;', `vStuck = position;
      vPaint = aColor.rgb * 2.0;
      vBits = vec3(float(buildBits), buildRow.x, aColor.a);
      ${MOVE_POSITION}`);
    shader.vertexShader = v;

    let f = shader.fragmentShader;
    f = swap(f, '#include <common>', `#include <common>\n${VARYINGS}${HOUSE_GLSL}`);
    // Boards run the way the timber runs.
    f = swap(f, 'Surface surface = surfaceAt(stuck * uShape.x, facing);', `
      int bits = int(vBits.x + 0.5);
      if (vBits.z > 0.5) {
        // Thin things right in front of the camera dissolve, and so do those between it and you.
        float grit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float solid = smoothstep(3.0, 9.0, length(vViewPosition));
        vec3 body = (viewMatrix * vec4(uYou.xyz, 1.0)).xyz;
        float far = max(length(body), 0.01);
        float along = dot(-vViewPosition, body / far);
        float beside = length(-vViewPosition - body / far * along);
        float hides = uYou.w * step(0.0, along) * (1.0 - smoothstep(far - 4.0, far - 2.0, along)) * (1.0 - smoothstep(2.4, 4.6, beside));
        if (solid * (1.0 - 0.85 * hides) <= grit) discard;
      }
      int grain = bits >> 4;
      vec3 along = grain == 1 ? stuck.yxz : grain == 2 ? stuck.zyx : stuck;
      vec3 alongFacing = grain == 1 ? facing.yxz : grain == 2 ? facing.zyx : facing;
      Surface surface = surfaceAt(along * uShape.x, alongFacing);
      surface.lean = grain == 1 ? surface.lean.yxz : grain == 2 ? surface.lean.zyx : surface.lean;
      ${kind === 'smooth' ? '// Freshly plastered, and cloth: no cracks.\n surface.tone = mix(0.62, max(surface.tone, 0.4), 0.4); surface.lean *= 0.25;' : ''}`);
    f = swap(f, 'diffuseColor.rgb *= surface.tone < 0.5 ? mix(uLow, uMid, surface.tone * 2.0) : mix(uMid, uHigh, surface.tone * 2.0 - 1.0);', `
      vec3 natural = surface.tone < 0.5 ? mix(uLow, uMid, surface.tone * 2.0) : mix(uMid, uHigh, surface.tone * 2.0 - 1.0);
      float glowing = float(bits & 1) * vBits.y;
      // Paint hides the colour and keeps the wear.
      if ((bits & 8) != 0) natural = vec3(mix(1.0, dot(natural, ${LUMA}) / dot(uMid, ${LUMA}), 0.75));
      diffuseColor.rgb *= natural * vPaint * ((bits & 1) != 0 ? 0.55 : 1.0);`);
    f = swap(f, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vPaint * glowing * 1.6;');
    f = swap(f, '#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
      'getPointLightInfo( pointLight, geometryPosition, directLight );',
      `getPointLightInfo( pointLight, geometryPosition, directLight );\n if (abs(pointLight.decay - ${HELPER_DECAY}) < 0.001) directLight.color = vec3(0.0);`));
    f = swap(f, '#include <aomap_fragment>', kind === 'glass' ? /* glsl */ `
      float edge = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
      vec2 a = houseLight(vStuck + facing * vec3(2.0, 1.0, 2.0));
      vec2 b = houseLight(vStuck - facing * vec3(2.0, 1.0, 2.0));
      float lamplight = max(a.y, b.y) * uLampPower;
      reflectedLight.indirectDiffuse *= 0.4;
      totalEmissiveRadiance += vec3(${LAMPLIGHT.r}, ${LAMPLIGHT.g}, ${LAMPLIGHT.b}) * lamplight * lamplight * 0.5;
      diffuseColor.a = clamp(0.16 + edge * 0.66 + lamplight * 0.12, 0.0, 0.9);` : /* glsl */ `
      vec2 room = houseLight(vStuck + facing * vec3(1.4, 1.0, 1.4));
      float open = mix(0.07, 1.0, room.x);
      reflectedLight.indirectDiffuse *= open;
      reflectedLight.indirectSpecular *= mix(0.12, 1.0, room.x);
      totalEmissiveRadiance += diffuseColor.rgb * mix(1.0, 0.45, metalnessFactor) * vec3(${LAMPLIGHT.r}, ${LAMPLIGHT.g}, ${LAMPLIGHT.b}) * room.y * room.y * uLampPower * 2.4;`);
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `${base.customProgramCacheKey()}:build:${kind}`;
  return m;
}

/** What each surface is made from. @type {Record<import('./build-geometry.js').Surface | 'shell', () => THREE.MeshStandardMaterial>} */
const BASES = {
  wood: () => material('wood', { local: true }),
  plaster: () => material('plaster', { local: true }),
  concrete: () => material('concrete', { local: true }),
  brick: () => material('brick', { local: true }),
  steel: () => material('steel', { local: true }),
  paint: () => material('paint', { local: true, rough: 0.8 }),
  slate: () => material('rock', { local: true, rough: 1 }),
  brass: () => material('steel', { local: true, rough: 0.62 }),
  glass: () => material('glass', { local: true, side: THREE.DoubleSide }),
  shell: () => material('plaster', { local: true }),
};

/** @param {HouseUniforms} house */
export function houseMaterials(house) {
  /** @type {Record<string, THREE.MeshStandardMaterial>} */
  const out = {};
  return (/** @type {keyof typeof BASES} */ surface) => {
    if (out[surface]) return out[surface];
    const m = forHouse(BASES[surface](), house, surface === 'glass' ? 'glass' : surface === 'plaster' || surface === 'shell' ? 'smooth' : 'solid');
    if (surface === 'brass') m.color.setRGB(6.2, 3.1, 0.9);
    if (surface === 'slate') m.color.setRGB(0.8, 0.85, 0.95);
    if (surface === 'glass') m.opacity = 1;
    out[surface] = m;
    return m;
  };
}

/** Shadows that swing with the doors. @param {HouseUniforms} house */
export function houseDepth(house) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, house);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${MOTION}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVE_GLSL}${MOVE_POSITION}`);
  };
  m.customProgramCacheKey = () => 'build-depth';
  return patchLoad(m);
}

/** Free what a house owned. @param {HouseUniforms} house */
export function disposeHouse(house) {
  house.uTable.value.dispose();
  if (house.uLight.value !== sky) house.uLight.value.dispose();
}

/** Laid over things about to be deleted. The surface underneath barely shows, so it reads as red on brick as well as on plaster. @param {number} tone @param {number} alpha */
export function dangerMaterial(tone, alpha) {
  return new THREE.ShaderMaterial({
    uniforms: { uTone: { value: new THREE.Color(tone) }, uTime: time, uAlpha: { value: alpha } },
    // Drawn on the thing itself, so a touch in front of it.
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal; vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTone; uniform float uAlpha, uTime;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float rim = pow(1.0 - facing, 2.0);
        float beat = 0.5 + 0.5 * sin(uTime * 5.0);
        gl_FragColor = vec4(uTone * (0.55 + 0.45 * facing + rim * 0.9 + beat * 0.15), min(1.0, uAlpha + rim * 0.25 + beat * 0.06));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Glass of the piece you are about to place. */
export function ghostMaterial() {
  const uniforms = { uTone: { value: new THREE.Color(0.75, 0.9, 1) }, uTime: time, uAlpha: { value: 1 } };
  const m = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: true, side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      attribute vec4 aColor;
      varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal; vV = -mv.xyz; vC = aColor.rgb;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTone; uniform float uAlpha;
      varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        vec3 n = normalize(vN);
        float rim = pow(1.0 - abs(dot(n, normalize(vV))), 2.0);
        float light = 0.55 + 0.45 * n.y;
        gl_FragColor = vec4(mix(uTone * light * 0.55, uTone * 1.1, rim) + vC * 0.12, (0.34 + rim * 0.5) * uAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return m;
}
