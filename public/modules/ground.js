// @ts-check
/**
 * The ground: one mesh shaped by terrainHeight() in the Green, one flat ring to the horizon, one shader.
 * Each land tile's biome has its own surface; borders between them wander with the noise, except streets,
 * which people laid straight. Hard surfaces hold water and reflect. Where nothing has loaded, there is only
 * the survey: contour lines of a landscape that hasn't arrived, and marks at the corners of the tiles.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { addSurface } from './physics.js';
import { holeDepth } from './load-field.js';
import { ISLAND_RADIUS, LAKE_LEVEL } from './constants.js';
import { REFLECT_GLSL, reflection } from './reflect.js';
import { TERRAIN_GLSL, terrainHeight, terrainUniforms } from './terrain.js';
import { weatherUniforms } from './weather.js';

const CELL = 5;
const MESH_RADIUS = ISLAND_RADIUS + 20;
const HORIZON = 9000;
/** You can stand this far past the edge of a hole before there's nothing under you. */
const HOLD_ON = 3;

export function createGround() {
  addSurface({
    heightAt(x, z, y) {
      if (holeDepth(x, z) > HOLD_ON) return -Infinity;
      const h = terrainHeight(x, z);
      return h <= y ? h : -Infinity;
    },
    // A slope can rise faster than the step-up tolerance; never let anyone sink into a hill.
    resolve(pos) {
      if (holeDepth(pos.x, pos.z) > HOLD_ON) return;
      const h = terrainHeight(pos.x, pos.z);
      if (pos.y < h) pos.y = h;
    },
  });

  const mesh = new THREE.Mesh(createGroundGeometry(), createGroundMaterial());
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  state.scene?.add(mesh);

  // Everything past the Green is flat, so one ring reaches the horizon.
  const plain = new THREE.Mesh(new THREE.RingGeometry(MESH_RADIUS - 6, HORIZON, 96, 10).rotateX(-Math.PI / 2), mesh.material);
  plain.name = 'plain';
  plain.position.y = -0.03;
  plain.receiveShadow = true;
  state.scene?.add(plain);
}

function createGroundGeometry() {
  const n = Math.ceil(MESH_RADIUS / CELL) * 2;
  const side = n + 1;
  const position = new Float32Array(side * side * 3);
  const normal = new Float32Array(side * side * 3);
  const v = new THREE.Vector3();
  const e = 1.5;
  for (let j = 0, o = 0; j < side; j++) {
    for (let i = 0; i < side; i++, o += 3) {
      const x = (i - n / 2) * CELL;
      const z = (j - n / 2) * CELL;
      position[o] = x;
      position[o + 1] = terrainHeight(x, z);
      position[o + 2] = z;
      v.set(
        terrainHeight(x - e, z) - terrainHeight(x + e, z),
        2 * e,
        terrainHeight(x, z - e) - terrainHeight(x, z + e)
      ).normalize().toArray(normal, o);
    }
  }
  const index = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) * CELL > MESH_RADIUS) continue;
      const a = j * side + i;
      index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setIndex(index);
  return geo;
}

function createGroundMaterial() {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, terrainUniforms(), weatherUniforms, reflection);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${TERRAIN_GLSL}\n${REFLECT_GLSL}\n${GROUND_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        float solid = loadedAt(vWorld.xz) + edgeNoise(vWorld.xz);
        Skin skin = Skin(vec3(0.0), vec2(0.0), 0.0, 0.5);
        if (solid > 0.0) skin = groundSkin(vWorld);
        diffuseColor.rgb = skin.color * shadeAt(vWorld.xz);`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(skin.lean.x, 0.0, skin.lean.y, 0.0)).xyz);')
      .replace('#include <opaque_fragment>', /* glsl */ `
        if (skin.water > 0.004) {
          vec3 eye = normalize(vWorld - cameraPosition);
          vec2 calm = skin.lean * 0.25 + ripples(vWorld.xz);
          vec3 up = normalize(vec3(calm.x, 1.0, calm.y));
          vec3 bounce = reflect(eye, up);
          bounce.y = abs(bounce.y) + 0.004;
          float facing = 1.0 - max(dot(-eye, up), 0.0);
          float shine = (0.045 + 0.92 * facing * facing * facing * facing * facing) * skin.water;
          vec3 seen = mirror(vWorld, bounce, skin.blur);
          seen += uSkyKey * pow(max(dot(bounce, uSkyKeyDir), 0.0), mix(900.0, 60.0, skin.blur)) * mix(14.0, 1.6, skin.blur);
          #if NUM_POINT_LIGHTS > 0
            // Lamps and neon, drawn out into streaks.
            vec3 seenFrom = (viewMatrix * vec4(bounce, 0.0)).xyz;
            for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
              vec3 to = pointLights[i].position + vViewPosition;
              float d2 = dot(to, to);
              float hit = max(dot(seenFrom, to) * inversesqrt(d2), 0.0);
              seen += pointLights[i].color * (pow(hit, mix(700.0, 24.0, skin.blur)) * mix(3.0, 0.5, skin.blur)) / (60.0 + d2 * 0.12);
            }
          #endif
          outgoingLight = mix(outgoingLight, seen, shine);
        }
        if (solid < 0.03) outgoingLight = mix(unloadedGround(vWorld), outgoingLight, smoothstep(0.0, 0.03, solid));
        float front = waveGlow(vWorld.xz);
        outgoingLight += FRONT * front * front * 2.0 + WIRE * exp(-abs(solid) * 30.0) * 0.16;
        #include <opaque_fragment>`);
  };
  return material;
}

const GROUND_GLSL = /* glsl */ `
  uniform float uWet, uRain;

  /** water: how much of a film lies on top, 0..1 · blur: how rough that film is. */
  struct Skin { vec3 color; vec2 lean; float water; float blur; };

  float edgeNoise(vec2 xz) { return (texture2D(uNoiseMap, xz / 61.0).g - 0.5) * 0.35 + (texture2D(uNoiseMap, xz / 9.0).b - 0.5) * 0.16; }

  float pickOf(vec2 cell) { return fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453); }

  /** Antialiased line where p crosses whole multiples of gap. */
  float seam(float p, float gap, float width) {
    float w = fwidth(p) + 1e-4;
    float d = abs(fract(p / gap - 0.5) - 0.5) * gap;
    return (1.0 - smoothstep(width, width + w * 1.5, d)) * min(1.0, width * 2.0 / w + 0.12);
  }
  float seams(vec2 p, float gap, float width) { return max(seam(p.x, gap, width), seam(p.y, gap, width)); }

  // -- Nothing yet --

  vec3 unloadedGround(vec3 p) {
    vec2 xz = p.xz;
    float away = distance(p, cameraPosition);
    // The land that should be here, as a surveyor would draw it. It is still being decided.
    float h = texture2D(uNoiseMap, xz / 900.0 + uLoadTime * 0.00012).a + texture2D(uNoiseMap, xz / 390.0 + 0.2).r * 0.5;
    float level = h * 34.0;
    float w = fwidth(level);
    float gap = abs(fract(level + 0.5) - 0.5);
    float thin = (1.0 - smoothstep(w * 0.5, w * 1.6, gap)) * (1.0 - smoothstep(0.25, 0.7, w));
    float every = step(mod(floor(level + 0.5), 5.0), 0.5);
    // Corner marks, 32 units apart.
    vec2 c = abs(fract(xz / 32.0 + 0.5) - 0.5) * 32.0;
    float fw = max(fwidth(xz.x), fwidth(xz.y));
    float mark = (1.0 - smoothstep(0.05, 0.05 + fw * 1.4, min(c.x, c.y))) * step(max(c.x, c.y), 1.5) * (1.0 - smoothstep(0.25, 1.1, fw));
    // Every so often something sweeps through, measuring.
    float ring = fract(uLoadTime / 19.0) * 1500.0;
    float sweep = exp(-abs(length(xz - cameraPosition.xz) - ring) * 0.05) * (1.0 - ring / 1500.0);
    float ink = thin * (0.10 + 0.22 * every) + mark * 0.5;
    vec3 base = vec3(0.0042, 0.0058, 0.0085) * (0.7 + 0.6 * h);
    return base + WIRE * (ink * (0.55 + sweep * 2.4) + sweep * 0.012) * exp(-away / 900.0);
  }

  // -- Water lying on things --

  /** Slow wander plus, in rain, rings opening where drops land. */
  vec2 ripples(vec2 xz) {
    vec2 slope = (texture2D(uNoiseMap, xz / 13.0 + vec2(0.012, 0.02) * uLoadTime).gb - 0.5) * 0.012;
    if (uRain < 0.01) return slope;
    for (int i = 0; i < 2; i++) {
      vec2 g = xz * (i == 0 ? 0.42 : 0.61) + float(i) * 7.3;
      vec2 cell = floor(g);
      vec3 r = fract(sin(vec3(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)), dot(cell, vec2(419.2, 371.9)))) * 43758.5453);
      vec2 d = fract(g) - 0.25 - r.xy * 0.5;
      float t = fract(uLoadTime * (1.1 + r.z * 0.5) + r.z);
      float l = length(d);
      float k = (l - t * 0.34) * 60.0;
      slope += d / max(l, 0.01) * sin(k) * exp(-k * k * 0.12) * (1.0 - t) * 0.34 * uRain;
    }
    return slope;
  }

  // -- One surface per biome --

  Skin lawn(vec3 p) {
    vec2 xz = p.xz;
    vec4 land = terrainAt(xz);
    vec4 near = texture2D(uNoiseMap, xz / 17.0);
    float grain = texture2D(uNoiseMap, xz / 5.0).b;
    float edge = (near.g - 0.5) * 0.8 + (grain - 0.5) * 0.3;
    float mown = lawnAt(xz);

    // Tufts of darker and lighter green stand in for blades that are too far away to draw.
    vec3 grass = grassTone(xz) * mix(0.62 + 0.36 * near.b + 0.3 * grain, 0.88 + 0.12 * grain + 0.08 * near.b, mown);

    // Paths: packed earth, with worn flat stones set into it.
    vec3 earth = mix(vec3(0.115, 0.085, 0.058), vec3(0.23, 0.18, 0.128), near.g * 0.6 + grain * 0.4);
    vec2 s = xz / 3.1 + (near.rg - 0.5) * 0.9;
    float pick = pickOf(floor(s));
    vec2 q = abs(fract(s) - 0.5);
    float slab = (1.0 - smoothstep(0.33, 0.4, max(q.x, q.y) + (grain - 0.5) * 0.12)) * step(0.42, pick);
    earth = mix(earth, vec3(0.27, 0.262, 0.24) * (0.72 + pick * 0.3 + grain * 0.25), slab);

    vec3 shore = mix(vec3(0.21, 0.17, 0.12), vec3(0.38, 0.32, 0.235), near.g * 0.6 + grain * 0.4);
    shore *= mix(0.45, 1.0, smoothstep(-0.2, 1.3 + near.g, p.y - ${LAKE_LEVEL.toFixed(1)}));
    shore = mix(shore, vec3(0.035, 0.06, 0.055), smoothstep(0.3, 6.0, ${LAKE_LEVEL.toFixed(1)} - p.y));

    // Worn ground between the old paving stones.
    float bare = dot(xz, xz) < 97000.0 ? (1.0 - smoothstep(0.1, 0.62, land.b + edge * 0.35)) * (1.0 - mown) : 0.0;
    vec3 c = mix(grass, earth, max(smoothstep(0.36, 0.64, land.g + edge * step(0.02, land.g)), bare * 0.85 * step(land.a, 0.5)));
    c = mix(c, shore, smoothstep(0.38, 0.62, land.a + edge * step(0.02, land.a)));
    c *= 1.0 - uWet * 0.3;
    float pool = land.g * smoothstep(0.62, 0.8, near.g) * smoothstep(0.35, 1.0, uWet);
    return Skin(c, (near.gb - 0.5) * 0.18 * (1.0 - mown), pool, 0.1);
  }

  Skin street(vec2 xz) {
    vec4 broad = texture2D(uNoiseMap, xz / 71.0);
    vec4 near = texture2D(uNoiseMap, xz / 23.0);
    float grit = texture2D(uNoiseMap, xz / 2.7).b;
    vec2 cell = fract(xz / 32.0);
    bvec4 open = bvec4(biomeAt(xz + vec2(32.0, 0.0)) == 2, biomeAt(xz - vec2(32.0, 0.0)) == 2, biomeAt(xz + vec2(0.0, 32.0)) == 2, biomeAt(xz - vec2(0.0, 32.0)) == 2);
    // Distance in units to the nearest edge that borders something else.
    float side = 32.0;
    vec2 rim = vec2(0.0);
    if (!open.x && (1.0 - cell.x) * 32.0 < side) { side = (1.0 - cell.x) * 32.0; rim = vec2(1.0, 0.0); }
    if (!open.y && cell.x * 32.0 < side) { side = cell.x * 32.0; rim = vec2(-1.0, 0.0); }
    if (!open.z && (1.0 - cell.y) * 32.0 < side) { side = (1.0 - cell.y) * 32.0; rim = vec2(0.0, 1.0); }
    if (!open.w && cell.y * 32.0 < side) { side = cell.y * 32.0; rim = vec2(0.0, -1.0); }
    float fw = max(fwidth(xz.x), fwidth(xz.y));

    vec3 c = vec3(0.034, 0.035, 0.038) * (0.6 + broad.g * 0.6 + grit * 0.55);
    // Repairs: rectangles laid at another time.
    c *= 1.0 - step(0.86, pickOf(floor((xz + broad.rg * 3.0) / vec2(13.0, 9.0)) + 3.0)) * 0.3;
    float crack = 1.0 - smoothstep(0.0, 0.016 + fw * 0.02, abs(near.r - 0.5) * (0.6 + broad.b));
    c *= 1.0 - crack * 0.55 * (1.0 - smoothstep(0.1, 0.5, fw));
    // What is left of the centre line, wherever the road runs straight.
    bool ns = open.z && open.w && !open.x && !open.y;
    bool ew = open.x && open.y && !open.z && !open.w;
    if (ns || ew) {
      vec2 lane = ns ? vec2((cell.x - 0.5) * 32.0, xz.y) : vec2((cell.y - 0.5) * 32.0, xz.x);
      float dash = (1.0 - smoothstep(0.32, 0.32 + fw, abs(lane.x))) * step(0.5, fract(lane.y / 16.0));
      c = mix(c, vec3(0.3, 0.28, 0.22), dash * smoothstep(0.35, 0.65, near.g * 0.5 + grit * 0.5) * 0.7);
    }

    // Gutter, granite kerb, pavement. The kerb is only drawn, so give it a lit edge and a shadowed foot.
    float walk = 1.0 - smoothstep(4.6, 4.6 + fw, side);
    float kerb = smoothstep(3.9 - fw, 3.9, side) * walk;
    float foot = smoothstep(4.55, 4.6, side) * (1.0 - smoothstep(4.6, 5.9, side));
    c *= 1.0 - foot * 0.62;
    vec3 paving = vec3(0.155, 0.15, 0.142) * (0.66 + near.g * 0.4 + grit * 0.35) * (1.0 - seams(xz, 4.0, 0.05) * 0.5);
    paving = mix(paving, vec3(0.235, 0.232, 0.225) * (0.8 + grit * 0.3) * (1.0 - seam(dot(xz, rim.yx), 6.0, 0.05) * 0.5), kerb);
    // Weeds along the outer edge.
    paving = mix(paving, grassTone(xz) * 0.32, smoothstep(0.62, 0.7, near.b * 0.55 + grit * 0.25 + (1.0 - smoothstep(0.0, 1.3, side)) * 0.4) * 0.8);
    c = mix(c, paving, walk);

    // Puddles gather in the dips and along the gutter, and never quite dry.
    float dip = near.g * 0.55 + broad.r * 0.55 + (1.0 - walk) * (1.0 - smoothstep(4.6, 9.0, side)) * 0.16 - walk * 0.18;
    float level = mix(0.69, 0.5, uWet);
    float pool = smoothstep(level, level + 0.045, dip);
    float damp = smoothstep(level - 0.2, level, dip) * mix(0.35, 0.8, uWet) + uWet * 0.25;
    c *= 1.0 - 0.5 * min(damp + pool * 0.3, 1.0);
    vec2 lean = (vec2(near.b, grit) - 0.5) * 0.22 * (1.0 - pool) - rim * kerb * 0.35;
    return Skin(c, lean, max(pool, min(damp, 0.62)), mix(1.0, 0.03, pool));
  }

  Skin stone(vec2 xz) {
    vec4 near = texture2D(uNoiseMap, xz / 29.0);
    float grit = texture2D(uNoiseMap, xz / 4.3).b;
    // Big irregular flags, each a slightly different stone.
    vec2 s = xz / vec2(9.0, 6.5) + (texture2D(uNoiseMap, xz / 83.0).rg - 0.5) * 1.6;
    s.x += floor(s.y) * 0.37;
    float pick = pickOf(floor(s));
    vec2 q = 0.5 - abs(fract(s) - 0.5);
    float joint = 1.0 - smoothstep(0.012, 0.05, min(q.x * 1.3, q.y) + (grit - 0.5) * 0.035);
    vec3 c = mix(vec3(0.15, 0.15, 0.145), vec3(0.29, 0.28, 0.255), pick * 0.6 + near.g * 0.4) * (0.75 + grit * 0.5);
    c = mix(c, vec3(0.05, 0.062, 0.032) * (0.6 + grit), joint * 0.9);
    c = mix(c, vec3(0.095, 0.12, 0.05), smoothstep(0.62, 0.8, near.r * 0.6 + grit * 0.4) * 0.6); // lichen
    float pool = smoothstep(0.7, 0.78, near.g + uWet * 0.14) * (1.0 - joint);
    return Skin(c * (1.0 - uWet * 0.35), (vec2(grit, near.b) - 0.5) * 0.3 + (vec2(pick, fract(pick * 7.0)) - 0.5) * 0.09, max(pool, uWet * 0.3), mix(0.8, 0.04, pool));
  }

  Skin neon(vec2 xz) {
    vec4 near = texture2D(uNoiseMap, xz / 37.0);
    float grit = texture2D(uNoiseMap, xz / 3.1).b;
    vec3 c = vec3(0.026, 0.028, 0.034) * (0.7 + pickOf(floor(xz / 8.0)) * 0.45 + grit * 0.45);
    c *= 1.0 - seams(xz, 8.0, 0.06) * 0.7;
    float pool = smoothstep(0.5, 0.6, near.g + uWet * 0.1);
    return Skin(c, (vec2(grit, near.b) - 0.5) * 0.12 * (1.0 - pool), mix(0.55, 1.0, pool), mix(0.7, 0.02, pool));
  }

  Skin ice(vec2 xz) {
    vec4 near = texture2D(uNoiseMap, xz / 53.0);
    float drift = texture2D(uNoiseMap, xz * vec2(1.0, 0.4) / 19.0).g;
    float grit = texture2D(uNoiseMap, xz / 4.0).b;
    float bare = smoothstep(0.56, 0.66, near.r + (drift - 0.5) * 0.3);
    vec3 snow = mix(vec3(0.5, 0.58, 0.68), vec3(0.8, 0.84, 0.87), drift * 0.7 + grit * 0.2 + 0.15);
    float crack = 1.0 - smoothstep(0.0, 0.022, abs(texture2D(uNoiseMap, xz / 41.0).g - 0.5));
    vec3 glass = mix(vec3(0.05, 0.12, 0.17), vec3(0.32, 0.45, 0.52), crack * 0.8 + near.b * 0.12);
    return Skin(mix(snow, glass, bare), (vec2(drift, near.b) - 0.5) * 0.4 * (1.0 - bare), bare * 0.9, 0.12);
  }

  Skin sand(vec2 xz) {
    vec4 near = texture2D(uNoiseMap, xz / 67.0);
    float grit = texture2D(uNoiseMap, xz / 4.0).b;
    float at = dot(xz, vec2(0.86, 0.51)) * 1.5 + near.g * 13.0 + near.r * 7.0;
    float close = 1.0 - smoothstep(0.3, 1.4, max(fwidth(xz.x), fwidth(xz.y)));
    vec3 c = mix(vec3(0.3, 0.155, 0.085), vec3(0.52, 0.31, 0.185), near.r * 0.7 + grit * 0.3) * (1.0 + sin(at) * 0.07 * close);
    return Skin(c * (1.0 - uWet * 0.35), vec2(0.86, 0.51) * cos(at) * 0.17 * close, 0.0, 1.0);
  }

  Skin shallows(vec2 xz) {
    vec4 near = texture2D(uNoiseMap, xz / 31.0);
    float grit = texture2D(uNoiseMap, xz / 5.0 + (texture2D(uNoiseMap, xz / 11.0 + uLoadTime * 0.013).gb - 0.5) * 0.1).b;
    // Pebbles under a hand of clear water, and light wandering over them.
    float net = texture2D(uNoiseMap, xz / 9.0 + uLoadTime * vec2(0.021, 0.013)).g + texture2D(uNoiseMap, xz / 7.0 - uLoadTime * vec2(0.017, 0.02)).g;
    vec3 c = mix(vec3(0.045, 0.07, 0.062), vec3(0.17, 0.18, 0.14), grit * 0.6 + near.g * 0.4) * mix(0.55, 1.1, near.r);
    c *= 1.0 + 0.9 * (1.0 - smoothstep(0.0, 0.09, abs(net - 1.0)));
    vec2 swell = (texture2D(uNoiseMap, xz / 23.0 + uLoadTime * vec2(0.02, 0.031)).gb + texture2D(uNoiseMap, xz / 9.0 - uLoadTime * vec2(0.03, 0.017)).bg - 1.0) * 0.16;
    return Skin(c, swell, 1.0, 0.05);
  }

  Skin plain(vec2 xz) {
    float grit = texture2D(uNoiseMap, xz / 6.0).b;
    vec3 c = vec3(0.4, 0.405, 0.4) * (0.97 + grit * 0.05) * (1.0 - seams(xz, 16.0, 0.05) * 0.18);
    return Skin(c * (1.0 - uWet * 0.25), vec2(0.0), 0.35, 0.6);
  }

  Skin skinOf(int biome, vec3 p) {
    if (biome == 2) return street(p.xz);
    if (biome == 3) return stone(p.xz);
    if (biome == 4) return neon(p.xz);
    if (biome == 5) return ice(p.xz);
    if (biome == 6) return sand(p.xz);
    if (biome == 7) return shallows(p.xz);
    if (biome == 8) return plain(p.xz);
    return lawn(p);
  }

  Skin groundSkin(vec3 p) {
    vec2 xz = p.xz;
    if (dot(xz, xz) < 97000.0) return lawn(p);
    int here = biomeAt(xz);
    if (here == 2) return street(xz);
    // Crumbs of ground past the last tile.
    if (here == 0) return Skin(vec3(0.05, 0.046, 0.04) * (0.5 + texture2D(uNoiseMap, xz / 4.0).b), vec2(0.0), 0.0, 1.0);
    // Look a little way off in a wandering direction: near a border that finds the other side, in fingers.
    vec2 wander = (texture2D(uNoiseMap, xz / 43.0).gr - 0.5) * 17.0 + (texture2D(uNoiseMap, xz / 9.0).bg - 0.5) * 5.0;
    int a = biomeAt(xz + wander);
    int b = biomeAt(xz + wander * 1.35);
    if (a == 2 || a == 0) a = here;
    if (b == 2 || b == 0) b = here;
    Skin s = skinOf(a, p);
    if (a == b) return s;
    Skin t = skinOf(b, p);
    return Skin((s.color + t.color) * 0.5, (s.lean + t.lean) * 0.5, (s.water + t.water) * 0.5, max(s.blur, t.blur));
  }
`;
