import { createHash } from 'crypto';
import { mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'fs';
import { createServer } from 'http';
import { join as path } from 'path';
import { LOTS, WORLD_LIMIT, lampOf, lotAt, tileKey, tileOf } from '../../public/shared/land.js';
import { MAT, draft } from '../../public/shared/pieces.js';
import { deliver } from '../../server/deliver.js';

const hash = (token) => createHash('sha256').update(token).digest('hex');
const pass = 'correct horse battery';

/** What a public address attracts: floods, impostors, full disks, crashes and people filling the world for fun. */
export async function run(check, { join, sleep, restart, port, dataDir }) {
  const file = (name) => path(dataDir, name);
  const read = (name) => JSON.parse(readFileSync(file(name), 'utf8'));
  const answer = async (bot, msg) => {
    const n = bot.count('account');
    bot.send(msg);
    for (let i = 0; i < 100 && bot.count('account') === n; i++) await sleep(50);
    return bot.last('account');
  };

  // ── Memory ──
  const ws = { readyState: 1, bufferedAmount: 0, sent: 0, gone: false, send() { this.sent++; }, terminate() { this.gone = true; } };
  deliver(/** @type {any} */ (ws), 'x');
  ws.bufferedAmount = 64 * 1024 * 1024;
  deliver(/** @type {any} */ (ws), 'x');
  check('someone who never reads is let go', ws.sent === 1 && ws.gone);

  const noisy = await join('n'.repeat(32), 'Noisy');
  for (let i = 0; i < 1500; i++) noisy.ws.send('{"nonsense');
  await sleep(500);
  check('rubbish counts as flooding too', noisy.ws.readyState !== 1);

  // ── Models other people's browsers fetch ──
  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  bo.send({ type: 'avatar', avatarUrl: 'https://somewhere.example/huge.glb' });
  await sleep(150);
  const elsewhere = ada.last('player_avatar')?.avatarUrl;
  bo.send({ type: 'avatar', avatarUrl: 'assets/models/hare_animated.glb' });
  await sleep(150);
  check('nobody can point everyone’s browser at their own server', elsewhere === '' && ada.last('player_avatar').avatarUrl.includes('hare'));

  // ── A new password signs the others out ──
  const lamp = lampOf(ada.welcome.land.mine);
  ada.at(lamp.x, 0, lamp.z);
  await sleep(100);
  ada.send({ type: 'lamp_light' });
  await answer(ada, { type: 'account_make', name: 'Ada', pass });
  const thief = await join('t'.repeat(32), 'Thief');
  await answer(thief, { type: 'account_open', name: 'Ada', pass });
  const inside = await join('t'.repeat(32), 'Thief');
  await answer(ada, { type: 'account_pass', pass, next: `${pass} 2` });
  const outside = await join('t'.repeat(32), 'Thief');
  check('a new password signs out every other browser', inside.welcome.account === 'Ada' && !outside.welcome.account && outside.welcome.wallet.pid !== ada.welcome.wallet.pid);
  const twin = await join('w'.repeat(32), 'Twin');
  twin.send({ type: 'account_make', name: 'Twin one', pass });
  twin.send({ type: 'account_make', name: 'Twin two', pass });
  await sleep(700);
  check('two accounts at once make one', twin.log.filter((m) => m.type === 'account' && m.ok).length === 1);

  // ── A disk that fills up, and is emptied ──
  process.env.STORE_RETRY_MS = '500';
  await restart(() => mkdirSync(file('profiles.json.tmp')));
  const cy = await join('c'.repeat(32), 'Cy');
  await sleep(2600);
  const before = Boolean(read('profiles.json').profiles[hash('c'.repeat(32))]);
  rmdirSync(file('profiles.json.tmp'));
  await sleep(1200);
  check('saving picks up again when the disk does', !before && Boolean(read('profiles.json').profiles[hash('c'.repeat(32))]) && cy.ws.readyState === 1);

  // ── An impostor: a token that happens to share somebody's short public id ──
  const eve = 'e'.repeat(32);
  const victim = hash(eve).slice(0, 10) + 'f'.repeat(54);
  process.env.MAX_PASSERSBY = '40';
  await restart(() => {
    const saved = read('profiles.json');
    saved.profiles[victim] = { name: 'Victim', dust: 0, xp: 0, createdAt: 1, lastSeen: 1, ext: { keep: true } };
    writeFileSync(file('profiles.json'), JSON.stringify(saved));
  });
  const imp = await join(eve, 'Eve');
  check('nobody becomes someone else by sharing their short id', imp.welcome.wallet.pid !== victim.slice(0, 10));

  // ── Thousands of visitors who only looked in ──
  const again = await join('a'.repeat(32), 'Ada');
  for (let i = 0; i < 90; i++) (await join(`crowd-${i}`.padEnd(32, '0'), '')).ws.close();
  await restart();
  const kept = read('profiles.json').profiles;
  check('passers-by are forgotten, oldest first', Object.keys(kept).length < 60 && Boolean(kept[hash('crowd-89'.padEnd(32, '0'))]));
  check('but never a home or an account', Boolean(kept[hash('a'.repeat(32))] && kept[victim]) && again.welcome.land.lit);

  // ── The world, filled in by somebody with time on their hands ──
  const spot = LOTS[5];
  const [px, pz] = [tileOf(spot.x), tileOf(spot.z)];
  const mine = hash('a'.repeat(32)).slice(0, 10);
  await restart(() => {
    const land = read('land.json');
    const side = Math.floor(WORLD_LIMIT / 32) - 1;
    for (let i = 0; Object.keys(land.tiles).length < 20_000; i++) land.tiles[tileKey(side - (i % 100), side - Math.floor(i / 100))] ??= 1;
    land.tiles[tileKey(px, pz)] = 1;
    land.owners[tileKey(px, pz)] = mine;
    writeFileSync(file('land.json'), JSON.stringify(land));
  });
  const home = await join('a'.repeat(32), 'Ada');
  const dee = await join('d'.repeat(32), 'Dee');
  const theirs = lampOf(dee.welcome.land.mine);
  dee.at(theirs.x, 0, theirs.z);
  await sleep(100);
  dee.send({ type: 'lamp_light' });
  await sleep(300);
  check('a full world still loads a newcomer’s street', dee.last('land')?.tiles.length > 100);

  const b = draft();
  b.put('foundation', 0, 0, 0, { m: MAT.CONCRETE });
  const [p] = b.pieces;
  const own = LOTS[home.welcome.land.mine];
  home.at(spot.x, 0, spot.z);
  await sleep(100);
  home.send({ type: 'piece_add', lot: own.i, k: 1, ps: [[p.t, p.m, (px * 32 + 16 - own.x) * 16, 0, (pz * 32 + 16 - own.z) * 16, 0, 0]] });
  await sleep(200);
  check('nobody builds on a lot that will be somebody’s', lotAt(px * 32 + 16, pz * 32 + 16) === 5 && home.last('piece_no')?.why === 'lot');

  // ── The portal registry is asked once, however many ask us ──
  let asked = 0;
  const registry = createServer((req, res) => {
    asked++;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify([{ title: 'Us', url: `http://localhost:${port}/` }, { title: 'Them', url: 'https://them.example/' }, { title: 'Broken', url: 'x' }]));
  });
  await new Promise((r) => { registry.listen(0, () => r(undefined)); });
  process.env.PORTALS_SERVER = `http://localhost:${/** @type {any} */ (registry.address()).port}`;
  await restart();
  const lists = await Promise.all(Array.from({ length: 12 }, () => fetch(`http://localhost:${port}/portals.json`).then((r) => r.json())));
  check('the portal registry is asked once, not once a visitor', asked === 1);
  check('and we are not on our own list', lists.every((l) => l.some((e) => e.title === 'Them') && !l.some((e) => e.title === 'Us' || e.title === 'Broken')));
  registry.close();
}
