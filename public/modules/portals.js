// @ts-check
import * as THREE from 'three';
import { buildPortalUrl, fetchPortalsRegistry } from '@vibe/portals';
import { DEFAULT_PLAYER_NAME, PLAYER_MOVE_SPEED, PORTAL_RETURN_Z, PORTAL_ROW } from './constants.js';
import { env } from './env.js';
import { addInteractable } from './interact.js';
import { material } from './materials.js';
import { state } from './state.js';
import { terrainHeight } from './terrain.js';

/**
 * Doors to other people's games: iron rings standing in the long grass south of the plaza, each holding a piece
 * of some other night. They don't glow and carry no signs. Stand at one and the prompt says where it goes; nobody
 * leaves this world by brushing past.
 */

const PORTALS_URL = '/portals.json'; // same origin; the server fetches the shared list
const PIETER_URL = 'https://portal.pieter.com';
const RADIUS = 5.6;
const REACH = 7;
const MAX_TITLE = 32;

const FILM = {
  name: 'PortalFilm',
  uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
  vertexShader: /* glsl */ `
    #include <fog_pars_vertex>
    varying vec3 vSight;
    varying vec2 vAt;
    void main() {
      vAt = uv * 2.0 - 1.0;
      vec4 at = modelMatrix * vec4(position, 1.0);
      vSight = at.xyz - cameraPosition;
      vec4 mvPosition = viewMatrix * at;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: /* glsl */ `
    #include <fog_pars_fragment>
    uniform float uTime;
    varying vec3 vSight;
    varying vec2 vAt;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec3 dir = normalize(vSight);
      float r = length(vAt);
      // A little bent at the rim, like looking through old glass.
      vec2 sky = vec2(atan(dir.x, dir.z) * 26.0, dir.y * 30.0) + vAt * r * r * 1.6;
      vec2 cell = floor(sky);
      float seed = hash(cell);
      vec2 star = fract(sky) - 0.3 - 0.4 * vec2(hash(cell + 7.1), hash(cell + 3.7));
      float light = smoothstep(0.09, 0.0, length(star)) * step(0.72, seed) * (0.45 + 0.35 * sin(uTime * 0.7 + seed * 40.0));
      vec3 color = mix(vec3(0.006, 0.012, 0.022), vec3(0.024, 0.036, 0.05), smoothstep(0.5, -0.9, vAt.y)) + vec3(0.62, 0.72, 0.8) * light;
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
};
const film = new THREE.ShaderMaterial({ ...FILM, fog: true, side: THREE.DoubleSide });
/** @type {THREE.BufferGeometry | null} */
let ring = null;
/** @type {THREE.BufferGeometry | null} */
let disc = null;

/** @param {number} x @param {number} z @param {number} faceX @param {number} faceZ @param {string} label @param {() => void} leave */
function stand(x, z, faceX, faceZ, label, leave) {
  ring ??= new THREE.TorusGeometry(RADIUS, 0.34, 10, 56);
  disc ??= new THREE.CircleGeometry(RADIUS - 0.2, 48);
  const group = new THREE.Group();
  group.name = 'portal';
  const iron = new THREE.Mesh(ring, material('steel', { tint: 0x5b5650 }));
  iron.castShadow = true;
  group.add(iron, new THREE.Mesh(disc, film));
  // Sunk a little, as if it had been here longer than the grass.
  group.position.set(x, terrainHeight(x, z) + RADIUS - 1, z);
  group.lookAt(faceX, group.position.y, faceZ);
  state.scene?.add(group);
  addInteractable({ position: { x, y: 0, z }, radius: REACH, label, onInteract: leave });
}

const short = (/** @type {string} */ title) => (title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trim()}…` : title);
const hostOf = (/** @type {string} */ url) => new URL(url, location.href).hostname.replace(/^www\./, '');
const here = () => document.title || location.hostname;

/** Entries that lead back to this page, or nowhere. */
function leadsElsewhere(/** @type {{ url?: string, slug?: string }} */ entry) {
  if (!entry.url || entry.slug === 'portal-network') return false;
  try {
    const there = new URL(entry.url, location.href);
    return /^https?:$/.test(there.protocol) && (there.origin !== location.origin || there.pathname.replace(/\/$/, '') !== location.pathname.replace(/\/$/, ''));
  } catch {
    return false;
  }
}

function leaveForPieter() {
  const query = new URLSearchParams({ portal: 'true', username: DEFAULT_PLAYER_NAME, color: 'white', speed: String(PLAYER_MOVE_SPEED) });
  for (const [key, value] of new URLSearchParams(location.search)) query.set(key, value);
  query.set('ref', location.hostname);
  query.set('from_portal', here());
  window.open(`${PIETER_URL}?${query}`, '_blank');
}

/** The way back, for someone who came through a portal: ?portal=true&ref=their-game. */
function standReturn() {
  const query = new URLSearchParams(location.search);
  const ref = query.get('ref');
  if (query.get('portal') == null || !ref) return;
  let url;
  try {
    url = new URL(/^https?:\/\//.test(ref) ? ref : `https://${ref}`);
  } catch {
    return;
  }
  query.delete('ref');
  for (const [key, value] of query) url.searchParams.set(key, value);
  const name = short(query.get('from_portal')?.trim() || hostOf(url.href));
  stand(0, PORTAL_RETURN_Z, 0, 0, `Go back to ${name}`, () => { location.href = url.href; });
}

export async function initPortals() {
  standReturn();
  /** @type {Array<{ url: string, slug?: string, title?: string }>} */
  const list = await fetchPortalsRegistry(PORTALS_URL).catch((err) => {
    console.warn('[portals] no list:', err);
    return [];
  });
  /** @type {Array<[string, () => void]>} */
  const doors = list.filter(leadsElsewhere).map((entry) => [
    entry.title || entry.slug || hostOf(entry.url),
    () => {
      const query = new URLSearchParams(location.search);
      window.open(buildPortalUrl(entry, { username: query.get('username'), avatarUrl: query.get('avatar_url'), fromPortal: here() }), '_blank');
    },
  ]);
  doors.unshift(['the Vibeverse', leaveForPieter]);
  // A shallow crescent, facing its own middle. It grows outward from the middle as the list does.
  const { x, z, r, gap, facing } = PORTAL_ROW;
  doors.slice(0, PORTAL_ROW.most).forEach(([name, leave], i) => {
    const a = facing + Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (gap / r);
    stand(x + Math.sin(a) * r, z + Math.cos(a) * r, x, z, `Leave for ${short(name)}`, leave);
  });
}

export function updatePortals() {
  film.uniforms.uTime.value = env.shaderTime;
}
