// @ts-check
import * as THREE from 'three';
import { PLOTS } from './constants.js';
import { CELL_COUNT } from '../shared/plots-codec.js';

/**
 * One Lambert-based shader for every block surface: procedural patterns, soft
 * bevels on real edges, warm windows at night, the placement pop, and a cutaway
 * that opens walls standing between the camera and the player.
 */

export const MAX_POPS = 8;

/** Uniforms shared by every block material. Written once per frame by plots.js. */
export const blockUniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  /** 1 while building: draws the block grid on flat walls. */
  uGrid: { value: 0 },
  /** x: vertex cell id (-1 for none), y: 0…1 progress. */
  uPops: { value: Array.from({ length: MAX_POPS }, () => new THREE.Vector2(-1, 1)) },
  /** A whole plot assembling itself. x: plot (-1 for none), y: seconds since it started. */
  uRaise: { value: new THREE.Vector2(-1, 0) },
  /** xyz: the player's chest, w: how open the cutaway is. */
  uCut: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** 1 while the follow camera is in charge: blocks right in front of the lens dissolve. 0 for photos. */
  uLens: { value: 1 },
};

/** Cutaway radius (units) at the camera and at the player; mirrored in insideCutaway(). */
const CUT_NEAR = 12;
const CUT_FAR = 6;
/** Height above the player's chest reference below which floors are kept. */
const CUT_FLOOR = 4.2;
/** Blocks this close to the follow camera are always transparent. */
const LENS_RADIUS = 13;

const VERTEX_HEAD = /* glsl */ `
  attribute vec2 aUv;
  attribute vec4 aTint, aInfo, aFace;
  uniform vec2 uPops[${MAX_POPS}];
  uniform vec2 uRaise;
  varying vec2 vBlockUv;
  varying vec4 vTint, vFace;
  varying vec3 vWorld;
  flat varying vec3 vKind; // pattern, edge bits, per-cell noise
  float settle(float t) {
    float k = clamp(t, 0.0, 1.0) - 1.0;
    return mix(0.35, 1.0, 1.0 + 2.9 * k * k * k + 1.9 * k * k);
  }
`;

const VERTEX_BODY = /* glsl */ `
  float cellId = aInfo.x + aInfo.y * 256.0;
  float plotId = floor(cellId / ${CELL_COUNT}.0);
  float cell = cellId - plotId * ${CELL_COUNT}.0;
  float layer = floor(cell / ${PLOTS.SIZE ** 2}.0);
  float row = floor((cell - layer * ${PLOTS.SIZE ** 2}.0) / ${PLOTS.SIZE}.0);
  float noise = fract(sin(cell * 12.9898) * 43758.5453);
  vec3 centre = (vec3(mod(cell, ${PLOTS.SIZE}.0), layer, row) + vec3(0.5 - ${PLOTS.SIZE / 2}.0, 0.5, 0.5 - ${PLOTS.SIZE / 2}.0)) * ${PLOTS.CELL}.0;
  float grow = 1.0;
  for (int i = 0; i < ${MAX_POPS}; i++) if (abs(cellId - uPops[i].x) < 0.5) grow = settle(uPops[i].y);
  if (abs(plotId - uRaise.x) < 0.5) {
    float t = (uRaise.y - layer * 0.075 - noise * 0.22) / 0.32;
    grow = t < 0.0 ? 0.0 : settle(t);
    transformed.y += 5.0 * pow(1.0 - clamp(t, 0.0, 1.0), 3.0);
    centre.y += 5.0 * pow(1.0 - clamp(t, 0.0, 1.0), 3.0);
  }
  // Settled blocks keep their exact corners; rounding here would open hairline cracks between them.
  if (grow != 1.0) transformed = centre + (transformed - centre) * grow;
  vBlockUv = aUv;
  vTint = aTint;
  vFace = aFace;
  vKind = vec3(aInfo.z, aInfo.w, noise);
  vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const FRAGMENT_HEAD = /* glsl */ `
  uniform float uTime, uNight, uGrid, uGhost, uCutAmount, uLens;
  uniform vec4 uCut;
  varying vec2 vBlockUv;
  varying vec4 vTint, vFace;
  varying vec3 vWorld;
  flat varying vec3 vKind;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + 1.0), f.x), f.y);
  }
  // Running-bond bricks: x = mortar mask (1 on the brick), y = random per brick.
  vec2 bond(vec2 uv, vec2 count, float gap) {
    vec2 g = uv * count;
    float line = floor(g.y);
    g.x += mod(line, 2.0) * 0.5;
    vec2 f = fract(g);
    vec2 d = min(f, 1.0 - f) / count;
    return vec2(smoothstep(gap * 0.4, gap, min(d.x, d.y)), hash21(floor(g) + 3.7));
  }
  float cutaway() {
    vec3 ray = uCut.xyz - cameraPosition;
    float lens = smoothstep(${LENS_RADIUS}.0, ${LENS_RADIUS}.0 * 0.6, distance(vWorld, cameraPosition)) * uLens * uCutAmount;
    float t = dot(vWorld - cameraPosition, ray) / dot(ray, ray);
    if (t > 0.94 || vWorld.y < uCut.y - ${CUT_FLOOR}) return lens;
    float r = mix(${CUT_NEAR}.0, ${CUT_FAR}.0, clamp(t, 0.0, 1.0));
    float d = length(vWorld - cameraPosition - ray * t);
    return max(lens, smoothstep(r, r * 0.72, d) * uCut.w * uCutAmount);
  }
`;

const FRAGMENT_COLOR = /* glsl */ `
  float opened = cutaway();
  if (opened > 0.0 && opened > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;

  float pattern = vKind.x;
  vec2 uv = vBlockUv;
  vec2 fw = fwidth(uv);
  float detail = 1.0 - smoothstep(0.06, 0.22, max(fw.x, fw.y)); // patterns melt away before they shimmer
  vec3 base = vTint.rgb * vTint.rgb;
  vec3 glow = vec3(0.0);
  float alpha = 1.0;
  float tone = 0.0;

  if (pattern < 0.5) {
    tone = (valueNoise(uv * 3.4) - 0.5) * 0.06;
  } else if (pattern < 1.5) { // wood planks
    float plank = floor(uv.y * 3.0);
    float f = fract(uv.y * 3.0);
    float grain = valueNoise(vec2(uv.x * 2.2 + plank * 9.0, uv.y * 24.0));
    tone = (hash21(vec2(plank, floor(uv.x * 0.5 + plank * 0.37))) - 0.5) * 0.16 + (grain - 0.5) * 0.22 - 0.4 * smoothstep(0.09, 0.0, min(f, 1.0 - f));
  } else if (pattern < 2.5) { // rounded stones
    vec2 b = bond(uv, vec2(2.0, 3.0), 0.05);
    tone = (b.y - 0.5) * 0.24 + (valueNoise(uv * 9.0) - 0.5) * 0.1 - 0.34 * (1.0 - b.x);
  } else if (pattern < 3.5) { // bricks
    vec2 b = bond(uv, vec2(2.0, 5.0), 0.028);
    base = mix(vec3(0.62, 0.52, 0.44), base * (0.84 + b.y * 0.34), mix(0.85, b.x, detail));
  } else if (pattern < 4.5) { // leaves
    float n = valueNoise(uv * 5.0) * 0.6 + valueNoise(uv * 11.0) * 0.4;
    tone = (n - 0.5) * 0.75;
    base = mix(base, base * vec3(1.18, 1.06, 0.72), smoothstep(0.55, 0.75, n) * 0.5);
  } else if (pattern < 5.5) { // scalloped roof tiles
    vec2 g = vec2(uv.x * 4.0, uv.y * 3.0);
    float line = floor(g.y);
    g.x += mod(line, 2.0) * 0.5;
    vec2 f = fract(g) - vec2(0.5, 0.0);
    float lip = f.y - 0.42 + sqrt(max(0.0, 0.25 - f.x * f.x)) * 0.8;
    tone = (hash21(vec2(floor(g.x), line)) - 0.5) * 0.16 - 0.36 * smoothstep(0.1, -0.02, lip) + 0.1 * f.y;
  } else if (pattern < 6.5) { // water
    vec2 w = vWorld.xz * 0.55;
    float n = valueNoise(w + uTime * 0.5) + valueNoise(w * 1.9 - uTime * 0.37);
    base += vec3(0.16, 0.2, 0.18) * smoothstep(1.1, 1.45, n);
    alpha = 0.78;
  } else if (pattern < 7.5) { // glass, lit from inside after dark
    float streak = smoothstep(0.1, 0.0, abs(fract((uv.x + uv.y) * 0.5) - 0.38)) * detail;
    alpha = mix(0.3 + streak * 0.3, 0.82, uNight);
    float someoneHome = 0.8 + 0.2 * vKind.z;
    glow = vec3(1.15, 0.5, 0.12) * uNight * someoneHome;
    base = mix(base, vec3(0.5, 0.25, 0.08), uNight * 0.85);
  } else if (pattern < 8.5) { // glow
    float flicker = 0.94 + 0.06 * sin(uTime * 3.0 + vKind.z * 40.0);
    glow = base * mix(vec3(0.45), vec3(1.7, 1.2, 0.75), uNight) * flicker;
  } else if (pattern < 9.5) { // paving
    vec2 b = bond(uv * 0.5, vec2(1.6, 2.0), 0.05);
    tone = (b.y - 0.5) * 0.2 + (valueNoise(uv * 4.0) - 0.5) * 0.08 - 0.22 * (1.0 - b.x);
  } else { // mown lawn
    tone = (step(1.0, mod(floor(uv.x / 1.5), 2.0)) - 0.5) * 0.1 + (valueNoise(uv * 7.0) - 0.5) * 0.2 * detail;
  }
  base *= 1.0 + tone * mix(0.35, 1.0, detail);

  // Edges that really are edges catch the light; joins between like blocks stay seamless.
  vec2 size = vFace.zw * 8.0;
  vec2 lo = vFace.xy * size, hi = (1.0 - vFace.xy) * size;
  float bits = vKind.y;
  vec4 open = vec4(mod(bits, 2.0), mod(floor(bits / 2.0), 2.0), mod(floor(bits / 4.0), 2.0), floor(bits / 8.0));
  vec4 rim = smoothstep(0.075, 0.0, vec4(lo.x, hi.x, lo.y, hi.y)) * open * detail;
  base *= 1.0 + 0.13 * max(max(rim.x, rim.y), max(rim.z, rim.w)) * step(0.5, bits);
  vec2 g = min(vFace.xy, 1.0 - vFace.xy) * size;
  base *= 1.0 - uGrid * 0.28 * detail * smoothstep(0.035, 0.0, min(g.x, g.y)) * step(pattern, 8.6);
  if (pattern > 6.5 && pattern < 7.5) alpha = max(alpha, 0.85 * max(max(rim.x, rim.y), max(rim.z, rim.w)));

  // Occlusion leans warm rather than grey.
  base *= mix(vec3(0.40, 0.33, 0.42), vec3(1.0), vTint.a);
  diffuseColor = vec4(base, alpha);
  if (uGhost > 0.0) {
    diffuseColor.a = 0.72;
    glow += base * (0.25 + 0.2 * sin(uTime * 6.0));
  }
`;

const FRAGMENT_NORMAL = /* glsl */ `
  {
    vec3 px = dFdx(vWorld), py = dFdy(vWorld);
    vec2 fx = dFdx(vFace.xy), fy = dFdy(vFace.xy);
    vec3 du = px * fy.y - py * fx.y, dv = py * fx.x - px * fy.x;
    float facing = sign(fx.x * fy.y - fx.y * fy.x);
    vec2 bend = vec2(rim.y - rim.x, rim.w - rim.z) * facing;
    vec3 tilt = bend.x * du / max(length(du), 1e-9) + bend.y * dv / max(length(dv), 1e-9);
    normal = normalize(normal + 0.55 * (viewMatrix * vec4(tilt, 0.0)).xyz);
  }
`;

/**
 * @param {{ clear?: boolean, ghost?: boolean, cutaway?: boolean, ground?: boolean }} [o]
 *   clear: blended glass and water · ghost: cursor preview · cutaway: open up around the player ·
 *   ground: wins depth ties against the terrain
 */
export function createBlockMaterial({ clear = false, ghost = false, cutaway = false, ground = false } = {}) {
  const material = new THREE.MeshLambertMaterial({
    transparent: clear || ghost,
    depthWrite: !clear && !ghost,
    polygonOffset: ground,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const own = { uGhost: { value: ghost ? 1 : 0 }, uCutAmount: { value: cutaway ? 1 : 0 } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, blockUniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow;');
  };
  material.customProgramCacheKey = () => 'vibe-blocks';
  return material;
}

const ray = new THREE.Vector3();
const rel = new THREE.Vector3();

/** CPU twin of the shader's cutaway(), so clicks go through walls you can see through. @param {THREE.Vector3} camera @param {THREE.Vector3} p */
export function insideCutaway(camera, p) {
  if (p.distanceToSquared(camera) < (LENS_RADIUS * 0.7) ** 2) return true;
  const { x, y, z, w } = blockUniforms.uCut.value;
  if (w < 0.5 || p.y < y - CUT_FLOOR) return false;
  ray.set(x, y, z).sub(camera);
  rel.copy(p).sub(camera);
  const t = rel.dot(ray) / ray.lengthSq();
  if (t > 0.94) return false;
  const r = THREE.MathUtils.lerp(CUT_NEAR, CUT_FAR, THREE.MathUtils.clamp(t, 0, 1)) * 0.85;
  return rel.addScaledVector(ray, -t).lengthSq() < r * r;
}
