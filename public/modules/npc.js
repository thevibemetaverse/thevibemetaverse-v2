// @ts-check
import * as THREE from 'three';
import { state } from './state.js';
import { env } from './env.js';
import { on } from './bus.js';
import { groundHeightAt, resolveWalls } from './physics.js';
import { addInteractable } from './interact.js';
import { Avatar } from './avatar-rig.js';
import { J } from './avatar-poses.js';
import { createBody } from './npc-body.js';
import { HOLDING, NPC_POSES } from './npc-poses.js';
import { CAST } from './npc-cast.js';
import { say } from './say.js';
import { carrying } from './carry.js';
import { finishTalk, holds, nextTalk } from './story.js';
import { questSmallTalk, questTalk } from './quests.js';

/**
 * Residents. They live in each player's own browser: nobody else sees yours move. They keep a routine by the shared
 * clock, look at you when you come close, and say what npc-cast.js gives them.
 *
 *   createNpc({ id: 'noor', position: { x, y, z }, heading: 0, pose: 'stir' })          // someone from the cast
 *   createNpc({ name, look, voice, talk, idle, position, heading, routine: [...] })     // someone of your own
 *
 * The nearest MAX_AWAKE move every frame, those further off now and then, and past HIDE they aren't drawn.
 * A body is only made when the player first comes within LOAD.
 *
 * @typedef {{ x: number, y?: number, z: number }} Spot
 * @typedef {Object} Stop - one part of someone's day
 * @property {number} from - env.phase it starts: 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight
 * @property {string} [pose]
 * @property {Spot} [at]
 * @property {Spot[]} [via] - on the way there, to get round furniture
 * @property {number} [heading] - 0 faces +Z
 * @property {Spot[]} [path] - places they keep moving between
 * @property {number} [stay] - seconds at each
 * @property {boolean} [away] - not here at all: they slip off when nobody's looking
 * @property {string[]} [needs] @property {string[]} [not] - flags; the last stop that has started and holds is the one
 *
 * @typedef {Object} NpcOptions
 * @property {string} [id] - an id in npc-cast.js; fills in everything below that isn't given
 * @property {string} [name]
 * @property {import('./npc-body.js').Look} [look]
 * @property {import('./npc-cast.js').Talk[]} [talk]
 * @property {import('./npc-cast.js').Line[]} [idle]
 * @property {Spot} position
 * @property {number} [heading]
 * @property {string} [pose] - a name in npc-poses.js
 * @property {Stop[]} [routine]
 * @property {number} [pace] - walking speed
 * @property {boolean} [quiet] - no prompt, nothing to say
 * @property {string} [label] - the prompt
 * @property {(npc: Npc, delta: number, distance: number) => void} [onUpdate]
 */

const MAX_AWAKE = 10;
/** Everyone else gets one step in this many. */
const DROWSY_EVERY = 5;
const DROWSY = 170;
const HIDE = 480;
const LOAD = 620;
const NOTICE = 26;
const TALK_REACH = 15;
const PACE = 8.5;
const TURN = 5;
/** Two new things said per visit, then small talk: nobody empties themselves onto a stranger. */
const PER_VISIT = 2;
const VISIT_ENDS = 70;

/** @type {Set<Npc>} */
const everyone = new Set();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

const wrap = (/** @type {number} */ a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;

export class Npc {
  constructor(/** @type {NpcOptions} */ o) {
    const person = o.id ? CAST[o.id] : undefined;
    this.id = o.id ?? '';
    this.name = o.name ?? person?.name ?? '';
    this.look = o.look ?? /** @type {any} */ (person).look;
    this.talk = o.talk ?? person?.talk ?? [];
    this.idle = o.idle ?? person?.idle ?? [];
    this.routine = o.routine ?? null;
    this.pace = o.pace ?? PACE;
    this.onUpdate = o.onUpdate;
    this.group = new THREE.Group();
    this.group.name = `npc:${this.id || this.name}`;
    this.group.position.set(o.position.x, o.position.y ?? 0, o.position.z);
    /** Standing on something the ground doesn't know about. */
    this.floor = o.position.y;
    this.heading = o.heading ?? 0;
    this.restHeading = this.heading;
    this.group.rotation.y = this.heading;
    this.poseName = '';
    this.restPose = o.pose ?? 'stand';
    /** Set while a scene is in charge; the routine and small talk wait. */
    this.busy = false;
    this.away = false;
    this.distance = Infinity;
    /** @type {Avatar | null} */
    this.avatar = null;
    /** @type {THREE.Object3D[]} */
    this.props = [];
    /** @type {{ x: number, z: number, y?: number, done?: () => void, running?: boolean } | null} */
    this.goal = null;
    /** Where the music is. @type {Spot | null} */
    this.source = null;
    /** @type {Stop | null} */
    this.stop = null;
    this.leg = 0;
    this.linger = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    /** Something to look at instead of the player. @type {Spot | null} */
    this.watching = null;
    this.glances = true;
    this.owed = 0;
    this.said = 0;
    /** Seconds left of standing still because there's music. */
    this.hearing = 0;
    /** Every other time they've nothing new to say, it's about what you're doing for them. */
    this.reminded = false;
    this.talking = false;
    this.small = Math.floor(Math.random() * 7);
    this.loading = false;
    this.disposed = false;
    everyone.add(this);
    state.scene?.add(this.group);
    this.unprompt = o.quiet ? null : addInteractable({
      position: this.group.position, radius: TALK_REACH, label: o.label ?? 'Talk',
      enabled: () => !this.busy && !carrying() && !this.away && !this.talking && this.avatar !== null && this.group.visible,
      onInteract: () => this.chat(),
    });
    if (this.routine) this.#keepRoutine(0, true);
  }

  // -- For scenes --

  /** Walk in a straight line, or along several. Resolves on arrival. @param {Spot | Spot[]} to */
  walkTo(to, { running = false } = {}) {
    const legs = Array.isArray(to) ? [...to] : [to];
    return new Promise((/** @type {(v?: unknown) => void} */ done) => {
      const go = () => {
        const leg = legs.shift();
        if (!leg || this.disposed) return done();
        this.goal = { ...leg, running, done: go };
      };
      go();
    });
  }

  /** Turn to a heading, or to a place. @param {number | Spot} to */
  face(to) {
    this.restHeading = typeof to === 'number' ? to : Math.atan2(to.x - this.group.position.x, to.z - this.group.position.z);
  }

  /** @param {string} name - in npc-poses.js, or one of the shared emotes */
  pose(name) {
    this.restPose = name;
  }

  /** Put them somewhere at once. @param {Spot} at @param {number} [heading] */
  place(at, heading) {
    this.goal = null;
    this.floor = at.y;
    this.group.position.set(at.x, at.y ?? groundHeightAt(at.x, at.z, 12), at.z);
    if (heading !== undefined) this.heading = this.restHeading = this.group.rotation.y = heading;
  }

  /** Dress them differently; the change happens when it's ready. @param {import('./npc-body.js').Look} look */
  async wear(look) {
    this.look = look;
    if (this.avatar) await this.#dress();
  }

  /** @param {import('./npc-cast.js').Line[]} lines @param {import('./say.js').SayOptions} [o] */
  say(lines, o = {}) {
    return say(this.id || this.name, lines, { at: this.group.position, face: () => this.heading, ...o });
  }

  dispose() {
    this.disposed = true;
    everyone.delete(this);
    this.unprompt?.();
    this.avatar?.dispose();
    this.group.removeFromParent();
  }

  // -- Small talk --

  /** Stop and look over, for as long as it lasts. @param {number} seconds @param {Spot} at */
  listen(seconds, at) {
    if (this.busy || this.restPose === 'sleep') return;
    this.hearing = seconds;
    this.source = at;
  }

  /** Something from quests.js: said, then answered, then perhaps said some more. @param {import('./quests.js').Talk} q */
  #ask(q) {
    this.talking = true;
    const over = () => { this.talking = false; };
    this.say(q.lines, {
      answers: q.answers,
      onAnswer: (id) => {
        const reply = q.onAnswer?.(id);
        if (reply) this.#ask(reply);
        else over();
      },
      onDone: () => { over(); q.onDone?.(); },
      onLeave: over,
    });
  }

  /** The next thing they have to say to the player. */
  chat() {
    const quest = this.id ? questTalk(this.id) : null;
    if (quest) return this.#ask(quest);
    if (this.id && !this.reminded && !(this.said < PER_VISIT && nextTalk(this.talk))) {
      const small = questSmallTalk(this.id);
      if (small) {
        this.reminded = true;
        return this.#ask(small);
      }
    }
    this.reminded = false;
    const t = this.said < PER_VISIT ? nextTalk(this.talk) : this.talk.find((x) => x.again && holds(x));
    const lines = t ? t.lines : this.idle.length ? [this.idle[this.small++ % this.idle.length]] : null;
    if (!lines) return;
    this.talking = true;
    const over = () => { this.talking = false; };
    this.say(lines, {
      onDone: () => {
        over();
        if (t) { this.said++; finishTalk(t); }
      },
      onLeave: over,
    });
  }

  // -- Every frame --

  /** Called for you by updateNpcs. @param {number} delta */
  update(delta) {
    const { group } = this;
    if (!this.avatar) return;
    this.live(delta);
    this.onUpdate?.(this, delta, this.distance);
    this.hearing = Math.max(0, this.hearing - delta);
    const hears = this.hearing > 0 && !this.talking && !this.busy;
    const speed = hears ? 0 : this.#walk(delta);
    const player = state.player?.position;
    const near = this.distance < NOTICE;
    const attending = this.talking || (this.busy && this.watching);
    let want = this.restHeading;
    if (speed) want = this.heading;
    else if (this.talking && player && !SEATED.has(this.restPose)) want = Math.atan2(player.x - group.position.x, player.z - group.position.z);
    else if (hears && this.source && !SEATED.has(this.restPose)) want = Math.atan2(this.source.x - group.position.x, this.source.z - group.position.z);
    const turn = wrap(want - this.heading);
    if (!speed && Math.abs(turn) > 0.02) this.heading = wrap(this.heading + clamp(turn, -1, 1) * Math.min(1, delta * TURN));
    group.rotation.y = this.heading;

    const pose = speed ? '' : (this.talking || hears) && (TALKS_IN.has(this.restPose) || this.goal) ? 'stand' : this.restPose;
    if (pose !== this.poseName) {
      this.poseName = pose;
      if (pose) this.avatar.playEmote(NPC_POSES[pose] ? `npc:${pose}` : pose);
      else this.avatar.stopEmote();
    }
    const holding = pose ? HOLDING.has(pose) : true;
    for (const p of this.props) p.scale.setScalar(holding ? 1 : 0.0001);
    const m = this.avatar.motion;
    m.moving = speed > 0;
    m.speed = speed;
    m.turn = 0;
    this.avatar.update(delta);
    if (this.distance < DROWSY) this.#gaze(delta, this.watching ?? (hears ? this.source : near && this.glances ? player : null), attending ? 1 : 0.85);
  }

  /** @returns {number} speed */
  #walk(/** @type {number} */ delta) {
    const g = this.goal;
    const p = this.group.position;
    if (!g) {
      if (this.distance < DROWSY) p.y += ((this.floor ?? groundHeightAt(p.x, p.z, p.y)) - p.y) * Math.min(1, delta * 10);
      return 0;
    }
    const dx = g.x - p.x;
    const dz = g.z - p.z;
    const d = Math.hypot(dx, dz);
    const pace = g.running ? this.pace * 2.6 : this.pace;
    if (d < Math.max(0.35, pace * delta)) {
      p.x = g.x;
      p.z = g.z;
      this.floor = g.y;
      this.goal = null;
      g.done?.();
      return this.goal ? pace : 0;
    }
    const to = Math.atan2(dx, dz);
    const off = wrap(to - this.heading);
    this.heading = wrap(this.heading + off * Math.min(1, delta * 7));
    // Turn first, then go.
    const speed = pace * clamp(1.3 - Math.abs(off), 0.12, 1);
    p.x += (dx / d) * speed * delta;
    p.z += (dz / d) * speed * delta;
    if (g.y === undefined && this.floor === undefined) resolveWalls(p, 1.2, 9);
    const y = g.y !== undefined ? THREE.MathUtils.lerp(p.y, g.y, Math.min(1, (speed * delta) / Math.max(d, 0.5))) : groundHeightAt(p.x, p.z, p.y);
    p.y += (y - p.y) * Math.min(1, delta * 14);
    return speed;
  }

  /** Eyes first, then the head, then a little of the chest. */
  #gaze(/** @type {number} */ delta, /** @type {Spot | null | undefined} */ at, /** @type {number} */ share) {
    let yaw = 0;
    let pitch = 0;
    if (at && this.restPose !== 'sleep' && this.restPose !== 'tpose') {
      const p = this.group.position;
      const dx = at.x - p.x;
      const dz = at.z - p.z;
      const off = wrap(Math.atan2(dx, dz) - this.heading);
      // Behind them is behind them.
      if (Math.abs(off) < 2.2) {
        yaw = clamp(off, -1.15, 1.15) * share;
        const eyes = (at === state.player?.position ? 9.2 : 0) + (at.y ?? 0) - p.y - 9.2 * (this.look.height ?? 1) + (SEATED.has(this.restPose) ? 2.4 : 0);
        pitch = clamp(-Math.atan2(eyes, Math.hypot(dx, dz)), -0.55, 0.4);
        this.owed = 1;
      }
    }
    const k = 1 - Math.exp(-delta * 4.2);
    this.lookYaw += (yaw - this.lookYaw) * k;
    this.lookPitch += (pitch - this.lookPitch) * k;
    this.owed += ((yaw ? 1 : 0) - this.owed) * k;
    if (Math.abs(this.lookYaw) + Math.abs(this.lookPitch) + this.owed < 0.01) return;
    for (const b of /** @type {Avatar} */ (this.avatar).bones) {
      const part = b.joint === J.HEAD ? 0.62 : b.joint === J.NECK ? 0.23 : b.joint === J.CHEST ? 0.15 : 0;
      if (!part) continue;
      // While looking at someone, whatever the pose had the head doing fades out.
      if (b.joint === J.HEAD) b.node.quaternion.slerp(_q2.copy(b.pre).multiply(b.post), this.owed * 0.8);
      _q.copy(b.pre).multiply(_q2.setFromEuler(_e.set(this.lookPitch * part, this.lookYaw * part, 0, 'YXZ'))).multiply(_q2.copy(b.pre).invert());
      b.node.quaternion.premultiply(_q);
    }
  }

  // -- The day --

  /** Where they should be by now, whether or not anyone's there to see. */
  live(/** @type {number} */ delta) {
    if (this.routine && !this.busy) this.#keepRoutine(delta, false);
  }

  #keepRoutine(/** @type {number} */ delta, /** @type {boolean} */ first) {
    const list = /** @type {Stop[]} */ (this.routine);
    let stop = null;
    for (const s of list) if (env.phase >= s.from && holds(s)) stop = s;
    // Before the first one of the day, it's still last night.
    stop ??= list.findLast((s) => holds(s)) ?? list[0];
    if (stop !== this.stop) {
      const unseen = first || !this.#seen();
      if (stop.away && !unseen) return; // not while you're watching
      this.stop = stop;
      this.leg = 0;
      this.linger = 0;
      this.away = Boolean(stop.away);
      if (this.away) { this.goal = null; return; }
      const at = stop.at ?? stop.path?.[0];
      if (!at) this.#settle(stop);
      else if (unseen) {
        this.place(at, stop.heading);
        this.#settle(stop);
      } else {
        this.walkTo([...(stop.via ?? []), at]).then(() => { if (this.stop === stop) this.#settle(stop); });
      }
    }
    if (!stop?.path || this.goal || this.talking) return;
    this.linger -= delta;
    if (this.linger > 0) return;
    this.leg = (this.leg + 1) % stop.path.length;
    this.linger = Infinity;
    this.goal = { ...stop.path[this.leg], done: () => { this.linger = (stop.stay ?? 9) * (0.7 + Math.random() * 0.6); } };
  }

  #settle(/** @type {Stop} */ stop) {
    this.restPose = stop.pose ?? 'stand';
    this.restHeading = stop.heading ?? this.heading;
    this.linger = stop.stay ?? 9;
  }

  /** Whether the player could be looking right at them. */
  #seen() {
    if (this.distance > 260 || !state.camera) return false;
    _v.copy(this.group.position).project(state.camera);
    return Math.abs(_v.x) < 1.1 && _v.z < 1;
  }

  // -- Body --

  async #dress() {
    const { model, props } = await createBody(this.look);
    if (this.disposed) return;
    this.avatar?.dispose();
    this.avatar = new Avatar(model);
    this.avatar.seed = seedOf(this.id || this.name) * 10;
    this.props = props;
    this.poseName = '';
    this.group.add(this.avatar.root);
  }

  load() {
    if (this.loading) return;
    this.loading = true;
    this.#dress().catch((err) => console.warn('[npc]', this.name, err));
  }
}

const SEATED = new Set(['sit', 'sitRead', 'sitMug', 'counter', 'sleep']);
/** Busy hands that stop when someone's talking to them. */
const TALKS_IN = new Set(['sweep', 'shovel', 'lookUp', 'lean', 'hands', 'write', 'tinker']);

/** Repeatable 0–1 from a name, so everyone has their own rhythm. */
function seedOf(/** @type {string} */ name) {
  let h = 7;
  for (const ch of name) h = (h * 31 + /** @type {number} */ (ch.codePointAt(0))) % 9973;
  return h / 9973;
}

/** @param {NpcOptions} o */
export const createNpc = (o) => new Npc(o);
export const npcs = () => everyone;
/** @param {string} id */
export const npcById = (id) => [...everyone].find((n) => n.id === id) ?? null;

/** @type {Npc[]} */
let order = [];
let sinceSort = 1;
let frame = 0;

export function initNpcs() {
  on('story:beat', ({ id }) => { if (id.startsWith('end_')) for (const n of everyone) n.said = 0; });
}

export function updateNpcs(/** @type {number} */ delta) {
  const p = state.player?.position;
  if (!p) return;
  frame++;
  sinceSort += delta;
  if (sinceSort > 0.4) {
    sinceSort = 0;
    for (const n of everyone) {
      n.distance = Math.hypot(n.group.position.x - p.x, n.group.position.z - p.z);
      if (n.distance < LOAD && !n.away) n.load();
      if (n.distance > VISIT_ENDS) n.said = 0;
    }
    order = [...everyone].sort((a, b) => a.distance - b.distance);
  }
  order.forEach((n, i) => {
    if (n.disposed) return;
    const shown = !n.away && n.distance < HIDE;
    n.group.visible = shown;
    if (!shown) {
      if ((frame + i) % 30 === 0) n.live(0);
      return;
    }
    if (n.distance < NOTICE * 2) n.distance = Math.hypot(n.group.position.x - p.x, n.group.position.z - p.z);
    const awake = i < MAX_AWAKE && n.distance < DROWSY;
    if (awake) n.update(delta);
    else if ((frame + i) % DROWSY_EVERY === 0) n.update(Math.min(0.1, delta * DROWSY_EVERY));
  });
}
