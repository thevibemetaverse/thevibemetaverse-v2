// @ts-check
/**
 * Somebody's run, played back as a wireframe. A run is `{ time, path: [x,y,z, x,y,z, …] }`, one sample every tenth of
 * a second: the same thing regions/chip-mesa-track.js saves, so either place can show either.
 */
import * as THREE from 'three';
import { state } from '../state.js';
import { MOVE_FLAGS } from '../net.js';
import { createPlaceholderAvatar } from '../character.js';
import { groundHeightAt } from '../physics.js';

const STEP = 0.1;
/** @typedef {{ time: number, path: number[] }} Run */

export class Ghost {
  /** @param {{ color?: THREE.ColorRepresentation, boarding?: boolean, opacity?: number }} [o] */
  constructor({ color = 0x9fd4ea, boarding = false, opacity = 0.17 } = {}) {
    this.boarding = boarding;
    this.opacity = opacity;
    this.material = new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    this.lines = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    this.group = new THREE.Group();
    this.group.name = 'ghost';
    this.group.visible = false;
    this.rider = createPlaceholderAvatar();
    this.group.add(this.rider.root);
    this.dressed = 0;
    this.air = 0;
    /** @type {Run | null} */
    this.run = null;
    state.scene?.add(this.group);
  }

  hide() { this.group.visible = false; }

  /** Where they were `time` seconds in. @param {number} time @param {number} delta @returns {boolean} still running */
  show(time, delta) {
    const path = this.run?.path;
    const n = path ? path.length / 3 : 0;
    const t = time / STEP;
    if (!path || t >= n - 1) { this.hide(); return false; }
    const i = Math.floor(t) * 3;
    const f = t % 1;
    const g = this.group.position;
    g.set(path[i] + (path[i + 3] - path[i]) * f, path[i + 1] + (path[i + 4] - path[i + 1]) * f, path[i + 2] + (path[i + 5] - path[i + 2]) * f);
    // Over a few samples: a single one is as rough as the connection was.
    const a = Math.max(0, i - 6);
    const b = Math.min(path.length - 3, i + 6);
    const span = ((b - a) / 3) * STEP;
    const vx = (path[b] - path[a]) / span;
    const vy = (path[b + 1] - path[a + 1]) / span;
    const vz = (path[b + 2] - path[a + 2]) / span;
    const speed = Math.hypot(vx, vz);
    if (speed > 3) {
      const turn = Math.atan2(vx, vz) - this.group.rotation.y;
      this.group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * delta));
    }
    const high = !this.boarding && g.y - groundHeightAt(g.x, g.z, g.y) > 2.5;
    this.air = high ? this.air + delta : 0;
    const m = this.rider.motion;
    m.flags = this.boarding ? MOVE_FLAGS.BOARDING : this.air > 0.7 && vy > -45 ? MOVE_FLAGS.AIRBORNE | MOVE_FLAGS.GLIDING : high ? MOVE_FLAGS.AIRBORNE : 0;
    m.speed = speed;
    m.moving = speed > 3;
    m.vy = vy;
    this.rider.update(delta);
    this.#dress();
    const p = state.player?.position;
    // It would be in your face, running where you run.
    if (p) this.material.opacity = this.opacity * (0.12 + 0.88 * THREE.MathUtils.smoothstep(g.distanceTo(p), 3, 16));
    this.lines.opacity = this.material.opacity;
    this.lines.color.copy(this.material.color);
    this.group.visible = true;
    return true;
  }

  /** Boards and gliders turn up when they're first needed; they're made of the same thing. */
  #dress() {
    const n = this.rider.root.children.length;
    if (n === this.dressed) return;
    this.dressed = n;
    this.rider.root.traverse((o) => {
      const mesh = /** @type {THREE.Mesh} */ (o);
      if (/** @type {any} */ (o).isLine) mesh.material = this.lines;
      if (!mesh.isMesh) return;
      mesh.material = this.material;
      mesh.castShadow = mesh.receiveShadow = false;
    });
  }
}
