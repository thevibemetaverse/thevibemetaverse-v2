// @ts-check
import { state } from '../state.js';
import { env } from '../env.js';
import { on } from '../bus.js';
import { onNet, sendNet } from '../net.js';
import { addDockButton, onKey } from '../ui.js';
import { addInteractable } from '../interact.js';
import { isMuted } from '../relations.js';
import { playSfx } from '../audio.js';
import { accepted, closeNote, initCard, isWriting, lostAnswer, onCard, openNote, openWriter, pressNote, refused, showMine, showNote } from './card.js';
import { drawMarks, feelGround, initMarks, updateMarks } from './marks.js';
import { initGhost, playGhost, stopGhost, updateGhost } from './ghost.js';
import { GHOST_REACH, NOTE_REACH } from '../../shared/notes.js';

/**
 * Messages left on the ground by whoever was here before. Come near one and you see its writer arrive; E reads it, N leaves
 * your own. The rules are in shared/notes.js and server/features/notes.js.
 *
 * @typedef {import('./marks.js').Mark} Mark
 * @typedef {import('./card.js').Note} Note
 */

const READ_KEY = 'vibe:read';
const MAX_READ = 500;
/** Seconds between looking for the nearest one, and between feeling for the ground again: houses change. */
const LOOK = 0.25;
const FEEL = 1.5;
/** Walk this far from what you're reading and it closes. */
const LEFT_BEHIND = NOTE_REACH + 7;
/** Another ghost has to be this much nearer to take over. */
const KEEP = 8;
const ICON = '<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h7"/></svg>';

/** Everything the server says is nearby. @type {Mark[]} */
let marks = [];
/** The same without whoever you've muted. @type {Mark[]} */
let shown = [];
/** The words and the steps, once asked for. @type {Map<number, Note>} */
const notes = new Map();
/** @type {Set<number>} */
const asked = new Set();
const read = loadRead();
/** @type {Mark | null} */
let nearest = null;
let distance = Infinity;
let sinceLook = 0;
let sinceFeel = 0;
/** Said hello this visit already. @type {Set<number>} */
const heard = new Set();

function loadRead() {
  try {
    const list = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter(Number.isInteger) : []);
  } catch {
    return new Set();
  }
}
function markRead(/** @type {Mark} */ mark) {
  mark.read = true;
  read.add(mark.id);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify([...read].slice(-MAX_READ)));
  } catch {
    /* storage blocked: remembered for this visit */
  }
  drawMarks(shown);
}

function refresh() {
  shown = marks.filter((m) => !isMuted(m.pid));
  shown.forEach(feelGround);
  drawMarks(shown);
  look();
}

function forget(/** @type {number} */ id) {
  marks = marks.filter((m) => m.id !== id);
  notes.delete(id);
  asked.delete(id);
  refresh();
}

function look() {
  const p = state.player?.position;
  if (!p) return;
  const far = (/** @type {Mark} */ m) => Math.hypot(m.x - p.x, (m.ground - p.y) * 0.7, m.z - p.z);
  let best = null;
  let d = Infinity;
  for (const m of shown) {
    const away = far(m);
    if (away < d) { d = away; best = m; }
  }
  // Between two, stay with the one that's already playing.
  const now = nearest && shown.find((m) => m.id === nearest?.id);
  if (now && best && best !== now && d > NOTE_REACH && far(now) < d + KEEP) {
    best = now;
    d = far(now);
  }
  nearest = best;
  distance = d;
  if (!nearest || distance > GHOST_REACH || env.staged) return stopGhost();
  const note = notes.get(nearest.id);
  if (!note) {
    if (!asked.has(nearest.id) && sendNet({ type: 'note_open', id: nearest.id })) asked.add(nearest.id);
    return stopGhost();
  }
  playGhost(note, nearest);
  if (!nearest.read && !heard.has(nearest.id)) {
    heard.add(nearest.id);
    playSfx('echo', { position: { x: nearest.x, y: nearest.ground, z: nearest.z }, volume: 0.5 });
  }
}

function readNearest() {
  const note = nearest && notes.get(nearest.id);
  if (!nearest || !note) return;
  if (!nearest.read) markRead(nearest);
  showNote(note);
}

const mayWrite = () => state.gameState === 'EXPLORING' && !state.buildMode && !env.staged;
function write() {
  if (mayWrite()) openWriter();
}

export function initNotes() {
  initMarks();
  initGhost();
  initCard();
  onCard({ write, thank: () => playSfx('heart', { volume: 0.6 }), gone: forget });

  const here = { x: 0, y: 0, z: 0 };
  addInteractable({
    get position() { return nearest ? { x: nearest.x, y: nearest.ground, z: nearest.z } : here; },
    radius: NOTE_REACH, label: 'Read', last: true, onInteract: readNearest,
    enabled: () => nearest !== null && notes.has(nearest.id) && !openNote() && !isWriting() && !state.buildMode && !env.staged,
  });
  // While you're reading, E belongs to what you're reading, and no other prompt shows.
  addInteractable({
    get position() { return state.player?.position ?? here; },
    radius: 1, label: '', enabled: () => openNote() !== null, onInteract: pressNote,
  });
  onKey('KeyN', (e) => {
    if (e.shiftKey || !mayWrite()) return;
    e.preventDefault(); // or the box would open with an n in it
    write();
  });
  addDockButton({ id: 'notes', icon: ICON, label: 'Leave a message', key: 'N', onClick: write });

  onNet('notes', ({ list }) => {
    const ids = new Set(list.map((/** @type {any[]} */ [id]) => id));
    for (const id of asked) if (!ids.has(id)) { asked.delete(id); notes.delete(id); }
    marks = list.map((/** @type {[number, number, number | null, number, number, string]} */ [id, x, y, z, ry, pid]) => ({ id, x, y, z, ry, pid, ground: 0, read: read.has(id) }));
    refresh();
  });
  onNet('note', (msg) => {
    notes.set(msg.id, msg);
    look();
  });
  onNet('note_thanks', ({ id, thanks }) => {
    const note = notes.get(id);
    if (note) note.thanks = thanks;
  });
  onNet('note_no', refused);
  onNet('note_left', ({ id }) => {
    accepted();
    const p = state.player?.position;
    if (p) playSfx('lantern', { position: p, volume: 0.6 });
    // You know what it says, and you were there.
    heard.add(id);
    read.add(id);
  });
  onNet('notes_mine', showMine);
  on('relations', refresh);
  on('net:open', () => {
    asked.clear();
    sendNet({ type: 'notes_ask' });
  });
  on('net:close', lostAnswer);
  sendNet({ type: 'notes_ask' });
}

export function updateNotes(/** @type {number} */ delta) {
  sinceLook += delta;
  sinceFeel += delta;
  if (sinceFeel > FEEL && nearest) {
    sinceFeel = 0;
    const before = nearest.ground;
    feelGround(nearest);
    if (Math.abs(before - nearest.ground) > 0.05) drawMarks(shown);
  }
  if (sinceLook > LOOK) {
    sinceLook = 0;
    look();
    const open = openNote();
    if (open && (nearest?.id !== open.id || distance > LEFT_BEHIND || state.buildMode)) closeNote();
    if (isWriting() && state.buildMode) closeNote();
  }
  updateMarks();
  updateGhost(delta);
}
