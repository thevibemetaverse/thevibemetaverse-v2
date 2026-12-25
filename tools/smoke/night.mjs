import { register } from '../../server/features/night.js';
import { DAY_LENGTH_MS, ZONES } from '../../public/modules/constants.js';
import { FAR, HOLD_MS, LAMP, dayOf, linkedPush, nightOf, pickAngle, scarRadius } from '../../public/shared/night.js';
import { LINK_REACH, SIGNAL_SECONDS } from '../../public/shared/land.js';
import { PAY } from '../../public/shared/tokens.js';

const TICK = 200;
const SPEED = 32;

/** A night takes minutes, so it runs against a hub with a clock of its own, and people who play the way people do. */
function fakeHub(day = 1000, data = undefined) {
  const handlers = {};
  const hub = {
    t: nightOf(day).from - 2_000, sent: [], to: new Map(), clients: new Map(), now: () => hub.t, paid: new Map(),
    openStore: (_, d) => ({ data: hub.data ??= data ?? d, save: () => {} }),
    broadcast: (m) => hub.sent.push(structuredClone(m)),
    send: (c, m) => { if (!hub.to.has(c.id)) hub.to.set(c.id, []); hub.to.get(c.id).push(structuredClone(m)); },
    every: (_, cb) => { hub.tick = cb; }, onJoin: (cb) => { hub.join = cb; }, on: (type, cb) => { handlers[type] = cb; },
    tokens: { addTo: (pid, d) => hub.paid.set(pid, (hub.paid.get(pid) ?? 0) + d) },
    land: {
      chain(client) {
        const linked = new Set([client]);
        for (const a of linked) {
          for (const b of hub.clients.values()) if (b.signalAt && b.signalAt <= hub.t - SIGNAL_SECONDS * 1000 && Math.hypot(a.x - b.x, a.z - b.z) < LINK_REACH) linked.add(b);
        }
        return [...linked];
      },
    },
    add(id, x = LAMP.x + 8, z = LAMP.z, does = null) {
      const c = { id, name: id.toUpperCase(), x, y: 0, z, signalAt: 0, does, slot: hub.clients.size, profile: { pid: `pid-${id}` } };
      hub.clients.set(id, c);
      return c;
    },
    ask: (c, type, msg = {}) => { handlers[type](c, msg); return hub.last(c); },
    last: (c, type) => hub.to.get(c.id)?.findLast((m) => !type || m.type === type),
    holes: () => { const c = [...hub.clients.values()][0]; return hub.last(c, 'dark')?.h ?? []; },
    run(seconds) {
      for (let i = 0; i < (seconds * 1000) / TICK; i++) {
        hub.t += TICK;
        for (const c of hub.clients.values()) c.does?.(c, hub);
        hub.tick();
      }
    },
    /** To the end of the night, or of this one's luck. */
    night() { hub.run(4 + HOLD_MS / 1000); return hub.data.rows.at(-1); },
    nextEvening() { hub.t = nightOf(dayOf(hub.t) + 1).from - 2_000; for (const c of hub.clients.values()) Object.assign(c, { x: LAMP.x + 6 + Math.random() * 9, z: LAMP.z }); hub.run(0.2); },
  };
  register(hub);
  return hub;
}

/** Runs to the nearest edge and holds. `shy`: seconds before they notice. `apart`: never links arms. */
const holder = ({ shy = 1.5, apart = false } = {}) => {
  let noticed = 0;
  let which = '';
  return (c, hub) => {
    const holes = hub.holes();
    if (!holes.length) { c.signalAt = 0; which = ''; return; }
    const [x, z, r] = holes[c.slot % holes.length];
    if (which !== `${x},${z}`) { which = `${x},${z}`; noticed = hub.t; c.signalAt = 0; }
    if (hub.t - noticed < shy * 1000) return;
    const a = Math.atan2(LAMP.z - z, LAMP.x - x);
    const rank = Math.floor(c.slot / holes.length);
    const side = (rank % 2 ? 1 : -1) * Math.ceil(rank / 2) * (apart ? 18 : 10);
    const want = { x: x + Math.cos(a) * (r + 12) - Math.sin(a) * side, z: z + Math.sin(a) * (r + 12) + Math.cos(a) * side };
    if (c.signalAt && Math.hypot(c.x - x, c.z - z) > r - 2) return; // hold where you are
    const d = Math.hypot(want.x - c.x, want.z - c.z);
    const go = (SPEED * TICK) / 1000;
    if (d > go) {
      c.x += ((want.x - c.x) / d) * go;
      c.z += ((want.z - c.z) / d) * go;
      c.signalAt = 0;
    } else c.signalAt ||= hub.t;
  };
};

/** How a night this deep in goes for people who play like this. */
function trial(n, count, how) {
  const hub = fakeHub(1000, { streak: n - 1, best: n - 1, day: -1, scar: 0, rows: [], people: {} });
  for (let i = 0; i < count; i++) hub.add(`p${i}`, LAMP.x + (i % 7) * 3, LAMP.z + 6, holder(how));
  return hub.night();
}

export async function run(check, { join, sleep, restart }) {
  check('the numbers fit together', LAMP.x === ZONES.LAMP.x && HOLD_MS < DAY_LENGTH_MS * 0.3 && linkedPush(2) === 4 && linkedPush(1) === 1 && scarRadius(0) === 0 && scarRadius(1) < FAR);
  const angles = Array.from({ length: 400 }, () => pickAngle([0]));
  check('no hole opens toward the ring of stones', angles.every((a) => Math.hypot(LAMP.x + Math.cos(a) * FAR - 0, LAMP.z + Math.sin(a) * FAR - 48) > 50));

  // -- Alone --
  let hub = fakeHub();
  const ada = hub.add('ada', undefined, undefined, holder({ shy: 4 }));
  hub.run(1);
  check('nothing before its time', !hub.sent.at(-1).on && hub.sent.at(-1).from === nightOf(1000).from);
  hub.run(8);
  check('it comes when somebody is at the lamp, and the neighbors with it', hub.sent.at(-1).on && hub.sent.at(-1).helpers === 3 && hub.holes().length === 1);
  let row = hub.night();
  check('one slow person holds the first night', row.held && row.n === 1 && hub.data.streak === 1 && row.by[0][1] === 'ADA' && row.by[0][2] > 20, JSON.stringify(row));
  check('and their name goes on the lamp', hub.sent.at(-1).by.join() === 'ADA');
  check('and is paid for it', hub.paid.get(ada.profile.pid) === PAY.NIGHT);
  hub.run(60);
  check('once a night', hub.data.rows.length === 1 && !hub.sent.at(-1).on);
  check('alone it’s still possible much later', trial(5, 1).held && trial(12, 1).held && trial(40, 1).held);

  hub = fakeHub();
  hub.t -= 100_000;
  hub.add('waits');
  hub.run(105);
  check('waiting quietly at the lamp counts as being there', hub.sent.at(-1).on);

  // -- Nobody, and nobody trying --
  hub = fakeHub();
  hub.add('far', 0, -200);
  hub.night();
  check('with nobody at the lamp the night doesn’t count', !hub.data.rows.length && hub.data.streak === 0 && !hub.data.scar);
  hub = fakeHub(1000, { streak: 13, best: 20, day: -1, scar: 0, rows: [], people: {} });
  const bo = hub.add('bo');
  hub.run(12);
  bo.signalAt = hub.t; // one try, from nowhere useful, then hands down
  hub.run(1);
  bo.signalAt = 0;
  bo.does = (c) => { c.x += Math.sin(hub.t / 900); };
  row = hub.night();
  check('the dark wins if you let it', !row.held && row.secs > 25 && row.secs < 150 && hub.data.scar === 1, JSON.stringify(row));
  check('but one person alone doesn’t cost everybody their streak', hub.data.streak === 13 && hub.last(bo, 'night_end').before === 13);
  bo.does = null;
  hub.run(1);
  Object.assign(bo, { x: LAMP.x + 60, z: LAMP.z, signalAt: hub.t });
  hub.run(20);
  const some = hub.data.scar;
  check('arms out by the lamp bring it back', some < 0.7 && some > 0.4, String(some));
  hub.run(45);
  check('all the way', hub.data.scar === 0);

  // -- Together --
  hub = fakeHub(1000, { streak: 13, best: 13, day: -1, scar: 0, rows: [], people: {} });
  const team = ['a', 'b'].map((id) => hub.add(id, undefined, undefined, holder()));
  hub.run(30);
  for (const c of team) c.does = (o) => { o.signalAt = 0; o.x += Math.sin(hub.t / 900); };
  row = hub.night();
  check('a lost night takes a shared streak back to its last rest', !row.held && row.n === 14 && hub.data.streak === 10 && hub.data.best === 13 && hub.last(team[0], 'night_end').streak === 10);
  hub.nextEvening();
  hub.run(4);
  check('and the lamp is lit again by the next night', hub.data.scar === 0 && hub.sent.at(-1).on);

  const wins = (n, count, how) => [0, 1, 2].filter(() => trial(n, count, how)?.held).length;
  check('two with linked arms hold a hard night', wins(20, 2, {}) >= 2);
  check('two who never touch do not', wins(50, 2, { apart: true }) <= 1);
  check('a crowd can hold', wins(10, 12, {}) >= 2 && wins(30, 30, {}) >= 2);
  hub = fakeHub();
  for (let i = 0; i < 5; i++) hub.add(`c${i}`, LAMP.x + i * 3, LAMP.z + 5, holder({ shy: 9 }));
  hub.run(12);
  check('with enough people it comes from two sides', hub.holes().length === 2 && hub.sent.at(-1).helpers === 0);

  // -- Calling for help --
  hub = fakeHub();
  const [cy, di] = ['c', 'd'].map((id) => hub.add(id, undefined, undefined, holder()));
  cy.profile.pid = 'cccccccccc';
  di.profile.pid = 'dddddddddd';
  hub.ask(di, 'night_came', { pid: 'cccccccccc' });
  hub.ask(cy, 'night_came', { pid: 'cccccccccc' });
  hub.ask(cy, 'night_came', { pid: { x: 1 } });
  hub.night();
  check('whoever called and whoever came both get more', hub.paid.get('cccccccccc') === PAY.NIGHT + PAY.NIGHT_CALLED && hub.paid.get('dddddddddd') === PAY.NIGHT + PAY.NIGHT_CALLED);

  // -- Leaving --
  hub = fakeHub();
  const eve = hub.add('eve', undefined, undefined, holder());
  const watcher = hub.add('far', 0, -400);
  hub.run(20);
  hub.clients.delete('eve');
  hub.run(12);
  check('if everyone leaves, it leaves too', !hub.sent.at(-1).on && !hub.data.rows.length && hub.last(watcher, 'dark').h.length === 0 && !!eve);

  // -- What's written down --
  hub = fakeHub();
  const reader = hub.add('reader', undefined, undefined, holder());
  for (let i = 0; i < 25; i++) { hub.night(); hub.nextEvening(); }
  let log = hub.ask(reader, 'night_ask');
  check('every night is written down, newest first', log.rows.length === 20 && log.more && log.rows[0].n === 25 && log.rows[0].id > log.rows[1].id);
  check('with who has held the most', log.top[0][1] === 'READER' && log.top[0][2] === 25);
  log = hub.ask(reader, 'night_ask', { before: log.rows.at(-1).id });
  check('and older ones on asking', log.rows.length === 5 && !log.more && log.rows.at(-1).n === 1);
  check('nonsense is read as the start', hub.ask(reader, 'night_ask', { before: { x: 1 } }).rows.length === 20);

  // -- For real --
  const real = await join('a'.repeat(32), 'Ada');
  const n = real.welcome.night;
  check('everyone is told on arriving', n && n.streak === 0 && n.on === false && n.to > n.from && n.to > real.welcome.t);
  real.send({ type: 'night_ask', before: -4 });
  real.send({ type: 'night_came', pid: '__proto__' });
  await sleep(300);
  check('and can read the log', real.last('nights')?.rows.length === 0);
  await restart();
  const again = await join('a'.repeat(32), 'Ada');
  check('it’s there after a restart', again.welcome.night?.streak === 0);
}
