// Prints every line in the game into the end of docs/next/STORY.md. `node tools/script.mjs --check` only compares.
import { readFileSync, writeFileSync } from 'node:fs';
import { CAST, HEAD, SCENES, VOICES } from '../public/modules/npc-cast.js';
import { LOST, POCKET, QUESTS } from '../public/shared/quests.js';
import { ITEMS } from '../public/shared/unlocks.js';

const FILE = new URL('../docs/next/STORY.md', import.meta.url);
const MARK = '<!-- script: printed from public/modules/npc-cast.js and public/shared/quests.js by tools/script.mjs, edit it there -->';

const line = (l) => (typeof l === 'string' ? `- ${l}` : `- **${(CAST[l.who] ?? VOICES[l.who])?.name ?? l.who}:** ${l.text}`);
const when = ({ needs, not, when: hour, again }) => [
  needs?.length && `after ${needs.join(', ')}`, not?.length && `not after ${not.join(', ')}`, hour && `by ${hour}`, again && 'every time',
].filter(Boolean).join('; ') || 'first';
const entry = (t) => `*${when(t)}${t.sets?.length ? ` → ${t.sets.join(', ')}` : ''}*\n${t.lines.map(line).join('\n')}`;

export function script() {
  const out = [MARK, '', '### Scenes', ''];
  for (const [id, lines] of Object.entries(SCENES)) out.push(`*${id}*\n${lines.map(line).join('\n')}`, '');
  for (const p of Object.values(CAST)) {
    out.push(`### ${p.name}`, '');
    for (const t of p.talk) out.push(entry(t), '');
    out.push(`*small talk*\n${p.idle.map(line).join('\n')}`, '');
  }
  out.push('### In the grass', '');
  for (const p of Object.values(POCKET)) out.push(`- **${p.name}.** ${p.does} *${p.first}* Gives: ${ITEMS[p.item].name}`);
  out.push('');
  out.push('### Quests', '');
  for (const q of QUESTS) {
    out.push(`#### ${q.name}`, '', `*${CAST[q.who].name}, after ${q.needs.join(', ')}${q.early ? `; or already after ${q.early.join(', ')}` : ''}*\n${q.ask.map(line).join('\n')}`, '');
    for (const a of q.answers) {
      out.push(`**“${a.say}”** → ${a.gives.map((id) => ITEMS[id].name).join(', ')}\n\n${a.reply.map(line).join('\n')}`, '');
      for (const s of a.steps) out.push(`*${s.hint}*${s.lines ? `\n${s.lines.map((l) => line({ who: s.who, text: l })).join('\n')}` : ''}`, '');
      if (a.wait) out.push(`*meanwhile*\n- ${a.wait}`, '');
      if (a.thanks) out.push(`*after*\n${a.thanks.map(line).join('\n')}`, '');
    }
  }
  out.push('### Lost things', '', LOST.map((l) => `- ${l.line}`).join('\n'), '');
  out.push('### The Head', '');
  for (const [id, list] of Object.entries(HEAD)) {
    out.push(`#### ${id}`, '');
    if (list.every((t) => typeof t === 'string' || t.text)) out.push(list.map(line).join('\n'), '');
    else for (const t of list) out.push(entry(t), '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

/** Whether the document has the lines the game has. */
export const inSync = () => readFileSync(FILE, 'utf8').endsWith(script());

if (process.argv[1]?.endsWith('script.mjs')) {
  if (process.argv.includes('--check')) {
    if (!inSync()) { console.error('docs/next/STORY.md is behind the cast: run node tools/script.mjs'); process.exit(1); }
  } else {
    const doc = readFileSync(FILE, 'utf8');
    writeFileSync(FILE, doc.slice(0, doc.indexOf(MARK)) + script());
  }
}
