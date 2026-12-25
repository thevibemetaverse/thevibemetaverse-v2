import { createHash } from 'crypto';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { join as path } from 'path';
import { LOTS } from '../../public/shared/land.js';
import { PIECES, Structure, decodeBuild, encodeBuild } from '../../public/shared/pieces.js';
import { CELL_COUNT, encodeGrid, isBlockValue } from '../../public/shared/plots-codec.js';
import { BUILDS } from '../../server/features/plots-builds.js';
import { rebuild } from '../../server/old-homes.js';

const FIXTURES = new URL('../fixtures/v1/', import.meta.url);
const hash = (token) => createHash('sha256').update(token).digest('hex');
const ADA = 'ada-from-before'.padEnd(32, '0');
const BO = 'bo-from-before'.padEnd(32, '0');

/** The sample save, with its two people behind tokens we know. */
function v1(name) {
  const people = { '3af0bdd884161de354610df0b635f27b35c203254ca8d166c1b4767b1a16c6d0': ADA, fdf6557337a5729adecc06786ebe9f0eb5ed4b7812b9279a0a3167f8eee5f5f8: BO };
  let text = readFileSync(new URL(name, FIXTURES), 'utf8');
  for (const [key, token] of Object.entries(people)) text = text.replaceAll(key, hash(token)).replaceAll(key.slice(0, 10), hash(token).slice(0, 10));
  return text;
}
const files = readdirSync(FIXTURES);

/** Coming back from the first version: same home, same friends, nothing lost, whatever state the files are in. */
export async function run(check, { join, sleep, restart, dataDir }) {
  // ── The rebuild itself, on every old house there was and some there wasn't ──
  const plots = JSON.parse(v1('plots.json')).plots;
  const noise = new Uint16Array(CELL_COUNT);
  for (let i = 0, r = 7; i < 6000; i++) {
    r = (r * 48271) % 2147483647;
    if (isBlockValue(r % 1024)) noise[(r >> 4) % CELL_COUNT] = r % 1024;
  }
  const old = { ada: plots[7].blocks, bo: plots[8].blocks, ...Object.fromEntries(Object.entries(BUILDS).map(([k, make]) => [k, encodeGrid(make(3))])), noise: encodeGrid(noise), solid: encodeGrid(new Uint16Array(CELL_COUNT).fill(12)) };
  const made = Object.fromEntries(Object.entries(old).map(([k, blocks]) => [k, rebuild(blocks)]));
  check('every old house stands on its own', Object.values(made).every(({ pieces }) => {
    const back = decodeBuild(encodeBuild(pieces));
    const { strength } = new Structure(back);
    return pieces.length < 4000 && pieces.every((p, i) => (!p && !back[i]) || (back[i] && strength[i] > 0.06 && Math.abs(p.x) <= 64 && Math.abs(p.z) <= 64));
  }));
  const has = (k, key) => made[k].pieces.some((p) => p && PIECES[p.t].key === key);
  check('with walls, a way in, windows and a light', Object.keys(BUILDS).every((k) => ['doorway', 'door', 'lamp', 'generator'].every((key) => has(k, key)) && ['window', 'window-half', 'glass-wall'].some((key) => has(k, key))));
  check('nonsense makes nothing, quietly', [undefined, null, 5, '', '!!', 'AAAA', {}].every((b) => !rebuild(b).pieces.some(Boolean)));

  // ── Someone comes home ──
  const lay = (change = {}) => () => {
    rmSync(dataDir, { recursive: true, force: true });
    cpSync(FIXTURES, dataDir, { recursive: true });
    for (const f of files) writeFileSync(path(dataDir, f), change[f] ?? v1(f));
  };
  const read = (f) => JSON.parse(readFileSync(path(dataDir, f), 'utf8'));
  await restart(lay());
  check('the old files are put away untouched first', files.every((f) => readFileSync(path(dataDir, 'v1', f), 'utf8') === v1(f)));

  const stranger = await join('s'.repeat(32), 'Sam');
  let ada = await join(ADA, 'Ada');
  const lot = ada.welcome.land.mine;
  check('an old owner has a lot with its lamp lit', ada.welcome.returned === true && ada.welcome.land.lit && ada.welcome.land.lots.some((l) => l.i === lot && l.name === 'Ada'));
  check('and nobody else’s', stranger.welcome.land.mine !== lot && !stranger.welcome.returned && !stranger.welcome.land.lit);
  check('the street around it has loaded', ada.welcome.land.tiles.length > 100);
  check('friends, dust and name came along', ada.welcome.friends[0]?.name === 'Bo' && ada.welcome.wallet.dust === 5);
  await sleep(900);
  const pieces = decodeBuild(ada.last('build')?.build);
  check('the house is there', ada.last('build')?.lot === lot && pieces.filter(Boolean).length === made.ada.pieces.filter(Boolean).length);
  check('and so is who may build in it', ada.last('build').crew.some(([pid, name]) => pid === hash(BO).slice(0, 10) && name === 'Bo'));

  const bo = await join(BO, 'Bo');
  check('the next one gets a lot of their own', bo.welcome.returned && bo.welcome.land.mine !== lot);

  // Edits are kept, and it only ever happens once.
  const l = LOTS[lot];
  ada.at(l.x, 0, l.z);
  await sleep(100);
  const chosen = pieces.findIndex((p) => p && PIECES[p.t].key === 'plant');
  ada.send({ type: 'piece_del', lot, ids: [chosen] });
  await sleep(2600);
  await restart();
  ada = await join(ADA, 'Ada');
  await sleep(600);
  const later = decodeBuild(ada.last('build')?.build);
  check('it happens once, and changes since are kept', !ada.welcome.returned && ada.welcome.land.mine === lot && !later[chosen] && later.filter(Boolean).length === pieces.filter(Boolean).length - 1);
  check('the old plots still hold every block', read('plots.json').plots[7].blocks === plots[7].blocks && readFileSync(path(dataDir, 'v1/plots.json'), 'utf8') === v1('plots.json'));

  // A crash that lost the new house but not the old one.
  await restart(() => writeFileSync(path(dataDir, `lots/${lot}.json`), '{"v":1,"bui'));
  ada = await join(ADA, 'Ada');
  await sleep(600);
  check('a house lost half way is built again', ada.welcome.returned && ada.welcome.land.mine === lot && decodeBuild(ada.last('build')?.build).filter(Boolean).length === pieces.filter(Boolean).length);

  // Packed away because they were gone too long.
  const packed = JSON.parse(v1('profiles.json'));
  packed.profiles[hash(ADA)].ext.plots.stash = plots[7].blocks;
  const vacated = JSON.parse(v1('plots.json'));
  vacated.plots[7] = { ...vacated.plots[7], owner: null, blocks: '' };
  await restart(lay({ 'profiles.json': JSON.stringify(packed), 'plots.json': JSON.stringify(vacated) }));
  ada = await join(ADA, 'Ada');
  check('a home packed away while they were gone comes back too', ada.welcome.returned && ada.welcome.land.lit);

  // ── Damaged files: the world opens, and what can be saved is ──
  const alive = async (name) => {
    ada = await join(ADA, 'Ada');
    const ok = !!ada.welcome.land;
    ada.send({ type: 'ping' });
    await sleep(120);
    check(name, ok && ada.count('pong') === 1);
  };
  await restart(lay(Object.fromEntries(files.map((f) => [f, '']))));
  await alive('empty files do not stop the world');
  check('and are kept aside', files.every((f) => existsSync(path(dataDir, 'v1', f))) && readdirSync(dataDir).some((f) => f.startsWith('plots.json.corrupt')));
  await restart(lay(Object.fromEntries(files.map((f) => [f, v1(f).slice(0, Math.floor(v1(f).length / 2))]))));
  await alive('nor do files cut in half');
  check('whose remains are still on disk', readFileSync(path(dataDir, 'v1/plots.json'), 'utf8') === v1('plots.json').slice(0, Math.floor(v1('plots.json').length / 2)));
  await restart(lay(Object.fromEntries(files.map((f, i) => [f, ['null', '[]', '7', '"x"', '{"plots":null,"profiles":[],"list":3,"views":"x"}'][i % 5]]))));
  await alive('nor files that hold something else entirely');

  const bent = JSON.parse(v1('plots.json'));
  bent.plots[2] = null;
  bent.plots[3] = { owner: 7, by: 'x', blocks: 12, lovers: null };
  bent.plots[7].by = [null, { pid: '__proto__', name: {} }, ...bent.plots[7].by];
  bent.plots.length = 12;
  const odd = JSON.parse(v1('profiles.json'));
  odd.profiles.junk = null;
  odd.profiles['e'.repeat(64)] = { ext: null, dust: 'lots' };
  await restart(lay({ 'plots.json': JSON.stringify(bent), 'profiles.json': JSON.stringify(odd) }));
  await alive('one bad neighbour does not spoil the street');
  check('and the good ones still come home', ada.welcome.returned && ada.welcome.land.lit && ada.welcome.wallet.dust === 5);
}
