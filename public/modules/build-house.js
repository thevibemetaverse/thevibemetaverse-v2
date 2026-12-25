// @ts-check
/**
 * A house that is really there: pieces on screen, solid underfoot, wired up and lit.
 * Yours, a neighbor's, or one another part of the game asked for with `spawnBuild`.
 */
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { emit } from './bus.js';
import { playSfx } from './audio.js';
import { burst } from './fx.js';
import { groundHeightAt } from './physics.js';
import { LAMPLIGHT, HELPER_DECAY } from './build-material.js';
import { BuildView } from './build-mesh.js';
import { BuildCollider } from './build-physics.js';
import { cablePart } from './components-cables.js';
import { coverChanged } from './build-cover.js';
import { EMITTERS, SPINS } from './components.js';
import { PIECES, Structure, isComponent, rotate } from '../shared/pieces.js';
import { COMPONENTS, scorePower } from '../shared/power.js';

/** @typedef {import('../shared/pieces.js').Piece} Piece */
/** @typedef {{ g: THREE.Group, t: number, from: THREE.Vector3, vy: number, spin: THREE.Vector3, floor: number, landed: boolean, then?: () => void }} Flyer */

const DROP_FROM = 1.6;
const LAND_TIME = 0.13;
const DOOR_OPEN = -1.75;
const SLIDE_OPEN = 13;
/** More than this falling at once and the rest go in the dust. */
const MAX_FALLING = 36;

/** Everything standing, newest last. @type {Set<House>} */
export const houses = new Set();

export class House {
  /**
   * @param {THREE.Object3D} parent @param {{ pieces: Array<Piece | null>, wires?: number[][] }} build
   * @param {{ x: number, z: number, y?: number, yaw?: number, lot?: number, solid?: boolean }} at
   */
  constructor(parent, build, at) {
    this.lot = at.lot ?? -1;
    this.at = { x: at.x, y: at.y ?? 0, z: at.z, yaw: at.yaw ?? 0 };
    this.structure = new Structure(build.pieces);
    this.view = new BuildView(parent, this.at);
    this.collider = at.solid === false ? null : new BuildCollider(this.at);
    /** @type {Array<number[] | null>} */
    this.wires = [...(build.wires ?? [])];
    /** @type {Map<number, any>} wire index → where it is in the mesh */
    this.cables = new Map();
    /** @type {Map<number, { open: boolean, now: number }>} */
    this.doors = new Map();
    /** Slots you filled yourself, in a house that isn't yours. @type {Set<number>} */
    this.ours = new Set();
    /** Cables you ran there. @type {Set<number>} */
    this.ran = new Set();
    /** @type {Flyer[]} */
    this.flying = [];
    /** Shown level per component, easing. @type {Map<number, number>} */
    this.levels = new Map();
    /** @type {import('../shared/power.js').Power | null} */
    this.power = null;
    this.powerWait = 0;
    /** @type {string} */
    this.lampKey = '';
    this.wiresShown = false;
    this.unsteady = 0;
    this.structure.pieces.forEach((p, i) => { if (p) this.#solid(i, p); });
    this.view.load(this.structure.pieces);
    houses.add(this);
    this.changed();
  }

  get pieces() { return this.structure.pieces; }

  /** House → world. @param {number} x @param {number} y @param {number} z @param {THREE.Vector3} [out] */
  toWorld(x, y, z, out = new THREE.Vector3()) {
    return out.set(x, y, z).applyMatrix4(this.view.group.matrixWorld);
  }

  /** @param {THREE.Vector3} p @param {THREE.Vector3} [out] */
  toLocal(p, out = new THREE.Vector3()) {
    const { x, y, z, yaw } = this.at;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    return out.set(c * (p.x - x) - s * (p.z - z), p.y - y, s * (p.x - x) + c * (p.z - z));
  }

  #solid(/** @type {number} */ slot, /** @type {Piece} */ p) {
    if (PIECES[p.t].door) this.doors.set(slot, this.doors.get(slot) ?? { open: false, now: 0 });
    this.collider?.add(slot, p);
  }

  /** @param {Piece} p @param {number} slot @param {boolean} [show] let it land */
  add(p, slot, show = true) {
    this.structure.add(p, slot);
    this.#solid(slot, p);
    this.changed();
    if (!show || !this.view.isNear) {
      this.view.add(slot, p);
      this.view.relight();
      return;
    }
    const g = this.view.loosePiece(p);
    const from = g.position.clone();
    g.position.y += DROP_FROM;
    this.flying.push({
      g, t: 0, from, vy: 0, spin: new THREE.Vector3(), floor: 0, landed: false,
      then: () => {
        if (this.pieces[slot] !== p) return;
        this.view.add(slot, p);
        this.view.relight();
        this.#thud(p);
      },
    });
  }

  /** Weight you can hear and just see. @param {Piece} p */
  #thud(p) {
    const d = PIECES[p.t];
    const heft = Math.min(1, (d.half[0] * d.half[1] * d.half[2]) / 80);
    const at = this.toWorld(p.x, p.y, p.z);
    playSfx('place', { position: at, volume: 0.45 + heft * 0.4, pitch: ({ 3: 0.72, 4: 0.8, 5: 1.25, 7: 1.5, 8: 1.35, 9: 1.15 }[p.m] ?? 1) * (1.08 - heft * 0.24) });
    if (heft > 0.35) burst({ position: at, count: 7, color: [0xb9ad9a, 0x8d8478], speed: 5, size: 0.35, life: 0.5, spread: 1, gravity: 6 });
  }

  /** Take pieces away; what they held up comes down. @param {number[]} slots @param {number[]} fell decided by the server, or worked out here */
  remove(slots, fell = []) {
    /** @type {Piece[]} */
    const falling = [];
    for (const slot of [...slots, ...fell]) {
      const p = this.pieces[slot];
      if (!p) continue;
      if (fell.includes(slot)) falling.push(p);
      this.view.remove(slot);
      this.collider?.remove(slot);
      this.doors.delete(slot);
      this.ours.delete(slot);
      this.levels.delete(slot);
    }
    const more = this.structure.remove([...slots, ...fell].filter((i) => this.pieces[i]));
    for (const slot of more) {
      this.view.remove(slot);
      this.collider?.remove(slot);
      this.doors.delete(slot);
      this.ours.delete(slot);
      this.levels.delete(slot);
    }
    this.wires.forEach((w, i) => { if (w && !(this.pieces[w[0]] && this.pieces[w[1]])) this.unwire(i); });
    if (this.view.isNear) for (const p of falling.slice(0, MAX_FALLING)) this.#fall(p);
    this.changed();
    this.view.relight();
    return more;
  }

  /** @param {Piece} p */
  #fall(p) {
    const g = this.view.loosePiece(p);
    const world = g.getWorldPosition(new THREE.Vector3());
    const r = Math.random;
    this.flying.push({
      g, t: 0, from: g.position.clone(), vy: 0, floor: groundHeightAt(world.x, world.z, world.y - 1) - this.at.y,
      spin: new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.4, r() - 0.5).multiplyScalar(1.1), landed: false,
    });
  }

  /** @param {number[]} wire @param {number} [index] */
  wire(wire, index = this.wires.length) {
    this.wires[index] = wire;
    this.#drawWire(index);
    this.changed();
    return index;
  }

  /** @param {number} index */
  unwire(index) {
    this.wires[index] = null;
    const c = this.cables.get(index);
    if (c) this.view.batch('paint').erase(c.range);
    this.cables.delete(index);
    this.changed();
  }

  #drawWire(/** @type {number} */ index) {
    const w = this.wires[index];
    const a = w && this.pieces[w[0]];
    const b = w && this.pieces[w[1]];
    if (!a || !b) return;
    const old = this.cables.get(index);
    if (old) this.view.batch('paint').erase(old.range);
    const floor = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => {
      const p = this.toWorld(x, y, z, tmp);
      return Math.max(0, this.collider?.heightAt(p.x, p.z, p.y + 0.6) ?? 0) - this.at.y;
    };
    const { part, path } = cablePart(a, b, w[2], floor);
    const range = this.view.batch('paint').write(part, ORIGIN, 0, null);
    this.cables.set(index, { range, path });
  }

  /** @param {number} slot @param {number} tint */
  repaint(slot, tint) {
    const p = this.pieces[slot];
    if (!p || p.tint === tint) return;
    p.tint = tint;
    this.view.add(slot, p);
    playSfx('place', { position: this.toWorld(p.x, p.y, p.z), volume: 0.2, pitch: 1.6 });
  }

  /** @param {number} slot @param {boolean} open @param {boolean} [heard] */
  setDoor(slot, open, heard = true) {
    const p = this.pieces[slot];
    const d = this.doors.get(slot);
    if (!p || !d || d.open === open) return;
    d.open = open;
    this.collider?.setDoor(slot, open, p);
    if (heard) playSfx('door', { position: this.toWorld(p.x, p.y + 6, p.z), volume: 0.6, pitch: open ? 1 : 0.86 });
  }

  /** Something changed that power might care about. */
  changed() {
    this.powerWait = 0.12;
    coverChanged();
    emit('build:changed', { lot: this.lot, house: this });
  }

  /** @param {number} delta @param {THREE.Vector3} eye */
  update(delta, eye) {
    this.view.update(delta, eye);
    this.#fly(delta);
    if (!this.view.job && !this.wiresShown && !this.view.jobs.length) {
      this.wiresShown = true;
      this.wires.forEach((w, i) => { if (w) this.#drawWire(i); });
    }
    for (const [slot, d] of this.doors) {
      const goal = d.open ? 1 : 0;
      if (d.now === goal) continue;
      d.now += (goal - d.now) * (1 - Math.exp(-delta * 7));
      if (Math.abs(goal - d.now) < 0.004) d.now = goal;
      const p = this.pieces[slot];
      if (p) this.view.setDoor(slot, d.now * (PIECES[p.t].door === 'slide' ? SLIDE_OPEN : DOOR_OPEN));
    }
    if (this.powerWait > 0 && (this.powerWait -= delta) <= 0) rescore(this);
    if (this.view.isNear) this.#glow(delta);
  }

  #fly(/** @type {number} */ delta) {
    if (!this.flying.length) return;
    this.flying = this.flying.filter((f) => {
      f.t += delta;
      if (f.then) {
        // The last hand's width, faster and faster.
        const k = Math.min(1, f.t / LAND_TIME);
        f.g.position.y = f.from.y + DROP_FROM * (1 - k * k);
        if (k < 1) return true;
        f.then();
        BuildView.discard(f.g);
        return false;
      }
      if (!f.landed) {
        f.vy -= 62 * delta;
        f.g.position.y += f.vy * delta;
        f.g.rotation.x += f.spin.x * delta;
        f.g.rotation.y += f.spin.y * delta;
        f.g.rotation.z += f.spin.z * delta;
        if (f.g.position.y <= f.floor + 0.8) {
          f.g.position.y = f.floor + 0.8;
          f.landed = true;
          f.t = 0;
          const at = f.g.getWorldPosition(new THREE.Vector3());
          playSfx('land', { position: at, volume: 0.35, pitch: 0.8 + Math.random() * 0.4 });
          burst({ position: at, count: 9, color: [0xb9ad9a, 0x8d8478], speed: 9, size: 0.45, life: 0.7, spread: 1, gravity: 8 });
        }
        return true;
      }
      // Rests a moment, then sinks away.
      if (f.t > 0.7) f.g.position.y -= delta * 5;
      if (f.t < 1.9) return true;
      BuildView.discard(f.g);
      return false;
    });
  }

  /** Lamps, screens and wheels follow the power. */
  #glow(/** @type {number} */ delta) {
    const { power } = this;
    if (!power) return;
    const dusk = Math.max(env.night, env.golden * 0.55, env.unloaded);
    const t = env.shaderTime;
    let short = 0;
    let lights = 0;
    for (const [slot, part] of power.parts) {
      let level = this.levels.get(slot) ?? 0;
      level += (part.level - level) * (1 - Math.exp(-delta * 5));
      this.levels.set(slot, level);
      const trait = COMPONENTS[/** @type {Piece} */ (this.pieces[slot])?.t];
      if (!trait) continue;
      let shown = trait.make ? 0.8 : level;
      if (level > 0.03 && level < 0.93) {
        // Not enough to go round: everything on the circuit gutters together.
        const beat = Math.sin(t * 13 + part.net) * Math.sin(t * 5.3 + part.net * 2.1);
        shown *= beat > 0.62 ? 0.45 : 0.92 + beat * 0.08;
        short++;
      }
      if (trait.light) {
        lights++;
        if (trait.light >= 0.5) shown *= 0.5 + dusk * 0.7;
      }
      if (trait.key === 'antenna') shown *= t % 2 < 0.25 ? 1.2 : 0.1;
      this.view.setLevel(slot, Math.round(shown * 40) / 40);
      const spin = SPINS[trait.key];
      if (spin) this.view.setSpin(slot, spin(part, level));
    }
    const strain = short && lights ? 0.9 + 0.1 * Math.sin(t * 13) * Math.sin(t * 5.3) : 1;
    this.view.house.uLampPower.value = (0.5 + dusk * 0.62) * strain;
  }

  /** @param {import('../shared/power.js').Power} power */
  setPower(power) {
    this.power = power;
    /** @type {import('./build-light.js').Lamp[]} */
    const lamps = [];
    for (const [slot, part] of power.parts) {
      const p = this.pieces[slot];
      const trait = p && COMPONENTS[p.t];
      if (!p || !trait?.light || part.level < 0.04) continue;
      const e = EMITTERS[trait.key] ?? [0, 4, 0];
      const [x, y, z] = rotate(p.turn, e[0], e[1], e[2]);
      lamps.push({ x: p.x + x, y: p.y + y, z: p.z + z, power: Math.round(trait.light * part.level * 10) / 10 });
    }
    const key = lamps.map((l) => `${l.x},${l.y},${l.z},${l.power}`).join('|');
    if (key !== this.lampKey) {
      this.lampKey = key;
      this.view.lamps = lamps;
      if (!this.view.job && !this.view.jobs.length) this.view.relight(0.2);
    }
    emit('power:changed', { lot: this.lot, house: this, power });
  }

  dispose() {
    houses.delete(this);
    coverChanged();
    for (const f of this.flying) BuildView.discard(f.g);
    this.view.dispose();
    this.collider?.dispose();
  }
}

const tmp = new THREE.Vector3();
const ORIGIN = { t: 0, m: 0, x: 0, y: 0, z: 0, turn: 0, tint: 0 };

/** Antennas in earshot join houses, so one house's change can matter next door. @param {House} from */
function rescore(from) {
  const night = env.night > 0.5;
  const alone = scorePower(from.structure, [], { night, wires: live(from) });
  const around = [...houses].filter((h) => h !== from && h.power && h.power.signal > 0);
  const near = around.map((h) => ({ x: h.at.x - from.at.x, z: h.at.z - from.at.z, spare: /** @type {any} */ (h).alone?.spare ?? 0, signal: /** @type {any} */ (h).alone?.signal ?? 0 }));
  /** @type {any} */ (from).alone = alone;
  from.setPower(alone.signal > 0 && near.length ? scorePower(from.structure, near, { night, wires: live(from) }) : alone);
  for (const h of around) {
    const others = [...houses].filter((o) => o !== h && /** @type {any} */ (o).alone?.signal > 0)
      .map((o) => ({ x: o.at.x - h.at.x, z: o.at.z - h.at.z, spare: /** @type {any} */ (o).alone.spare, signal: /** @type {any} */ (o).alone.signal }));
    h.setPower(scorePower(h.structure, others, { night, wires: live(h) }));
  }
}
const live = (/** @type {House} */ h) => /** @type {number[][]} */ (h.wires.filter(Boolean));

/** One soft light for people and floors near a lit lamp; the house itself is lit by its volume. @type {THREE.PointLight | null} */
let helper = null;
let wasNight = false;
const best = new THREE.Vector3();

/** @param {number} delta */
export function updateHelperLight(delta) {
  if (!state.scene || !state.player) return;
  if (!helper) {
    helper = new THREE.PointLight(LAMPLIGHT, 0, 40, HELPER_DECAY);
    state.scene.add(helper);
  }
  const p = state.player.position;
  let near = 38;
  let power = 0;
  for (const h of houses) {
    if (!h.view.isNear) continue;
    for (const l of h.view.lamps) {
      h.toWorld(l.x, l.y, l.z, tmp);
      const d = Math.hypot(tmp.x - p.x, (tmp.y - p.y - 5) * 1.6, tmp.z - p.z);
      if (d >= near) continue;
      near = d;
      best.copy(tmp);
      power = l.power * h.view.house.uLampPower.value;
    }
  }
  helper.position.lerp(best, power ? 1 - Math.exp(-delta * 6) : 0);
  helper.intensity += (power * 75 - helper.intensity) * (1 - Math.exp(-delta * 5));
  const night = env.night > 0.5;
  if (night !== wasNight) {
    wasNight = night;
    for (const h of houses) if (h.power?.parts.size) h.powerWait = 0.1 + Math.random();
  }
}
export { isComponent };
