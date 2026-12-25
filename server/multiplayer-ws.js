import { randomBytes } from 'crypto';
import { WebSocketServer } from 'ws';
import { deliver } from './deliver.js';
import { openStore } from './store.js';
import { knowWhoIsHere, profileForToken, tokenKey, publicWallet, pruneProfiles, saveProfiles, levelForXp } from './profiles.js';
import { cleanAvatarUrl, clampNumber } from './sanitize.js';
import { publicName } from './names.js';
import { registerFeatures } from './features/index.js';
import { WORLD_LIMIT } from '../public/shared/land.js';


const WORLD_MIN_Y = -30;
const WORLD_MAX_Y = 400;
const STALE_MS = 45_000;
const PRUNE_INTERVAL_MS = 10_000;
const MAX_NAME_LENGTH = 20;
const MAX_PAYLOAD_BYTES = 8 * 1024;
const COMPRESS_FROM_BYTES = 8 * 1024;
/** Player positions are batched and broadcast at this rate (one message per tick, not per player). */
const SNAPSHOT_INTERVAL_MS = 50;
/** Players further apart than this (units) get each other's movement every FAR_EVERY snapshots; clients glide over the gap. */
const FAR_DISTANCE = 130;
const FAR_EVERY = 3;
/** Slow readers get snapshots skipped rather than an ever-growing send buffer. */
const MAX_BUFFERED_BYTES = 256 * 1024;
/** Per-socket budget across all message types. */
const GLOBAL_RATE = { perSecond: 45, burst: 90 };
/** A socket this far past its budget isn't lagging, it's flooding. */
const MAX_DROPPED_MESSAGES = 1_000;
/** All sockets, greeted or not. Protects memory whatever sits in front of the server. */
const MAX_SOCKETS = 1_000;
/**
 * Header the proxy in front of us writes the visitor's address into, e.g. `x-forwarded-for`.
 * Per-address limits only run when it's set: behind a TCP load balancer every player shares
 * the balancer's address, and limiting that would cap the whole world.
 */
const CLIENT_IP_HEADER = (process.env.CLIENT_IP_HEADER ?? '').toLowerCase();
/** Generous enough for a classroom behind one NAT, tight enough to stop one script filling the world. */
const MAX_SOCKETS_PER_IP = 40;
const MAX_CONNECTS_PER_IP_PER_MINUTE = 90;
const HELLO_TIMEOUT_MS = 10_000;
/** The first message is the greeting; a few that aren't are forgiven. */
const MAX_BEFORE_HELLO = 10;
/** One notice at a time, this far apart. */
const DISCORD_EVERY_MS = 5_000;
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || '';

let discordAt = 0;
function notifyDiscord(playerName, playerCount) {
  if (!DISCORD_WEBHOOK_URL || Date.now() - discordAt < DISCORD_EVERY_MS) return;
  discordAt = Date.now();
  fetch(DISCORD_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: `**${playerName}** joined the metaverse! (${playerCount} player${playerCount === 1 ? '' : 's'} online)`,
      allowed_mentions: { parse: [] },
    }),
  }).catch(() => {});
}

/**
 * @typedef {Object} Client
 * @property {string} id - per-connection id
 * @property {import('ws').WebSocket} ws
 * @property {string} name
 * @property {string} avatarUrl
 * @property {number} x
 * @property {number} y
 * @property {number} z
 * @property {number} ry
 * @property {boolean} moving
 * @property {number} flags - movement bitmask (see MOVE_FLAGS in public/modules/net.js)
 * @property {boolean} dirty - moved since the last snapshot
 * @property {number} movedAt - snapshot tick of the latest movement
 * @property {number} lastSeen
 * @property {import('./profiles.js').Profile} profile
 * @property {Map<string, { tokens: number, at: number }>} buckets
 * @property {number} dropped - messages ignored for exceeding GLOBAL_RATE
 */

/** Token bucket. Returns false when the caller should be ignored. */
function takeToken(client, key, { perSecond, burst }) {
  const now = Date.now();
  let b = client.buckets.get(key);
  if (!b) {
    b = { tokens: burst, at: now };
    client.buckets.set(key, b);
  }
  b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * perSecond);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

/** Visitor's address, or '' when it can't be known. The nearest proxy appends last; earlier entries can be forged. */
function addressOf(req) {
  if (!CLIENT_IP_HEADER) return '';
  return String(req.headers[CLIENT_IP_HEADER] ?? '').split(',').at(-1).trim();
}

/** Per-address connection limits; an unknown address ('') is always let in. */
function createDoorman() {
  /** @type {Map<string, { open: number, recent: number }>} */
  const visitors = new Map();
  setInterval(() => {
    for (const [ip, v] of visitors) {
      v.recent = 0;
      if (v.open === 0) visitors.delete(ip);
    }
  }, 60_000).unref();
  return {
    /** @returns {boolean} whether the connection may stay; pair every `true` with leave() */
    enter(ip) {
      if (!ip) return true;
      const v = visitors.get(ip) ?? { open: 0, recent: 0 };
      visitors.set(ip, v);
      v.recent++;
      if (v.open >= MAX_SOCKETS_PER_IP || v.recent > MAX_CONNECTS_PER_IP_PER_MINUTE) return false;
      v.open++;
      return true;
    },
    leave(ip) {
      const v = visitors.get(ip);
      if (v) v.open--;
    },
  };
}

/**
 * Attach multiplayer WebSocket hub to an existing HTTP server.
 * Core owns presence + movement; everything else is a plugin in ./features.
 * @param {import('http').Server} server
 */
export function attachMultiplayerWebSocket(server) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: MAX_PAYLOAD_BYTES,
    // The world and the houses in it, not the chatter. Nothing is remembered between messages, so an idle player costs no memory.
    perMessageDeflate: { threshold: COMPRESS_FROM_BYTES, serverNoContextTakeover: true, clientNoContextTakeover: true, zlibDeflateOptions: { level: 4 } },
  });

  /** @type {Map<import('ws').WebSocket, Client>} */
  const sockets = new Map();
  /** @type {Map<string, Client>} */
  const clients = new Map();
  /** @type {Map<string, { handler: (client: Client, msg: any) => void, rate: { perSecond: number, burst: number } }>} */
  const handlers = new Map();
  /** @type {Array<(client: Client, welcome: Record<string, any>) => void>} */
  const joinHooks = [];
  /** @type {Array<(client: Client) => void>} */
  const leaveHooks = [];
  /** @type {Array<(client: Client, info: Record<string, any>) => void>} */
  const presenceHooks = [];

  function send(client, obj) {
    deliver(client.ws, JSON.stringify(obj));
  }

  /**
   * @param {any} obj
   * @param {Client | null} [except]
   */
  function broadcast(obj, except = null) {
    const raw = JSON.stringify(obj);
    for (const c of clients.values()) {
      if (c !== except) deliver(c.ws, raw);
    }
  }

  /** Public description of a player, sent in `welcome.players` and `player_joined`. */
  function describe(client) {
    const info = {
      id: client.id,
      pid: client.profile.pid,
      avatarUrl: client.avatarUrl,
      name: client.name,
      level: levelForXp(client.profile.xp),
      x: client.x,
      y: client.y,
      z: client.z,
      ry: client.ry,
      flags: client.flags,
    };
    for (const hook of presenceHooks) hook(client, info);
    return info;
  }

  /** API surface handed to server/features/*.js — see docs/ARCHITECTURE.md. */
  const hub = {
    clients,
    send,
    broadcast,
    describe,
    openStore,
    saveProfiles,
    now: () => Date.now(),
    /** Handle a message type. Handlers only run after `hello`, inside a rate limit. */
    on(type, handler, rate = { perSecond: 5, burst: 10 }) {
      if (handlers.has(type)) throw new Error(`duplicate ws handler: ${type}`);
      handlers.set(type, { handler, rate });
    },
    /** Runs before `welcome` is sent; mutate `welcome` to attach initial state. */
    onJoin: (cb) => joinHooks.push(cb),
    onLeave: (cb) => leaveHooks.push(cb),
    /** Add public per-player fields (cosmetics, …) to what others see. */
    onDescribe: (cb) => presenceHooks.push(cb),
    /** Per-player, per-feature persistent object. Call saveProfiles() after mutating. */
    ext(client, feature, defaults = {}) {
      const ext = client.profile.ext;
      if (!ext[feature]) ext[feature] = structuredClone(defaults);
      return ext[feature];
    },
    /** Pay a player. The only way dust/xp should ever go up. */
    grant(client, { dust = 0, xp = 0, reason = '' }) {
      const before = levelForXp(client.profile.xp);
      client.profile.dust += Math.max(0, Math.floor(dust));
      client.profile.xp += Math.max(0, Math.floor(xp));
      const level = levelForXp(client.profile.xp);
      saveProfiles();
      send(client, {
        type: 'reward', dust, xp, reason, levelUp: level > before, wallet: publicWallet(client.profile),
      });
      if (level > before) broadcast({ type: 'player_level', id: client.id, name: client.name, level });
    },
    /** @returns {boolean} false when the player can't afford it */
    spend(client, dust) {
      if (!(dust >= 0) || client.profile.dust < dust) return false;
      client.profile.dust -= dust;
      saveProfiles();
      send(client, { type: 'wallet', wallet: publicWallet(client.profile) });
      return true;
    },
    /** setInterval that can't take the process down. */
    every(ms, cb) {
      setInterval(() => {
        try {
          cb();
        } catch (err) {
          console.error('[ws] tick failed:', err);
        }
      }, ms).unref();
    },
  };

  function removeClient(ws, reason) {
    const client = sockets.get(ws);
    if (!client) return;
    sockets.delete(ws);
    clients.delete(client.id);
    client.profile.lastSeen = Date.now();
    saveProfiles();
    for (const hook of leaveHooks) {
      try {
        hook(client);
      } catch (err) {
        console.error('[ws] leave hook failed:', err);
      }
    }
    broadcast({ type: 'player_left', id: client.id });
    if (reason) console.warn('[ws] client removed:', client.id, reason);
  }

  hub.every(PRUNE_INTERVAL_MS, () => {
    const now = Date.now();
    for (const [ws, client] of sockets) {
      if (now - client.lastSeen > STALE_MS) {
        ws.close(4000, 'stale');
        removeClient(ws, 'stale');
      }
    }
  });
  hub.every(6 * 3_600_000, () => pruneProfiles());
  knowWhoIsHere(() => new Set([...clients.values()].map((c) => c.profile)));

  /** Short, because every snapshot repeats it for everyone. */
  function newClientId() {
    for (;;) {
      const id = randomBytes(4).toString('base64url');
      if (!clients.has(id)) return id;
    }
  }

  let tick = 0;
  hub.every(SNAPSHOT_INTERVAL_MS, () => {
    tick++;
    /** @type {{ c: Client, raw: string, near: boolean, far: boolean }[]} */
    const moved = [];
    let i = 0;
    for (const c of clients.values()) {
      if (c.dirty) c.movedAt = tick;
      const near = c.dirty;
      // Staggered, so far-away updates don't all land in the same snapshot. The window
      // covers the skipped ones: someone who just stopped still gets their last step sent.
      const far = (tick + i++) % FAR_EVERY === 0 && tick - c.movedAt < FAR_EVERY;
      c.dirty = false;
      if (!near && !far) continue;
      const entry = [c.id, +c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2), +c.ry.toFixed(2), c.moving ? 1 : 0, c.flags];
      moved.push({ c, raw: JSON.stringify(entry), near, far });
    }
    if (!moved.length) return;
    for (const to of clients.values()) {
      if (to.ws.readyState !== 1 || to.ws.bufferedAmount >= MAX_BUFFERED_BYTES) continue;
      const seen = [];
      for (const { c, raw, near, far } of moved) {
        if (c === to) continue;
        const isNear = (c.x - to.x) ** 2 + (c.z - to.z) ** 2 < FAR_DISTANCE ** 2;
        if (isNear ? near : far) seen.push(raw);
      }
      if (seen.length) to.ws.send(`{"type":"snap","p":[${seen.join()}]}`);
    }
  });

  // ── Core message types ──────────────────────────────────────

  hub.on('ping', (client) => send(client, { type: 'pong', t: Date.now() }), { perSecond: 2, burst: 5 });

  hub.on('state', (client, msg) => {
    client.x = clampNumber(msg.x, -WORLD_LIMIT, WORLD_LIMIT);
    client.y = clampNumber(msg.y, WORLD_MIN_Y, WORLD_MAX_Y);
    client.z = clampNumber(msg.z, -WORLD_LIMIT, WORLD_LIMIT);
    client.ry = clampNumber(msg.ry, -1e4, 1e4);
    client.moving = Boolean(msg.moving);
    client.flags = clampNumber(msg.flags, 0, 0xffff) | 0;
    client.dirty = true;
  }, { perSecond: 25, burst: 40 });

  hub.on('avatar', (client, msg) => {
    client.avatarUrl = cleanAvatarUrl(msg.avatarUrl);
    broadcast({ type: 'player_avatar', id: client.id, avatarUrl: client.avatarUrl }, client);
  }, { perSecond: 1, burst: 5 });

  hub.on('name', (client, msg) => {
    const name = publicName(msg.name, MAX_NAME_LENGTH);
    send(client, { type: 'named', ok: name !== null, name: name ?? client.name });
    if (name === null) return;
    client.name = name;
    client.profile.name = client.name;
    saveProfiles();
    broadcast({ type: 'player_name', id: client.id, name: client.name }, client);
  }, { perSecond: 2, burst: 5 });

  registerFeatures(hub);

  // ── Connections ─────────────────────────────────────────────

  function handleHello(ws, msg) {
    const profile = profileForToken(msg.token);
    // A name the browser made up just now never replaces the one they went by.
    const asked = publicName((msg.madeUp === true && profile.name) || msg.name, MAX_NAME_LENGTH);
    // Refused: whoever they were last time, if that still passes.
    const name = asked ?? publicName(profile.name, MAX_NAME_LENGTH) ?? '';
    /** @type {Client} */
    const client = {
      id: newClientId(),
      ws,
      name,
      avatarUrl: cleanAvatarUrl(msg.avatarUrl),
      x: 0,
      y: 0,
      z: 100,
      ry: Math.PI,
      moving: false,
      flags: 0,
      dirty: false,
      lastSeen: Date.now(),
      profile,
      /** The browser's secret. Never send or log it. */
      token: typeof msg.token === 'string' ? msg.token : '',
      profileKey: tokenKey(msg.token),
      buckets: new Map(),
      dropped: 0,
      movedAt: 0,
    };
    profile.name = asked === null ? name : name || profile.name;

    const welcome = {
      type: 'welcome',
      id: client.id,
      t: Date.now(),
      name,
      wallet: publicWallet(profile),
      players: [...clients.values()].map(describe),
    };
    // Join hooks may stamp lastSeen-dependent state (streaks), so update it after them.
    for (const hook of joinHooks) hook(client, welcome);
    profile.lastSeen = Date.now();
    saveProfiles();

    sockets.set(ws, client);
    clients.set(client.id, client);
    send(client, welcome);
    if (asked === null) send(client, { type: 'named', ok: false, name });
    broadcast({ type: 'player_joined', ...describe(client) }, client);
    notifyDiscord(name || 'Anonymous', clients.size);
  }

  const doorman = createDoorman();

  wss.on('connection', (ws, req) => {
    ws.on('error', () => ws.terminate());
    const ip = addressOf(req);
    if (wss.clients.size > MAX_SOCKETS || !doorman.enter(ip)) {
      ws.close(4001, 'too many connections');
      return;
    }
    const helloTimer = setTimeout(() => ws.close(4002, 'no hello'), HELLO_TIMEOUT_MS);

    let strays = 0;
    ws.on('message', (data) => {
      const client = sockets.get(ws);
      // Counted before it is read, so rubbish costs whoever sends it the same as sense.
      if (!client && ++strays > MAX_BEFORE_HELLO) return void ws.terminate();
      if (client && !takeToken(client, '*', GLOBAL_RATE)) {
        client.lastSeen = Date.now();
        if (++client.dropped > MAX_DROPPED_MESSAGES) ws.close(4003, 'flooding');
        return;
      }
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      try {
        if (!client) {
          if (msg.type !== 'hello') return;
          clearTimeout(helloTimer);
          handleHello(ws, msg);
          return;
        }
        client.lastSeen = Date.now();
        const entry = handlers.get(msg.type);
        if (!entry || !takeToken(client, msg.type, entry.rate)) return;
        entry.handler(client, msg);
      } catch (err) {
        console.error('[ws] handler failed:', msg.type, err);
      }
    });

    ws.on('close', () => {
      clearTimeout(helloTimer);
      doorman.leave(ip);
      removeClient(ws);
    });
  });

  return hub;
}
