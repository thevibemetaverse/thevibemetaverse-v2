// @ts-check
import * as THREE from 'three';
import { MOVE_FLAGS, serverNow } from './net.js';
import { BOARD_HOVER, MOVE_FLAG_FLIP } from './constants.js';
import { createBoard, createGlider, GRIP_HALF_WIDTH } from './gear.js';
import {
  B, EMOTE_POSES, J, JOINT_COUNT, POSE_SIZE,
  boardPose, fallPose, flipArc, glidePose, holdArmsBack, holdTPose, idlePose, jumpPose, runPose, swimPose, tuckPose, walkPose,
} from './avatar-poses.js';

/**
 * Animates one avatar, local or remote, from the same few facts: movement flags,
 * speed, vertical speed and turn rate. Any skeleton with recognisable arms and
 * legs gets the procedural poses in avatar-poses.js; its own idle / run clips are
 * used where it has them. Anything else (the hare, a custom .glb) keeps its clips
 * and gets the whole-body motion.
 */

const FLIP_SECONDS = 0.46;
const EMERGE_SECONDS = 0.8;
const POSE_RATE = 15;
const EMOTE_RATE = 24;
/** Speed the bundled run clips were authored for. */
const CLIP_RUN_SPEED = 32;
/** Slower than this (a gentle push on the stick), walk. */
const WALK_SPEED = 17;
/** The dance follows the shared clock so a whole crowd moves on the same beat. */
const DANCE_LOOP_SECONDS = 12;
const DOWN = new THREE.Vector3(0, -1, 0);

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _bodyEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const target = new Float32Array(POSE_SIZE);
const jointQuats = Array.from({ length: JOINT_COUNT }, () => new THREE.Quaternion());

/**
 * @typedef {Object} RigBone
 * @property {THREE.Object3D} node
 * @property {number} joint - index into J, or -1
 * @property {THREE.Quaternion} restQ
 * @property {THREE.Vector3} restP
 * @property {THREE.Quaternion} pre - inverse neutral orientation of the parent
 * @property {THREE.Quaternion} post - neutral orientation of this bone
 * @property {boolean} isEar
 * @property {{ idleQ?: THREE.Interpolant, runQ?: THREE.Interpolant, runP?: THREE.Interpolant }} clip
 */

/** Joint for a bone name such as "mixamorigLeftForeArm_09" or "UPLEG001_ROBOT_BONES". */
function limbName(/** @type {string} */ name) {
  const n = name.toLowerCase().replace(/^mixamorig\d*/, '').replace(/_robot_bones.*$/, '').replace(/_\d+$/, '');
  const spine = n.match(/^spine(\d*)$/);
  if (spine) return spine[1] === '' ? 'spine' : spine[1] === '2' ? 'chest' : '';
  const base = n.replace(/^(left|right)/, '').replace(/\d+$/, '');
  return { body: 'chest', feet: 'foot' }[base] ?? base;
}

const CENTRE_JOINTS = { hips: J.HIPS, spine: J.SPINE, chest: J.CHEST, neck: J.NECK, head: J.HEAD };
const LEFT_JOINTS = {
  arm: J.ARM_L, forearm: J.FORE_L, hand: J.HAND_L, upleg: J.THIGH_L, leg: J.SHIN_L, foot: J.FOOT_L,
};

/** @param {THREE.Object3D} model @returns {Map<THREE.Object3D, number>} */
function findJoints(model) {
  const joints = new Map();
  const taken = new Set();
  model.traverse((node) => {
    if (!(/** @type {any} */ (node).isBone)) return;
    const name = limbName(node.name);
    let joint = CENTRE_JOINTS[name];
    if (joint === undefined && name in LEFT_JOINTS) {
      joint = LEFT_JOINTS[name] + (node.getWorldPosition(_v).x >= 0 ? 0 : 3);
    }
    if (joint === undefined || taken.has(joint)) return;
    taken.add(joint);
    joints.set(node, joint);
  });
  const humanoid = [J.HIPS, J.ARM_L, J.ARM_R, J.THIGH_L, J.THIGH_R].every((j) => taken.has(j));
  return humanoid ? joints : new Map();
}

/**
 * Joints whose bone is swung to hang straight down in the neutral stance → the joint it points at.
 * @type {Map<number, number>}
 */
const HANGING = new Map([
  [J.ARM_L, J.FORE_L], [J.FORE_L, J.HAND_L], [J.ARM_R, J.FORE_R], [J.FORE_R, J.HAND_R],
  [J.THIGH_L, J.SHIN_L], [J.SHIN_L, J.FOOT_L], [J.THIGH_R, J.SHIN_R], [J.SHIN_R, J.FOOT_R],
]);

export class Avatar {
  /**
   * @param {THREE.Object3D} model - scaled so it is PLAYER_TARGET_HEIGHT tall with its feet at y = 0
   * @param {{ idle?: THREE.AnimationClip | null, run?: THREE.AnimationClip | null, idleRate?: number, runRate?: number }} [clips]
   * @param {((motion: any, t: number, dt: number) => void) | null} [sway] - moves loose bits after the pose is applied
   */
  constructor(model, clips = {}, sway = null) {
    /** Leans, flips and squashes; gear hangs off it. Parent this under the player's group. */
    this.root = new THREE.Group();
    this.root.name = 'avatar';
    this.root.add(model);
    this.root.updateMatrixWorld(true);

    this.seed = Math.random() * 10;
    this.t = 0;
    this.phase = 0;
    this.pose = new Float32Array(POSE_SIZE);
    /** What the player is doing; written each frame by player.js / multiplayer.js. */
    this.motion = { flags: 0, moving: false, speed: 0, vy: 0, turn: 0, slope: 0, lag: 0 };
    /** @type {{ id: string, t: number, onEnd?: () => void } | null} */
    this.emote = null;

    this.clips = clips;
    this.sway = sway;
    /** Moves with its arms in a T (see holdTPose). */
    this.tPoses = false;
    /** Runs with its arms out behind (see holdArmsBack). */
    this.armsBack = false;
    /** Only on a figure of light: how much of it has dissolved. @type {((share: number) => void) | null} */
    this.setReveal = null;
    /** The figure of light this avatar is stepping out of. @type {Avatar | null} */
    this.shell = null;
    this.shellTime = 0;
    const joints = findJoints(model);
    this.humanoid = joints.size > 0;
    /** @type {THREE.Object3D | null} */
    this.head = null;
    /** @type {RigBone[]} */
    this.bones = this.#collectBones(model, joints);
    this.#measure(joints);

    this.idleTime = this.seed;
    this.runTime = 0;
    this.runWeight = 0;
    /** 1 = procedural pose, 0 = the model's own clips. */
    this.poseWeight = 1;
    this.flipTime = Infinity;
    this.prevFlags = 0;
    this.squash = 0;
    this.squashVel = 0;

    /** @type {THREE.Object3D | null} */
    this.board = null;
    this.boardOut = 0;
    this.boardVel = 0;
    /** @type {THREE.Object3D | null} */
    this.glider = null;
    this.gliderOut = 0;
    this.gliderVel = 0;

    idlePose(this.pose, this);
    this.update(0);
  }

  // Pose functions read these straight off the avatar (see PoseContext).
  get speed() { return this.motion.speed; }
  get vy() { return this.motion.vy; }
  get turn() { return this.motion.turn; }

  /** @param {THREE.Object3D} model @param {Map<THREE.Object3D, number>} joints */
  #collectBones(model, joints) {
    const byJoint = new Map([...joints].map(([node, joint]) => [joint, node]));
    const tracks = new Map();
    for (const [key, clip] of /** @type {const} */ ([['idle', this.clips.idle], ['run', this.clips.run]])) {
      for (const track of clip?.tracks ?? []) {
        const dot = track.name.lastIndexOf('.');
        const prop = track.name.slice(dot + 1);
        const slot = prop === 'quaternion' ? `${key}Q` : prop === 'position' && key === 'run' ? 'runP' : '';
        if (!slot) continue;
        const node = track.name.slice(0, dot);
        if (!tracks.has(node)) tracks.set(node, {});
        tracks.get(node)[slot] = /** @type {any} */ (track).createInterpolant();
      }
    }

    /** @type {Map<THREE.Object3D, THREE.Quaternion>} */
    const neutral = new Map();
    /** @type {RigBone[]} */
    const bones = [];
    model.traverse((node) => {
      if (!(/** @type {any} */ (node).isBone)) return;
      const joint = joints.get(node) ?? -1;
      const parentQ = neutral.get(/** @type {any} */ (node.parent)) ?? node.parent?.getWorldQuaternion(new THREE.Quaternion());
      const world = node.getWorldQuaternion(new THREE.Quaternion());
      const q = parentQ.clone().multiply(node.quaternion);
      const tip = byJoint.get(HANGING.get(joint) ?? -1);
      if (tip) {
        const dir = tip.getWorldPosition(_v).sub(node.getWorldPosition(_v2)).normalize();
        dir.applyQuaternion(_q.copy(world).invert()).applyQuaternion(q);
        q.premultiply(_q.setFromUnitVectors(dir, DOWN));
      } else if (joint === J.FOOT_L || joint === J.FOOT_R) {
        q.copy(world);
      }
      neutral.set(node, q);
      if (joint === J.HEAD || (!this.head && /head/i.test(node.name))) this.head = node;
      bones.push({
        node, joint, restQ: node.quaternion.clone(), restP: node.position.clone(),
        pre: parentQ.clone().invert(), post: q, isEar: /^ear\D*0?0?1/i.test(node.name),
        clip: tracks.get(node.name) ?? {},
      });
    });
    return bones;
  }

  /** Leg segments (to keep feet planted) and reach (to put the hands on the glider's handles). */
  #measure(/** @type {Map<THREE.Object3D, number>} */ joints) {
    this.thighLength = 0;
    this.shinLength = 0;
    this.gripSpread = 0;
    this.gripHeight = 5.5;
    if (!this.humanoid) return;
    const at = new Map([...joints].map(([node, joint]) => [joint, node.getWorldPosition(new THREE.Vector3())]));
    const span = (/** @type {number} */ a, /** @type {number} */ b) =>
      at.has(a) && at.has(b) ? at.get(a).distanceTo(at.get(b)) : 0;
    this.thighLength = span(J.THIGH_L, J.SHIN_L);
    this.shinLength = span(J.SHIN_L, J.FOOT_L);
    const arm = (span(J.ARM_L, J.FORE_L) + span(J.FORE_L, J.HAND_L)) * 1.1;
    const shoulder = at.get(J.ARM_L);
    this.gripSpread = Math.asin(THREE.MathUtils.clamp((GRIP_HALF_WIDTH - shoulder.x) / arm, 0, 0.95));
    this.gripHeight = shoulder.y + arm * Math.cos(this.gripSpread);
  }

  /**
   * @param {string} id - key of EMOTE_POSES
   * @param {() => void} [onEnd] - runs when it finishes or is cut short
   */
  playEmote(id, onEnd) {
    this.stopEmote();
    if (!Object.hasOwn(EMOTE_POSES, id)) return false;
    this.emote = { id, t: 0, onEnd };
    return true;
  }

  stopEmote() {
    const e = this.emote;
    this.emote = null;
    e?.onEnd?.();
  }

  /** Squash (negative) or stretch (positive) the whole body; it springs back. */
  kick(/** @type {number} */ amount) {
    this.squashVel += amount;
  }

  /** @param {number} dt */
  update(dt) {
    this.t = (this.t + dt) % 3600;
    const { flags, moving, speed } = this.motion;
    this.#reactToFlags(flags);
    const grounded = !(flags & (MOVE_FLAGS.AIRBORNE | MOVE_FLAGS.GLIDING | MOVE_FLAGS.SWIMMING));
    const onFoot = grounded && moving && !(flags & MOVE_FLAGS.BOARDING);
    const walking = onFoot && this.humanoid && speed < WALK_SPEED;
    const running = onFoot && !walking;
    this.phase += dt * (flags & MOVE_FLAGS.SWIMMING ? 5 + speed * 0.12 : walking ? 3 + speed * 0.42 : 7 + speed * 0.19);

    if (this.emote) this.#advanceEmote(dt);
    target.fill(0);
    this.#writeTargetPose(flags, running, walking);
    const k = dt === 0 ? 1 : 1 - Math.exp(-(this.emote ? EMOTE_RATE : POSE_RATE) * dt);
    for (let i = 0; i < POSE_SIZE; i++) this.pose[i] += (target[i] - this.pose[i]) * k;

    this.#updateSprings(dt, flags);
    this.#writeBones(dt, running, grounded && !walking && !this.emote && !(flags & MOVE_FLAGS.BOARDING));
    this.#writeBody();
    if (this.shell) this.#emerge(this.shell, dt);
  }

  /** Take over from a stand-in, which dissolves around this avatar. */
  emergeFrom(/** @type {Avatar} */ shell) {
    this.shell = shell;
    this.shellTime = 0;
  }

  #emerge(/** @type {Avatar} */ shell, /** @type {number} */ dt) {
    this.shellTime += dt;
    // Two boards or gliders would show, so skip the effect while either is out.
    if (this.shellTime < EMERGE_SECONDS && !(this.motion.flags & (MOVE_FLAGS.BOARDING | MOVE_FLAGS.GLIDING))) {
      shell.setReveal?.(this.shellTime / EMERGE_SECONDS);
      shell.motion = this.motion;
      shell.update(dt);
      return;
    }
    shell.dispose();
    this.shell = null;
  }

  #reactToFlags(/** @type {number} */ flags) {
    const rose = flags & ~this.prevFlags;
    const fell = this.prevFlags & ~flags;
    if (rose & MOVE_FLAG_FLIP) this.flipTime = 0;
    if (rose & MOVE_FLAGS.AIRBORNE && this.motion.vy > 5) this.kick(2.6);
    if (fell & MOVE_FLAGS.AIRBORNE) this.flipTime = Infinity;
    if (rose & MOVE_FLAGS.BOARDING) this.kick(1.6);
    this.prevFlags = flags;
  }

  #advanceEmote(/** @type {number} */ dt) {
    const e = /** @type {NonNullable<Avatar['emote']>} */ (this.emote);
    e.t += dt;
    if (e.t >= EMOTE_POSES[e.id].length) this.stopEmote();
  }

  #writeTargetPose(/** @type {number} */ flags, /** @type {boolean} */ running, /** @type {boolean} */ walking) {
    const { speed, turn, slope } = this.motion;
    if (this.flipTime < FLIP_SECONDS) {
      tuckPose(target, this.flipTime / FLIP_SECONDS);
    } else if (flags & MOVE_FLAGS.GLIDING) {
      glidePose(target, this);
    } else if (flags & MOVE_FLAGS.BOARDING) {
      boardPose(target, this);
      target[B.PITCH] -= slope;
    } else if (flags & MOVE_FLAGS.SWIMMING) {
      swimPose(target, this);
    } else if (flags & MOVE_FLAGS.AIRBORNE) {
      if (this.motion.vy > 0) jumpPose(target, this);
      else fallPose(target, this);
      if (this.tPoses && this.motion.moving) holdTPose(target);
    } else if (this.emote) {
      const { id, t } = this.emote;
      const time = id === 'dance' ? (serverNow() / 1000) % DANCE_LOOP_SECONDS : t;
      EMOTE_POSES[id].pose(target, { t: time, phase: 0, speed: 0, vy: 0, turn: 0, seed: this.seed });
    } else if (walking) {
      walkPose(target, this);
      if (this.tPoses) holdTPose(target);
    } else if (running) {
      runPose(target, this);
      const lean = THREE.MathUtils.clamp((speed - 20) / 35, 0, 1.4);
      target[B.PITCH] = lean * 0.22;
      target[B.ROLL] = THREE.MathUtils.clamp(-turn * 0.045 * (0.5 + lean), -0.3, 0.3);
      if (this.tPoses) {
        holdTPose(target);
        target[B.ROLL] *= 1.7; // banks into turns like a plane
      } else if (this.armsBack) holdArmsBack(target);
    } else {
      idlePose(target, this);
    }
  }

  #updateSprings(/** @type {number} */ dt, /** @type {number} */ flags) {
    this.flipTime += dt;
    const steps = Math.max(1, Math.ceil(dt * 90));
    const h = dt / steps;
    const boardGoal = flags & MOVE_FLAGS.BOARDING && !(flags & MOVE_FLAGS.GLIDING) ? 1 : 0;
    const gliderGoal = flags & MOVE_FLAGS.GLIDING ? 1 : 0;
    for (let i = 0; i < steps; i++) {
      this.squashVel += (-420 * this.squash - 20 * this.squashVel) * h;
      this.squash += this.squashVel * h;
      this.boardVel += (260 * (boardGoal - this.boardOut) - 21 * this.boardVel) * h;
      this.boardOut += this.boardVel * h;
      this.gliderVel += (230 * (gliderGoal - this.gliderOut) - 17 * this.gliderVel) * h;
      this.gliderOut += this.gliderVel * h;
    }
    if (boardGoal && !this.board) this.root.add((this.board = createBoard()));
    if (gliderGoal && !this.glider) this.root.add((this.glider = createGlider()));
    if (this.board) {
      this.board.visible = this.boardOut > 0.03;
      this.board.scale.setScalar(Math.max(0.01, this.boardOut));
    }
    if (this.glider) {
      const g = Math.max(0.01, this.gliderOut);
      this.glider.visible = this.gliderOut > 0.03;
      this.glider.position.y = this.gripHeight;
      this.glider.scale.set(g, 0.4 + 0.6 * g, 0.5 + 0.5 * g);
    }
  }

  /**
   * @param {number} dt
   * @param {boolean} running
   * @param {boolean} onFeet - standing or running with nothing special going on: clips may take over
   */
  #writeBones(dt, running, onFeet) {
    const { idle, run, idleRate = 1, runRate = 1 } = this.clips;
    const k = dt === 0 ? 1 : 1 - Math.exp(-13 * dt);
    this.runWeight += ((running && run ? 1 : 0) - this.runWeight) * k;
    const clipOwns = this.humanoid ? onFeet && this.flipTime > FLIP_SECONDS && (running ? !!run : !!idle) : true;
    this.poseWeight += ((clipOwns ? 0 : 1) - this.poseWeight) * k;

    if (idle) this.idleTime = (this.idleTime + dt * idleRate) % Math.max(idle.duration, 0.01);
    if (run) {
      const pace = THREE.MathUtils.clamp(this.motion.speed / CLIP_RUN_SPEED, 0.6, 1.55);
      this.runTime = (this.runTime + dt * runRate * pace) % run.duration;
    }
    if (this.humanoid) {
      for (let j = 0; j < JOINT_COUNT; j++) {
        const i = j * 3;
        jointQuats[j].setFromEuler(_e.set(this.pose[i], this.pose[i + 1], this.pose[i + 2]));
      }
    }
    const runShare = idle ? this.runWeight : run ? 1 : 0;
    for (const b of this.bones) this.#writeBone(b, runShare);
    this.sway?.(this.motion, this.t + this.seed, dt);
  }

  #writeBone(/** @type {RigBone} */ b, /** @type {number} */ runShare) {
    const { node, clip } = b;
    _q.copy(b.restQ);
    if (this.poseWeight < 0.999) {
      if (clip.idleQ) _q.fromArray(clip.idleQ.evaluate(this.idleTime));
      if (clip.runQ && runShare > 0.001) {
        _q.slerp(_q2.fromArray(clip.runQ.evaluate(this.runTime)), runShare);
      }
    }
    if (clip.runP) {
      const share = runShare * (1 - this.poseWeight) * (this.clips.idle ? 1 : this.runWeight);
      node.position.copy(b.restP);
      if (share > 0.001) node.position.lerp(_v.fromArray(clip.runP.evaluate(this.runTime)), share);
    }
    if (this.humanoid && this.poseWeight > 0.001) {
      if (b.joint >= 0) _q2.copy(b.pre).multiply(jointQuats[b.joint]).multiply(b.post);
      else _q2.copy(b.restQ);
      _q.slerp(_q2, this.poseWeight);
    }
    if (b.isEar) this.#sweepEar(_q);
    node.quaternion.copy(_q);
  }

  /** Long ears stream back with speed and lift when falling. */
  #sweepEar(/** @type {THREE.Quaternion} */ q) {
    const { speed, vy } = this.motion;
    const sweep = Math.min(0.5, speed * 0.006) - THREE.MathUtils.clamp(vy * 0.008, -0.4, 0.3);
    q.multiply(_q2.setFromEuler(_e.set(-sweep + Math.sin(this.t * 2.3) * 0.04, 0, 0)));
  }

  #writeBody() {
    const p = this.pose;
    let pitch = p[B.PITCH];
    let pivot = p[B.PIVOT];
    let lift = 0;
    if (this.flipTime < FLIP_SECONDS) {
      const x = this.flipTime / FLIP_SECONDS;
      pitch += Math.PI * 2 * (1 - (1 - x) * (1 - x));
      pivot = 5;
    } else if (this.emote?.id === 'flip') {
      const arc = flipArc(this.emote.t);
      pitch += arc.pitch;
      lift = arc.lift;
      pivot = 5;
    }
    if (!this.humanoid) {
      // Four-legged friends stay on their feet: no prone swimming, gentler glide.
      pitch *= pitch > 0.9 && this.flipTime >= FLIP_SECONDS && !this.emote ? 0.12 : 1;
    }
    this.root.quaternion.setFromEuler(_bodyEuler.set(pitch, p[B.YAW], p[B.ROLL]));

    const board = Math.max(0, this.boardOut);
    const bodyShare = this.humanoid ? Math.max(this.poseWeight, this.boardOut) : 1;
    const drop = this.#plantOffset(bodyShare);
    let y = p[B.Y] * bodyShare + lift + this.motion.lag + drop;
    // Knees bend, the deck stays put.
    if (this.board) this.board.position.y = -drop;
    y += board * (BOARD_HOVER + Math.sin(this.t * 2.7) * 0.13);
    _v.set(0, pivot, 0).applyQuaternion(this.root.quaternion);
    this.root.position.set(p[B.X] * bodyShare - _v.x, y + pivot - _v.y, p[B.Z] * bodyShare - _v.z);

    const breath = this.humanoid ? 0 : Math.sin(this.t * 2.1) * 0.008;
    const s = THREE.MathUtils.clamp(this.squash + breath, -0.34, 0.3);
    this.root.scale.set(1 - s * 0.55, 1 + s, 1 - s * 0.55);
  }

  /** How far to drop the hips so the lower foot still reaches the floor. */
  #plantOffset(/** @type {number} */ share) {
    const plant = this.pose[B.PLANT] * share;
    if (!this.humanoid || plant < 0.01) return 0;
    const lower = Math.min(this.#footDrop(J.THIGH_L), this.#footDrop(J.THIGH_R));
    return (-this.thighLength - this.shinLength - lower) * plant;
  }

  /** Height of a foot relative to its hip joint, from this frame's joint rotations. */
  #footDrop(/** @type {number} */ thigh) {
    _q.copy(jointQuats[J.HIPS]).multiply(jointQuats[thigh]);
    const knee = _v2.set(0, -this.thighLength, 0).applyQuaternion(_q).y;
    return knee + _v2.set(0, -this.shinLength, 0).applyQuaternion(_q.multiply(jointQuats[thigh + 1])).y;
  }

  /** Free what belongs to this avatar alone; models, gear geometry and materials are shared. */
  dispose() {
    this.shell?.dispose();
    this.stopEmote();
    this.root.removeFromParent();
    this.root.traverse((o) => /** @type {any} */ (o).skeleton?.dispose());
  }
}
