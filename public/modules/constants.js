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
export const PLAYER_WORLD_LIMIT = 5990;     // clamp position to ±limit (server: WORLD_LIMIT in shared/land.js)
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

// -- Broadcast (the T-pose) --
/** Seconds of holding the pose before the signal lands. */
export const BROADCAST_SECONDS = 1.7;
/** Two people this close, arms out, are touching fingertips. */
export const FINGERTIP_REACH = 11.5;

// -- Camera --
export const CAMERA_FOV = 60;
export const CAMERA_NEAR = 0.1;
export const CAMERA_FAR = 6000;
export const CAMERA_ORBIT_DISTANCE = 28;
export const CAMERA_ORBIT_HEIGHT = 12;
export const CAMERA_LOOK_Y_WITH_MODEL = 4.0;
export const CAMERA_LOOK_Y_WITHOUT_MODEL = 2.0;
export const CAMERA_ORBIT_SENSITIVITY = 0.006; // radians per pixel of mouse movement
export const CAMERA_ORBIT_SENSITIVITY_TOUCH = 0.012; // radians per pixel of touch drag

// -- World --
export const FOG_DENSITY = 0.0022;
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

// -- Portals --
/** Added to every portal world X (row, Pieter torus, return torus). */
export const PORTAL_GLOBAL_X_OFFSET = -25;
/**
 * Extra world X for all portals (scatter + toruses). At default orbit the camera sits
 * on +Z and looks toward −Z; −X is left on screen. Negative values shift portals left.
 */
export const PORTAL_VIEW_LEFT_BIAS_X = -45;
/** The portals keep to themselves, south of the plaza and out of the famous view. */
export const PORTAL_ROW_Z = 214;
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
/** Portals ignore players further than this above or below them (gliders, sky islands). */
export const PORTAL_MAX_HEIGHT_DIFF = 14;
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
/** Nearest −Z offset from spawn for scatter placement; negative is behind it, to the south. */
export const PORTAL_SCATTER_FRONT_MIN = -150;
/** Farthest −Z offset for scatter placement. */
export const PORTAL_SCATTER_FRONT_MAX = -60;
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

// -- Land --
/** Far end of the lake pier, deck height. The pier runs from the shore (x -114) toward -X. */
export const DOCK_POSITION = Object.freeze({ x: -138, y: 0.6, z: 95 });
/**
 * Bounce pads on the plaza rim, aimed up and out: position plus launch velocity.
 * @type {ReadonlyArray<{ x: number, z: number, vx: number, vy: number, vz: number }>}
 */
export const BOUNCE_PADS = Object.freeze([
  { x: -20.8, z: 45.1, vx: -14, vy: 100, vz: -8 },
  { x: 15, z: 33, vx: 10, vy: 100, vz: -14 },
]);
export const BOUNCE_PAD_RADIUS = 2.8;
/** Trees per quality tier (ez-tree variants, instanced). */
export const TREE_COUNT_BY_QUALITY = Object.freeze({ low: 34, medium: 58, high: 76 });

// -- Neighborhood plots --
export const PLOTS = Object.freeze({
  COLS: 5,
  ROWS: 4,
  /** World units per block. */
  CELL: 2,
  /** Blocks per side, and blocks high. */
  SIZE: 12,
  HEIGHT: 20,
  MAX_BLOCKS: 1500,
  MAX_BUILDERS: 8,
  /** Plot centre spacing along x. */
  PITCH_X: 30,
  /** Row centres along z. Rows face each other across two streets. */
  ROW_Z: Object.freeze([12, 46, 74, 108]),
  STREET_Z: Object.freeze([29, 91]),
  STREET_WIDTH: 10,
  /** How far outside your plot you can stand and still build on it. */
  BUILD_REACH: 26,
  MAILBOX_RADIUS: 5.5,
  /** Heights the builder can hover at, and how fast. */
  LIFT_MAX: 44,
  LIFT_SPEED: 20,
});

// -- Social: names, chat bubbles, lanterns --
/** Names and speech bubbles start fading at the first distance and are gone at the second. */
export const LABEL_FADE_START = 110;
export const LABEL_FADE_END = 160;
/** Labels scale with distance so they stay readable far away and don't fill the screen up close. */
export const LABEL_MIN_GROWTH = 0.5;
export const LABEL_MAX_GROWTH = 2.4;
export const BUBBLE_SECONDS = 6;
/** How close another player must be for the "High five" prompt. */
export const HIGHFIVE_RADIUS = 9;
/** Wish lantern stand at the plaza edge (server checks the same spot in features/lanterns.js). */
export const LANTERN_STAND = Object.freeze({ x: -20, z: 60, yaw: 0.35 });
/** Seconds a new lantern takes to climb from someone's hands to its drifting path. */
export const LANTERN_RISE_SECONDS = 18;
/** Plain, wordless lanterns top the sky up to this many while there are few wishes. */
export const LANTERN_SKY_COUNT = 110;
/** Lanterns this close to the player show their wish. */
export const LANTERN_READ_DIST = 16;

// -- Movement (player controller) --
export const PLAYER_SPRINT_SPEED = 55;
export const GRAVITY = 90;                  // units/s²
/** Falling and cut-short jumps pull harder, so jumps feel crisp rather than floaty. */
export const FALL_GRAVITY_SCALE = 1.35;
export const JUMP_CUT_GRAVITY_SCALE = 2.3;
export const MAX_FALL_SPEED = 130;
export const JUMP_SPEED = 42.5;             // apex ≈ 10 units
export const DOUBLE_JUMP_SPEED = 38;        // apex ≈ 18 units in total
export const COYOTE_TIME = 0.11;            // s after leaving a ledge that a jump still counts
export const JUMP_BUFFER_TIME = 0.13;       // s before landing that a jump press is remembered
export const GROUND_ACCEL = 260;
export const GROUND_FRICTION = 11;          // 1/s
export const AIR_ACCEL = 75;
export const AIR_DRAG = 0.55;               // 1/s with no input, so launches carry
/** Longest physics step; longer frames are split, so 20 fps and 144 fps play the same. */
export const PHYSICS_STEP = 1 / 90;
export const PLAYER_RADIUS = 1.6;
export const PLAYER_CEILING = 385;
export const PLAYER_KILL_Y = -40;

export const GLIDE_CRUISE_SPEED = 50;
export const GLIDE_IDLE_SPEED = 42;
export const GLIDE_SINK = 6;
export const GLIDE_DIVE_SINK = 34;
export const GLIDE_MAX_SPEED = 96;
export const GLIDE_DIVE_ACCEL = 30;
export const GLIDE_TURN_RATE = 1.9;         // rad/s
/** Pulling up: climb speed gained per unit of speed above stall, and the speed it costs. */
export const GLIDE_CLIMB_PER_SPEED = 0.42;
export const GLIDE_CLIMB_DRAG = 34;
export const GLIDE_STALL_SPEED = 30;
export const GLIDE_MIN_CLEARANCE = 3.5;

export const BOARD_SPEED = 85;
export const BOARD_ACCEL = 95;
export const BOARD_BRAKE = 130;
export const BOARD_COAST = 1.3;             // 1/s
export const BOARD_TURN_RATE = 3.1;         // rad/s
/** How fast sideways slip dies; lower drifts more. */
export const BOARD_GRIP = 5.5;              // 1/s
export const BOARD_HOVER = 1.7;

export const SWIM_SPEED = 19;
export const SWIM_SPRINT_SPEED = 31;
export const SWIM_ACCEL = 60;
/** Feet sit this far below the waterline while floating. */
export const SWIM_DRAFT = 7.1;
export const SWIM_LEAP_SPEED = 40;

/** Extra local movement bit next to MOVE_FLAGS in net.js: set briefly after a double jump. */
export const MOVE_FLAG_FLIP = 64;

// -- Camera feel --
export const CAMERA_PITCH_DEFAULT = 0.08;
/** Aim this far above the player, so sky and skyline fill the frame and the player stands in its lower third. */
export const CAMERA_SKY_TILT = 0.17;
export const CAMERA_PITCH_MIN = -0.55;
export const CAMERA_PITCH_MAX = 1.35;
export const CAMERA_LOOK_HEIGHT = 6.4;
export const CAMERA_MIN_DISTANCE = 9;
export const CAMERA_MAX_DISTANCE = 75;
export const CAMERA_GROUND_CLEARANCE = 3.4; // clears the grass
/** Seconds after a manual look before the camera drifts back behind you. */
export const CAMERA_AUTO_FOLLOW_DELAY = 1.1;

// -- Remote players --
/** Others are drawn this far in the past, so there are always two samples to blend between. */
export const REMOTE_INTERP_DELAY_MS = 110;

// -- Sky & light --
/** Resolution of the shared tiling noise texture behind clouds, aurora and Milky Way. */
export const SKY_NOISE_SIZE = 256;
/** Real seconds for the stars to wheel once around the pole. */
export const STAR_TURN_SECONDS = 2400;
/** Texture reads per aurora pixel. */
export const AURORA_STEPS = 16;
export const AURORA_STEPS_LOW = 9;
/** Seconds between shooting stars, and how long each one lasts. */
export const METEOR_MIN_GAP = 6;
export const METEOR_MAX_GAP = 18;
export const METEOR_DURATION = 0.9;
/** Half-width of the square around the player that receives shadows. */
export const SHADOW_RANGE = 85;
export const SHADOW_RANGE_LOW = 60;
/** How far toward the sun the shadow camera sits; also sets its depth range. */
export const SHADOW_DISTANCE = 220;
/** The key light never sits lower than this (sine of elevation), so the ground keeps some light at sunset. */
export const KEY_LIGHT_MIN_ELEVATION = 0.32;
/** Radians the sun travels before the shadow camera follows; small steps hide edge crawl. */
export const KEY_LIGHT_STEP = 0.004;
/** Time-of-day change that triggers a fresh reflection map. */
export const REFLECTION_PHASE_STEP = 0.04;
/** Share of the fog that burns off when the sun is overhead, for long clear views. */
export const NOON_FOG_THINNING = 0.35;
export const BLOOM_STRENGTH = 0.34;
export const BLOOM_RADIUS = 0.7;
/** Brightest channel, scene-linear. Glow ramps in from here to 1.7 times this. */
export const BLOOM_THRESHOLD = 1.15;

// -- Sound --
export const AUDIO_MASTER_VOLUME = 0.9;
/** How far ahead notes are scheduled; longer survives worse frame drops. */
export const AUDIO_LOOKAHEAD_S = 0.4;
export const AUDIO_MAX_VOICES = 26;
/** Camera distance within which positioned sounds play at full level (the player is ~30 away). */
export const AUDIO_FULL_VOLUME_DIST = 34;
/** From this far out you start to hear the Pulse, muffled. */
export const PULSE_AUDIBLE_DIST = 88;

// -- The Pulse --
/** Height of the dance platform. */
export const PULSE_FLOOR_Y = 0.7;
/** Radius of the round LED floor. */
export const PULSE_LED_RADIUS = 14.6;
/** Walk-on piano: a ring segment on the side facing spawn. */
export const PIANO_KEYS = 15;
export const PIANO_INNER_R = 15.2;
export const PIANO_OUTER_R = 20.4;
/** Half the angle the keyboard spans, centred on −X. */
export const PIANO_HALF_ANGLE = 1.02;
/** Players the floor can react to at once. */
export const PULSE_MAX_DANCERS = 16;

// -- Fishing --
/** Furthest a player can stand from the shoreline and still cast. */
export const FISHING_REACH = 9;
/** How far out the bobber lands. */
export const FISHING_CAST_DIST = 24;
/** Walking this far from the casting spot reels in. */
export const FISHING_CANCEL_DIST = 2.5;
/** Other people's rods drawn at once. */
export const FISHING_REMOTE_RIGS = 6;

// -- Sky islands (layout: public/shared/sky.js) --
/** Launch pads: springy radius, height of the surface, and how far above the target the throw peaks. */
export const PAD_RADIUS = 5.4;
export const PAD_TOP = 1.35;
export const PAD_APEX_CLEARANCE = 16;
/** How firmly a thrown player is held to the arc, against their own steering (1/s). */
export const PAD_GUIDANCE = 7;
/** Updraft climb speed, and climb speed with a glider open (units/s). */
export const UPDRAFT_RISE = 46;
export const UPDRAFT_RISE_GLIDING = 60;
/** Upward push inside an updraft (units/s²); has to beat gravity comfortably. */
export const UPDRAFT_LIFT = 320;
/** Drift toward the middle of the column when not steering (1/s). */
export const UPDRAFT_CENTERING = 1.4;
/** Sideways drag inside a column (1/s), until this far below its top. */
export const UPDRAFT_DRAG = 3.4;
export const UPDRAFT_RELEASE = 12;

// -- Progression: stardust and cosmetics --
export const STARDUST = Object.freeze({
  SIZE: 1.9,
  /** Motes start flying to you from this far; must stay under MOTE_REACH in shared/motes.js. */
  MAGNET_RADIUS: 10,
  FLIGHT_SECONDS: 0.3,
  /** Pickups closer together than this climb the scale. */
  COMBO_MS: 1800,
  CHEST_HEIGHT: 4.5,
  /** Look for the ground from above the tallest hill but below the lowest island. */
  GROUND_PROBE_Y: 40,
  /** How long a refused mote stays away before you can try again. */
  RETRY_MS: 6000,
});
export const COSMETICS = Object.freeze({
  /** Other players' pets, auras and trails are only simulated this close to the camera. */
  PET_DISTANCE: 150,
  TRAIL_DISTANCE: 110,
  /** Wardrobe: where the camera swings to show you your own face. */
  MIRROR_DISTANCE: 21,
  /** Portrait phones only have the top half of the screen left. */
  MIRROR_DISTANCE_PORTRAIT: 27,
  MIRROR_SECONDS: 0.7,
});

// -- Sky Race (course and rules: public/shared/race-course.js) --
/** Extra forgiveness around a ring when checking whether it was flown through. */
export const RACE_RING_GRACE = 1.5;
/** The course previews itself when you are this close to the gate. */
export const RACE_PREVIEW_DIST = 34;
/** Straying this far from the next ring ends the run. */
export const RACE_LOST_DIST = 420;
/** How long the result card stays up. */
export const RACE_RESULT_MS = 14_000;
/** HUD clock refresh; the race itself is timed by the server. */
export const RACE_CLOCK_MS = 90;
