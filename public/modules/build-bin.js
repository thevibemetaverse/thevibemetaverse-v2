// @ts-check
/** Delete mode's eyes: which thing is under the pointer, cables too, and the red laid over it before it goes. */
import * as THREE from 'three';
import { state } from './state.js';
import { dangerMaterial } from './build-material.js';
import { sharedGeometry } from './build-mesh.js';
import { tubePart } from './components-cables.js';

/** @typedef {import('./build-house.js').House} House */
/** A piece's slot or a cable's index, the other -1, and where on it. @typedef {{ slot: number, wire: number, at: THREE.Vector3 }} Seen */

const FAR = 170;
/** Things nearer the camera than this have dissolved, and so have those this close to the line from it to you (build-material.js). */
const DISSOLVED = 6;
const BESIDE = 3.5;
/** A cable is thin: this near it, in px, is on it. */
const CABLE_PX = 7;
const CABLE_PX_TOUCH = 12;
/** Cables lie against floors and walls. This far behind one still counts as in front. */
const LIES_ON = 1.5;
/** Fatter than the cable it covers. */
const CABLE_MARK = 0.3;
/** More than this and the rest come down unmarked. */
const MOST_MARKED = 60;
const RED = 0xff1408;
const AMBER = 0xff7a10;

const ray = new THREE.Raycaster();
const from = new THREE.Vector3();
const to = new THREE.Vector3();
const point = new THREE.Vector3();
const body = new THREE.Vector3();

/** What you'd say you were pointing at: the first thing there that you can see. @param {House} h @param {THREE.Vector2} pointer @param {{ cables?: boolean, finger?: boolean }} [o] @returns {Seen | null} */
export function pointed(h, pointer, { cables = false, finger = false } = {}) {
  if (!h.collider || !state.camera || !state.player) return null;
  ray.setFromCamera(pointer, state.camera);
  const { origin, direction } = ray.ray;
  body.copy(state.player.position).setY(state.player.position.y + 5).sub(origin);
  const far = body.length();
  body.normalize();
  let reach = DISSOLVED;
  to.copy(origin).addScaledVector(direction, FAR);
  /** @type {Seen | null} */
  let seen = null;
  for (let tries = 0; tries < 6 && !seen; tries++) {
    from.copy(origin).addScaledVector(direction, reach);
    const hit = h.collider.pick(from, to);
    if (!hit) break;
    const deep = reach + hit.t * (FAR - reach);
    point.copy(direction).multiplyScalar(deep);
    const along = point.dot(body);
    if (along < far - 3 && point.addScaledVector(body, -along).length() < BESIDE) {
      reach = deep + 0.02; // dissolved: what's behind it is what you see
      continue;
    }
    seen = { slot: hit.slot, wire: -1, at: new THREE.Vector3().copy(origin).addScaledVector(direction, deep) };
  }
  // The ground hides what's under it.
  const ground = direction.y < -0.01 ? (h.at.y - origin.y) / direction.y : FAR;
  if (seen && seen.at.distanceTo(origin) > ground + 1) seen = null;
  if (!cables) return seen;
  const wire = cableAt(h, pointer, origin, Math.min(ground, seen ? seen.at.distanceTo(origin) : FAR) + LIES_ON, finger ? CABLE_PX_TOUCH : CABLE_PX);
  return wire ?? seen;
}

/** @param {House} h @param {THREE.Vector2} pointer @param {THREE.Vector3} origin @param {number} limit how deep you can see @param {number} within px @returns {Seen | null} */
function cableAt(h, pointer, origin, limit, within) {
  const camera = /** @type {THREE.Camera} */ (state.camera);
  const [w, t] = [innerWidth / 2, innerHeight / 2];
  let best = within;
  let wire = -1;
  const at = new THREE.Vector3();
  for (const [i, { path }] of h.cables) {
    let [px, py, pd] = [0, 0, Infinity];
    for (const q of path) {
      h.toWorld(q[0], q[1], q[2], point);
      const deep = point.distanceTo(origin);
      point.project(camera);
      const x = (point.x - pointer.x) * w;
      const y = (point.y - pointer.y) * t;
      const shown = point.z < 1 && deep < limit;
      if (shown && pd < limit) {
        const [dx, dy] = [x - px, y - py];
        const k = Math.max(0, Math.min(1, -(px * dx + py * dy) / (dx * dx + dy * dy || 1)));
        const off = Math.hypot(px + dx * k, py + dy * k);
        if (off < best) {
          best = off;
          wire = i;
          h.toWorld(q[0], q[1], q[2], at);
        }
      }
      [px, py, pd] = [x, y, shown ? deep : Infinity];
    }
  }
  return wire < 0 ? null : { slot: -1, wire, at };
}

/** @type {THREE.Mesh[]} */
const marks = [];
/** @type {THREE.Mesh | null} */
let cable = null;
/** @type {THREE.ShaderMaterial | null} */
let red = null;
/** @type {THREE.ShaderMaterial | null} */
let amber = null;

/** @param {THREE.BufferGeometry} g @param {THREE.Material} m */
function overlay(g, m) {
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 6;
  state.scene?.add(mesh);
  return mesh;
}

/** Red on the thing itself, amber on what falls when it goes. @param {House} h @param {Seen} seen @param {number[]} falls */
export function mark(h, seen, falls) {
  red ??= dangerMaterial(RED, 0.74);
  amber ??= dangerMaterial(AMBER, 0.5);
  if (seen.wire >= 0) {
    const t = tubePart(h.cables.get(seen.wire).path, CABLE_MARK);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(t.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(t.nrm, 3));
    g.setIndex(new THREE.BufferAttribute(t.idx, 1));
    cable = overlay(g, red);
    h.toWorld(0, 0, 0, cable.position);
    cable.rotation.y = h.at.yaw;
    return;
  }
  [seen.slot, ...falls].slice(0, MOST_MARKED).forEach((slot, n) => {
    const p = h.pieces[slot];
    if (!p) return;
    const m = (marks[n] ??= overlay(sharedGeometry(p.t, p.m), /** @type {THREE.Material} */ (red)));
    m.geometry = sharedGeometry(p.t, p.m);
    m.material = /** @type {THREE.Material} */ (n ? amber : red);
    h.view.poseLike(slot, m);
    m.visible = true;
  });
}

export function unmark() {
  for (const m of marks) m.visible = false;
  if (!cable) return;
  cable.removeFromParent();
  cable.geometry.dispose();
  cable = null;
}
