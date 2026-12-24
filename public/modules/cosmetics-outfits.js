// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { env } from './env.js';
import { onNet } from './net.js';
import { COSMETICS } from './constants.js';
import { createAura, setAuraFrame } from './cosmetics-auras.js';
import { tintGear } from './cosmetics-gear.js';
import { createHat } from './cosmetics-hats.js';
import { createHeadAnchor } from './cosmetics-head.js';
import { Pet } from './cosmetics-pets.js';
import { createTrail } from './cosmetics-trails.js';
import { progress } from './progress-state.js';

/**
 * Dresses avatars. One `Outfit` per player, local or remote, driven by the same
 * slot → item id map. `state.cosmetics` holds what the local player shows right now
 * (including anything being tried on); `record.info.cosmetics` is the same for others.
 *
 * @typedef {Partial<Record<import('../shared/catalog.js').Slot, string>>} Look
 */

class Outfit {
  /** @param {import('three').Object3D} owner - the player's group */
  constructor(owner) {
    this.owner = owner;
    /** @type {Look} */
    this.look = {};
    /** @type {import('three').Object3D | null} */
    this.model = null;
    /** @type {import('three').Group | null} */
    this.anchor = null;
    /** @type {ReturnType<typeof createHat>} */
    this.hat = null;
    /** @type {import('three').Object3D | null} */
    this.aura = null;
    /** @type {Pet | null} */
    this.pet = null;
    /** @type {ReturnType<typeof createTrail>} */
    this.trail = null;
  }

  /** The avatar was replaced: find its head again. @param {import('three').Object3D | null} model */
  setModel(model) {
    if (this.model === model) return;
    this.model = model;
    this.anchor?.removeFromParent();
    this.anchor = model ? createHeadAnchor(this.owner, model) : null;
    if (this.hat) this.anchor?.add(this.hat.object);
  }

  /** @param {Look} look */
  wear(look) {
    const before = this.look;
    this.look = { ...look };
    if (before.hat !== look.hat) {
      this.hat?.object.removeFromParent();
      this.hat = look.hat ? createHat(look.hat) : null;
      if (this.hat) this.anchor?.add(this.hat.object);
    }
    if (before.aura !== look.aura) {
      this.aura?.removeFromParent();
      this.aura = look.aura ? createAura(look.aura) : null;
      if (this.aura) this.owner.add(this.aura);
    }
    if (before.pet !== look.pet) {
      this.pet?.dispose();
      this.pet = null;
    }
    if (before.trail !== look.trail) {
      this.trail?.dispose();
      this.trail = null;
    }
  }

  /** @param {number} t @param {number} delta @param {number} distance - to the camera */
  update(t, delta, distance) {
    const { look, owner, hat, aura } = this;
    const near = distance < COSMETICS.PET_DISTANCE;
    if (hat && near) hat.animate?.(hat.object, t);
    if (aura) {
      aura.visible = near;
      if (aura.userData.turn) aura.rotation.y = t * aura.userData.turn;
    }

    if (near && look.pet && !this.pet && state.scene) this.pet = new Pet(look.pet, owner, state.scene);
    if (this.pet) {
      this.pet.root.visible = near;
      if (near && state.camera) this.pet.update(t, delta, state.camera.position);
    }

    const trailing = distance < COSMETICS.TRAIL_DISTANCE;
    if (trailing && look.trail && !this.trail && state.scene) this.trail = createTrail(look.trail, state.scene);
    if (this.trail && trailing) this.trail.update(owner.position, t, delta);
    this.tint();
  }

  /** Board and glider are created the first time they're used, so look for them as they appear. */
  tint() {
    if (!this.model) return;
    for (const child of this.model.children) {
      if (child.name === 'glider') tintGear(child, this.look.glider);
      else if (child.name === 'hoverboard') tintGear(child, this.look.board);
    }
  }

  dispose() {
    this.wear({});
    this.anchor?.removeFromParent();
  }
}

/** @type {Outfit | null} */
let mine = null;
/** @type {Map<string, Outfit>} player id → outfit */
const others = new Map();
/** @type {Look} */
let tryingOn = {};

/** @param {Look} look */
function showLocal(look) {
  /** @type {any} */ (state).cosmetics = look;
  mine?.wear(look);
  emit('local:cosmetics', look);
}

/**
 * Wear something without owning it, until `stopTryingOn()`.
 * @param {import('../shared/catalog.js').Slot} slot @param {string} id
 */
export function tryOn(slot, id) {
  tryingOn = { [slot]: id };
  showLocal({ ...progress.equipped, ...tryingOn });
}

export function stopTryingOn() {
  tryingOn = {};
  showLocal({ ...progress.equipped });
}

function dressRemote(/** @type {import('./state.js').RemotePlayerRecord} */ r) {
  let outfit = others.get(r.id);
  if (!outfit) others.set(r.id, (outfit = new Outfit(r.group)));
  outfit.setModel(r.modelRoot);
  outfit.wear(r.info.cosmetics ?? {});
}

export function initOutfits() {
  if (!state.player) return;
  mine = new Outfit(state.player);
  mine.setModel(state.playerModel);
  showLocal({});

  on('local:model', (model) => mine?.setModel(model));
  on('progress', () => showLocal({ ...progress.equipped, ...tryingOn }));
  on('remote:add', dressRemote);
  on('remote:model', dressRemote);
  on('remote:remove', (r) => {
    others.get(r.id)?.dispose();
    others.delete(r.id);
  });
  onNet('player_cosmetics', (msg) => {
    const r = state.remotePlayers.get(msg.id);
    if (!r) return;
    r.info.cosmetics = msg.cosmetics ?? {};
    dressRemote(r);
  });
}

/** @param {number} delta */
export function updateOutfits(delta) {
  if (!state.camera) return;
  const t = env.shaderTime;
  setAuraFrame(t, state.renderer?.domElement.height ?? 800);
  mine?.update(t, delta, 0);
  for (const outfit of others.values()) {
    outfit.update(t, delta, outfit.owner.position.distanceTo(state.camera.position));
  }
}
