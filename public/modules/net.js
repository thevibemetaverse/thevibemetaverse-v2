// @ts-check
import { state } from './state.js';
import { emit } from './bus.js';

/**
 * WebSocket transport: connection lifecycle, message routing, shared clock and
 * login-free identity. Feature modules use `sendNet` / `onNet` and never touch
 * the socket. Player presence lives in multiplayer.js.
 */

/** Movement bitmask carried in every state update (server relays it verbatim). */
export const MOVE_FLAGS = Object.freeze({
  AIRBORNE: 1,
  GLIDING: 2,
  SPRINTING: 4,
  BOARDING: 8,
  SWIMMING: 16,
  RIDING: 32,
});

const TOKEN_KEY = 'vibe:token';
/** The same token as a cookie the server sets (server.js). Safari empties localStorage after a week away; it leaves this alone. */
const TOKEN_COOKIE = /(?:^|; )vibe_token=([\w-]{16,64})(?:;|$)/;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;
const PING_INTERVAL_MS = 15_000;

/** @type {WebSocket | null} */
let ws = null;
/** @type {Map<string, Set<(msg: any) => void>>} */
const handlers = new Map();
let clockOffset = 0;
let reconnectDelay = RECONNECT_MIN_MS;
let reconnectMax = RECONNECT_MAX_MS;
/** While we know the server is coming back soon, never wait longer than this between tries. @param {number} ms */
export const retryWithin = (ms) => { reconnectMax = ms; };
/** @type {ReturnType<typeof setTimeout> | null} */
let reconnectTimer = null;
/** @type {() => Record<string, any>} */
let helloPayload = () => ({});

/** The secret this browser was given on an earlier visit, or ''. */
function keptToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || (TOKEN_COOKIE.exec(document.cookie)?.[1] ?? '');
  } catch {
    return '';
  }
}

/** Whether this browser has been here before. Whose home it opens, only the server knows. */
export const beenHere = keptToken() !== '';

/** Random secret that makes a returning visitor the same person — no login needed. */
function getToken() {
  try {
    let t = keptToken();
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else {
      const bytes = crypto.getRandomValues(new Uint8Array(20));
      t = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(TOKEN_KEY, t);
    }
    return t;
  } catch {
    return ''; // storage blocked: play as a guest
  }
}

let remembered = false;
/** Have the server keep the token in a cookie too, once a visit, so its year starts again. */
function rememberToken() {
  const token = getToken();
  if (remembered || !token) return;
  remembered = true;
  fetch('/remember', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }).catch(() => {});
}

/** Epoch ms, agreed on by every client. Drive all shared-world motion from this. */
export function serverNow() {
  return Date.now() + clockOffset;
}

export function isConnected() {
  return ws?.readyState === WebSocket.OPEN && state.localPlayerId != null;
}

/** @param {{ type: string, [k: string]: any }} msg @returns {boolean} whether it was sent */
export function sendNet(msg) {
  if (!isConnected()) return false;
  /** @type {WebSocket} */ (ws).send(JSON.stringify(msg));
  return true;
}

/**
 * Subscribe to a server message type. Subscribe during init, before the socket opens.
 * @param {string} type
 * @param {(msg: any) => void} cb
 */
export function onNet(type, cb) {
  let set = handlers.get(type);
  if (!set) handlers.set(type, (set = new Set()));
  set.add(cb);
}

/** Mirrors levelForXp in server/profiles.js. @param {number} xp */
export function levelForXp(xp) {
  return Math.floor((1 + Math.sqrt(1 + xp / 15)) / 2);
}

/** Total xp at which a level starts. @param {number} level */
export function xpForLevel(level) {
  return 60 * level * (level - 1);
}

/** @param {{ pid: string, dust: number, xp: number, level: number } | undefined} wallet */
function applyWallet(wallet) {
  if (!wallet) return;
  Object.assign(state.wallet, wallet);
  emit('wallet', state.wallet);
}

/** @param {string} raw */
function handleMessage(raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  if (typeof msg?.type !== 'string') return;

  if (msg.type === 'welcome') {
    clockOffset = Number(msg.t) - Date.now();
    state.localPlayerId = msg.id;
    reconnectDelay = RECONNECT_MIN_MS;
    applyWallet(msg.wallet);
  } else if (msg.type === 'pong' && pingSentAt) {
    const rtt = performance.now() - pingSentAt;
    const next = Number(msg.t) + rtt / 2 - Date.now();
    // Ease small corrections so shared motion (whale, day cycle) never visibly jumps.
    clockOffset += (next - clockOffset) * (Math.abs(next - clockOffset) > 1000 ? 1 : 0.25);
    state.pingMs = Math.round(rtt);
    pingSentAt = 0;
  } else if (msg.type === 'reward' || msg.type === 'wallet') {
    applyWallet(msg.wallet);
    if (msg.type === 'reward') emit('reward', msg);
  }

  const set = handlers.get(msg.type);
  if (set) {
    for (const cb of set) {
      try {
        cb(msg);
      } catch (err) {
        console.error(`[net] "${msg.type}" handler failed:`, err);
      }
    }
  }
  if (msg.type === 'welcome') {
    emit('net:open', msg);
    rememberToken();
  }
}

let pingSentAt = 0;
function ping() {
  if (!isConnected()) return;
  pingSentAt = performance.now();
  sendNet({ type: 'ping' });
}

function open() {
  reconnectTimer = null;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(`${proto}//${location.host}/ws`);
  ws = socket;
  socket.onopen = () => {
    socket.send(JSON.stringify({ type: 'hello', token: getToken(), ...helloPayload() }));
    setTimeout(ping, 500);
  };
  socket.onmessage = (ev) => handleMessage(/** @type {string} */ (ev.data));
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    state.localPlayerId = null;
    emit('net:close');
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(open, reconnectDelay * (0.7 + Math.random() * 0.6));
    reconnectDelay = Math.min(reconnectMax, reconnectDelay * 1.8);
  };
}

/** @param {() => Record<string, any>} getHello - extra fields for the `hello` message */
export function connectNet(getHello) {
  helloPayload = getHello;
  setInterval(ping, PING_INTERVAL_MS);
  open();
}
