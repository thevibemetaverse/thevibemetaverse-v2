// @ts-check
/** The lake's furniture: pier, lily pads and reeds. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { state } from './state.js';
import { addBox } from './physics.js';
import { createGlows } from './glow.js';
import { seededRandom } from './utils.js';
import { terrainHeight } from './terrain.js';
import { DOCK_POSITION, LAKE_LEVEL, ZONES } from './constants.js';

/** The pier meets the shore at `shoreX` and ends in a square platform around DOCK_POSITION. */
const PIER = { shoreX: -114, halfWidth: 3.4, platform: 6 };
const LAMP_Y = 5.2;

export function createLakeside() {
  createDock();
  const plants = new THREE.Mesh(
    /** @type {THREE.BufferGeometry} */ (mergeGeometries([...lilyPads(), ...reeds()])),
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  );
  plants.name = 'lake-plants';
  state.scene?.add(plants);
}

/** Paint a geometry one colour and drop what merging doesn't need. */
function painted(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function createDock() {
  const { x: endX, y: deckY, z } = DOCK_POSITION;
  const minX = endX - PIER.platform;
  const maxX = endX + PIER.platform;
  addBox({ minX, maxX: PIER.shoreX, minZ: z - PIER.halfWidth, maxZ: z + PIER.halfWidth, minY: -0.4, maxY: deckY });
  addBox({ minX, maxX, minZ: z - PIER.platform, maxZ: z + PIER.platform, minY: -0.4, maxY: deckY });

  const parts = [];
  const plank = (w, h, d, x, y, pz, shade) =>
    parts.push(painted(new THREE.BoxGeometry(w, h, d).translate(x, y, pz), new THREE.Color(0xb07c48).multiplyScalar(shade)));
  const boards = 1.25;
  for (let x = minX + boards / 2, i = 0; x < PIER.shoreX; x += boards, i++) {
    const half = x < maxX ? PIER.platform : PIER.halfWidth;
    const uneven = Math.sin(i * 7.3) * 0.35;
    plank(boards * 0.9, 0.35, half * 2 + uneven, x, deckY - 0.18, z, 0.8 + 0.35 * Math.abs(Math.sin(i * 12.9)));
  }
  const lamps = [];
  for (const side of [-1, 1]) {
    plank(PIER.shoreX - minX, 0.4, 0.5, (PIER.shoreX + minX) / 2, deckY - 0.55, z + side * (PIER.halfWidth - 0.6), 0.55);
    for (let x = PIER.shoreX - 2; x > maxX + 2; x -= 7.5) plank(0.8, 9, 0.8, x, deckY - 2.7, z + side * PIER.halfWidth, 0.55);
    for (const x of [minX, maxX]) {
      const postZ = z + side * PIER.platform;
      plank(0.9, 13, 0.9, x, deckY - 2.6, postZ, 0.55);
      plank(1.5, 0.25, 1.5, x, LAMP_Y - 0.7, postZ, 0.4);
      plank(1.7, 0.3, 1.7, x, LAMP_Y + 0.8, postZ, 0.4);
      for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) plank(0.14, 1.4, 0.14, x + dx * 0.6, LAMP_Y, postZ + dz * 0.6, 0.4);
      lamps.push({ x, y: LAMP_Y, z: postZ, color: 0xffb45e, size: 5 });
    }
  }
  const dock = new THREE.Mesh(
    /** @type {THREE.BufferGeometry} */ (mergeGeometries(parts)),
    new THREE.MeshLambertMaterial({ vertexColors: true })
  );
  dock.name = 'dock';
  dock.castShadow = true;
  dock.receiveShadow = true;
  const glows = createGlows(lamps);
  glows.name = 'dock-glow';
  state.scene?.add(dock, glows);
}

/** Notched pads floating in loose rafts near the shore, some in flower. */
function lilyPads() {
  const rand = seededRandom(17);
  const parts = [];
  for (const raft of [-2.4, -1.5, 1.2, 2.2, 2.9]) {
    for (let i = 0; i < 9; i++) {
      const a = raft + (rand() - 0.5) * 0.45;
      const d = ZONES.LAKE.r * (0.62 + rand() * 0.24);
      const x = ZONES.LAKE.x + Math.cos(a) * d;
      const z = ZONES.LAKE.z + Math.sin(a) * d;
      const r = 0.9 + rand() * 0.9;
      const pad = new THREE.CircleGeometry(r, 12, rand() * 6, Math.PI * 1.8).rotateX(-Math.PI / 2);
      parts.push(painted(pad.translate(x, LAKE_LEVEL + 0.2 + rand() * 0.05, z), new THREE.Color(0x4f9440).offsetHSL(0, 0, rand() * 0.1)));
      if (rand() > 0.35) continue;
      const petals = new THREE.ConeGeometry(0.6, 0.7, 6, 1, true).rotateX(Math.PI);
      parts.push(painted(petals.translate(x, LAKE_LEVEL + 0.6, z), new THREE.Color(rand() < 0.5 ? 0xff9cc4 : 0xfff2f6)));
    }
  }
  return parts;
}

/** Clumps of blades and cattails standing in the shallows, away from the pier. */
function reeds() {
  const rand = seededRandom(29);
  const parts = [];
  for (let clump = 0; clump < 26; clump++) {
    const a = 0.45 + rand() * (Math.PI * 2 - 0.9); // the pier is at angle 0
    const cx = ZONES.LAKE.x + Math.cos(a) * ZONES.LAKE.r * 0.93;
    const cz = ZONES.LAKE.z + Math.sin(a) * ZONES.LAKE.r * 0.93;
    for (let i = 0; i < 7; i++) {
      const x = cx + (rand() - 0.5) * 4;
      const z = cz + (rand() - 0.5) * 4;
      const h = 4 + rand() * 3.5;
      const base = Math.max(terrainHeight(x, z), LAKE_LEVEL - 2);
      const tilt = (rand() - 0.5) * 0.25;
      const turn = rand() * 6;
      const plant = (g, color) => parts.push(painted(g.rotateZ(tilt).rotateY(turn).translate(x, base, z), new THREE.Color(color)));
      if (i < 2) {
        plant(new THREE.CylinderGeometry(0.05, 0.07, h + 1.4, 3).translate(0, h / 2 + 0.7, 0), 0x9ab05c);
        plant(new THREE.CapsuleGeometry(0.17, 0.8, 1, 6).translate(0, h, 0), 0x96603a);
      } else {
        plant(new THREE.ConeGeometry(0.19, h, 3).translate(0, h / 2, 0), i % 2 ? 0x74a84c : 0x8ab352);
      }
    }
  }
  return parts;
}
