// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { sendNet } from './net.js';
import { addDockButton, closePanel, el, onKey, openPanelId, togglePanel } from './ui.js';
import { activityFrom, placeNameAt } from './places.js';
import { asks, friends, isMuted, setFriend, setMuted } from './relations.js';
import { colorFor } from './chat.js';
import { goToPlayer, homeOf, visit } from './invite.js';
import { crews, letIn, takeBack } from './build-store.js';
import { home } from './land.js';
import { whisper } from './say.js';

/** People panel: who's here, your friends, who may build at your place, and the way to go and see any of them. */

const PANEL_ID = 'people';
const REFRESH_MS = 2_000;
const METERS_PER_UNIT = 0.17;

const ICONS = {
  people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 19.500c.6-3.5 3.2-5.5 6.5-5.500s5.9 2 6.5 5.5"/><path d="M15.5 5.300a3.5 3.5 0 0 1 0 6.400M18 14.600c1.9.8 3.1 2.5 3.5 4.9"/></svg>',
  add: '<svg viewBox="0 0 24 24"><circle cx="10" cy="8.5" r="3.5"/><path d="M3.5 19.500c.6-3.5 3.2-5.5 6.5-5.5 1.5 0 2.8.4 3.9 1.100M18 14v6M15 17h6"/></svg>',
  friend: '<svg viewBox="0 0 24 24"><path d="m12 4 2.4 5 5.5.7-4 3.8 1 5.5-4.9-2.7L7.1 19l1-5.5-4-3.8 5.5-.7Z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>',
};

/** Whose "more" actions are showing. */
let expandedPid = '';
let refreshQueued = false;
/** Refresh "where they are" in place: rebuilding rows would swallow a tap that's under way. @type {Array<() => void>} */
let liveSubtitles = [];
/** @type {HTMLElement} */
let badge;

/** @param {string} text @param {string} className @param {() => void} onClick */
function button(text, className, onClick) {
  const b = /** @type {HTMLButtonElement} */ (el('button', className, text));
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** @param {keyof typeof ICONS} icon @param {string} label @param {() => void} onClick */
function iconButton(icon, label, onClick) {
  const b = button('', 'people__icon', onClick);
  b.innerHTML = ICONS[icon]; // our own markup
  b.setAttribute('aria-label', label);
  b.title = label;
  return b;
}

/** @param {number} ms */
function lastSeenText(ms) {
  if (!ms) return 'Not here right now';
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  if (days < 1) return 'Last here today';
  return days === 1 ? 'Last here yesterday' : `Last here ${days} days ago`;
}

/** @param {import('./state.js').RemotePlayerRecord} r */
function whereabouts(r) {
  const p = r.group.position;
  const meters = state.player ? Math.round(p.distanceTo(state.player.position) * METERS_PER_UNIT) : 0;
  const what = activityFrom(r.flags) || placeNameAt(p);
  return meters < 3 ? 'Right next to you' : `${what}, ${meters} m`;
}

const subtitle = (/** @type {import('./state.js').RemotePlayerRecord} */ r) => (isMuted(r.pid) ? 'Muted' : whereabouts(r));

/** @param {{ pid: string, name: string, sub: string, dim?: boolean }} o */
function rowShell({ pid, name, sub, dim = false }) {
  const row = el('li', `people__row${dim ? ' is-away' : ''}`);
  const face = el('span', 'people__face', [...name][0]?.toUpperCase() ?? '?');
  face.style.background = colorFor(pid);
  const text = el('div', 'people__text');
  const title = el('div', 'people__name', name);
  const subEl = el('div', 'people__sub', sub);
  text.append(title);
  if (sub) text.append(subEl);
  const actions = el('div', 'people__actions');
  row.append(face, text, actions);
  return { row, actions, subEl };
}

/** @param {string} pid @param {string} name */
function friendButton(pid, name) {
  const is = friends.has(pid);
  const b = iconButton(is ? 'friend' : 'add', is ? `Remove ${name} from friends` : `Add ${name} as a friend`, () => {
    if (!setFriend(pid, !is)) return;
    if (!is && !asks.has(pid)) whisper(`You’ll hear when ${name} arrives.`);
    emit('quest', { id: 'friend' });
  });
  b.classList.toggle('is-on', is);
  return b;
}

/** @param {string} pid @param {string} name */
function moreActions(pid, name) {
  const wrap = el('div', 'people__more');
  const muted = isMuted(pid);
  if (homeOf(pid) >= 0) wrap.append(button('Visit their place', 'btn btn--quiet btn--small', () => visit(pid, name)));
  wrap.append(
    button(muted ? 'Unmute' : 'Mute', 'btn btn--quiet btn--small', () => {
      setMuted(pid, !muted);
      whisper(muted ? `You’ll see what ${name} says again.` : `${name} is muted. They won’t know.`);
    }),
    button('Report', 'btn btn--quiet btn--small', () => {
      sendNet({ type: 'report', pid });
      if (!muted) setMuted(pid, true);
      expandedPid = '';
      render();
    }),
  );
  return wrap;
}

/** @param {import('./state.js').RemotePlayerRecord} r */
function onlineRow(r) {
  const friend = friends.get(r.pid);
  const { row, actions, subEl } = rowShell({ pid: r.pid, name: r.name, sub: subtitle(r) });
  liveSubtitles.push(() => { subEl.textContent = subtitle(r); });
  if (friend) row.classList.add('is-friend');
  // Standing together, you can let them in; further off, you can go to them.
  const near = !!state.player && r.group.position.distanceTo(state.player.position) < LET_IN_REACH;
  if (canLetIn(r)) actions.append(button('Let them build', 'btn btn--quiet btn--small', () => letIn(r.id)));
  else if (!near) {
    actions.append(button('Go to', 'btn btn--quiet btn--small', () => {
      closePanel();
      goToPlayer(r);
    }));
  }
  actions.append(
    friendButton(r.pid, r.name),
    iconButton('more', `More for ${r.name}`, () => {
      expandedPid = expandedPid === r.pid ? '' : r.pid;
      render();
    }),
  );
  if (expandedPid === r.pid) row.appendChild(moreActions(r.pid, r.name));
  return row;
}

/** @param {import('./relations.js').Friend} f */
function awayRow(f) {
  const sub = f.mutual ? lastSeenText(f.lastSeen) : "Hasn't added you back yet";
  const { row, actions } = rowShell({ pid: f.pid, name: f.name, sub, dim: true });
  if (homeOf(f.pid) >= 0) actions.append(button('Visit', 'btn btn--quiet btn--small', () => visit(f.pid, f.name)));
  actions.append(friendButton(f.pid, f.name));
  return row;
}

/** @param {{ pid: string, name: string }} a */
function askRow(a) {
  const { row, actions } = rowShell({ pid: a.pid, name: a.name, sub: 'Added you as a friend' });
  actions.append(button('Add back', 'btn btn--small', () => setFriend(a.pid, true)));
  return row;
}

/** @param {string} title @param {HTMLElement[]} rows */
function section(title, rows) {
  const s = el('section', 'people__section');
  const list = el('ul', 'people__list');
  list.append(...rows);
  s.append(el('h3', 'people__heading', title), list);
  return s;
}

/** Close enough for the server to agree they're with you. */
const LET_IN_REACH = 50;
const crew = () => (home.lit ? crews.get(home.lot) ?? [] : []);

/** Whether you can let someone build at your place from here: they have to be standing with you. @param {import('./state.js').RemotePlayerRecord} r */
const canLetIn = (r) => home.lit && !!state.player && r.group.position.distanceTo(state.player.position) < LET_IN_REACH && !crew().some(([pid]) => pid === r.pid);

/** Who may build at your place, and the way to take it back. */
function crewSection() {
  const s = section('Can build at your place', crew().map(([pid, then]) => {
    // They may have changed their name since.
    const name = [...state.remotePlayers.values()].find((r) => r.pid === pid)?.name || friends.get(pid)?.name || then;
    const { row, actions } = rowShell({ pid, name, sub: '' });
    actions.append(button('Take back', 'btn btn--quiet btn--small', () => takeBack(pid)));
    return row;
  }));
  s.append(el('p', 'people__note', crew().length
    ? 'They can change anything you’ve built. Anyone else can only add.'
    : 'Only you can change what you’ve built. Anyone else can only add. To let someone in, stand next to them and open this.'));
  return s;
}

function peopleSections() {
  const here = [...state.remotePlayers.values()].sort((a, b) => a.name.localeCompare(b.name));
  const present = new Set(here.map((r) => r.pid));
  const friendRows = [
    ...here.filter((r) => friends.has(r.pid)).map(onlineRow),
    ...[...friends.values()].filter((f) => !present.has(f.pid)).sort((a, b) => b.lastSeen - a.lastSeen).map(awayRow),
  ];
  const others = here.filter((r) => !friends.has(r.pid));
  const waiting = [...asks.values()].filter((a) => !isMuted(a.pid));

  const sections = [];
  if (waiting.length) sections.push(section('Wants to be friends', waiting.map(askRow)));
  if (friendRows.length) sections.push(section('Friends', friendRows));
  if (others.length) sections.push(section(friendRows.length ? 'Everyone else here' : 'Here now', others.map(onlineRow)));
  if (!here.length) {
    sections.push(el('p', 'people__empty', "It’s just you right now."));
  }
  if (home.lit) sections.push(crewSection());
  return sections;
}

/** @type {HTMLElement | null} */
let sectionsEl = null;

function render() {
  liveSubtitles = [];
  sectionsEl?.replaceChildren(...peopleSections());
}

function queueRender() {
  if (refreshQueued) return;
  refreshQueued = true;
  setTimeout(() => {
    refreshQueued = false;
    updateBadge();
    render();
  }, 120);
}

function updateBadge() {
  const n = state.remotePlayers.size + 1;
  badge.textContent = n > 1 ? String(n) : '';
}

function toggle() {
  if (openPanelId() === PANEL_ID) return closePanel();
  const body = el('div', 'people');
  sectionsEl = el('div');
  body.append(sectionsEl);
  render();
  togglePanel({
    id: PANEL_ID,
    title: 'People',
    content: body,
    onClose: () => {
      sectionsEl = null;
      expandedPid = '';
    },
  });
}

export function initPeople() {
  const dock = addDockButton({ id: 'people', icon: ICONS.people, label: 'People', onClick: toggle });
  badge = el('span', 'dock-badge');
  dock.appendChild(badge);

  // Tab normally moves focus; it only opens the panel while nothing in the UI holds focus.
  onKey('KeyO', (e) => {
    const focused = document.activeElement;
    if (e.shiftKey || (focused && focused !== document.body)) return;
    e.preventDefault();
    toggle();
  });

  for (const event of ['remote:add', 'remote:remove', 'remote:name', 'relations', 'crew', 'land:lot', 'net:open', 'net:close']) on(event, queueRender);
  setInterval(() => {
    if (openPanelId() === PANEL_ID) for (const refresh of liveSubtitles) refresh();
  }, REFRESH_MS);
}
