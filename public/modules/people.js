// @ts-check
import { state } from './state.js';
import { emit, on } from './bus.js';
import { sendNet } from './net.js';
import { addDockButton, closePanel, el, onKey, openPanelId, toast, togglePanel } from './ui.js';
import { activityFrom, placeNameAt } from './places.js';
import { asks, friends, isMuted, setFriend, setMuted } from './relations.js';
import { colorFor } from './chat.js';
import { goToPlayer, inviteLink, shareInvite } from './invite.js';

/** People panel: who's here, your friends, and the way to bring more. */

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

/** @param {{ pid: string, name: string, level?: number, sub: string, dim?: boolean }} o */
function rowShell({ pid, name, level, sub, dim = false }) {
  const row = el('li', `people__row${dim ? ' is-away' : ''}`);
  const face = el('span', 'people__face', [...name][0]?.toUpperCase() ?? '?');
  face.style.background = colorFor(pid);
  const text = el('div', 'people__text');
  const title = el('div', 'people__name', name);
  if (level) title.appendChild(el('span', 'people__level', `Lv ${level}`));
  const subEl = el('div', 'people__sub', sub);
  text.append(title, subEl);
  const actions = el('div', 'people__actions');
  row.append(face, text, actions);
  return { row, actions, subEl };
}

/** @param {string} pid @param {string} name */
function friendButton(pid, name) {
  const is = friends.has(pid);
  const b = iconButton(is ? 'friend' : 'add', is ? `Remove ${name} from friends` : `Add ${name} as a friend`, () => {
    if (!setFriend(pid, !is)) return;
    if (!is && !asks.has(pid)) toast(`Added ${name}. You'll hear when they arrive`);
    emit('quest', { id: 'friend' });
  });
  b.classList.toggle('is-on', is);
  return b;
}

/** @param {string} pid @param {string} name */
function moreActions(pid, name) {
  const wrap = el('div', 'people__more');
  const muted = isMuted(pid);
  wrap.append(
    button(muted ? 'Unmute' : 'Mute', 'btn btn--quiet btn--small', () => {
      setMuted(pid, !muted);
      toast(muted ? `You'll see ${name}'s messages again` : `${name} is muted. They won't know`);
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
  const { row, actions, subEl } = rowShell({ pid: r.pid, name: r.name, level: r.level, sub: subtitle(r) });
  liveSubtitles.push(() => { subEl.textContent = subtitle(r); });
  if (friend) row.classList.add('is-friend');
  actions.append(
    button('Go to', 'btn btn--small', () => {
      closePanel();
      goToPlayer(r);
    }),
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
  const { row, actions } = rowShell({ pid: f.pid, name: f.name, level: f.level, sub, dim: true });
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

function inviteCard() {
  const card = el('div', 'people__invite');
  card.append(
    el('p', 'people__pitch', 'Send a link and your friend lands right next to you. You both get 50 stardust the first time they visit.'),
  );
  const link = /** @type {HTMLInputElement} */ (el('input', 'field people__link'));
  link.readOnly = true;
  link.hidden = true;
  link.setAttribute('aria-label', 'Your invite link');
  const b = button('Invite a friend', 'btn', async () => {
    const result = await shareInvite();
    if (result === 'copied') {
      toast('Link copied. Paste it to a friend', { kind: 'good' });
      b.textContent = 'Link copied';
      setTimeout(() => { b.textContent = 'Invite a friend'; }, 2400);
    } else if (result === 'failed') {
      link.value = inviteLink();
      link.hidden = false;
      link.select();
    }
    if (result === 'copied' || result === 'shared') emit('quest', { id: 'invite' });
  });
  card.append(b, link);
  return card;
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
    sections.push(el('p', 'people__empty', "It's just you right now. Good time to explore, or to invite someone."));
  }
  return sections;
}

/**
 * Everything below the invite card. The card itself survives re-renders, so "Link copied" isn't wiped.
 * @type {HTMLElement | null}
 */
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
  body.append(inviteCard(), sectionsEl);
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
  const dock = addDockButton({ id: 'people', icon: ICONS.people, label: 'People', key: 'Tab', onClick: toggle });
  badge = el('span', 'dock-badge');
  dock.appendChild(badge);

  // Tab normally moves focus; it only opens the panel while nothing in the UI holds focus.
  onKey('Tab', (e) => {
    const focused = document.activeElement;
    if (e.shiftKey || (focused && focused !== document.body)) return;
    e.preventDefault();
    toggle();
  });

  for (const event of ['remote:add', 'remote:remove', 'remote:name', 'relations', 'net:open', 'net:close']) on(event, queueRender);
  setInterval(() => {
    if (openPanelId() === PANEL_ID) for (const refresh of liveSubtitles) refresh();
  }, REFRESH_MS);
}
