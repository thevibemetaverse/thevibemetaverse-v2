// @ts-check
/**
 * The Ward's towers: one mesh, one shader, thousands of windows. It exists from the first second, so the city you see
 * from the Green is the city you later walk into; the region only adds the street life between its feet.
 * Also decides how deep in the Ward's permanent night you are (`env.gloom`).
 */
import * as THREE from 'three';
import { state } from '../state.js';
import { env } from '../env.js';
import { BUILDINGS, WARD, rng } from './neon-ward-plan.js';
import { COMMON_GLSL, uniforms, updateShared } from './neon-ward-glsl.js';

/** Night begins this far from the centre and is complete at the second number. */
const DUSK = 980;
const NIGHT = 600;
const MURK_HEIGHT = 1700;

/** @type {THREE.BufferGeometry | null} */
let towers = null;
export const towerGeometry = () => /** @type {THREE.BufferGeometry} */ (towers);

/** Walls as quads that know their own width and height, for the window shader. */
export class Faces {
  position = /** @type {number[]} */ ([]);
  normal = /** @type {number[]} */ ([]);
  face = /** @type {number[]} */ ([]);
  look = /** @type {number[]} */ ([]);
  index = /** @type {number[]} */ ([]);

  /** Four corners counter-clockwise from bottom left. */
  quad(p, n, u, v0, v1, seed, style, lit) {
    const at = this.position.length / 3;
    for (const c of p) {
      this.position.push(c[0] + WARD.x, c[1], c[2] + WARD.z);
      this.normal.push(...n);
      this.look.push(lit, u);
    }
    this.face.push(0, v0, seed, style, u, v0, seed, style, u, v1, seed, style, 0, v1, seed, style);
    this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }

  box({ x0, x1, z0, z1, y0, h, style, seed, lit, taper = 0 }) {
    const ix = ((x1 - x0) / 2) * taper;
    const iz = ((z1 - z0) / 2) * taper;
    const a = { x0: x0 + ix, x1: x1 - ix, z0: z0 + iz, z1: z1 - iz };
    const slope = taper ? Math.atan2(Math.min(ix, iz), h - y0) : 0;
    const c = Math.cos(slope);
    const s = Math.sin(slope);
    const side = (p0, p1, q0, q1, n, seedUp) => this.quad(
      [[p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [q1[0], h, q1[1]], [q0[0], h, q0[1]]],
      n, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), y0, h, seed + seedUp, style, lit,
    );
    side([x0, z1], [x1, z1], [a.x0, a.z1], [a.x1, a.z1], [0, s, c], 0.1);
    side([x1, z0], [x0, z0], [a.x1, a.z0], [a.x0, a.z0], [0, s, -c], 0.3);
    side([x1, z1], [x1, z0], [a.x1, a.z1], [a.x1, a.z0], [c, s, 0], 0.5);
    side([x0, z0], [x0, z1], [a.x0, a.z0], [a.x0, a.z1], [-c, s, 0], 0.7);
    this.quad([[a.x0, h, a.z1], [a.x1, h, a.z1], [a.x1, h, a.z0], [a.x0, h, a.z0]], [0, 1, 0], a.x1 - a.x0, h, h, seed, 3, 0);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('aFace', new THREE.Float32BufferAttribute(this.face, 4));
    g.setAttribute('aLook', new THREE.Float32BufferAttribute(this.look, 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** Plant rooms, tanks, fins and masts, so no two roofs end the same way. @returns {number[][]} beacon positions */
function crown(/** @type {Faces} */ f, b, rand) {
  const top = b.h;
  const inset = 1 - (b.taper ?? 0);
  const cx = (b.x0 + b.x1) / 2;
  const cz = (b.z0 + b.z1) / 2;
  const w = ((b.x1 - b.x0) / 2) * inset;
  const d = ((b.z1 - b.z0) / 2) * inset;
  const block = (x, z, hw, hd, y, h, lit = 0) =>
    f.box({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, y0: y, h: y + h, style: lit ? 1 : 3, seed: b.seed + 0.05, lit });
  if (b.crown === 1) {
    block(cx + (rand() - 0.5) * w, cz + (rand() - 0.5) * d, w * 0.4, d * 0.35, top, 7 + rand() * 12, 0.3);
    block(cx + (rand() - 0.5) * w, cz + (rand() - 0.5) * d, 3, 3, top, 10 + rand() * 9);
    return [];
  }
  if (b.crown === 2) {
    const tall = 40 + rand() * 60;
    block(cx - w * 0.3, cz, w * 0.45, d * 0.5, top, 14);
    block(cx + w * 0.4, cz - d * 0.3, 1.1, 1.1, top, tall);
    return [[cx + w * 0.4, top + tall + 2, cz - d * 0.3]];
  }
  const mast = b.h > 500 ? 95 : 34;
  f.box({ x0: cx - w * 0.6, x1: cx + w * 0.6, z0: cz - d * 0.6, z1: cz + d * 0.6, y0: top, h: top + 30, style: 1, seed: b.seed + 3, lit: 0.6, taper: 0.7 });
  block(cx, cz, 0.9, 0.9, top + 30, mast);
  return [[cx, top + mast + 32, cz]];
}

/** Hung on whichever walls face the Green and the plaza. */
function screen(/** @type {Faces} */ f, b, rand) {
  const tall = Math.min(110, (b.h - b.y0) * 0.75);
  const y1 = b.h - 8;
  const y0 = y1 - tall;
  const seed = Math.floor(rand() * 500);
  const zc = (b.z0 + b.z1) / 2;
  const hw = Math.min(b.z1 - b.z0, 44) * 0.36;
  f.quad([[b.x0 - 1, y0, zc - hw], [b.x0 - 1, y0, zc + hw], [b.x0 - 1, y1, zc + hw], [b.x0 - 1, y1, zc - hw]], [-1, 0, 0], hw * 2, y0, y1, seed, 4, y0);
  if (rand() < 0.5) return;
  const xc = (b.x0 + b.x1) / 2;
  f.quad([[xc - hw, y0, b.z1 + 1], [xc + hw, y0, b.z1 + 1], [xc + hw, y1, b.z1 + 1], [xc - hw, y1, b.z1 + 1]], [0, 0, 1], hw * 2, y0, y1, seed + 1, 4, y0);
}

/**
 * With MIRROR defined, the same walls are drawn upside down below the street, at the depth of the ground they are
 * seen through. Exact reflections, no second view of the scene, and anything standing on the street hides them.
 */
export const FACADE_VERTEX = /* glsl */ `
  attribute vec4 aFace;
  attribute vec2 aLook;
  varying vec3 vP;
  varying vec3 vN;
  varying vec2 vFace;
  flat varying vec4 vLook; // lit, width, seed, style
  #ifdef MIRROR
    uniform float uPlane;
  #endif
  void main() {
    vP = position;
    vN = normal;
    vFace = aFace.xy;
    vLook = vec4(aLook, aFace.zw);
    #ifdef MIRROR
      vP.y = 2.0 * uPlane - position.y;
      gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      vec3 q = mix(cameraPosition, vP, (cameraPosition.y - uPlane) / max(cameraPosition.y - min(vP.y, uPlane), 0.01));
      vec4 g = projectionMatrix * viewMatrix * vec4(q, 1.0);
      gl_Position.z = (g.z / max(g.w, 0.001) - 0.000004) * gl_Position.w;
    #else
      gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    #endif
  }
`;

export const FACADE_FRAGMENT = /* glsl */ `
  ${COMMON_GLSL}
  varying vec3 vP;
  varying vec3 vN;
  varying vec2 vFace;
  flat varying vec4 vLook;
  #ifdef MIRROR
    uniform float uPlane;
    uniform vec4 uOnly; // the piece of ground this plane covers
  #endif

  /** Somebody's lamp. */
  vec3 lampColor(float r) {
    if (r < 0.5) return vec3(1.0, 0.62, 0.3);
    if (r < 0.74) return vec3(1.0, 0.78, 0.52);
    if (r < 0.92) return vec3(0.62, 0.84, 0.95);
    if (r < 0.965) return vec3(0.3, 0.75, 0.72);
    return vec3(0.95, 0.3, 0.42);
  }

  /** The room behind the glass: five walls found by walking the view ray into a box. */
  vec3 room(vec2 cellUv, vec2 size, vec3 dir, vec3 lamp, float r) {
    vec3 p = vec3(cellUv * size, 0.0);
    float depth = 9.0;
    vec3 t;
    t.x = dir.x > 0.0 ? (size.x - p.x) / max(dir.x, 1e-4) : -p.x / min(dir.x, -1e-4);
    t.y = dir.y > 0.0 ? (size.y - p.y) / max(dir.y, 1e-4) : -p.y / min(dir.y, -1e-4);
    t.z = depth / max(dir.z, 1e-3);
    float hit = min(t.x, min(t.y, t.z));
    vec3 q = p + dir * hit;
    float shade = hit == t.z ? 0.75 : hit == t.x ? 0.5 : dir.y > 0.0 ? 1.0 : 0.3;
    // Something against the back wall: a shelf, a cupboard, a person who hasn't slept.
    if (hit == t.z) shade *= mix(0.25, 1.0, step(size.y * (0.25 + 0.4 * hash1(floor(q.x * 0.5) + r * 77.0)), q.y));
    vec3 away = q - vec3(size.x * 0.5, size.y * 0.92, depth * 0.45);
    return lamp * shade * (0.25 + 1.1 / (1.0 + dot(away, away) * 0.02));
  }

  void main() {
    float seed = vLook.z, style = vLook.w, width = vLook.y;
    vec2 f = vFace;
    vec3 n = normalize(vN);
    vec3 p = vP;
    vec3 view = p - cameraPosition;
    #ifdef MIRROR
      if (p.y > uPlane) discard;
      vec3 q = cameraPosition + view * ((cameraPosition.y - uPlane) / (cameraPosition.y - p.y));
      if (q.x < uOnly.x || q.x > uOnly.y || q.z < uOnly.z || q.z > uOnly.w) discard;
      float puddle = wetAt(q.xz);
      float gap = distance(p, q);
      vec2 bend = rippleAt(q.xz, puddle) * min(gap, 24.0) * 0.5;
      f += vec2(bend.x, bend.y * 2.2);
      p.y = 2.0 * uPlane - p.y;
    #endif
    float dist = length(view);

    // Window grid, made to fit the wall.
    vec2 cell = style > 1.5 ? vec2(3.0, 5.0) : style > 0.5 ? vec2(3.8, 7.6) : vec2(7.2, 14.0);
    cell.x = width / max(1.0, floor(width / cell.x + 0.5));
    vec2 g = f / cell;
    vec2 id = floor(g);
    vec2 uv = fract(g);
    vec2 px = fwidth(vFace) / cell;
    float blur = max(px.x, px.y);
    float r1 = hash2(id + seed * 13.7);
    float r2 = hash2(id * 1.7 + seed * 5.1 + 40.0);
    float floorOn = hash1(id.y * 3.1 + seed * 7.7);
    float lit = vLook.x;
    float office = step(0.5, style) * step(style, 1.5);
    // Offices light whole floors, flats light rooms.
    float chance = mix(lit, mix(lit * 0.45, 0.92, step(floorOn, lit * 0.5)), office);
    // Some of the city is asleep.
    chance *= smoothstep(0.22, 0.5, textureLod(uNoise, (f + seed * 37.0) / 310.0, 0.0).r) * 1.25;
    float on = step(r1, chance) * step(style, 2.5);
    // Now and then somebody goes to bed, or gets up.
    on *= step(0.02, abs(fract(r2 * 17.0 + uTime * 0.002) - 0.5));

    vec2 lo = style > 0.5 ? vec2(0.12, 0.2) : vec2(0.16, 0.26);
    vec2 hi = style > 0.5 ? vec2(0.88, 0.78) : vec2(0.84, 0.76);
    vec2 soft = max(px * 0.75, vec2(0.006));
    vec2 inside = smoothstep(lo - soft, lo + soft, uv) * (1.0 - smoothstep(hi - soft, hi + soft, uv));
    // The ground floor belongs to shops and doors, which are real geometry.
    float pane = inside.x * inside.y * step(style, 2.5) * step(18.0, f.y);

    if (style > 3.5 && style < 4.5) {
      // A wall-sized screen selling something to nobody.
      vec2 s = vec2(f.x / width, (f.y - vLook.x) / width);
      vec2 dots = smoothstep(0.1, 0.35, abs(fract(f / 1.6) - 0.5));
      float sweep = textureLod(uNoise, s * vec2(0.22, 0.13) + vec2(seed * 0.3, uTime * 0.01), 0.0).r;
      float bars = step(0.5, hash2(vec2(floor(s.y * 9.0 - uTime * 0.4), seed))) * step(0.12, s.x) * step(s.x, 0.3 + 0.6 * hash2(vec2(seed, floor(s.y * 9.0 - uTime * 0.4))));
      vec3 hue = hash1(seed) < 0.4 ? vec3(0.1, 0.62, 0.66) : hash1(seed) < 0.75 ? vec3(0.85, 0.3, 0.13) : vec3(0.62, 0.1, 0.24);
      vec3 c = hue * (smoothstep(0.35, 0.75, sweep) * 0.75 + bars * 0.55 + 0.05) * mix(dots.x * dots.y * 0.7 + 0.3, 0.6, smoothstep(0.2, 0.8, blur * 4.0));
      #ifdef MIRROR
        float g2 = 1.0 - clamp((cameraPosition.y - uPlane) / distance(cameraPosition, q), 0.0, 1.0);
        gl_FragColor = vec4(c * 1.2 * mix(0.05, 0.9, pow(g2, 3.5)) * puddle * (1.0 - wardAirAt(q)), 0.0);
      #else
        float veil = wardAirAt(p);
        gl_FragColor = vec4(mix(c * 1.5, wardAir(p), veil * 0.7), 1.0);
      #endif
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    if (style > 4.5) {
      // A lit shop: one wide room, shelves to the ceiling, glass running with rain.
      vec2 size = vec2(width, vLook.x);
      vec2 h = vec2(f.x, f.y) / size;
      vec3 bulb = mix(vec3(1.0, 0.58, 0.26), vec3(0.66, 0.9, 0.98), step(0.62, fract(seed)));
      vec3 c;
      #ifdef MIRROR
        float g3 = 1.0 - clamp((cameraPosition.y - uPlane) / distance(cameraPosition, q), 0.0, 1.0);
        c = bulb * 0.55 * step(0.0, h.y) * step(h.y, 1.0) * step(0.0, h.x) * step(h.x, 1.0) * mix(0.08, 0.9, pow(g3, 2.4)) * puddle * (1.0 - wardAirAt(q)) * exp(-gap / 90.0);
        gl_FragColor = vec4(c, 0.0);
      #else
        vec3 tt = vec3(n.z, 0.0, -n.x);
        vec3 d5 = vec3(dot(view, tt), view.y, -dot(view, n)) / dist;
        float wave = texture2D(uNoise, vec2(f.x * 0.21, f.y * 0.05 + uTime * 0.012) + seed).g - 0.5;
        d5.x += wave * 0.12;
        vec3 o = vec3(f.x, f.y, 0.0);
        vec3 t5 = vec3(d5.x > 0.0 ? (size.x - o.x) / max(d5.x, 1e-4) : -o.x / min(d5.x, -1e-4), d5.y > 0.0 ? (size.y - o.y) / max(d5.y, 1e-4) : -(o.y + 2.0) / min(d5.y, -1e-4), 13.0 / max(d5.z, 1e-3));
        float hit = min(t5.x, min(t5.y, t5.z));
        vec3 w5 = o + d5 * hit;
        float shade = d5.y < 0.0 && hit == t5.y ? 0.22 : d5.y > 0.0 && hit == t5.y ? 0.4 : 0.5;
        vec3 paint = vec3(1.0);
        if (hit == t5.z || hit == t5.x) {
          vec2 s5 = hit == t5.z ? w5.xy : w5.zy;
          vec2 k = s5 / vec2(0.62 + 0.5 * hash1(floor(s5.y / 2.1) + floor(seed)), 2.1);
          float item = hash2(floor(k) + floor(seed));
          vec2 e = fract(k);
          float thing = step(0.12, e.x) * step(e.x, 0.86) * step(0.1, e.y) * step(e.y, 0.35 + item * 0.5);
          paint = mix(vec3(0.13), mix(vec3(0.62, 0.42, 0.26), vec3(0.3, 0.42, 0.4), step(0.55, item)) * (0.5 + fract(item * 17.0)), thing);
          shade *= hit == t5.z ? 0.9 : 0.6;
        }
        c = bulb * paint * shade * (0.5 + 1.2 / (1.0 + pow(distance(w5, vec3(size.x * 0.5, size.y, 6.0)) * 0.16, 2.0)));
        // Fluorescent strip, seen end on.
        c += bulb * 2.2 * step(abs(w5.x - size.x * 0.5), size.x * 0.3) * step(abs(w5.z - 6.0), 0.5) * step(size.y - 0.05, w5.y);
        c = c * 0.95 + glowAt(p + n * 6.0) * 0.06;
        gl_FragColor = vec4(mix(c, wardAir(p), wardAirAt(p)), 1.0);
      #endif
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    vec3 lamp = lampColor(mix(r2, fract(floorOn * 9.0 + r2 * 0.2), office)) * (0.35 + 0.9 * hash1(r1 * 91.0));
    // One television in thirty.
    lamp = mix(lamp, vec3(0.35, 0.55, 0.95) * (0.5 + 0.5 * hash1(floor(uTime * 3.0) + r1 * 50.0)), step(0.968, r2));

    #ifdef MIRROR
      float graze = 1.0 - clamp((cameraPosition.y - uPlane) / distance(cameraPosition, q), 0.0, 1.0);
      float shine = mix(0.05, 0.9, pow(graze, 3.5)) * puddle * puddle * mix(0.45, 1.0, uRain);
      gl_FragColor = vec4(lamp * pane * on * 0.8 * shine * exp(-gap / 80.0) * (1.0 - wardAirAt(q)), 0.0);
    #else
      vec3 t = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-5, 0.0, 0.0));
      float grime = textureLod(uNoise, vec2(f.x / 47.0 + seed, f.y / 210.0), 0.0).r;
      float fine = texture2D(uNoise, f / 19.0 + seed).g;
      float streak = textureLod(uNoise, vec2(f.x / 9.0 + seed, f.y / 160.0), 0.0).r;
      vec3 wall = mix(vec3(0.075, 0.08, 0.085), vec3(0.13, 0.11, 0.098), hash1(floor(seed) * 1.3)) * (0.45 + grime * 0.75) * (0.75 + fine * 0.4);
      wall *= 1.0 - 0.45 * smoothstep(0.5, 0.78, streak);
      // Slab lines, and a darker pilaster every few bays.
      float near = (1.0 - smoothstep(0.05, 0.3, blur)) * step(style, 2.5);
      wall *= 1.0 - near * 0.4 * (1.0 - smoothstep(0.0, 0.04 + px.y, uv.y));
      wall *= mix(1.0, 0.72, step(0.72, hash1(id.x * 2.3 + floor(seed))) * near);
      vec2 rim = smoothstep(lo - 0.05, lo - 0.04, uv) * (1.0 - smoothstep(hi + 0.04, hi + 0.05, uv));
      wall *= 1.0 - 0.6 * near * rim.x * rim.y * (1.0 - pane);
      // Sills catch what light there is.
      wall += near * vec3(0.03) * smoothstep(0.02, 0.0, abs(uv.y - lo.y + 0.045)) * rim.x;

      vec3 arriving = uAmbient * (0.55 + 0.45 * n.y) * (0.35 + 0.65 * smoothstep(0.0, 160.0, p.y))
        + uSun * max(dot(n, normalize(vec3(-0.45, 0.6, 0.35))), 0.0) * (1.0 - uGloom);
      vec3 neon = dist < 700.0 ? glowAt(p + n * 4.0) : vec3(0.0);
      vec3 color = wall * (arriving + neon * 2.6);

      vec3 dir = vec3(dot(view, t), view.y, -dot(view, n)) / dist;
      vec3 dark = vec3(0.006, 0.009, 0.012) + wardAir(p + vec3(0.0, 200.0, 0.0)) * 0.22 * pow(1.0 - clamp(abs(dir.z), 0.0, 1.0), 3.0) + neon * 0.05;
      vec3 glass = dark;
      if (on > 0.5) {
        vec3 deep = lamp * 0.62;
        if (dist < 260.0) {
          vec3 inner = room(uv, cell, dir, lamp, r1);
          // Blinds and curtains, drawn to different heights.
          float cloth = step(1.0 - hash1(r1 * 41.0) * 0.55, (uv.y - lo.y) / (hi.y - lo.y)) * step(0.45, r2);
          float slats = 0.55 + 0.45 * smoothstep(0.2, 0.5, abs(fract(f.y * 1.4) - 0.5));
          inner = mix(inner, lamp * 0.42 * slats, cloth);
          deep = mix(inner, deep, smoothstep(150.0, 260.0, dist));
        }
        glass = deep * 1.55 + dark;
      }
      glass *= 1.0 - near * 0.85 * step(abs(uv.x - 0.5), 0.022);
      color = mix(color, glass, pane);
      // Too far away to be windows: they stay as sparks.
      float spark = smoothstep(0.35, 1.0, blur);
      vec3 mean = lamp * on * 0.55 * (0.25 + 2.6 * r2 * r2 * r2);
      color = mix(color, wall * arriving + mean, spark);

      float air = wardAirAt(p);
      vec3 seen = mix(color, wardAir(p), air);
      // Light carries through haze further than concrete does.
      seen += mix(pane * lamp, mean * 1.2, spark) * on * air * (1.0 - air) * 0.9 * (1.0 - uDay);
      gl_FragColor = vec4(seen, 1.0);
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Weather standing behind the towers: at night a tall bank lit from below, by day a low belt of rain cloud. */
function createMurk() {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1250, 1000, MURK_HEIGHT, 48, 1, true), new THREE.ShaderMaterial({
    name: 'WardMurk',
    uniforms, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    // Leave alpha alone: it tells the bloom pass what may glow.
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vR;
      void main() {
        vP = (modelMatrix * vec4(position, 1.0)).xyz;
        vR = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON_GLSL}
      varying vec3 vP;
      varying vec3 vR;
      void main() {
        float up = vP.y / ${MURK_HEIGHT.toFixed(1)};
        // How deep the sight line runs through the bank: soft at the sides.
        float through = smoothstep(0.02, 0.8, dot(normalize(vR.xz), normalize(vP.xz - cameraPosition.xz)));
        through *= through;
        float a = atan(vR.z, vR.x);
        float n = textureLod(uNoise, vec2(a * 0.55 + uTime * 0.001, up * 0.9), 0.0).g * 0.6 + textureLod(uNoise, vec2(a * 1.6 - uTime * 0.001, up * 2.1), 0.0).r * 0.4;
        float rag = (n - 0.5) * 0.5;
        float body = through * (1.0 - mix(smoothstep(0.42, 1.0, up + rag), smoothstep(0.05, 0.5, up + rag * 0.5), uDay));
        vec3 lit = vec3(0.12, 0.066, 0.04) * exp(-up * 7.0) + vec3(0.012, 0.03, 0.034) * exp(-up * 2.6);
        vec3 color = mix(mix(vec3(0.011, 0.017, 0.027), vec3(0.02, 0.028, 0.038), n) + lit, wardAir(vP) * (0.82 + n * 0.3), uDay);
        float thick = mix((1.0 - (1.0 - body) * (1.0 - body)) * 0.992, body * 0.75, uDay);
        gl_FragColor = vec4(color, thick * (1.0 - uGloom * uGloom * uGloom));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.position.set(WARD.x, MURK_HEIGHT / 2 - 4, WARD.z);
  mesh.renderOrder = -900;
  mesh.name = 'ward-murk';
  return mesh;
}

/** Aircraft warning lights: slow, red, never together. */
function createBeacons(/** @type {number[][]} */ at) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at.flatMap(([x, y, z]) => [x + WARD.x, y, z + WARD.z]), 3));
  const pixels = { value: 700 };
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    name: 'WardBeacons',
    uniforms: { ...uniforms, uPixels: pixels }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uPixels, uTime;
      varying float vPower;
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float beat = fract(uTime * 0.31 + position.x * 0.017 + position.z * 0.011);
        vPower = 0.12 + smoothstep(0.0, 0.08, beat) * (1.0 - smoothstep(0.16, 0.42, beat));
        gl_PointSize = clamp(uPixels * 26.0 / -mv.z, 5.0, 60.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vPower;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(1.0, 0.09, 0.05) * (exp(-d * d * 28.0) * 4.0 + exp(-d * 5.0) * 0.5 * max(1.0 - d, 0.0)) * vPower, 0.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  points.onBeforeRender = () => { pixels.value = innerHeight * (state.renderer?.getPixelRatio() ?? 1); };
  points.name = 'ward-beacons';
  return points;
}

/** @type {THREE.Mesh | null} */
let murk = null;

export function initFarSkyline() {
  const rand = rng(77);
  const faces = new Faces();
  /** @type {number[][]} */
  const beacons = [];
  for (const b of BUILDINGS) {
    faces.box(b);
    if (b.ad) screen(faces, b, rand);
    if (b.crown) beacons.push(...crown(faces, b, rand));
  }
  towers = faces.build();
  const mesh = new THREE.Mesh(towers, new THREE.ShaderMaterial({ name: 'WardTowers', uniforms, vertexShader: FACADE_VERTEX, fragmentShader: FACADE_FRAGMENT }));
  mesh.name = 'ward-towers';
  murk = createMurk();
  state.scene?.add(mesh, murk, createBeacons(beacons));
  updateShared();
}

/** Runs from anywhere in the world; the region itself may never have been downloaded. */
export function updateFarSkyline() {
  const p = state.player?.position;
  if (!p) return;
  env.gloom = 1 - THREE.MathUtils.smoothstep(Math.hypot(p.x - WARD.x, p.z - WARD.z), NIGHT, DUSK);
  if (state.scene) state.scene.environmentIntensity = 1 - 0.88 * env.gloom;
  updateShared();
  if (murk) murk.visible = env.gloom < 0.995 && !env.staged; // the opening picture keeps a clear sky
}
