import { register } from '../../server/features/wonder.js';
import { DAY_LENGTH_MS } from '../../public/modules/constants.js';
import { RING, isNight, slotAngle } from '../../public/shared/wonder.js';
import { lampOf } from '../../public/shared/land.js';

/** Most of it takes minutes, or a particular hour, so it runs against a hub with a clock of its own. */
function fakeHub(t) {
  const hub = {
    t, sent: [], clients: new Map(), saved: 0, now: () => hub.t,
    openStore: (_, data) => ({ data: hub.data ??= data, save: () => { hub.saved++; } }),
    broadcast: (m) => hub.sent.push(JSON.parse(JSON.stringify(m))),
    every: (ms, cb) => { hub.tick = cb; }, onJoin: (cb) => { hub.join = cb; }, onLeave: (cb) => { hub.leave = cb; },
    land: { lots: { 3: {} }, chain: (c) => [...hub.clients.values()].filter((o) => o === c || (o.signalAt && Math.hypot(o.x - c.x, o.z - c.z) < 14)) },
    add(id, x, z, ry = 0) {
      const c = { id, x, y: 0, z, ry, moving: false, flags: 0, signalAt: 0, profile: { pid: `p-${id}`, lastSeen: hub.t } };
      hub.clients.set(id, c);
      return c;
    },
    run(seconds) { for (let i = 0; i < seconds * 2; i++) { hub.t += 500; hub.tick(); } },
    last: (type) => hub.sent.findLast((m) => m.type === type),
  };
  register(hub);
  return hub;
}

const DAY = 1000 * DAY_LENGTH_MS + DAY_LENGTH_MS * 0.2;
const NIGHT = 1000 * DAY_LENGTH_MS + DAY_LENGTH_MS * 0.74;

export async function run(check, { join, sleep }) {
  const ada = await join('a'.repeat(32), 'Ada');
  await sleep(700);
  const w = ada.welcome.wonder;
  check('someone new has not been away', w.away === 0 && w.stars.length === 0 && w.shades.length === 0 && w.now.ring === null);
  check('day is day and night is night', !isNight(DAY) && isNight(NIGHT));

  let hub = fakeHub(DAY);
  const a = hub.add('a', 50, 50, 0);
  const b = hub.add('b', 50, 58, Math.PI);
  hub.run(4);
  check('a glance is only a glance', !hub.last('wonder')?.pairs.length);
  hub.run(5);
  check('two people looking at each other are noticed', hub.last('wonder')?.pairs[0]?.join() === '50,54');
  b.ry = 0;
  hub.run(1);
  check('until one looks away', hub.last('wonder').pairs.length === 0);
  hub.run(12);
  check('and side by side is something else', hub.last('wonder').pairs.length === 0);

  a.signalAt = hub.t;
  hub.run(20);
  check('nothing comes to someone who has only just held still', !hub.last('wonder').perch.a);
  hub.run(12);
  check('patience is noticed', hub.last('wonder').perch.a > 0);
  a.x += 3;
  hub.run(1);
  check('and so is moving', !hub.last('wonder').perch.a);

  const at = (i) => [RING.x + Math.cos(slotAngle(i)) * RING.r, RING.z + Math.sin(slotAngle(i)) * RING.r, Math.atan2(Math.cos(slotAngle(i)), Math.sin(slotAngle(i)))];
  hub = fakeHub(DAY);
  const c = hub.add('c', ...at(2));
  const d = hub.add('d', ...at(3));
  hub.run(5);
  check('standing on the stones is allowed', !hub.last('wonder')?.ring);
  c.signalAt = hub.t;
  hub.run(12);
  check('one person is a start', hub.last('wonder').ring.held.join() === '2' && !hub.last('wonder').ring.closeAt);
  d.signalAt = hub.t;
  hub.run(1);
  check('two is a ring', hub.last('wonder').ring.closeAt > 0 && !hub.last('wonder').ring.fall);
  hub.run(8);
  check('held long enough, it falls', hub.last('wonder').ring.fall > 0 && !hub.last('wonder').ring.back);
  d.signalAt = 0;
  hub.run(1);
  check('and comes back when someone lets go', hub.last('wonder').ring.back > 0);
  c.signalAt = 0;
  hub.run(10);
  check('then it is over', hub.last('wonder').ring === null);

  hub = fakeHub(DAY);
  const pair = () => [hub.add('e', 300, 0), hub.add('f', 309, 0)];
  let two = pair();
  for (const p of two) p.signalAt = hub.t;
  hub.run(12);
  check('nothing overhead by day', !hub.last('wonder_star'));
  hub.t = NIGHT;
  for (const p of two) p.signalAt = hub.t;
  hub.run(6);
  check('not at once', !hub.last('wonder_star'));
  hub.run(3);
  const star = hub.last('wonder_star')?.stars[0];
  check('two people at night leave five marks', star?.p.length === 5 && star.p.every((v) => Math.abs(Math.hypot(...v) - 1) < 0.01) && !('who' in star));
  hub.run(20);
  check('once, however long they hold', hub.sent.filter((m) => m.type === 'wonder_star').length === 1);
  for (const p of two) p.signalAt = 0;
  hub.run(1);
  for (const p of two) p.signalAt = hub.t;
  hub.run(9);
  check('the same two still have one between them', hub.last('wonder_star').stars.length === 1 && hub.data.stars[0].at > star.at);

  const lamp = lampOf(3);
  const g = hub.add('g', lamp.x + 4, lamp.z + 4, 1);
  hub.run(5);
  g.x += 40;
  hub.run(1);
  check('passing by leaves nothing', !hub.last('wonder_shade'));
  g.x -= 40;
  hub.run(10);
  check('nor does still being there', !hub.last('wonder_shade'));
  g.x += 40;
  hub.run(1);
  check('standing a while does', hub.last('wonder_shade')?.lot === 3 && hub.last('wonder_shade').list[0].join() === '4,4,1,0');
  for (const id of ['h', 'i']) {
    const p = hub.add(id, lamp.x - 4, lamp.z + (id === 'h' ? 2 : 6));
    hub.run(10);
    hub.clients.delete(id);
    hub.leave(p);
  }
  check('two are kept', hub.last('wonder_shade').list.length === 2 && hub.data.shades[3].every((s) => s.pid !== 'p-g'));

  const welcome = {};
  hub.join({ profile: { lastSeen: hub.t - 3.2 * 86_400_000 } }, welcome);
  check('days away are counted', welcome.wonder.away === 3 && welcome.wonder.stars.length === 1 && welcome.wonder.shades.length === 1);
  hub.join({ profile: { lastSeen: hub.t - 3_600_000 } }, welcome);
  check('an hour is not a day', welcome.wonder.away === 0);
}
