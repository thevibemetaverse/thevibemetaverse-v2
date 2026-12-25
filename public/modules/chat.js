// @ts-check
import { state } from './state.js';
import { env } from './env.js';
import { emit, on } from './bus.js';
import { isConnected, onNet, sendNet } from './net.js';
import { addDockButton, el, onKey, slot, toast } from './ui.js';
import { playSfx } from './audio.js';
import { LOCAL_BUBBLE, initBubbles, showBubble } from './bubbles.js';
import { isMuted } from './relations.js';

/** Chat input and message feed, bottom-left. Lines fade when they're old and return with focus or hover. */

const MAX_CHARS = 140;
const COUNTER_FROM = 110;
const MAX_LINES = 60;
const LINE_FRESH_MS = 10_000;
/** Mirrors the server's limit, so people hear "slow down" instead of losing messages silently. */
const RATE = { perSecond: 0.9, burst: 4 };
/** Coming and going isn't news in a crowd. */
const PRESENCE_LINES_BELOW = 25;
/** Someone whose connection blinks shouldn't fill the feed. */
const LEAVE_GRACE_MS = 8_000;
const NAME_COLORS = ['#ffb48a', '#8fe3ff', '#b79bff', '#8ef0b0', '#ffd977', '#ff9fc6'];

const CHAT_ICON =
  '<svg viewBox="0 0 24 24"><path d="M4 11.5C4 7.4 7.6 4.5 12 4.5s8 2.9 8 7-3.6 7-8 7c-.9 0-1.8-.1-2.6-.4L5 19.5l1-3.2a6.6 6.6 0 0 1-2-4.8Z"/><path d="M8.7 11.6h.01M12 11.6h.01M15.3 11.6h.01"/></svg>';

/** @type {HTMLElement} */
let root;
/** @type {HTMLElement} */
let log;
/** @type {HTMLInputElement} */
let input;
/** @type {HTMLElement} */
let counter;
let tokens = RATE.burst;
let tokensAt = 0;
let worldReady = false;
/** @type {Map<string, ReturnType<typeof setTimeout>>} pending "left" lines by pid */
const leaving = new Map();

/** Stable color per person. @param {string} pid */
export function colorFor(pid) {
  let h = 0;
  for (let i = 0; i < pid.length; i++) h = (h * 31 + pid.charCodeAt(i)) >>> 0;
  return NAME_COLORS[h % NAME_COLORS.length];
}

function takeToken() {
  const now = performance.now();
  tokens = Math.min(RATE.burst, tokens + ((now - tokensAt) / 1000) * RATE.perSecond);
  tokensAt = now;
  if (tokens < 1) return false;
  tokens -= 1;
  return true;
}

/** @param {HTMLElement} line */
function addLine(line) {
  const pinned = log.scrollTop + log.clientHeight >= log.scrollHeight - 24;
  log.appendChild(line);
  while (log.children.length > MAX_LINES) log.firstElementChild?.remove();
  if (pinned || !root.classList.contains('is-open')) log.scrollTop = log.scrollHeight;
  setTimeout(() => line.classList.add('is-old'), LINE_FRESH_MS);
}

/** @param {string} name @param {string} pid @param {string} text */
function addMessage(name, pid, text) {
  const line = el('p', 'chat__line');
  const who = el('span', 'chat__who', name);
  who.style.color = colorFor(pid);
  line.append(who, el('span', 'chat__text', text));
  addLine(line);
}

/** Small grey line for things that aren't speech. @param {string} text */
export function addQuietLine(text) {
  addLine(el('p', 'chat__line chat__line--quiet', text));
}

function send() {
  const text = input.value.trim();
  if (!text) return closeChat();
  if (!isConnected()) return toast('Not connected right now. Trying again');
  if (!takeToken()) return toast('Give it a second, then send');
  sendNet({ type: 'chat', text });
  emit('quest', { id: 'chat' });
  input.value = '';
  updateCounter();
  closeChat();
}

function updateCounter() {
  const left = MAX_CHARS - input.value.length;
  counter.textContent = input.value.length >= COUNTER_FROM ? String(left) : '';
}

export function openChat() {
  root.classList.add('is-open');
  log.scrollTop = log.scrollHeight;
  input.focus();
}

function closeChat() {
  input.blur();
}

/** Keeps the input above the on-screen keyboard, which covers fixed elements on iOS. */
function followKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const place = () => {
    const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    root.style.setProperty('--keyboard', `${Math.round(covered)}px`);
  };
  vv.addEventListener('resize', place);
  vv.addEventListener('scroll', place);
}

function build() {
  root = el('section', 'chat');
  root.setAttribute('aria-label', 'Chat');
  log = el('div', 'chat__log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-live', 'polite');

  const bar = el('form', 'chat__bar');
  input = /** @type {HTMLInputElement} */ (el('input', 'chat__input'));
  input.type = 'text';
  input.maxLength = MAX_CHARS;
  input.placeholder = 'Say something';
  input.autocomplete = 'off';
  input.enterKeyHint = 'send';
  input.setAttribute('aria-label', 'Say something');
  counter = el('span', 'chat__counter');
  const hint = el('kbd', 'chat__hint', 'Enter');
  bar.append(input, counter, hint);
  bar.addEventListener('submit', (e) => {
    e.preventDefault();
    send();
  });
  input.addEventListener('input', updateCounter);
  input.addEventListener('focus', () => {
    root.classList.add('is-open');
    log.scrollTop = log.scrollHeight;
  });
  input.addEventListener('blur', () => root.classList.remove('is-open'));

  root.append(log, bar);
  slot('bottom-left').appendChild(root);
}

/** @param {{ id: string, pid: string, name: string, text: string }} msg */
function onMessage(msg) {
  const mine = msg.id === state.localPlayerId;
  if (!mine && isMuted(msg.pid)) return;
  addMessage(msg.name || 'Someone', msg.pid, msg.text);
  if (mine) {
    if (state.player) showBubble(LOCAL_BUBBLE, state.player, msg.text);
    return;
  }
  const r = state.remotePlayers.get(msg.id);
  if (!r) return;
  showBubble(msg.id, r.group, msg.text);
  playSfx('chat', { position: r.group.position });
}

/** @param {import('./state.js').RemotePlayerRecord} r */
function onArrive(r) {
  const pendingLeave = leaving.get(r.pid);
  if (pendingLeave) {
    clearTimeout(pendingLeave);
    leaving.delete(r.pid);
    return;
  }
  if (worldReady && !env.staged && state.remotePlayers.size < PRESENCE_LINES_BELOW) addQuietLine(`${r.name} walked in`);
}

/** @param {import('./state.js').RemotePlayerRecord} r */
function onDepart(r) {
  if (!worldReady || state.remotePlayers.size >= PRESENCE_LINES_BELOW) return;
  leaving.set(r.pid, setTimeout(() => {
    leaving.delete(r.pid);
    addQuietLine(`${r.name} headed out`);
  }, LEAVE_GRACE_MS));
}

export function initChat() {
  initBubbles();
  build();
  followKeyboard();
  onKey('Enter', (e) => {
    if (document.activeElement instanceof HTMLButtonElement) return; // Enter is pressing that button
    e.preventDefault();
    openChat();
  });
  if (state.isTouchDevice) {
    root.classList.add('chat--touch');
    addDockButton({ id: 'chat', icon: CHAT_ICON, label: 'Chat', onClick: openChat });
  }

  onNet('chat', onMessage);
  onNet('chat_rejected', () => toast('You just said that'));
  on('net:open', () => { worldReady = true; });
  // Dropped connections clear every remote player; that isn't everyone leaving.
  on('net:close', () => { worldReady = false; });
  on('remote:add', onArrive);
  on('remote:remove', onDepart);
}
