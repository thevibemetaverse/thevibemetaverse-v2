// @ts-check
/** The island's ground: one mesh shaped by terrainHeight(), painted in the shader. */
import * as THREE from 'three';
import { state } from './state.js';
import { addSurface } from './physics.js';
import { ISLAND_RADIUS, SEA_LEVEL, LAKE_LEVEL } from './constants.js';
import { GRID_GLSL } from './load-field.js';
import { TERRAIN_GLSL, terrainHeight, terrainUniforms } from './terrain.js';

const CELL = 5;
/** The sea floor is hidden under deep water past this radius, so the mesh stops there. */
const MESH_RADIUS = ISLAND_RADIUS + 20;
const HORIZON = 9000;

export function createGround() {
  addSurface({
    heightAt(x, z, y) {
      const h = terrainHeight(x, z);
      return h <= y ? h : -Infinity;
    },
    // A slope can rise faster than the step-up tolerance; never let anyone sink into a hill.
    resolve(pos) {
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
    Object.assign(shader.uniforms, terrainUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${TERRAIN_GLSL}\n${GRID_GLSL}\n${GROUND_GLSL}`)
      .replace('#include <color_fragment>', 'float solid = loadedAt(vWorld.xz) + edgeNoise(vWorld.xz); diffuseColor.rgb = groundColor(vWorld);')
      .replace('#include <opaque_fragment>', /* glsl */ `
        outgoingLight = mix(unloadedGround(vWorld), outgoingLight, smoothstep(0.0, 0.03, solid));
        outgoingLight += WIRE * (waveGlow(vWorld.xz) * 2.6 + exp(-abs(solid) * 26.0) * 0.35);
        #include <opaque_fragment>`);
  };
  return material;
}

const GROUND_GLSL = /* glsl */ `
  float edgeNoise(vec2 xz) { return (texture2D(uNoiseMap, xz / 61.0).g - 0.5) * 0.35 + (texture2D(uNoiseMap, floor(xz) / 23.0).b - 0.5) * 0.16; }

  vec3 unloadedGround(vec3 p) {
    float away = distance(p, cameraPosition);
    float line = gridLine(p.xz, 32.0) * 0.55 + gridLine(p.xz, 8.0) * 0.13 * (1.0 - smoothstep(60.0, 260.0, away));
    float pulse = 0.75 + 0.25 * sin(length(p.xz) * 0.02 - uLoadTime * 0.7);
    return vec3(0.0045, 0.007, 0.012) + WIRE * line * pulse * exp(-away / 700.0);
  }

  vec3 streetColor(vec2 xz) {
    vec4 near = texture2D(uNoiseMap, xz / 23.0);
    float grit = texture2D(uNoiseMap, xz / 5.0).b;
    vec3 c = vec3(0.052, 0.054, 0.06) * (0.72 + near.g * 0.45 + grit * 0.35);
    // Seams where slabs meet, and a kerb wherever the road borders something else.
    c *= 1.0 - gridLine(xz, 16.0) * 0.35;
    vec2 cell = fract(xz / 32.0);
    float kerb = 0.0;
    if (biomeAt(xz + vec2(32.0, 0.0)) != 2) kerb = max(kerb, smoothstep(0.885, 0.9, cell.x));
    if (biomeAt(xz - vec2(32.0, 0.0)) != 2) kerb = max(kerb, 1.0 - smoothstep(0.1, 0.115, cell.x));
    if (biomeAt(xz + vec2(0.0, 32.0)) != 2) kerb = max(kerb, smoothstep(0.885, 0.9, cell.y));
    if (biomeAt(xz - vec2(0.0, 32.0)) != 2) kerb = max(kerb, 1.0 - smoothstep(0.1, 0.115, cell.y));
    return mix(c, vec3(0.2, 0.195, 0.185) * (0.75 + grit * 0.35) * (1.0 - gridLine(xz, 4.0) * 0.4), kerb);
  }

  vec3 groundColor(vec3 p) {
    vec2 xz = p.xz;
    if (dot(xz, xz) > 97000.0 && biomeAt(xz) == 2) return streetColor(xz);
    vec4 land = terrainAt(xz);
    vec4 near = texture2D(uNoiseMap, xz / 17.0);
    float grain = texture2D(uNoiseMap, xz / 7.0).b;
    float edge = (near.g - 0.5) * 0.7 + (grain - 0.5) * 0.25;

    // Lawn: tufts of darker and lighter green stand in for blades that are too far away to draw.
    vec3 grass = grassTone(xz) * (0.72 + 0.4 * near.b + 0.28 * grain);
    // The famous lawn is plainer and paler than real grass, on purpose.
    float lawn = (1.0 - smoothstep(120.0, 170.0, abs(xz.x + 4.0))) * (1.0 - smoothstep(118.0, 150.0, abs(xz.y + 112.0)));
    grass = mix(grass, vec3(0.115, 0.27, 0.13) * (0.9 + 0.16 * near.b), lawn * 0.88);
    float slope = smoothstep(4.0, 30.0, p.y);
    grass = mix(grass, grass * vec3(1.18, 1.1, 0.8), slope * 0.6);

    float pebbles = smoothstep(0.68, 0.78, near.b);
    vec3 dirt = mix(vec3(0.36, 0.215, 0.1), vec3(0.56, 0.37, 0.19), near.g);
    dirt = mix(dirt, vec3(0.62, 0.5, 0.36), pebbles * 0.55);

    vec3 sand = mix(vec3(0.78, 0.6, 0.36), vec3(0.93, 0.78, 0.52), near.g * 0.6 + grain * 0.4);
    // Damp and darker toward the waterline, blue-green once submerged.
    bool inland = dot(xz, xz) < 260.0 * 260.0;
    float level = inland ? ${LAKE_LEVEL.toFixed(1)} : ${SEA_LEVEL.toFixed(1)};
    sand *= mix(0.62, 1.0, smoothstep(-0.2, 1.3 + near.g, p.y - level));
    sand = mix(sand, vec3(0.1, 0.3, 0.32), smoothstep(0.5, 7.0, level - p.y));

    vec3 c = mix(grass, dirt, smoothstep(0.38, 0.62, land.g + edge * step(0.02, land.g)));
    return mix(c, sand, smoothstep(0.38, 0.62, land.a + edge * step(0.02, land.a)));
  }
`;
