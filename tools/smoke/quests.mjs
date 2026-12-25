import { CAST, VOICES } from '../../public/modules/npc-cast.js';
import { FLAGS } from '../../public/shared/story.js';
import { ITEMS, PAINT_ITEM } from '../../public/shared/unlocks.js';
import { BY_KEY, MAT, PIECES, TINTS } from '../../public/shared/pieces.js';
import { WARDROBE, defaultLook, fitLook } from '../../public/shared/clothes.js';
import { LOTS, REGIONS, WORLD_LIMIT, lampOf } from '../../public/shared/land.js';
import * as Q from '../../public/shared/quests.js';

const near = (bot, at) => bot.at(at.x, 0, at.z);

/** Everyone can be told something different, every answer goes somewhere, and nobody gets what they weren't given. */
export async function run(check, { join, sleep, restart }) {
  // -- The writing --
  const answers = Q.QUESTS.flatMap((q) => q.answers.map((a) => ({ q, a })));
  const lines = Q.QUESTS.flatMap((q) => [q.ask, ...q.answers.flatMap((a) => [a.reply, a.thanks ?? [], a.wait ? [a.wait] : [], ...a.steps.map((s) => s.lines ?? [])])].flat().map((l) => ({ who: q.who, text: typeof l === 'string' ? l : l.text, by: l.who })));
  check('nobody but Tam raises their voice in a quest', !lines.some((l) => l.text.includes('!') && l.who !== 'tam' && !/A door!|A door, for/.test(l.text)), lines.filter((l) => l.text.includes('!') && l.who !== 'tam'));
  check('everyone in one exists', Q.QUESTS.every((q) => CAST[q.who]) && lines.every((l) => !l.by || CAST[l.by] || VOICES[l.by]));
  const real = (id) => FLAGS.has(id) || Q.KNOWN.has(id);
  check('every quest waits for something real', Q.QUESTS.every((q) => [...q.needs, ...(q.early ?? []), ...(q.skip ? [q.skip.flag] : [])].every(real)) && answers.every(({ a }) => a.steps.every((s) => s.kind !== 'flag' || real(s.flag))));
  check('every quest has at least three answers, and every answer leaves you something', Q.QUESTS.every((q) => q.answers.length >= 3) && answers.every(({ a }) => a.gives.length > 0));
  check('an answer that takes doing says how, and what happens after', answers.every(({ a }) => !a.steps.length || (a.steps.every((s) => s.hint) && a.wait && a.thanks?.length)));
  const given = new Set([...Object.values(Q.POCKET).map((p) => p.item), ...answers.flatMap(({ a }) => a.gives)]);
  check('everything there is to unlock can be, and nothing else is promised', [...given].every((id) => ITEMS[id]) && Object.keys(ITEMS).every((id) => given.has(id)), Object.keys(ITEMS).filter((id) => !given.has(id)));
  const worn = new Set(WARDROBE.flatMap((p) => p.options.map((o) => o.item).filter(Boolean)));
  const paints = new Set(Object.values(PAINT_ITEM));
  const missing = Object.entries(ITEMS).filter(([id, i]) => !(i.for === 'house' ? BY_KEY[id]?.group === 'gift' : i.for === 'you' ? worn.has(id) : paints.has(id)));
  check('and each one is a real thing for a house or a person', missing.length === 0, missing);
  check('no gift without a giver', Object.values(PIECES).filter((d) => d.group === 'gift').every((d) => given.has(d.key)) && [...worn].every((id) => given.has(id)) && Object.keys(PAINT_ITEM).every((i) => TINTS[i]));
  check('places are on the ground there is', answers.every(({ a }) => a.steps.every((s) => {
    const at = [Q.stepPlace(s, 0), s.kind === 'bring' ? Q.placeOf(s.from, 0) : { x: 0, z: 0 }];
    return s.kind === 'flag' || at.every((p) => p && Math.abs(p.x) < WORLD_LIMIT && Math.abs(p.z) < WORLD_LIMIT);
  })) && Object.keys(REGIONS).every((id) => { const s = Q.stopAt(id); return Math.hypot(s.x - REGIONS[id].x, s.z - REGIONS[id].z) < REGIONS[id].r; }));

  // Every answer to every quest, by the rules alone.
  const stuck = answers.filter(({ q, a }) => {
    const m = Q.fresh();
    const has = (id) => q.needs.includes(id);
    if (!Q.choose(m, q.id, a.id, has) || Q.choose(m, q.id, a.id, has)) return true;
    for (let n = 0; n < a.steps.length; n++) if (Q.finish(m, q.id) || Q.step(m, q.id, n + 1) || !Q.step(m, q.id, n)) return true;
    if (a.steps.length && !Q.finish(m, q.id)) return true;
    return !m.log[q.id].done || !a.gives.every((id) => m.have.includes(id)) || Q.streetOf(m)?.gray;
  });
  check('every answer can be seen through to the end', stuck.length === 0, stuck.map(({ q, a }) => `${q.id}:${a.id}`));

  // -- Clothes from before there were hats --
  const old = defaultLook('someone').slice(0, 6);
  check('an old look still fits, bareheaded', JSON.stringify(fitLook(old)) === JSON.stringify([...old, 0, 0, 0, 0]) && !fitLook([1]) && !fitLook('x'));
  check('nobody is born wearing a present', Array.from({ length: 300 }, (_, i) => defaultLook(`p${i}`)).every((l) => l.every((v, i) => !WARDROBE[i].options[v].item)));

  // -- Two people, one street apart --
  const ada = await join('a'.repeat(32), 'Ada');
  const bo = await join('b'.repeat(32), 'Bo');
  let k = 0;
  const act = async (bot, type, more = {}) => {
    bot.send({ type, k: ++k, ...more });
    await sleep(90);
    return bot.last('quests')?.mine;
  };
  const story = async (bot, ...ids) => { for (const id of ids) bot.send({ type: 'story', id }); await sleep(80); };
  check('a new player starts with an empty pocket', ada.welcome.quests?.mine.pocket === '' && ada.welcome.quests.mine.have.length === 0);

  const lamp = lampOf(ada.welcome.land.mine);
  ada.at(lamp.x + 400, 0, lamp.z);
  await sleep(80);
  check('nothing can be pocketed from across town', (await act(ada, 'pocket', { id: 'key' })).pocket === '');
  near(ada, lamp);
  near(bo, lampOf(bo.welcome.land.mine));
  await sleep(80);
  await act(ada, 'pocket', { id: '__proto__' });
  check('one thing fits in a pocket', (await act(ada, 'pocket', { id: 'key' })).pocket === 'key' && (await act(ada, 'pocket', { id: 'tape' })).pocket === 'key');
  await act(bo, 'pocket', { id: 'sample' });
  for (const b of [ada, bo]) b.send({ type: 'lamp_light' });
  await sleep(200);
  await story(ada, 'mika_lit');
  await story(bo, 'mika_lit');
  check('your lamp burns the color of it, for everyone', bo.log.some((m) => m.type === 'street' && m.lot === ada.welcome.land.mine && m.s.lamp === 'key') && ada.log.some((m) => m.type === 'street' && m.lot === bo.welcome.land.mine && m.s.lamp === 'sample'));

  const mikaA = Q.whereIs('mika', ada.welcome.land.mine);
  const mikaB = Q.whereIs('mika', bo.welcome.land.mine);
  near(ada, mikaA);
  near(bo, mikaB);
  await sleep(80);
  check('nobody asks before you’ve met', !(await act(ada, 'choose', { q: 'draft', a: 'door' })).log.draft);
  let a = await act(ada, 'choose', { q: 'hello', a: 'live' });
  let b = await act(bo, 'choose', { q: 'hello', a: 'house' });
  check('two people can tell her two different things', a.log.hello.a === 'live' && a.have.includes('small-radio') && b.log.hello.a === 'house' && b.have.includes('photo-street') && !b.have.includes('small-radio'));
  a = await act(ada, 'choose', { q: 'hello', a: 'woke' });
  check('what you said, you said', a.log.hello.a === 'live' && !a.have.includes('mug'));

  await story(ada, 'mika_met', 'mika_door');
  await story(bo, 'mika_met', 'mika_door');
  a = await act(ada, 'choose', { q: 'draft', a: 'door' });
  check('an answer with work in it isn’t done yet', a.log.draft.a === 'door' && !a.log.draft.done && !a.have.includes('odd-door'));
  check('and can’t be thanked for', !(await act(ada, 'finish', { q: 'draft' })).log.draft.done);
  near(ada, { x: 0, z: 0 });
  await sleep(80);
  check('nor done from somewhere else', (await act(ada, 'step', { q: 'draft', n: 0 })).log.draft.n === 0);
  near(ada, mikaA);
  await sleep(80);
  a = await act(ada, 'step', { q: 'draft', n: 0 });
  check('the door is up before she’s said a word', a.log.draft.n === 1 && !a.log.draft.done && bo.last('street')?.s.door === 'door');
  const before = ada.last('tokens')?.n ?? ada.welcome.tokens.n;
  a = await act(ada, 'finish', { q: 'draft' });
  check('then she says something, and it’s yours', a.log.draft.done && a.have.includes('odd-door') && a.have.includes('toolbelt') && ada.last('tokens')?.n === before + Q.QUEST_PAY);
  const twice = ada.last('tokens').n;
  await act(ada, 'finish', { q: 'draft' });
  check('once', ada.last('tokens').n === twice);

  // -- The easy way, and back --
  await act(bo, 'choose', { q: 'draft', a: 'blanket' });
  b = await act(bo, 'let', { q: 'draft', sample: true });
  check('a sample does it at once, and the street goes gray for it', b.log.draft.done && b.log.draft.free && b.samples === 0 && b.have.includes('curtain') && ada.last('street')?.s.gray === 1);
  await story(bo, 'mika_radio');
  await act(bo, 'choose', { q: 'goodnight', a: 'back' });
  check('it only works once', !(await act(bo, 'let', { q: 'goodnight', sample: true })).log.goodnight.done);
  check('Tam isn’t everywhere either', !(await act(bo, 'let', { q: 'goodnight', sample: false })).log.goodnight.done);
  near(bo, Q.TAM);
  await sleep(80);
  check('but he’s always happy to', (await act(bo, 'let', { q: 'goodnight', sample: false })).log.goodnight.done && ada.last('street')?.s.gray === 2);
  near(bo, mikaB);
  await sleep(80);
  b = await act(bo, 'step', { q: 'draft', n: 0 });
  check('do it by hand after all and some color comes back', !b.log.draft.free && b.log.draft.done && ada.last('street')?.s.gray === 1);

  // -- What's yours, and what isn't --
  const lot = ada.welcome.land.mine;
  near(ada, LOTS[lot]);
  near(bo, LOTS[bo.welcome.land.mine]);
  await sleep(500);
  const put = async (bot, ...p) => {
    const n = bot.count('piece_add');
    bot.send({ type: 'piece_add', lot, k: ++k, ps: [p.map((v, i) => (i > 1 && i < 5 ? v * 16 : v))] });
    await sleep(150);
    return bot.count('piece_add') > n ? 'up' : bot.last('piece_no')?.why;
  };
  await ada.keep();
  await put(ada, BY_KEY.foundation.id, MAT.CONCRETE, 0, 0, 0, 0, 0);
  const tries = [await put(ada, BY_KEY.mug.id, MAT.PLASTER, 0, 2, 0, 0, 0), await put(ada, BY_KEY.wall.id, MAT.TIMBER, 0, 2, 8, 0, 20)];
  check('you can’t put down what nobody gave you, or paint with it', tries.join() === 'locked,locked', tries);
  const radio = await put(ada, BY_KEY['small-radio'].id, MAT.TIMBER, 0, 2, 0, 0, 0);
  check('but what you were given goes anywhere in the house', radio === 'up', radio);
  const look = [...ada.welcome.look];
  const wear = async (bot, part, item) => {
    const i = WARDROBE.findIndex((p) => p.id === part);
    const n = [...look];
    n[i] = WARDROBE[i].options.findIndex((o) => o.item === item);
    bot.send({ type: 'wear', look: n });
    await sleep(100);
    return n;
  };
  await wear(ada, 'head', 'beanie');
  check('nor wear it', !bo.last('player_look'));
  const cord = await wear(ada, 'neck', 'key');
  check('what’s yours, everyone sees on you', JSON.stringify(bo.last('player_look')?.look) === JSON.stringify(cord));

  // -- Odds and ends --
  near(ada, Q.LOST[2]);
  await sleep(80);
  const purse = ada.last('tokens').n;
  await act(ada, 'lost', { i: 2 });
  await act(ada, 'lost', { i: 2 });
  a = await act(ada, 'lost', { i: 3 });
  check('a lost thing is found once, where it is', JSON.stringify(a.lost) === '[2]' && ada.last('tokens').n === purse + Q.LOST_PAY);
  near(ada, REGIONS.CHIP_MESA);
  await sleep(80);
  await act(ada, 'been', { id: 'NEON_WARD' });
  a = await act(ada, 'been', { id: 'CHIP_MESA' });
  check('the ticket knows where you’ve really walked', JSON.stringify(a.been) === '["CHIP_MESA"]');
  ada.send({ type: 'tape' });
  await sleep(80);
  check('no music from an empty pocket', bo.count('tape') === 0);
  for (const type of ['pocket', 'choose', 'step', 'finish', 'let', 'lost', 'been']) ada.send({ type, q: 'constructor', a: {}, n: 1e9, id: ['x'], i: -1, k: 'k' });
  await sleep(1200);

  await restart();
  const again = await join('a'.repeat(32), 'Ada');
  const cy = await join('c'.repeat(32), 'Cy');
  check('it’s all still true tomorrow', again.welcome.quests.mine.log.draft.done && again.welcome.quests.mine.have.includes('odd-door') && JSON.stringify(again.welcome.look) === JSON.stringify(cord));
  const seen = cy.welcome.quests.streets;
  check('and someone new walks past two different streets', seen[ada.welcome.land.mine]?.door === 'door' && seen[bo.welcome.land.mine]?.door === 'blanket' && seen[bo.welcome.land.mine]?.gray === 1, seen);
}
