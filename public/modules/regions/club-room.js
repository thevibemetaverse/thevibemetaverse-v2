// @ts-check
/** The room under Upper Row: a stairwell, a hall, a booth, and a ceiling of light that rises and falls with whoever is dancing. */
import * as THREE from 'three';
import { CLUB_ROOM, UPPER, WARD, rng } from './neon-ward-plan.js';
import { COMMON_GLSL, TUBES, uniforms } from './neon-ward-glsl.js';
import { addSolid } from './neon-ward-physics.js';
import { hangSign, solidBox, steps } from './neon-ward-streets.js';

const HIGH = 30;

/** Concrete, stairs and everything that doesn't move. @param {import('./neon-ward-streets.js').Site} site */
export function buildClub(site) {
  const { kit } = site;
  const r = CLUB_ROOM;
  const wall = 0x5c5a5c;
  // Street wall, with one door in it that looks like a mistake.
  solidBox(site, 'brick', -90, -26, UPPER, 40, -157.4, -156, 0x8c7a74);
  solidBox(site, 'brick', -14, -10, UPPER, 40, -157.4, -156, 0x8c7a74);
  solidBox(site, 'brick', -26, -14, UPPER + 14, 40, -157.4, -156, 0x8c7a74);
  for (const x of [-26.4, -13.6]) kit.box('concrete', x, UPPER + 7, -155.6, 1.6, 14, 1.2, 0x55565a);
  kit.box('concrete', -20, UPPER + 14.4, -155.6, 14.4, 1.2, 1.6, 0x55565a);
  // Door, standing open.
  kit.box('steel', -26.2, UPPER + 7, -161.4, 0.6, 13.6, 8, 0x3a2322);
  kit.box('paint', -20, UPPER + 13.4, -158, 8, 0.4, 0.4, 0xff3a22, { emit: 6 });
  site.lamps.push({ x: -20, y: UPPER + 12, z: -154, nz: 1, color: 0xff3a22, reach: 30, power: 1.5 }, { x: -20, y: UPPER + 11, z: -163, color: 0xff3a22, reach: 24, power: 1.8 });
  hangSign(site, { x: -20, y: UPPER + 19.6, z: -155.4, nx: 0, nz: 1, text: 'arrow', size: 5, color: 0xff3a22, power: 1.1 });

  // Vestibule and stair.
  solidBox(site, 'concrete', -30, -10, UPPER - 1, UPPER, -170, -156, wall);
  solidBox(site, 'concrete', -72, -10, 0, 40, -172, -170, wall);
  solidBox(site, 'concrete', -90, -86, 0, 40, -172, -170, wall);
  solidBox(site, 'concrete', -86, -72, 14, 40, -172, -170, wall);
  solidBox(site, 'concrete', -90, -88.6, 0, 40, -172, -157, wall);
  solidBox(site, 'concrete', -11.4, -10, UPPER, 40, -170, -156, wall);
  solidBox(site, 'concrete', -90, -30, 0, 40, -157.8, -157.2, wall);
  kit.span('concrete', -90, -10, 38, 40, -172, -156, 0x3a3a3c);
  steps(site, 'concrete', -70, -30, -170, -157.8, 'x', 0.3, UPPER, { color: 0x6f6d6e });
  for (let i = 0; i < 6; i++) {
    const x = -34 - i * 7;
    const y = UPPER - i * 3.5;
    kit.box('paint', x, y + 10, -158.2, 4.6, 0.32, 0.32, 0xff2c18, { emit: 5 });
    site.lamps.push({ x, y: y + 9, z: -160, color: 0xff2c18, reach: 17, power: 1.1 });
  }
  const rand = rng(66);
  // Years of paper on the stair wall.
  for (let i = 0; i < 60; i++) {
    const x = -88 + rand() * 74;
    if (x > -87.5 && x < -70.5) continue; // the way into the hall
    const base = x > -30 ? UPPER : x > -70 ? ((x + 70) / 40) * UPPER : 0;
    kit.box('paint', x, base + 3 + rand() * 9, -169.9 + rand() * 0.06, 2 + rand() * 1.6, 2.6 + rand() * 2, 0.08, [0x6f665a, 0x4d2a24, 0x2c3f3e, 0x54504c, 0x7a6248][Math.floor(rand() * 5)], { roll: (rand() - 0.5) * 0.14 });
  }

  // The hall. Its south wall is the stair's north one; the way in is at the foot of the stairs.
  addSolid({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y0: -2, y1: 0.3 });
  addSolid({ x0: -90, x1: -70, z0: -172, z1: -157, y0: -2, y1: 0.3 });
  kit.span('concrete', -90, -70, 0, 0.3, -172, -157, 0x4a4a4c);
}

/** The doorway from stair to hall is cut by building the wall around it. @param {import('./neon-ward-streets.js').Site} site */
export function buildHall(site) {
  const { kit } = site;
  const r = CLUB_ROOM;
  const wall = 0x4c4b4e;
  solidBox(site, 'concrete', r.x0, r.x0 + 2, 0, HIGH, r.z0, r.z1, wall);
  solidBox(site, 'concrete', r.x1 - 2, r.x1, 0, HIGH, r.z0, r.z1, wall);
  solidBox(site, 'concrete', r.x0, r.x1, 0, HIGH, r.z0, r.z0 + 2, wall);
  kit.span('concrete', r.x0, r.x1, HIGH, HIGH + 1, r.z0, r.z1, 0x2a2a2c);
  site.covers.push({ ...r, y: HIGH + 4 }, { x0: -90, x1: -10, z0: -172, z1: -156, y: 38 });
  for (const x of [-140, -60]) for (const z of [-252, -224, -196]) {
    solidBox(site, 'concrete', x - 2.4, x + 2.4, 0, HIGH, z - 2.4, z + 2.4, 0x58575a);
    kit.box('concrete', x, HIGH - 1.4, z, 8, 2.8, 8, 0x4c4b4e);
  }
  for (const z of [-252, -224, -196]) kit.span('steel', r.x0, r.x1, HIGH - 2.2, HIGH, z - 0.8, z + 0.8, 0x24252a);
  for (const [z, y] of [[-262, 26], [-240, 27], [-182, 25]]) kit.bar('steel', [r.x0, y, z], [r.x1, y, z], 1.3, 0x3a3c40, { sides: 9 });

  // Booth and stacks.
  solidBox(site, 'wood', -118, -82, 0, 4.3, -268, -256, 0x6b4632);
  solidBox(site, 'wood', -109, -91, 4.3, 9.4, -261, -257.4, 0x7d5238);
  // A warm strip along the lip, so the one person facing you can be seen.
  kit.box('paint', -100, 4.5, -256.2, 34, 0.24, 0.24, 0xff8a4a, { emit: 3.4 });
  for (const x of [-105, -95]) {
    kit.bar('steel', [x, 9.4, -259.2], [x, 9.7, -259.2], 1.7, 0x0c0c0e, { sides: 20, caps: true });
    kit.box('paint', x + 2.6, 9.6, -260.6, 0.3, 0.3, 0.3, 0xff5a30, { emit: 5 });
  }
  kit.box('paint', -100, 9.6, -259.2, 3, 0.4, 2.6, 0x2a2b30);
  kit.box('paint', -100, 9.86, -259.9, 2.4, 0.05, 0.4, 0x5fd6c0, { emit: 1.6 });
  site.lamps.push({ x: -100, y: 11, z: -258, color: 0xff8a50, reach: 22, power: 2 }, ...[-112, -100, -88].map((x) => ({ x, y: 4.6, z: -252.5, color: 0xff8a50, reach: 17, power: 1.5 })));
  for (const x of [-126, -74]) {
    for (let k = 0; k < 3; k++) {
      const y = 0.3 + k * 7;
      solidBox(site, 'paint', x - 5.4, x + 5.4, y, y + 6.7, -266, -257, 0x17181b);
      for (const [dx, dy, s] of [[-2.6, 0, 2], [2.6, 0, 2]]) {
        kit.bar('steel', [x + dx, y + 3.35 + dy, -257], [x + dx, y + 3.35 + dy, -256.7], s + 0.25, 0x2c2e33, { sides: 18, caps: true });
        kit.bar('paint', [x + dx, y + 3.35 + dy, -256.8], [x + dx, y + 3.35 + dy, -256.62], s, 0x08080a, { sides: 18, caps: true });
      }
    }
  }
  // Bar along the west wall: the only warm light in the place.
  solidBox(site, 'wood', -143, -139.6, 0, 6.4, -238, -200, 0x5c3d2c);
  kit.span('wood', -144, -139, 6.4, 6.9, -239, -199, 0x7a5238);
  for (const y of [6, 10.4, 14.8]) kit.span('wood', -148, -145.6, y, y + 0.4, -238, -200, 0x3c2a20);
  for (let i = 0; i < 74; i++) {
    const y = [6.4, 10.8, 15.2][i % 3];
    const h = 1.6 + rand2() * 1.7;
    kit.bar('paint', [-146.8, y, -237 + i * 0.5], [-146.8, y + h, -237 + i * 0.5], 0.34, [0x6b3a1c, 0x2c4a38, 0x7a6a4a, 0x3a1f1c][i % 4], { sides: 6, r2: 0.16, emit: i % 5 ? 0 : 0.5 });
  }
  kit.span('paint', -147.8, -147.6, 5.6, 18.6, -238, -200, 0xff9a48, { emit: 0.55 });
  site.lamps.push(...[-232, -219, -206].map((z) => ({ x: -143, y: 11, z, nx: 1, color: 0xff9a48, reach: 24, power: 1.1 })));
  for (const z of [-233, -226, -219, -212, -205]) {
    kit.bar('steel', [-136, 0, z], [-136, 4.4, z], 0.25, 0x3a3c40);
    kit.bar('paint', [-136, 4.4, z], [-136, 4.9, z], 1.2, 0x3a1c1a, { sides: 10, caps: true });
  }
  // Low benches for the ones who came to watch.
  solidBox(site, 'concrete', -66, -54, 0, 2.6, -184, -180, 0x5c5a5c);
  solidBox(site, 'concrete', -56, -53, 0, 2.6, -216, -202, 0x5c5a5c);
  // The rest of the south wall, either side of the stair's.
  solidBox(site, 'concrete', r.x0, -90, 0, HIGH, r.z1 - 2, r.z1, wall);
}
const rand2 = rng(5);

/** Everything in the hall that is light. */
export function createLights() {
  const group = new THREE.Group();
  const { cols, rows, x0, z0, dx, dz, long } = TUBES;

  const tube = new THREE.InstancedBufferGeometry().copy(/** @type {any} */ (new THREE.CylinderGeometry(0.24, 0.24, long, 8, 1).rotateZ(Math.PI / 2)));
  const ij = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) ij.push(i, j);
  tube.setAttribute('aIj', new THREE.InstancedBufferAttribute(new Float32Array(ij), 2));
  tube.instanceCount = cols * rows;
  const PLACE = /* glsl */ `
    /** The ceiling breathes: a slow swell at rest, waves when the room is full. */
    float sag(vec2 ij) { return sin(ij.x * 0.5 + uBeat * 0.3927) * cos(ij.y * 0.6 - uBeat * 0.3927) * (0.5 + 2.2 * (uClub.x * 0.5 + uClub.z)) * uTubes.y; }
    vec3 tubeAt(vec2 ij) { return vec3(${x0.toFixed(2)} + ij.x * ${dx.toFixed(2)}, uTubes.x + sag(ij), ${z0.toFixed(2)} + ij.y * ${dz.toFixed(2)}); }`;
  const tubes = new THREE.Mesh(tube, new THREE.ShaderMaterial({
    name: 'ClubTubes', uniforms,
    vertexShader: /* glsl */ `
      ${COMMON_GLSL}
      ${PLACE}
      attribute vec2 aIj;
      varying vec3 vLight;
      void main() {
        vLight = clubTube(aIj);
        gl_Position = projectionMatrix * viewMatrix * vec4(tubeAt(aIj) + position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vLight;
      void main() {
        gl_FragColor = vec4(vLight * 4.2 + dot(vLight, vec3(0.4)) * 1.0 + vec3(0.03, 0.012, 0.006), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));

  // Haze under each row: the light has something to fall through.
  const sheet = new THREE.InstancedBufferGeometry().copy(/** @type {any} */ (new THREE.PlaneGeometry(cols * dx + 8, 1, 28, 1).translate(((cols - 1) * dx) / 2, -0.5, 0)));
  sheet.setAttribute('aRow', new THREE.InstancedBufferAttribute(new Float32Array(rows).map((_, j) => j), 1));
  sheet.instanceCount = rows;
  const haze = new THREE.Mesh(sheet, new THREE.ShaderMaterial({
    name: 'ClubHaze', uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      ${COMMON_GLSL}
      ${PLACE}
      attribute float aRow;
      varying vec3 vP;
      varying vec3 vIj;
      void main() {
        vIj = vec3(position.x / ${dx.toFixed(2)}, aRow, -position.y);
        vP = tubeAt(vec2(vIj.x, aRow)) + vec3(0.0, position.y * (uTubes.x - 0.3), 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON_GLSL}
      varying vec3 vP;
      varying vec3 vIj;
      void main() {
        float i = floor(vIj.x + 0.5);
        float spread = 0.4 + vIj.z * 1.3;
        vec3 l = vec3(0.0);
        for (float k = -1.0; k <= 1.0; k++) {
          float d = (vIj.x - i - k) / spread;
          l += clubTube(vec2(i + k, vIj.y)) * exp(-d * d * 3.0) * step(-0.5, i + k) * step(i + k, ${(cols - 0.5).toFixed(1)});
        }
        float smoke = texture2D(uNoise, vP.xz / 47.0 + vec2(vP.y / 39.0 + uTime * 0.012, uTime * 0.008)).r * 0.8 + texture2D(uNoise, vP.xy / 19.0 + vec2(uTime * 0.02, vIj.y * 0.37)).g * 0.5;
        float fall = exp(-vIj.z * 3.2) * (1.0 - vIj.z);
        float near_ = smoothstep(1.0, 9.0, distance(vP, cameraPosition));
        gl_FragColor = vec4(l * fall * smoothstep(0.3, 1.0, smoke) * near_ * (0.5 + 0.2 * uClub.z), 0.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  haze.renderOrder = 5;

  // Poured concrete, a film of spilled drink, and the whole ceiling in it.
  const r = CLUB_ROOM;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    name: 'ClubFloor', uniforms,
    vertexShader: 'varying vec3 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }',
    fragmentShader: /* glsl */ `
      ${COMMON_GLSL}
      varying vec3 vP;
      void main() {
        float worn = textureLod(uNoise, vP.xz / 40.0, 0.0).r;
        float grit = texture2D(uNoise, vP.xz / 5.0).b;
        vec3 stone = vec3(0.034, 0.032, 0.034) * (0.6 + worn * 0.6 + grit * 0.3);
        vec3 sight = normalize(cameraPosition - vP);
        vec3 ray = reflect(-sight, normalize(vec3((grit - 0.5) * 0.02, 1.0, (worn - 0.5) * 0.012)));
        vec3 color = stone * (clubLight(vP, vec3(0.0, 1.0, 0.0)) * 3.0 + glowAt(vP + vec3(0.0, 2.0, 0.0)) * 3.0 + uAmbient * 0.2);
        // Where the mirrored ray meets the ceiling of tubes.
        float up = (uTubes.x - vP.y) / max(ray.y, 0.02);
        vec2 ij = (vP.xz + ray.xz * up - vec2(${x0.toFixed(2)}, ${z0.toFixed(2)})) / vec2(${dx.toFixed(2)}, ${dz.toFixed(2)});
        vec2 id = floor(ij + 0.5);
        vec2 off = abs(ij - id);
        float soft = 0.05 + up * 0.0025 + (1.0 - smoothstep(0.4, 0.62, worn)) * 0.12;
        float bar_ = smoothstep(0.4 + soft, 0.38 - soft * 0.6, off.x) * exp(-pow(off.y / (soft * 1.25), 2.0));
        float inside = step(-0.5, id.x) * step(id.x, ${(cols - 0.5).toFixed(1)}) * step(-0.5, id.y) * step(id.y, ${(rows - 0.5).toFixed(1)});
        float graze = pow(1.0 - clamp(sight.y, 0.0, 1.0), 3.0);
        color += clubTube(id) * bar_ * inside * mix(0.12, 1.1, graze) * mix(0.35, 1.0, smoothstep(0.38, 0.6, worn));
        color += glowAt(vP + ray * 14.0) * graze * 0.5;
        // Whoever holds still on the beat leaves a ring behind.
        for (int i = 0; i < 8; i++) {
          vec2 d = vP.xz - uFeet[i].xy;
          float len = length(d);
          color *= 1.0 - uFeet[i].w * 0.6 * exp(-len * len * 0.25);
          float ring = uPulse[i];
          if (ring > 0.0) color += vec3(1.0, 0.5, 0.25) * exp(-pow((len - (1.0 - ring) * 15.0) * 1.1, 2.0)) * ring * ring * 1.6;
        }
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`.replace('varying vec3 vP;', 'varying vec3 vP;\nuniform float uPulse[8];'),
  }));
  floor.position.set(WARD.x + (r.x0 + r.x1) / 2, 0.34, WARD.z + (r.z0 + r.z1) / 2);

  // Behind the booth: a wall of upright lines that is the music, drawn.
  const back = new THREE.Mesh(new THREE.PlaneGeometry(74, 22), new THREE.ShaderMaterial({
    name: 'ClubWall', uniforms,
    vertexShader: 'varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }',
    fragmentShader: /* glsl */ `
      ${COMMON_GLSL}
      varying vec2 vUv;
      varying vec3 vP;
      void main() {
        float n = vUv.x * 56.0;
        float id = floor(n);
        float line = smoothstep(0.34, 0.2, abs(fract(n) - 0.5));
        float mid = abs(id - 27.5) / 28.0;
        float f = fract(uBeat);
        float low = (1.0 - smoothstep(0.0, 0.45, mid)) * pow(1.0 - f, 2.0);
        float high = smoothstep(0.35, 1.0, mid) * pow(1.0 - fract(uBeat * 2.0 + 0.5), 2.5) * (0.3 + 0.7 * hash2(vec2(id, floor(uBeat * 2.0 + 0.5))));
        float body_ = 0.25 + 0.2 * sin(id * 0.7 + uBeat * 0.7854) * sin(id * 0.23 - uBeat * 0.39);
        float tall = mix(body_ * 0.6 + (low * 0.5 + high * 0.35) * uTubes.y, 0.2 + uClub.y * 0.8, step(0.001, uClub.y)) * (0.45 + 0.4 * uClub.x + 0.7 * uClub.z);
        tall *= 1.0 - smoothstep(0.94, 0.965, uClub.y);
        float lit = line * smoothstep(tall + 0.02, tall - 0.12, abs(vUv.y - 0.5) * 2.0);
        vec3 c = mix(vec3(1.0, 0.22, 0.05), vec3(0.1, 0.7, 0.68), smoothstep(0.3, 1.0, mid + 0.25 * sin(uBeat * 0.19)));
        gl_FragColor = vec4(c * lit * (0.55 + uClub.x * 0.5 + uClub.z * 1.1) + 0.0015, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  back.position.set(WARD.x - 100, 15.5, WARD.z + r.z0 + 2.2);

  group.add(tubes, haze, floor, back);
  for (const m of [tubes, haze]) m.frustumCulled = false;
  group.name = 'ward-club';
  return group;
}
