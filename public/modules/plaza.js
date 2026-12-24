// @ts-check
/**
 * The plaza: paving, fountain, floating crystal, lamps, benches, signposts and
 * bounce pads. Static stone and wood merge into one mesh; everything that glows
 * brightens as night falls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { env } from './env.js';
import { emit } from './bus.js';
import { burst } from './fx.js';
import { launchPlayer } from './player.js';
import { addBox, addCylinder, addSurface } from './physics.js';
import { seededRandom } from './utils.js';
import { createGlows } from './glow.js';
import { createPavingMesh } from './plaza-paving.js';
import { BOUNCE_PADS, BOUNCE_PAD_RADIUS, DOCK_POSITION, PORTAL_ROW_Z, ZONES } from './constants.js';

const { x: CX, z: CZ, r: RADIUS } = ZONES.PLAZA;
const FLOOR_Y = 0.12;

const BASIN = { inner: 6.6, outer: 8.2, rimY: 1.6, waterY: 1.05 };
const CRYSTAL_Y = 19;
const LAMP_RADIUS = 23.4;
const LAMP_HEIGHT = 13;
const BULBS_PER_SPAN = 7;

const STONE = 0xcdbfa8;
const DARK_STONE = 0x7d8790;
const WOOD = 0x9a6538;
const IRON = 0x2f3a44;

const uniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
};

const polar = (angle, r) => ({ x: Math.cos(angle) * r, z: Math.sin(angle) * r });
/** Degrees around the plaza (90 faces spawn), leaving gaps for the paths, bounce pads and stalls. */
const at = (degrees, r) => polar(THREE.MathUtils.degToRad(degrees), r);
const lamps = [8, 67.5, 112.5, 170, 213, 250, 292.5, 337.5].map((a) => at(a, LAMP_RADIUS));
const planters = [67.5, 172, 247.5, 337.5].map((a) => at(a, 18.6));
const BENCH_RADIUS = 17.5;
const benchAngles = [15, 112.5, 216, 292.5].map(THREE.MathUtils.degToRad);

export function initPlaza() {
  const hub = new THREE.Group();
  hub.name = 'plaza';
  hub.position.set(CX, 0, CZ);
  const paving = createPavingMesh(BASIN.inner, RADIUS, state.quality === 'low' ? 2 : 8);
  paving.position.y = FLOOR_Y;
  hub.add(
    paving,
    createStaticMesh(),
    createFountainWater(),
    createCrystal(),
    createBeam(),
    createHubGlows(),
    createLightPools(),
    createBouncePads()
  );
  state.scene?.add(hub, createSignposts());
  addColliders();
}

export function updatePlaza() {
  uniforms.uTime.value = env.shaderTime;
  uniforms.uNight.value = env.night;
  checkBouncePads();
}

// -- Static stone, wood and iron --

/** @type {THREE.BufferGeometry[]} */
let parts = [];

/** Queue a geometry for the merged mesh, painted one flat colour. */
function add(geometry, color) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  geo.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const colors = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  parts.push(geo);
}

const lathe = (profile, segments = 32) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

function createStaticMesh() {
  parts = [];
  // Kerb
  add(lathe([[RADIUS - 0.5, 0], [RADIUS - 0.4, 0.3], [RADIUS + 0.3, 0.3], [RADIUS + 0.6, -0.2]], 72), STONE);
  buildFountain();
  lamps.forEach(buildLamp);
  buildFestoons();
  benchAngles.forEach(buildBench);
  const rand = seededRandom(8);
  for (const planter of planters) buildPlanter(planter, rand);

  const mesh = new THREE.Mesh(
    /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts)),
    new THREE.MeshLambertMaterial({ vertexColors: true })
  );
  parts = [];
  mesh.name = 'plaza-static';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildFountain() {
  const { inner, outer, rimY } = BASIN;
  add(
    lathe([
      [outer + 0.5, 0], [outer + 0.5, 0.35], [outer, 0.5], [outer, rimY - 0.4], [outer + 0.35, rimY - 0.25],
      [outer + 0.35, rimY], [inner, rimY], [inner, 0.2], [0.1, 0.2],
    ], 48),
    STONE
  );
  // Stem and upper bowl
  add(
    lathe([
      [2.6, 0.2], [2.6, 0.8], [1.5, 1.4], [1.05, 3.2], [1.3, 4.6], [3.6, 5.6], [4.1, 6.5], [3.8, 6.5], [3.4, 6.0], [0.1, 5.6],
    ], 32),
    STONE
  );
  add(lathe([[1.15, 5.6], [0.75, 7.2], [0.95, 8.2], [1.5, 8.7], [1.35, 9.1], [0.1, 9.1]], 24), DARK_STONE);
  for (let i = 0; i < 6; i++) {
    const { x, z } = polar((i / 6) * Math.PI * 2, 1.25);
    add(new THREE.ConeGeometry(0.22, 1.7, 5).translate(x, 9.8, z), 0xc9a24a);
  }
}

function buildLamp({ x, z }) {
  add(lathe([[1.1, 0], [1.1, 0.5], [0.6, 0.9], [0.45, 1.8], [0.3, 2.2]], 10).translate(x, 0, z), IRON);
  add(new THREE.CylinderGeometry(0.2, 0.3, LAMP_HEIGHT - 3, 8).translate(x, LAMP_HEIGHT / 2 + 0.5, z), IRON);
  add(lathe([[0.2, 0], [0.75, 0.25], [0.75, 0.4], [0.2, 0.4]], 10).translate(x, LAMP_HEIGHT - 1.4, z), IRON);
  add(lathe([[1.05, 0], [0.9, 0.3], [0.25, 0.85], [0.1, 1.3]], 10).translate(x, LAMP_HEIGHT + 0.85, z), IRON);
}

/** Point `t` of the way along the drooping wire between lamp `i` and the next one. */
function festoonPoint(i, t) {
  const a = lamps[i];
  const b = lamps[(i + 1) % lamps.length];
  const sag = 4 * t * (1 - t) * 2.6;
  return new THREE.Vector3(a.x + (b.x - a.x) * t, LAMP_HEIGHT + 0.5 - sag, a.z + (b.z - a.z) * t);
}

function buildFestoons() {
  for (let i = 0; i < lamps.length; i++) {
    const points = Array.from({ length: 9 }, (_, k) => festoonPoint(i, k / 8));
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 12, 0.05, 3), IRON);
  }
}

/** Bench facing the fountain, sized for a 10-unit avatar. */
function buildBench(angle) {
  const place = (g) => {
    const { x, z } = polar(angle, BENCH_RADIUS);
    return g.rotateY(-angle).translate(x, 0, z);
  };
  // Local axes: +x points away from the fountain, z runs along the seat.
  for (let i = 0; i < 3; i++) add(place(new THREE.BoxGeometry(0.75, 0.28, 8).translate(-0.9 + i * 0.85, 2.5, 0)), WOOD);
  for (let i = 0; i < 2; i++) {
    add(place(new THREE.BoxGeometry(0.25, 0.8, 8).rotateZ(-0.18).translate(1.45 + i * 0.18, 3.7 + i * 1.1, 0)), WOOD);
  }
  for (const z of [-3.2, 3.2]) {
    add(place(new THREE.BoxGeometry(2.6, 0.3, 0.4).translate(0, 2.2, z)), IRON);
    add(place(new THREE.BoxGeometry(0.3, 2.3, 0.4).translate(-0.9, 1.1, z)), IRON);
    add(place(new THREE.BoxGeometry(0.3, 5.4, 0.4).rotateZ(-0.12).translate(1.3, 2.6, z)), IRON);
  }
}

function buildPlanter({ x, z }, rand) {
  add(lathe([[2.1, 0], [2.6, 1.7], [2.8, 1.8], [2.8, 2.2], [2.3, 2.2], [2.2, 1.8], [0.1, 1.8]], 20).translate(x, 0, z), STONE);
  const greens = [0x4f8f35, 0x68a83e, 0x3f7d33];
  const petals = [0xff7fa8, 0xffc04d, 0xf6f0ff, 0xb58cff];
  for (let i = 0; i < 6; i++) {
    const { x: dx, z: dz } = polar((i / 5) * Math.PI * 2, i === 5 ? 0 : 1.25);
    const r = i === 5 ? 1.7 : 1.1 + rand() * 0.35;
    add(new THREE.IcosahedronGeometry(r, 1).translate(x + dx, i === 5 ? 3.3 : 2.6, z + dz), greens[i % 3]);
  }
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const reach = Math.sqrt(rand()) * 2;
    const { x: dx, z: dz } = polar(a, reach);
    const y = 5.0 - reach * reach * 0.42;
    add(new THREE.OctahedronGeometry(0.3).translate(x + dx, y, z + dz), petals[i % 4]);
  }
}

function addColliders() {
  const inWorld = ({ x, z }) => ({ x: x + CX, z: z + CZ });
  // Fountain: a rim to hop on, ankle-deep water inside, a solid stem.
  addSurface({
    heightAt(x, z, y) {
      const d = Math.hypot(x - CX, z - CZ);
      if (d > BASIN.outer + 0.3) return -Infinity;
      const h = d > BASIN.inner ? BASIN.rimY : 0.2;
      return h <= y ? h : -Infinity;
    },
  });
  addCylinder({ x: CX, z: CZ, r: 1.6, minY: 0, maxY: 5 });
  addCylinder({ x: CX, z: CZ, r: 3.8, minY: 5, maxY: 6.5 });
  for (const lamp of lamps) addCylinder({ ...inWorld(lamp), r: 0.6, minY: 0, maxY: LAMP_HEIGHT + 2 });
  for (const planter of planters) addCylinder({ ...inWorld(planter), r: 2.6, minY: 0, maxY: 3.4 });
  for (const angle of benchAngles) {
    const seat = polar(angle, BENCH_RADIUS);
    // Three overlapping posts approximate a bench that isn't axis-aligned.
    for (const along of [-2.8, 0, 2.8]) {
      const post = { x: seat.x - Math.sin(angle) * along, z: seat.z + Math.cos(angle) * along };
      addCylinder({ ...inWorld(post), r: 1.4, minY: 0, maxY: 2.65 });
    }
  }
}

// -- Fountain water --

/** Pool, upper bowl and the curtain between them. `aFall`: 0 still water, 1 falling. */
function createFountainWater() {
  const disc = (r, y) => new THREE.CircleGeometry(r, 32).rotateX(-Math.PI / 2).translate(0, y, 0);
  const curtain = lathe([[4.45, 1.0], [4.4, 3.4], [4.25, 5.6], [4.0, 6.55]], 40);
  const pieces = /** @type {[THREE.BufferGeometry, number][]} */ ([
    [disc(BASIN.inner, BASIN.waterY), 0],
    [disc(3.75, 6.35), 0],
    [curtain, 1],
  ]).map(([g, fall]) => {
    g.setAttribute('aFall', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(fall), 1));
    return g;
  });
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aFall;
      varying float vFall;
      varying vec3 vLocal;
      void main() {
        vFall = aFall;
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying float vFall;
      varying vec3 vLocal;
      void main() {
        float a = atan(vLocal.z, vLocal.x);
        float r = length(vLocal.xz);
        vec3 water = vec3(0.13, 0.55, 0.62);
        float alpha;
        if (vFall > 0.5) {
          // Strands of falling water, thinning as they drop.
          float strand = sin(a * 40.0 + sin(a * 13.0) * 3.0) * 0.5 + 0.5;
          float run = sin(vLocal.y * 3.2 + uTime * 11.0 + strand * 6.0 + a * 9.0) * 0.5 + 0.5;
          alpha = strand * (0.25 + 0.55 * run) * mix(0.55, 1.0, vLocal.y / 6.5);
          water = mix(water, vec3(0.9, 0.98, 1.0), 0.45 + 0.4 * run);
        } else {
          float ring = sin(r * 5.0 - uTime * 5.0) * 0.5 + sin(r * 3.1 - uTime * 3.2 + sin(a * 5.0) * 0.8) * 0.5;
          float splash = exp(-pow((r - 4.45) / 0.55, 2.0)) * (0.65 + 0.35 * sin(a * 23.0 + uTime * 9.0));
          water += 0.12 * ring * ring;
          water = mix(water, vec3(0.92, 0.98, 1.0), clamp(splash, 0.0, 1.0) * 0.8);
          alpha = 0.82;
        }
        // By night the crystal lights the water from above.
        vec3 lit = water * mix(1.0, 0.22, uNight) + vec3(0.1, 0.75, 0.85) * uNight * 0.35;
        gl_FragColor = vec4(lit, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(pieces)), material);
  mesh.name = 'plaza-water';
  return mesh;
}

// -- Crystal --

const CRYSTAL_GLSL = /* glsl */ `
  vec3 crystalHue(float t) {
    vec3 teal = vec3(0.05, 0.85, 0.85);
    vec3 violet = vec3(0.48, 0.25, 1.0);
    vec3 rose = vec3(1.0, 0.3, 0.6);
    float k = fract(t) * 3.0;
    return k < 1.0 ? mix(teal, violet, k) : k < 2.0 ? mix(violet, rose, k - 1.0) : mix(rose, teal, k - 2.0);
  }
`;

/** The big gem, a ring of orbiting shards and two halo rings, animated on the GPU. */
function createCrystal() {
  const pieces = [];
  /** @param {THREE.BufferGeometry} geometry @param {number[]} orbit [radius, angle, speed, bob] */
  const piece = (geometry, orbit) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    const o = new Float32Array(g.attributes.position.count * 4);
    for (let i = 0; i < o.length; i += 4) o.set(orbit, i);
    g.setAttribute('aOrbit', new THREE.BufferAttribute(o, 4));
    pieces.push(g);
  };
  piece(createGem(2.9, 6.6, 4.2, 6), [0, 0, 0.35, 1]);
  const rand = seededRandom(4);
  for (let i = 0; i < 9; i++) {
    const size = 0.35 + rand() * 0.5;
    piece(
      createGem(size, size * 2.2, size * 1.5, 5).rotateZ((rand() - 0.5) * 0.8).translate(0, (rand() - 0.5) * 5, 0),
      [5.4 + rand() * 1.8, (i / 9) * Math.PI * 2, 0.45 + rand() * 0.25, 0.4 + rand()]
    );
  }
  piece(new THREE.TorusGeometry(5.2, 0.07, 4, 72).rotateX(Math.PI / 2 - 0.35), [0, 0, -0.5, 0.6]);
  piece(new THREE.TorusGeometry(6.4, 0.05, 4, 72).rotateX(Math.PI / 2 + 0.28), [0, 2, 0.32, 0.6]);

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aOrbit;
      uniform float uTime;
      varying vec3 vNormalW, vWorld, vLocal;
      void main() {
        float a = aOrbit.y + uTime * aOrbit.z;
        mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
        vec3 p = position;
        p.x += aOrbit.x;
        p.xz = turn * p.xz;
        p.y += sin(uTime * 0.8 + aOrbit.y * 3.0) * 0.6 * aOrbit.w;
        vec3 n = normal;
        n.xz = turn * n.xz;
        vNormalW = n;
        vLocal = position;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying vec3 vNormalW, vWorld, vLocal;
      ${CRYSTAL_GLSL}
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorld);
        float facing = abs(dot(N, V));
        float rim = pow(1.0 - facing, 2.0);
        vec3 inner = crystalHue(uTime * 0.02 + vLocal.y * 0.035);
        vec3 outer = crystalHue(uTime * 0.02 + vLocal.y * 0.035 + 0.3 + N.x * 0.12);
        // Facets catch a fake sky above and a warm bounce below.
        float facet = 0.55 + 0.45 * sin(atan(N.z, N.x) * 3.0 + N.y * 4.0);
        vec3 color = inner * inner * (0.12 + 0.75 * facet) + outer * outer * rim * 0.9;
        color += vec3(0.8, 0.95, 1.0) * smoothstep(0.55, 1.0, dot(N, normalize(vec3(0.4, 0.75, 0.5)))) * 0.25;
        color += vec3(1.0) * pow(max(dot(reflect(-V, N), normalize(vec3(0.4, 0.8, 0.45))), 0.0), 40.0);
        color *= mix(1.0, 1.7, uNight) * (1.0 + 0.12 * sin(uTime * 1.7));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(pieces)), material);
  mesh.position.y = CRYSTAL_Y;
  mesh.name = 'plaza-crystal';
  return mesh;
}

/** Faceted double-ended crystal: a waist between a long point below and a shorter one above. */
function createGem(radius, below, above, sides) {
  const top = new THREE.CylinderGeometry(0, radius, above, sides, 1, true).translate(0, above / 2 + radius * 0.35, 0);
  const waist = new THREE.CylinderGeometry(radius, radius * 0.94, radius * 0.7, sides, 1, true);
  const tail = new THREE.CylinderGeometry(radius * 0.94, 0, below, sides, 1, true).translate(0, -below / 2 - radius * 0.35, 0);
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries([top, waist, tail]));
}

/** A soft pillar of light over the crystal: how you find your way back at night. */
function createBeam() {
  const geometry = new THREE.CylinderGeometry(7, 2.6, 150, 24, 1, true).translate(0, 75 + CRYSTAL_Y, 0);
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying float vUp;
      varying vec3 vNormalW, vWorld;
      void main() {
        vUp = uv.y;
        vNormalW = normal;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying float vUp;
      varying vec3 vNormalW, vWorld;
      ${CRYSTAL_GLSL}
      void main() {
        vec3 V = cameraPosition - vWorld;
        float core = pow(abs(dot(normalize(vNormalW.xz), normalize(V.xz))), 4.0);
        float a = core * pow(1.0 - vUp, 1.6) * smoothstep(0.0, 0.06, vUp) * mix(0.012, 0.13, uNight);
        gl_FragColor = vec4(crystalHue(uTime * 0.02 + 0.15) * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'plaza-beam';
  return mesh;
}

// -- Light --

/** Lamp flames, festoon bulbs and the crystal's halo. */
function createHubGlows() {
  const glows = lamps.map(({ x, z }) => ({ x, y: LAMP_HEIGHT - 0.1, z, color: 0xffa850, size: 6 }));
  const bulbs = [0xffd28a, 0xff9f7a, 0xffe6b0, 0x9fe8df];
  for (let i = 0; i < lamps.length; i++) {
    for (let k = 1; k <= BULBS_PER_SPAN; k++) {
      const p = festoonPoint(i, k / (BULBS_PER_SPAN + 1));
      glows.push({ x: p.x, y: p.y - 0.25, z: p.z, color: bulbs[(i + k) % bulbs.length], size: 1.7 });
    }
  }
  const points = createGlows([...glows, { x: 0, y: CRYSTAL_Y, z: 0, color: 0x6a5cff, size: 36, soft: true }]);
  points.name = 'plaza-glow';
  return points;
}

/** Pools of light on the paving under each lamp and the crystal, standing in for real lights. */
function createLightPools() {
  const pool = (x, z, r, hex) => {
    const g = new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2).translate(x, FLOOR_Y + 0.05, z);
    const colors = new Float32Array(g.attributes.position.count * 3);
    new THREE.Color(hex).toArray(colors, 0); // centre vertex only: fades to black at the edge
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  };
  const geometry = mergeGeometries([
    ...lamps.map(({ x, z }) => pool(x, z, 11, 0xffa64d)),
    pool(0, 0, RADIUS, 0x3f6fff),
  ]);
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor * vColor * uNight * 0.24, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (geometry), material);
  mesh.name = 'plaza-light-pools';
  return mesh;
}

// -- Bounce pads --

/** Seconds before the same player can be launched again. */
const PAD_COOLDOWN = 0.6;
let padReadyAt = 0;

function createBouncePads() {
  const pads = BOUNCE_PADS.map(({ x, z }) => {
    const g = lathe([[BOUNCE_PAD_RADIUS + 0.5, 0], [BOUNCE_PAD_RADIUS + 0.3, 0.45], [BOUNCE_PAD_RADIUS, 0.5], [0, 0.42]], 32);
    const local = new Float32Array(g.attributes.position.count * 2);
    for (let i = 0; i < g.attributes.position.count; i++) {
      local[i * 2] = g.attributes.position.getX(i);
      local[i * 2 + 1] = g.attributes.position.getZ(i);
    }
    g.setAttribute('aLocal', new THREE.BufferAttribute(local, 2));
    return g.translate(x - CX, FLOOR_Y, z - CZ);
  });
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec2 aLocal;
      varying vec2 vLocal;
      void main() {
        vLocal = aLocal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      varying vec2 vLocal;
      void main() {
        float r = length(vLocal) / ${BOUNCE_PAD_RADIUS.toFixed(1)};
        // Chevron rings rushing outward read as "this throws you".
        float ring = smoothstep(0.55, 0.75, fract(r * 2.5 - uTime * 1.4));
        vec3 rubber = mix(vec3(0.02, 0.16, 0.2), vec3(0.03, 0.3, 0.34), 1.0 - r) * mix(1.0, 0.5, uNight);
        vec3 color = mix(rubber, vec3(0.15, 1.5, 1.35), ring * (1.0 - r * 0.5));
        color = mix(color, vec3(1.5, 0.75, 0.2) * mix(0.8, 1.3, uNight), smoothstep(0.98, 1.0, r));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(pads)), material);
  mesh.name = 'bounce-pads';
  return mesh;
}

function checkBouncePads() {
  if (!state.player || state.gameState !== 'EXPLORING') return;
  const now = state.clock.elapsedTime;
  const p = state.player.position;
  if (now < padReadyAt || p.y > 1.2 || state.playerVel.y > 5) return;
  for (const pad of BOUNCE_PADS) {
    if ((p.x - pad.x) ** 2 + (p.z - pad.z) ** 2 > BOUNCE_PAD_RADIUS ** 2) continue;
    padReadyAt = now + PAD_COOLDOWN;
    launchPlayer(pad.vx, pad.vy, pad.vz);
    burst({ position: p, count: 40, color: [0x4dfff0, 0xffb347, 0xffffff], speed: 26, size: 0.8, life: 0.9, gravity: 20 });
    emit('quest', { id: 'bounce' });
    return;
  }
}

// -- Signposts --

const SIGN_ROW = 128;
const SIGN_WIDTH = 640;
const DESTINATIONS = [
  { label: 'The Pulse', color: '#ff6fa3', x: ZONES.PULSE.x, z: ZONES.PULSE.z },
  { label: 'Lake', color: '#4bb8d9', x: DOCK_POSITION.x, z: DOCK_POSITION.z },
  { label: 'Sky Race', color: '#ffb03b', x: ZONES.RACE.x, z: ZONES.RACE.z },
  { label: 'Neighborhood', color: '#6fbf5a', x: ZONES.NEIGHBORHOOD.x - ZONES.NEIGHBORHOOD.halfX, z: 29 },
  { label: 'Portals', color: '#9b7bff', x: 0, z: PORTAL_ROW_Z },
];
const SIGNPOSTS = [
  { x: 22, z: 84 },
  { x: -9.5, z: 17 },
];

/** Finger posts whose arms point at the real places. */
function createSignposts() {
  const pieces = SIGNPOSTS.flatMap((post) => {
    addBox({ minX: post.x - 0.5, maxX: post.x + 0.5, minZ: post.z - 0.5, maxZ: post.z + 0.5, minY: 0, maxY: 15.5 });
    return [
      ...DESTINATIONS.map((d, row) => createSignArm(post, d, row)),
      swatch(new THREE.CylinderGeometry(0.32, 0.42, 15.5, 8).translate(post.x, 7.75, post.z)),
      swatch(new THREE.SphereGeometry(0.65, 10, 8).translate(post.x, 15.8, post.z)),
    ];
  });
  const map = new THREE.CanvasTexture(paintSigns());
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: 0x26221c });
  const mesh = new THREE.Mesh(/** @type {THREE.BufferGeometry} */ (mergeGeometries(pieces)), material);
  mesh.name = 'signposts';
  mesh.castShadow = true;
  return mesh;
}

/** Arrow-shaped board, readable from both sides. */
function createSignArm(post, { x, z }, row) {
  const length = 9.5;
  const height = length * (SIGN_ROW / SIGN_WIDTH);
  const thickness = 0.36;
  const shape = new THREE.Shape([
    new THREE.Vector2(0, 0),
    new THREE.Vector2(length - 1.1, 0),
    new THREE.Vector2(length, height / 2),
    new THREE.Vector2(length - 1.1, height),
    new THREE.Vector2(0, height),
  ]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).translate(-1, 0, -thickness / 2);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const rows = DESTINATIONS.length + 1;
  for (let i = 0; i < p.count; i++) {
    const along = (p.getX(i) + 1) / length;
    // Seen from behind the board runs right to left, so its text is mirrored back.
    const u = n.getZ(i) < -0.5 ? 1 - along : along;
    const v = 1 - (row + 1 - p.getY(i) / height) / rows;
    g.attributes.uv.setXY(i, THREE.MathUtils.clamp(u, 0.01, 0.99), THREE.MathUtils.clamp(v, 1 - (row + 0.98) / rows, 1 - (row + 0.02) / rows));
  }
  return g.rotateY(-Math.atan2(z - post.z, x - post.x)).translate(post.x, 13 - row * 2.25, post.z);
}

/** Point all UVs of a post at the plain wood swatch in the atlas's last row. */
function swatch(geometry) {
  const g = geometry.toNonIndexed();
  for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setXY(i, 0.5, 0.5 / (DESTINATIONS.length + 1));
  return g;
}

function paintSigns() {
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_WIDTH;
  canvas.height = SIGN_ROW * (DESTINATIONS.length + 1);
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 74px ui-rounded, Quicksand, Nunito, system-ui, sans-serif';
  DESTINATIONS.forEach(({ label, color }, i) => {
    const y = i * SIGN_ROW;
    ctx.fillStyle = color;
    ctx.fillRect(0, y, SIGN_WIDTH, SIGN_ROW);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(0, y, SIGN_WIDTH, 10);
    ctx.fillStyle = 'rgba(40, 20, 30, 0.25)';
    ctx.fillRect(0, y + SIGN_ROW - 12, SIGN_WIDTH, 12);
    ctx.fillStyle = '#fffaf0';
    ctx.fillText(label, SIGN_WIDTH / 2, y + SIGN_ROW / 2 + 4, SIGN_WIDTH - 150);
  });
  return canvas;
}
