import { CAST, HEAD, SCENES, VOICES } from '../../public/modules/npc-cast.js';
import { FLAGS, mayRaise } from '../../public/shared/story.js';
import { KNOWN, QUESTS } from '../../public/shared/quests.js';
import { inSync } from '../script.mjs';

/** The script holds together, and the server keeps each player's own place in it. */
export async function run(check, { join, sleep, restart }) {
  // -- The writing --
  const entries = [...Object.values(CAST).flatMap((p) => p.talk), ...Object.values(HEAD).flat()].filter((t) => t.lines);
  const unknown = entries.flatMap((t) => [...(t.needs ?? []), ...(t.not ?? [])]).filter((id) => !FLAGS.has(id) && !KNOWN.has(id));
  check('every condition in the script is a real flag', unknown.length === 0, unknown);

  // Play every road through it: whatever can be raised, is.
  const reachable = new Set();
  for (const end of ['end_open', 'end_finish', 'end_ask']) {
    // Any answer to any quest can be given, once they'd ask it (tools/smoke/quests.mjs plays them all).
    const has = new Set(['lamp_lit', 'mika_lit', 'oz_lit', ...KNOWN, ...QUESTS.flatMap((q) => q.sets ?? [])]);
    for (let grew = true; grew;) {
      grew = false;
      const open = entries.filter((t) => (t.needs ?? []).every((id) => has.has(id)));
      for (const t of open) {
        reachable.add(t);
        for (const id of t.sets ?? []) if (!has.has(id)) { has.add(id); grew = true; }
      }
      for (const id of ['tam_gift', 'chair_back', 'default_copy', 'lake_letter', 'last_lamp', end]) if (mayRaise(id, (f) => has.has(f))) { has.add(id); grew = true; }
    }
  }
  const lost = entries.filter((t) => !reachable.has(t)).map((t) => t.sets?.[0] ?? t.lines[0]);
  check('every line can be reached', lost.length === 0, lost);

  // Only Default raises its voice: Joy, Tam's one slip, and the world where everything was finished.
  const said = (t) => t.lines.map((l) => (typeof l === 'string' ? l : l.text)).join(' ');
  const loud = Object.entries(CAST).filter(([id]) => id !== 'joy' && id !== 'tam')
    .flatMap(([, p]) => [...p.talk.filter((t) => !t.needs?.includes('end_finish')).map(said), ...p.idle]).filter((s) => /!/.test(s));
  check('nobody but Default uses exclamation marks', loud.length === 0, loud);
  const speakers = entries.flatMap((t) => t.lines).filter((l) => typeof l !== 'string' && !CAST[l.who] && !VOICES[l.who]);
  check('every speaker exists', speakers.length === 0 && SCENES.mikaLights.length === 2, speakers);
  check('STORY.md has the lines the game has', inSync());

  // -- The server --
  const ada = await join('a'.repeat(32), 'Ada');
  check('a new player starts with no story', ada.welcome.story?.flags.length === 0, ada.welcome.story);
  for (const id of ['mika_met', 'mika_met', 'chair_back', 'made_up', '__proto__', 7, null, { a: 1 }, 'end_ask', 'tam_gift', 'chair_back']) ada.send({ type: 'story', id });
  await sleep(150);
  const again = await join('a'.repeat(32), 'Ada');
  check('beats are saved once, in order, and only real ones', JSON.stringify(again.welcome.story.flags) === '["mika_met","tam_gift","chair_back"]', again.welcome.story);

  for (const id of ['end_open', 'head_asked', 'end_ask', 'end_finish', 'end_open']) again.send({ type: 'story', id });
  await sleep(150);
  const bob = await join('b'.repeat(32), 'Bob');
  check("nobody else's story shows", bob.welcome.story.flags.length === 0, bob.welcome.story);
  for (let i = 0; i < 90; i++) bob.send({ type: 'story', id: 'nope' });
  bob.send({ type: 'story', id: 'wren_met' });
  await sleep(150);
  const flooded = await join('b'.repeat(32), 'Bob');
  check('a flood is ignored', flooded.welcome.story.flags.length === 0, flooded.welcome.story);

  await restart();
  const back = await join('a'.repeat(32), 'Ada');
  const { flags } = back.welcome.story;
  check('one ending, for good, and it survives a restart', flags.includes('end_finish') && !flags.includes('end_open') && !flags.includes('end_ask'), flags);
}
