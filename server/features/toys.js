import { BALL, DOORS, PLANK, ballRests, doorAt, kickBall, stepBall, thrown } from '../../public/shared/toys.js';

/**
 * The ball, the plank and the doors. Nothing's saved: they're toys.
 *
 * Client → server: toy_ask · ball_hit {v:[x,y,z]} · plank_land {end, v} · door_push {i, dir}
 * Server → client: ball {b, sides, sun, by?, fell?} · plank {down, power, fridge?} · doors {from, dir, to, age, open, by?}
 */
const TICK = 50;
const NEAR = 520;
const num = (v, most) => (Number.isFinite(v) ? Math.max(-most, Math.min(most, v)) : 0);

export function register(hub) {
  const near = (at, msg) => { for (const c of hub.clients.values()) if (Math.hypot(c.x - at.x, c.z - at.z) < NEAR) hub.send(c, msg); };

  // The ball.
  const b = { x: BALL.x, y: BALL.r, z: BALL.z, vx: 0, vy: 0, vz: 0 };
  let awake = false, sides = 0, last = '', sun = 0, sinceTold = 0;
  const touched = new Map();
  const ballNow = (extra) => ({ type: 'ball', b: [b.x, b.y, b.z, b.vx, b.vy, b.vz].map((v) => Math.round(v * 100) / 100), sides, sun: Math.max(0, sun - hub.now()) / 1000, ...extra });
  hub.on('ball_hit', (c, m) => {
    const t = hub.now();
    if (sun || t - (touched.get(c.id) ?? 0) < 280 || Math.hypot(b.x - c.x, b.z - c.z) > BALL.r + 9 || Math.abs(b.y - c.y - 5) > BALL.r + 12) return;
    touched.set(c.id, t);
    const v = Array.isArray(m.v) ? m.v : [];
    kickBall(b, c, { x: num(v[0], 60), y: num(v[1], 60), z: num(v[2], 60) });
    // Two people keep a thing going faster than one. Nobody needs telling.
    sides = Math.min(BALL.sides, sides + (sides && last !== c.id ? 2 : 1));
    last = c.id;
    awake = true;
    if (sides === BALL.sides) sun = t + BALL.sunSeconds * 1000;
    near(b, ballNow({ by: c.id }));
  }, { perSecond: 4, burst: 6 });

  function tickBall() {
    if (sun) {
      if (hub.now() < sun) return;
      sun = 0; sides = 0;
      Object.assign(b, { x: BALL.x, y: BALL.sunHeight, z: BALL.z, vx: 0, vy: 0, vz: 0 });
      awake = true;
      near(b, ballNow());
    }
    if (!awake) return;
    let fell = false;
    for (let i = 0; i < 3; i++) fell = stepBall(b, TICK / 3000) || fell;
    sinceTold += TICK;
    if (fell && sides) { sides = 0; last = ''; sinceTold = 0; near(b, ballNow({ fell: true })); }
    if (ballRests(b)) { awake = false; near(b, ballNow()); } else if (sinceTold > 700) { sinceTold = 0; near(b, ballNow()); }
  }

  // The plank. The fridge's end is down until somebody sees to it.
  let down = -1, lands = 0, speed = 0;
  const tip = (end, power, fridge) => { down = end; near(PLANK, { type: 'plank', down, power, ...(fridge ? { fridge } : {}) }); };
  hub.on('plank_land', (c, m) => {
    const end = m.end === 1 ? 1 : -1;
    if (end === down || Math.hypot(c.x - PLANK.x - end * PLANK.seat, c.z - PLANK.z) > 12 || c.y > 24) return;
    const power = thrown(Math.abs(num(m.v, 130)));
    if (end === 1 && !lands) {
      speed = power * 0.8;
      const air = (2 * speed) / PLANK.gravity;
      lands = hub.now() + air * 1000;
      tip(end, power, speed);
    } else tip(end, power);
  }, { perSecond: 4, burst: 6 });
  function tickPlank() {
    if (!lands || hub.now() < lands) return;
    lands = 0;
    if (down === 1) tip(-1, Math.min(PLANK.hardest, speed + 32));
  }

  // The doors.
  /** @type {{ from: number, dir: number, to: number, at: number, open: number, ends: number } | null} */
  let row = null;
  const end = (dir) => (dir > 0 ? DOORS.count - 1 : 0);
  const rowNow = (extra) => (row ? { type: 'doors', from: row.from, dir: row.dir, to: row.to, age: (hub.now() - row.at) / 1000, open: row.open, ...extra } : { type: 'doors', dir: 0 });
  hub.on('door_push', (c, m) => {
    const i = Math.round(num(m.i, 99));
    const dir = m.dir === -1 ? -1 : 1;
    // The two at the ends are the ones that open.
    if (row || i < 1 || i > DOORS.count - 2 || i === DOORS.gap) return;
    const d = doorAt(i);
    if (Math.hypot(c.x - d.x, c.z - d.z) > 12) return;
    const over = (DOORS.gap - i) * dir > 0;
    row = { from: i, dir, to: over ? DOORS.gap - dir : end(dir) - dir, at: hub.now(), open: -1, ends: 0 };
    near(d, rowNow());
  }, { perSecond: 2, burst: 4 });
  function tickDoors() {
    if (!row) return;
    const age = (hub.now() - row.at) / 1000;
    const { gap, step } = DOORS;
    const at = doorAt(gap);
    if (!row.ends && age >= Math.abs(row.to - row.from) * step + step) {
      if (row.to === gap - row.dir) {
        // One's missing. Unless somebody's standing where it was.
        const who = [...hub.clients.values()].find((c) => Math.hypot(c.x - at.x, c.z - at.z) < DOORS.reach && c.y < 12);
        if (who) { row.to = end(row.dir) - row.dir; near(at, rowNow({ by: who.id })); return; }
        row.ends = age + 5;
      } else {
        // Knocking three fallen doors over isn't worth a door opening: the whole row, over the gap, is.
        if ((gap - row.from) * row.dir > 0) { row.open = end(row.dir); near(at, rowNow()); }
        row.ends = age + (row.open < 0 ? 5 : DOORS.openSeconds);
      }
    }
    if (row.ends && age > row.ends) { row = null; near(at, rowNow()); }
  }

  hub.on('toy_ask', (c) => { hub.send(c, ballNow()); hub.send(c, { type: 'plank', down, power: 0 }); hub.send(c, rowNow()); }, { perSecond: 1, burst: 4 });
  hub.every(TICK, () => { tickBall(); tickPlank(); tickDoors(); });
  hub.onLeave((c) => touched.delete(c.id));
}
