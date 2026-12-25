import { register } from '../../server/features/notes.js';
import { hasBadWords, hasContact } from '../../server/word-filter.js';
import { LOTS, lampOf } from '../../public/shared/land.js';
import { NOTES_EACH, NOTE_CHARS, NOTE_DAYS, STEP_MS, THANKS_DAYS, TRAIL_REACH, unpackSteps } from '../../public/shared/notes.js';

const DAY = 86_400_000;

/** Days and hundreds of messages, on a clock of its own. */
function fakeHub(data) {
  const hub = {
    t: 1000 * DAY, ticks: [], on_: {}, clients: new Map(), sent: [], now: () => hub.t, saveProfiles() {},
    openStore: (_, d) => ({ data: hub.data ??= data ?? structuredClone(d), save() {} }),
    every: (ms, cb) => hub.ticks.push([ms, cb]), on: (type, cb) => { hub.on_[type] = cb; },
    send: (c, m) => hub.sent.push([c.id, JSON.parse(JSON.stringify(m))]),
    ext: (c, k, d) => (c.profile.ext[k] ??= structuredClone(d)),
    builds: { role: (c, lot) => (c.owns === lot ? 'owner' : 'guest') },
    add(id, x, z) {
      const c = { id, name: id, avatarUrl: '', x, y: 0, z, ry: 0, moving: false, flags: 0, profile: { pid: `p-${id}`, ext: {} } };
      hub.clients.set(id, c);
      return c;
    },
    tick(ms) { hub.t += ms; for (const [every, cb] of hub.ticks) if (every <= ms) cb(); },
    say(c, type, m = {}) { const n = hub.sent.length; hub.on_[type](c, m); return hub.sent.slice(n).filter(([id]) => id === c.id).map(([, x]) => x); },
    leave(c, text) { hub.t += 60_000; return hub.say(c, 'note_leave', { text })[0]; },
    theirs: () => hub.data.list.filter((n) => n.pid),
  };
  register(hub);
  return hub;
}

const REFUSED = `sh1t|f.u.c.k this|f u c k|f*ck|FUUUCK|fu ck|ｆｕｃｋ|𝓯𝓾𝓬𝓴|🅵🆄🅲🅺|fцck|kys|kill your self|n1gg3r|p0rn|h1tl3r|1488|hijo de puta|scheiße|иди нахуй|操你妈|씨발|死ね|चूतिया|μαλάκα`.split('|');
const FINE = `Try jumping off a roof here|There's a hole here|This fall won't kill you|Rapping in Scunthorpe|grab a coke|assess the class|Peacock cocktail|it's hard on the knees|show me your house|gay and proud|Jewish food is great|gato negro|Команда была здесь|жидкость|妈妈的家|새끼 고양이|gr8 view m8|room 1000 in 2026|hello world!!! :)|if u can, wave`.split('|');
const CONTACT = `go to evil.com|http://x.y|foo dot com|discord.gg/abc|me@mail.com|+44 7700 900123`.split('|');

export async function run(check, { join, sleep, restart }) {
  const missed = REFUSED.filter((t) => !hasBadWords(t));
  check(`bad words are caught through their disguises ${missed.join(', ')}`, !missed.length);
  const wrong = FINE.filter((t) => hasBadWords(t) || hasContact(t));
  check(`ordinary words are left alone ${wrong.join(', ')}`, !wrong.length);
  check('no links, emails or phone numbers', CONTACT.every(hasContact));
  const at = performance.now();
  for (let i = 0; i < 200; i++) hasBadWords('a* '.repeat(27).slice(0, NOTE_CHARS)) || hasBadWords('f'.repeat(NOTE_CHARS)) || hasContact('1 '.repeat(40));
  check('nothing anyone can type makes the filter slow', performance.now() - at < 1500);

  // The real server.
  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  ada.at(-40, 0, 0);
  bo.at(-30, 0, 20);
  await sleep(300);
  bo.send({ type: 'notes_ask' });
  await sleep(150);
  const before = bo.last('notes').list.length;
  check('there is always one to find', before > 0 && bo.last('notes').list.every((n) => n[5] === ''));
  for (let i = 0; i <= 8; i++) { ada.at(-40 + i * 4, 0, i * 2); await sleep(200); }
  ada.send({ type: 'emote', id: 'wave' });
  await sleep(500);
  ada.send({ type: 'note_leave', text: ' Nice \u202e view   from here ' });
  await sleep(1300);
  const id = ada.last('note_left')?.id;
  const mark = bo.last('notes').list.find((n) => n[0] === id);
  check('a message appears for whoever is near', mark?.[1] === -8 && mark[3] === 16 && mark[5] === ada.welcome.wallet.pid && bo.last('notes').list.length === before + 1);
  bo.send({ type: 'note_open', id });
  await sleep(100);
  const note = bo.last('note');
  check('it says who and what', note.text === 'Nice view from here' && note.name === 'Ada' && note.may === false);
  const steps = unpackSteps(note.steps, { x: mark[1], y: mark[2], z: mark[3] });
  check('and shows them walking up and waving', steps.length > 6 && steps[0].x < -30 && Math.abs(steps.at(-1).x + 8) < 0.1 && steps.some((s) => s.moving) && steps.some((s) => s.emote === 'wave'));
  ada.send({ type: 'note_leave', text: 'again' });
  await sleep(100);
  check('not two at once', ['close', 'wait'].includes(ada.last('note_no')?.why));
  bo.send({ type: 'note_leave', text: 'what the f u c k' });
  await sleep(100);
  check('a bad word stops it', bo.last('note_no')?.why === 'words');
  for (let i = 0; i < 2; i++) bo.send({ type: 'note_thank', id });
  await sleep(150);
  check('one thank-you each', bo.last('note_thanks')?.thanks === 1);
  bo.send({ type: 'note_del', id });
  for (const type of ['note_leave', 'note_open', 'note_thank', 'note_report', 'note_del']) for (const bad of [{}, { id: '__proto__', text: {} }, { id: -1, text: null }, { id: 1e99, text: 5 }]) bo.send({ type, ...bad });
  await sleep(200);
  ada.send({ type: 'notes_mine' });
  await sleep(100);
  check('nobody else can take it down, and rubbish is survived', ada.last('notes_mine')?.list[0]?.thanks === 1);
  await restart();
  const again = await join('a'.repeat(32), 'Ada');
  again.send({ type: 'notes_mine' });
  await sleep(150);
  check('it survives a restart', again.last('notes_mine')?.list[0]?.id === id && again.last('notes_mine').list[0].thanks === 1);
  again.send({ type: 'note_del', id });
  await sleep(150);
  check('its writer can', again.last('notes_mine').list.length === 0);

  // Time, and crowds.
  let hub = fakeHub();
  const w = hub.add('w', 0, 0);
  for (let i = 0; i < 80; i++) { w.x = i * 5; w.moving = true; hub.tick(STEP_MS); }
  for (let i = 0; i < 100; i++) { w.moving = false; hub.tick(STEP_MS); }
  check('it can be left', hub.leave(w, 'one')?.type === 'note_left');
  const kept = unpackSteps(hub.theirs()[0].steps, { x: w.x, y: 0, z: 0 });
  check('standing about to type does not wear the walk away', kept.some((s) => s.moving && s.x < w.x - 60) && kept.every((s) => w.x - s.x <= TRAIL_REACH + 1));
  w.x += 1000; hub.tick(STEP_MS); hub.tick(STEP_MS);
  hub.leave(w, 'two');
  check('being put somewhere else is not a walk', unpackSteps(hub.theirs()[1].steps, { x: w.x, y: 0, z: 0 }).every((s) => Math.abs(s.x - w.x) < 1));
  w.flags = 2; w.x += 20;
  check('not in mid-air', hub.leave(w, 'three').why === 'standing');
  w.flags = 0; Object.assign(w, lampOf(4));
  check('not under a lamp', hub.leave(w, 'three').why === 'lamp');
  for (let i = 0; i < NOTES_EACH; i++) { w.x = 2000 + i * 20; w.z = 900; hub.leave(w, `n${i}`); }
  check('the oldest makes room', hub.theirs().length === NOTES_EACH && hub.theirs()[0].text === 'n0');
  w.name = 'Sh1t head'; w.x += 40; hub.t += DAY;
  hub.leave(w, 'named');
  check('a bad name is not shown', hub.theirs().at(-1).name === 'Someone');

  const n = hub.theirs().at(-1);
  const others = Array.from({ length: 4 }, (_, i) => hub.add(`o${i}`, n.x + 2, n.z));
  hub.say(others[0], 'note_thank', { id: n.id });
  check('a thank-you keeps it longer', n.until === n.t + (NOTE_DAYS + THANKS_DAYS) * DAY);
  hub.t = n.t + (NOTE_DAYS + 1) * DAY; hub.tick(10 * 60_000);
  check('the rest are gone after their days', hub.theirs().length === 1 && hub.theirs()[0] === n);
  hub.say(others[1], 'notes_ask');
  for (const o of others.slice(1, 3)) hub.say(o, 'note_report', { id: n.id });
  hub.say(others[2], 'note_report', { id: n.id });
  check('reported, it is gone for you', hub.theirs().length === 1 && !hub.sent.findLast(([id2, m]) => id2 === 'o1' && m.type === 'notes')[1].list.some(([i]) => i === n.id));
  hub.say(others[3], 'note_report', { id: n.id });
  check('three people, and it is gone for everyone', hub.theirs().length === 0 && hub.data.removed[0].text === 'named');

  Object.assign(others[0], { x: LOTS[9].x, z: LOTS[9].z }); Object.assign(others[1], { x: LOTS[9].x + 10, z: LOTS[9].z });
  hub.leave(others[0], 'on your lawn');
  const lawn = hub.theirs()[0].id;
  hub.say(others[1], 'note_del', { id: lawn });
  const stranger = hub.theirs().length;
  others[1].owns = 9;
  hub.say(others[1], 'note_del', { id: lawn });
  check('you can clear your own lot, and only yours', stranger === 1 && hub.theirs().length === 0);

  const old = structuredClone(hub.data);
  const row = { id: 9000, pid: 'x', name: 'X', x: 0, y: 0, z: 0, ry: 0, t: hub.t, until: hub.t + DAY, by: [], reports: [], tpose: true, steps: '' };
  old.list.push({ ...row, text: 'what a sh1t place' }, { ...row, id: 9001, text: 'what a place' }, null);
  hub = fakeHub(old);
  check('a stricter filter clears what an older one let through', hub.theirs().map((x) => x.text).join() === 'what a place');
}
