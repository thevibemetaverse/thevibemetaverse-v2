/**
 * Tunable game constants. Centralised here so agents and developers can
 * adjust game feel without hunting through individual modules.
 */

// -- Player --
export const PLAYER_MOVE_SPEED = 32;        // units per second
/**
 * Player starts at this +Z — the far (+Z) end of the open spawn area; hub row stays toward −Z.
 */
export const PLAYER_SPAWN_Z = 100;
/** Initial local player Y rotation (rad); π faces the opposite heading from the former default. */
export const PLAYER_SPAWN_YAW = Math.PI;
export const PLAYER_WORLD_LIMIT = 400;      // clamp position to ±limit (server clamps at 420)
export const PLAYER_TARGET_HEIGHT = 10.0;   // avatar scale target (units)
/**
 * Per-avatar animation time scale overrides. Keys are model paths (must match the
 * paths used in character.js). Avatars not listed here default to timeScale 1.
 * @type {Record<string, { idle?: number, locomotion?: number }>}
 */
export const AVATAR_ANIM_OVERRIDES = {
  'assets/models/hare_animated.glb': { idle: 1.2, locomotion: 1.2 },
};

export const DEFAULT_PLAYER_NAME = 'metaverse-explorer';

// -- Camera --
export const CAMERA_FOV = 60;
export const CAMERA_NEAR = 0.1;
export const CAMERA_FAR = 2400;
export const CAMERA_ORBIT_DISTANCE = 28;
export const CAMERA_ORBIT_HEIGHT = 12;
export const CAMERA_LOOK_Y_WITH_MODEL = 4.0;
export const CAMERA_LOOK_Y_WITHOUT_MODEL = 2.0;
export const CAMERA_ORBIT_SENSITIVITY = 0.006; // radians per pixel of mouse movement
export const CAMERA_ORBIT_SENSITIVITY_TOUCH = 0.012; // radians per pixel of touch drag

// -- World --
export const GROUND_SIZE = 800;
export const SKY_RADIUS = 1800;
export const FOG_DENSITY = 0.0022;
export const TREE_COUNT = 30;
export const TREE_MIN_DIST = 40;
export const TREE_MAX_DIST = 250;
export const TREE_CLEARANCE = 10;           // min distance between trees (larger for bigger trees)

/**
 * Named places. Procedural scatter (trees, grass, hills, portals) keeps out of
 * these, so check here before putting anything new on the ground.
 * Circles are {x, z, r}; NEIGHBORHOOD is a rectangle (half extents).
 */
export const ZONES = Object.freeze({
  /** Paved hub straight ahead of spawn. */
  PLAZA: { x: 0, z: 48, r: 26 },
  /** Swimmable fishing lake with a dock. */
  LAKE: { x: -165, z: 95, r: 48 },
  /** Dance floor + stage, right of spawn. */
  PULSE: { x: 66, z: 102, r: 20 },
  /** Sky Race start gate, left of spawn. */
  RACE: { x: -52, z: 92, r: 12 },
  /** Player-built homes. */
  NEIGHBORHOOD: { x: 170, z: 60, halfX: 80, halfZ: 62 },
});
/** Island coastline; ocean beyond. */
export const ISLAND_RADIUS = 310;
export const SEA_LEVEL = -4;
/** Lake surface height (lake bed is lower). */
export const LAKE_LEVEL = -1;

// -- Time --
/** Real milliseconds for a full day/night cycle. */
export const DAY_LENGTH_MS = 20 * 60_000;

/** Trees avoid this radius around world origin (0,0,0); ring of trees sits outside this disk. */
export const TREE_CENTER_CLEAR_RADIUS = 110;

// -- Portals --
/** Added to every portal world X (row, Pieter torus, return torus). */
export const PORTAL_GLOBAL_X_OFFSET = -25;
/**
 * Extra world X for all portals (scatter + toruses). At default orbit the camera sits
 * on +Z and looks toward −Z; −X is left on screen. Negative values shift portals left.
 */
export const PORTAL_VIEW_LEFT_BIAS_X = -45;
export const PORTAL_ROW_Z = -31.5;
/** Horizontal gap between portal slots (wider = clearer of avatar arms in T-pose). */
export const PORTAL_ROW_SPACING = 40;
/** Shift the whole row in +X (negative = left on screen) so the right portal clears the Jam widget. */
export const PORTAL_ROW_OFFSET_X = -5;
/** Extra +X on the Pieter torus only (pushes it further right vs the shader row). */
export const PORTAL_PIETER_TORUS_EXTRA_X = 12;
/**
 * Horizontal (XZ) distance: show “Entering…” when this close on the ground plane.
 * (Portal groups sit above the player in Y — 3D distance would ignore these knobs.)
 */
export const PORTAL_PROXIMITY_DIST = 5;
/** Horizontal (XZ) distance: registry portals navigate when closer than this. */
export const PORTAL_ENTER_DIST = 4.8;
/** Horizontal (XZ) distance: Pieter torus + custom ref portal navigate when closer than this. */
export const PORTAL_CUSTOM_REF_ENTER_DIST = 1.5;
/** World Y for portal groups; slightly raised so rings sit above shoulder height after mesh offset × scale. */
export const PORTAL_PIETER_ELEVATION_Y = 4.9;
/** Extra label height above the top of a replacement GLB portal model (fraction of model height). */
export const PORTAL_LABEL_Y_OFFSET_RATIO = 0.25;
/**
 * Extra scale on the title sprite after swapping in portal-v2.glb (the arch reads much larger than the
 * procedural disk the label was authored for).
 */
export const PORTAL_GLB_LABEL_SCALE = 2.25;
/** World +X for the green Pieter / Vibeverse torus (right flank; see PORTAL_ROW_OFFSET_X). */
export const PORTAL_PIETER_X = 70;
/**
 * Euler rotation for the Pieter torus (degrees [x, y, z]). Used instead of lookAt
 * so placement matches authored values from the portal editor.
 */
export const PORTAL_PIETER_ROTATION_DEG = [0, 24.9, 0];
/**
 * Custom return portal (?portal): offset along +Z from {@link PLAYER_SPAWN_Z} (player faces −Z).
 * Kept moderate so the torus stays reachable without a long walk; still on the camera side of spawn.
 */
export const PORTAL_RETURN_BEHIND_SPAWN = 20;
/** World Z for the red return torus — derived so it tracks spawn. */
export const PORTAL_RETURN_Z = PLAYER_SPAWN_Z + PORTAL_RETURN_BEHIND_SPAWN;
/** Scale applied to registry portal groups after scatter placement. */
export const PORTAL_SCALE = 1;
/** Half-width (±X) of the scatter band from spawn. */
export const PORTAL_SCATTER_HALF_WIDTH = 95;
/** Nearest −Z offset (distance in front of spawn) for scatter placement. */
export const PORTAL_SCATTER_FRONT_MIN = 45;
/** Farthest −Z offset for scatter placement. */
export const PORTAL_SCATTER_FRONT_MAX = 135;
/** Minimum horizontal (XZ) distance between placed portal centers. */
export const PORTAL_SCATTER_MIN_SEPARATION = 34;
/**
 * Opacity applied to the inner disk of every portal model (the mesh whose name
 * contains "Surface"). Forced in code because portal GLBs ship with their disk
 * material set to opaque — `applyPortalSurfaceOpacity` flips it to transparent.
 */
export const PORTAL_SURFACE_OPACITY = 0.7;

/**
 * Manual world placement for registry portals, keyed by `portals.json` slug.
 * Applied after seeded scatter: each listed slug replaces position / rotation /
 * scale for that portal only. Slugs omitted here keep scatter + {@link PORTAL_SCALE}.
 * Rotation is degrees [x, y, z].
 *
 * @typedef {Object} RegistryPortalManualPlacement
 * @property {[number, number, number]} [position]
 * @property {[number, number, number]} [rotation]
 * @property {number} [scale]
 * @property {string} [modelPath] - GLB for this portal (e.g. assets/models/portal_tan.glb)
 *
 * @type {Record<string, RegistryPortalManualPlacement>}
 */
export const REGISTRY_PORTAL_MANUAL_PLACEMENTS = {
  'astroxite-com': {
    position: [73.5, 4.9, 9],
    rotation: [0, -36.87, 0],
    modelPath: 'assets/models/portal_grey.glb',
  },
  'deatharena-fun': {
    position: [-49.73, 4.9, 35.39],
    rotation: [0, 45, 0],
  },
  'flight-tarmizi-id': {
    position: [-101, 5, -13.83],
    rotation: [0, 65, 0],
  },
  'krunker-io': {
    position: [-116, 4.9, 12.7],
    rotation: [0, 56.77, 0],
    modelPath: 'assets/models/portal_grey.glb',
  },
  'motel-floorsjs-com': {
    position: [68.5, 4.9, -24.36],
    rotation: [0, -45, 0],
  },
  'synthwave-grid-bounce': {
    position: [-33, 4.9, -3.26],
    rotation: [0, 40, 0],
    modelPath: 'assets/models/portal_tan.glb',
  },
};

// -- Renderer --
export const MAX_PIXEL_RATIO = 2;
export const TONE_MAPPING_EXPOSURE = 1.1;
export const SHADOW_MAP_SIZE = 2048;
export const SUN_INTENSITY = 1.0;
export const SUN_POSITION = [50, 40, 30];
export const AMBIENT_INTENSITY = 0.55;
export const HEMI_INTENSITY = 0.65;
export const SHADOW_RADIUS = 4;
export const SHADOW_NORMAL_BIAS = 0.02;

// -- WebXR / gamepad --
/** Ignore stick noise below this magnitude (0–1). */
export const GAMEPAD_STICK_DEADZONE = 0.16;
/** Looser deadzone while in WebXR (Quest thumbsticks can be subtle). */
export const VR_GAMEPAD_STICK_DEADZONE = 0.08;
/** Right stick orbit / comfort-turn (rad/s at full deflection). */
export const GAMEPAD_ORBIT_SPEED = 2.2;
/** First-person VR: right-stick yaw rate (rad/s) for comfort turning. */
export const VR_FP_COMFORT_YAW_SPEED = 2.0;
/** Height of XR rig pivot above ground (feet = player Y). */
export const XR_RIG_FOOT_OFFSET_Y = 0.05;
/**
 * WebXR poses are in meters (~1.65 m standing eye height). Avatars use {@link PLAYER_TARGET_HEIGHT}
 * world units tall — without scaling, the player feels tiny next to the environment.
 */
export const XR_METERS_TO_WORLD = PLAYER_TARGET_HEIGHT / 1.65;
/** Third-person XR: camera rig uses same orbit radii as desktop (world space). */
export const XR_THIRD_PERSON_ORBIT_DISTANCE = CAMERA_ORBIT_DISTANCE;
export const XR_THIRD_PERSON_ORBIT_HEIGHT = CAMERA_ORBIT_HEIGHT;

// -- Animation --
export const MAX_DELTA = 0.1;               // clamp frame delta to prevent physics jumps

// -- Multiplayer --
/** Minimum ms between network position updates (client send). */
export const MULTIPLAYER_SEND_INTERVAL_MS = 50;
/** Higher = snappier remote position catch-up (exponential lerp factor). */
export const MULTIPLAYER_REMOTE_LERP = 18;
