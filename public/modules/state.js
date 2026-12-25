// @ts-check
import * as THREE from 'three';
import {
  CAMERA_ORBIT_DISTANCE,
  CAMERA_ORBIT_HEIGHT,
  DEFAULT_PLAYER_NAME,
} from './constants.js';

/**
 * @typedef {'EXPLORING' | 'PROMPTING'} GameState
 */

/**
 * @typedef {'first' | 'third'} VrPovMode
 */

/**
 * @typedef {Object} DomRefs
 * @property {HTMLElement | null} errorToast
 */

/**
 * @typedef {Object} RemotePlayerRecord
 * @property {string} id
 * @property {string} pid - persistent public id (stable across visits)
 * @property {string} avatarUrl
 * @property {string} name
 * @property {number} level
 * @property {number} flags - MOVE_FLAGS bitmask from net.js
 * @property {Record<string, any>} info - raw join info (feature-added fields such as `cosmetics`)
 * @property {import('three').Group} group
 * @property {import('three').Object3D | null} modelRoot
 * @property {import('three').AnimationMixer | null} animationMixer
 * @property {import('three').AnimationAction | null} idleAnimAction
 * @property {import('three').AnimationAction | null} runAnimAction
 * @property {boolean | null} lastMovingState
 * @property {import('three').Vector3} targetPosition
 * @property {number} targetRotY
 * @property {boolean} moving
 * @property {import('three').Sprite | null} nametagSprite
 * @property {import('./avatar-rig.js').Avatar | null} avatar - poses and anchors for the current model
 * @property {{ t: number, x: number, y: number, z: number, ry: number, moving: boolean, flags: number }[]} samples - recent snapshots to glide between
 * @property {number} placedAt - performance.now() of the last placement
 * @property {import('three').Vector3} velocity
 * @property {number} turn - smoothed turn rate, rad/s
 * @property {number} sinceRipple
 * @property {number} skippedDelta - time owed to a far-away avatar that animates less often
 */

/**
 * @typedef {Object} GameStateObject
 *
 * @property {THREE.Scene | null} scene
 * @property {THREE.PerspectiveCamera | null} camera
 * @property {THREE.WebGLRenderer | null} renderer
 *
 * @property {THREE.Group | null} player - Root group for the player entity
 * @property {THREE.Object3D | null} playerModel - The loaded GLTF avatar model
 * @property {import('./avatar-rig.js').Avatar | null} avatar - poses and anchors for playerModel
 * @property {number} orbitPitch - camera pitch the player asked for
 * @property {number} lastLookAt - performance.now() of the last look input
 * @property {THREE.AnimationMixer | null} animationMixer
 * @property {THREE.AnimationAction | null} idleAnimAction
 * @property {THREE.AnimationAction | null} runAnimAction
 * @property {boolean | null} lastMovingState - Tracks previous frame's movement for crossfade
 * @property {THREE.Clock} clock
 *
 * @property {Record<string, boolean>} keys - Currently pressed key codes
 * @property {'arrows' | 'wasd'} moveKeys - Keys that walk; the other set turns the camera (key-scheme.js)
 * @property {number} orbitAngle - Camera orbit angle in radians
 * @property {number} steerAngle - Where the held direction points, radians left of straight away from the camera
 * @property {number} cameraFollow - 0..1, how much the camera is following from behind rather than being steered
 * @property {number} orbitDistance - Camera distance from player
 * @property {number} orbitHeight - Camera height above player
 * @property {boolean} isPointerDown - Whether the mouse/pointer is held down
 * @property {{x: number, z: number}} moveInput - Normalized movement vector from joystick (0,0 when idle)
 * @property {boolean} isTouchDevice - Whether touch input is available
 *
 * @property {boolean} webXrSupported - immersive-vr supported (hides touch overlays when true)
 * @property {VrPovMode} vrPov - VR camera mode (third = default)
 * @property {number} headYaw - headset yaw on XZ plane (rad), updated while in XR
 * @property {number} vrComfortYaw - FP VR extra yaw from right stick (rad)
 * @property {{ x: number, z: number }} controllerMove - left stick (gamepad / XR), deadzoned
 * @property {{ x: number, z: number }} controllerLook - right stick look / orbit input
 * @property {import('three').Group | null} xrRig - parent of camera while in XR
 * @property {import('three').Group | null} xrTrackingScale - uniform scale (meters → world units) between xrRig and camera in VR
 * @property {import('three').Sprite | null} exitVrSprite - view-space exit control
 * @property {boolean} prevVrYButton - edge-detect Quest Y (left hand)
 *
 * @property {GameState} gameState
 *
 * @property {string | null} localPlayerId - Assigned by multiplayer welcome (UUID).
 * @property {'low' | 'medium' | 'high'} quality - fixed per session, set by quality.js
 * @property {THREE.Vector3} playerVel - local player velocity; set .y to launch (see launchPlayer in player.js)
 * @property {boolean} grounded - local player is standing on something
 * @property {number} moveFlags - local MOVE_FLAGS bitmask, sent with every state update
 * @property {{ pid: string, dust: number, xp: number, level: number }} wallet - server-owned
 * @property {number} tokens - what you build with, as the server last said (tokens.js)
 * @property {string} account - the name your home is kept under, or ''
 * @property {number} pingMs
 * @property {Record<string, string | null>} cosmetics - equipped item id per slot (shared/catalog.js)
 * @property {boolean} buildMode - block editor active; digit keys pick blocks
 * @property {number} dressing - share of the screen, from the bottom, that the clothes panel covers; 0 when it isn't in the way of you
 * @property {((camera: THREE.PerspectiveCamera, delta: number) => void) | null} cameraOverride - photo mode / cutscenes
 *
 * @property {boolean} localPlayerMoving - Updated each frame from movement input (for network).
 * @property {string} localPlayerName - Display name above head (trimmed from name input; initial default from constants).
 *
 * @property {Map<string, RemotePlayerRecord>} remotePlayers - Other clients (id → record).
 *
 * @property {DomRefs} dom
 */

/** @type {GameStateObject} */
export const state = {
  // Three.js core
  scene: null,
  camera: null,
  renderer: null,

  // Player
  player: null,
  playerModel: null,
  avatar: null,
  orbitPitch: 0,
  lastLookAt: 0,
  animationMixer: null,
  idleAnimAction: null,
  runAnimAction: null,
  lastMovingState: null,
  clock: new THREE.Clock(),

  // Input
  keys: {},
  moveKeys: 'arrows',
  orbitAngle: 0,
  steerAngle: 0,
  cameraFollow: 0,
  orbitDistance: CAMERA_ORBIT_DISTANCE,
  orbitHeight: CAMERA_ORBIT_HEIGHT,
  isPointerDown: false,
  moveInput: { x: 0, z: 0 },
  isTouchDevice: false,

  webXrSupported: false,
  vrPov: 'third',
  headYaw: 0,
  vrComfortYaw: 0,
  controllerMove: { x: 0, z: 0 },
  controllerLook: { x: 0, z: 0 },
  xrRig: null,
  xrTrackingScale: null,
  exitVrSprite: null,
  prevVrYButton: false,

  // Game
  gameState: 'EXPLORING',

  quality: 'medium',
  playerVel: new THREE.Vector3(),
  grounded: true,
  moveFlags: 0,
  wallet: { pid: '', dust: 0, xp: 0, level: 1 },
  tokens: 0,
  account: '',
  pingMs: 0,
  cosmetics: {},
  buildMode: false,
  dressing: 0,
  cameraOverride: null,

  localPlayerId: null,
  localPlayerMoving: false,
  localPlayerName: DEFAULT_PLAYER_NAME,
  remotePlayers: new Map(),

  // DOM refs (populated in init)
  dom: { errorToast: null },
};
