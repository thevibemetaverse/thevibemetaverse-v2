// @ts-check
/**
 * What people ask of you, what you can answer, and what comes of it. Data and rules only, run by browser and server alike:
 * the browser so a choice shows at once, the server because it's the one that counts.
 *
 * Every choice is one player's own. Two of them can stand in front of the same person and be told different things. What
 * others can see of it is on your street (`streetOf`): your lamp, Mika's doorway, what you brought back.
 *
 * A quest: someone asks, you give one answer, for good. The answer may take some doing (`steps`), then you go back and
 * are thanked (`thanks`), and the answer's `gives` are yours. An answer with no steps is finished as it's said.
 * Steps: bring · use · hold (arms out) · talk · flag (something the story already watches for).
 *
 * House rule, as in npc-cast.js: nobody uses an exclamation mark except Default.
 *
 * @typedef {import('../modules/npc-cast.js').Line} Line
 * @typedef {{ kind: 'bring', what: string, from: string, to: string, take: string, put: string, hint: string }
 *   | { kind: 'use', at: string, label: string, hint: string }
 *   | { kind: 'hold', at: string, hint: string, loads?: string }
 *   | { kind: 'talk', who: string, lines: Line[], hint: string }
 *   | { kind: 'flag', flag: string, hint: string }} Step
 * @typedef {{ id: string, say: string, reply: Line[], steps: Step[], wait?: string, thanks?: Line[], gives: string[], note: string }} Answer
 *   note: what the notebook remembers of it
 * @typedef {{ id: string, who: string, name: string, needs: string[], early?: string[], ask: Line[], answers: Answer[], sets?: string[], skip?: { flag: string, answer: string } }} Quest
 *   early: enough on its own, for whoever carries the right thing · sets: story flags raised at the end
 *   skip: they did it before they were asked
 * @typedef {{ a: string, n: number, done: boolean, free: boolean }} Entry  n: steps done · free: somebody else did it for you
 * @typedef {{ pocket: string, log: Record<string, Entry>, have: string[], lost: number[], been: string[], samples: number }} Mine
 * @typedef {{ lamp?: string, door?: string, find?: string, photo?: 1, gray?: number }} Street
 */
import { LOTS, REGIONS, lampOf } from './land.js';

/** At most this much asked of anybody at once. */
export const MAX_OPEN = 3;
/** Tokens for seeing something through. */
export const QUEST_PAY = 20;
export const LOST_PAY = 6;

// ── What's in your pocket ─────────────────────────────────────

/** Four things in the grass on the first night, and room for one. `lamp`: the color your streetlight burns. */
export const POCKET = Object.freeze({
  key: { name: 'A door key', take: 'Pocket the key', item: 'key', lamp: '#ffdfae', does: 'It gets warm when something lost is near.', first: 'Oz would know what it opened.' },
  tape: { name: 'A cassette', take: 'Pocket the cassette', item: 'headphones', lamp: '#ffa39e', does: 'Four bars of music. Play it anywhere with V.', first: 'Mika has a radio, and opinions about it.' },
  ticket: { name: 'A tram ticket', take: 'Pocket the ticket', item: 'satchel', lamp: '#92f2df', does: 'From the tram stop, it takes you anywhere you’ve already walked.', first: 'Ferris still checks them.' },
  sample: { name: 'A free sample', take: 'Pocket the sample', item: 'spotless', lamp: '#edf3ff', does: 'Good for one thing you’d rather not do yourself.', first: 'Tam hands them out.' },
});
export const isPocket = (/** @type {unknown} */ id) => typeof id === 'string' && Object.hasOwn(POCKET, id);
/** Where they lie, from the lamp of your lot: an arc around where you come to. @type {Readonly<Record<string, readonly [number, number]>>} */
export const POCKET_AT = Object.freeze({ key: [-1.5, 12.5], tape: [4.5, 9.2], ticket: [11.5, 9.2], sample: [17.5, 12.5] });

// ── Places ────────────────────────────────────────────────────

/** Fixed spots on the Green. `y` only where it isn't the ground. @type {Readonly<Record<string, { x: number, z: number, y?: number }>>} */
const SPOTS = Object.freeze({
  bench: { x: 95, z: 92.6, y: 4.6 },
  platform: { x: 109.5, z: 97.6, y: 1.5 },
  dock: { x: -134, z: 95, y: 0.6 },
  ring: { x: 0, z: 48 },
  boards: { x: -80, z: 38 },
  planks: { x: 182, z: 106 },
  buttercups: { x: 104, z: 190 },
  bakery: { x: -226, z: 118 },
  elm: { x: 240, z: 92 },
  corner: { x: 94, z: 256 },
});
/** Spots on your own street. @type {Readonly<Record<string, (lot: number) => { x: number, z: number }>>} */
const AT_HOME = Object.freeze({
  lamp: (i) => lampOf(i),
  mika: (i) => ({ x: LOTS[i].minX + 71, z: LOTS[i].z + 45 }),
  oz: (i) => ({ x: LOTS[i].minX + 260, z: LOTS[i].z + 50 }),
});
/** Where the thing Oz missed most stands once it's back, beside his house. */
export const findSpot = (/** @type {number} */ lot) => ({ x: LOTS[lot].minX + 234, z: LOTS[lot].z + 48 });

/** @param {string} name @param {number} lot @returns {{ x: number, z: number, y?: number } | null} */
export function placeOf(name, lot) {
  if (Object.hasOwn(SPOTS, name)) return SPOTS[name];
  return Object.hasOwn(AT_HOME, name) && LOTS[lot] ? AT_HOME[name](lot) : null;
}
/** Roughly where someone is to be found, and how far they wander. @param {string} who @param {number} lot @returns {{ x: number, z: number, r: number } | null} */
export function whereIs(who, lot) {
  const home = who === 'mika' || who === 'oz' ? placeOf(who, lot) : null;
  if (home) return { ...home, r: 70 };
  const at = /** @type {Record<string, [number, number, number]>} */ ({ wren: [0, 48, 50], ferris: [104, 96, 50], odile: [-140, 95, 40], tam: [40, 90, 40] })[who];
  // Everyone may be called out to the lamp when the dark comes, so being there counts too (server).
  return at ? { x: at[0], z: at[1], r: at[2] } : null;
}

/** Small things other people dropped, half in the grass. Everyone finds their own. @type {ReadonlyArray<{ x: number, z: number, name: string, line: string }>} */
export const LOST = Object.freeze([
  { x: 152, z: 62, name: 'a button', line: 'A button. Four holes, green thread still in two of them.' },
  { x: -118, z: 32, name: 'a teaspoon', line: 'A teaspoon. Somebody’s initials, worn nearly flat.' },
  { x: -62, z: 152, name: 'a marble', line: 'A marble. There’s a very small storm in it.' },
  { x: -214, z: 50, name: 'half a key', line: 'Half a key. The half you’d want.' },
  { x: -256, z: 142, name: 'a bus ticket', line: 'A bus ticket. There was never a bus.' },
  { x: 192, z: 60, name: 'a watch', line: 'A watch. It says twenty to ten. So does everything.' },
  { x: 252, z: 118, name: 'a chess piece', line: 'A pawn. It got further than most.' },
  { x: 188, z: 204, name: 'a dice', line: 'One die. It lands on two whatever you do.' },
  { x: 72, z: 286, name: 'a glove', line: 'A left glove. It’s still holding on to something.' },
  { x: -18, z: 262, name: 'a pencil', line: 'A pencil, sharpened at both ends. An optimist’s.' },
  { x: 138, z: 252, name: 'a postcard', line: 'A postcard. “You’d love it here.” No picture on the other side.' },
  { x: -150, z: 178, name: 'a bell', line: 'A bell off a cat. No cat. You listen for a while anyway.' },
]);

// ── Who asks what ─────────────────────────────────────────────

/** @type {readonly Quest[]} */
export const QUESTS = Object.freeze([
  {
    id: 'hello', who: 'mika', name: 'Next door', needs: ['mika_lit'], sets: ['mika_met'],
    ask: ['Mika. Next door.', 'That was a field, last time I had a light to look at it by.', 'It says {name} on your lamp. So. Who are you?'],
    answers: [
      { id: 'woke', say: 'Did I wake you?', steps: [], gives: ['mug'], note: 'You asked if you’d woken Mika.', reply: ['You did. Eleven years. I feel terrible.', 'No, it’s good. Here, I’ve two of these. The other one was for if anybody came.'] },
      { id: 'live', say: 'I live here, I think.', steps: [], gives: ['small-radio'], note: 'You said you live here. You think.', reply: ['“I think.” That’s how I’d put it too.', 'Take this one. It only gets hiss, but it’s company while you find out.'] },
      { id: 'house', say: 'Whose house was this?', steps: [], gives: ['photo-street'], note: 'You asked whose house it was.', reply: ['...', 'I’ve a photograph. It’s the street. You can see where the house would be.', 'Keep it. I’ve looked at it enough.'] },
    ],
  },
  {
    id: 'draft', who: 'mika', name: 'The draft', needs: ['mika_met', 'mika_door'],
    ask: ['The blanket’s fine. It’s the four inches under it.', 'I’m not complaining. My tea is complaining.', 'What would you do?'],
    answers: [
      {
        id: 'blanket', say: 'Find you a heavier blanket.', gives: ['curtain', 'cardigan'], note: 'You hung a heavier blanket.',
        reply: ['Heavier. All right. Nothing polite.'], wait: 'It’s still the four inches.',
        steps: [{ kind: 'bring', what: 'blanket', from: 'bench', to: 'mika', take: 'Take the blanket', put: 'Hang it', hint: 'There’s a blanket on the bench at the tram stop. Nobody’s come back for it.' }],
        thanks: ['That’s somebody’s whole winter, that is. Look at the stitches.', 'There was enough over for a curtain. And I’m warm now, so you have the cardigan.'],
      },
      {
        id: 'door', say: 'Build you a door.', gives: ['odd-door', 'toolbelt'], note: 'You built a door out of what there was.',
        reply: ['A door. Out of what?', 'Never mind. I’d like to see it.'], wait: 'I’ve measured it. Then I remembered I hadn’t got a ruler.',
        steps: [{ kind: 'bring', what: 'boards', from: 'boards', to: 'mika', take: 'Take the boards', put: 'Make a door', hint: 'Someone left boards in the grass, on this side of the lake.' }],
        thanks: ['It doesn’t fit. It’s four different trees and it doesn’t fit.', 'I’ve opened it nine times.', 'You’ll want the tools. You’ve started now.'],
      },
      {
        id: 'bell', say: 'Ask Oz. He has a good door.', gives: ['bell', 'mustard'], note: 'You asked Oz about doors.',
        reply: ['You could ask him.', 'Watch his face when you do. Then don’t tell me.'], wait: 'Did he say anything? Don’t tell me.',
        steps: [{ kind: 'talk', who: 'oz', hint: 'Oz is on the other side of your lot.', lines: ['Mika wants a door.', '...', 'I haven’t got a spare. I’ve only got the one.', 'There’s a bell. It came off the old, it was in a drawer. Say it was in a drawer.'] }],
        thanks: ['He sent a bell. For a blanket.', 'I know where that bell’s from. It’s lovely to hear it.', 'I found two. Have the other one. And something in a decent yellow.'],
      },
      {
        id: 'free', say: 'I know someone with free ones.', gives: ['free-door'], note: 'You had one sent. It was free.',
        reply: ['Free.', 'Oz had a free one. Well. You’ve got a kind face.'], wait: 'Is it coming? They’re usually very quick.',
        steps: [{ kind: 'talk', who: 'tam', hint: 'Tam is on the lawn by the ring of stones.', lines: ['A door! For a neighbor!', 'Sorry. A door. For a neighbor. It’s already there.', 'It’s the one everybody likes.'] }],
        thanks: ['It’s very smooth.', 'I keep checking whether it’s shut. It’s always exactly shut.', 'They left another one, for you. They always do.'],
      },
    ],
  },
  {
    id: 'goodnight', who: 'mika', name: 'Goodnight', needs: ['mika_met', 'mika_radio'], early: ['mika_met', 'pocket_tape'],
    ask: ['That man on the radio. He says goodnight to everyone, and nobody says it to him.', 'It’ll send, if I had something tall enough. I’ve the wire. I haven’t the something.', 'Would you leave it, if you were me?'],
    answers: [
      {
        id: 'back', say: 'Say it back. I’ll be the mast.', gives: ['goodnight-radio'], note: 'You held your arms out so Mika could say it back.',
        reply: ['You’d stand there? Arms out? With the wire?', 'People will look.'], wait: 'Arms out, by the step. I’ll do the knobs.',
        steps: [{ kind: 'hold', at: 'mika', hint: 'Hold your arms out in front of Mika’s house.' }],
        thanks: ['I said it. I said, “Goodnight. Mind the step.”', 'It went quiet. Then he lost his place and had to start the M’s again.', 'I built you one that does it. It’ll say it to whoever comes round.'],
      },
      {
        id: 'record', say: 'Send him something better. The street.', gives: ['tape-deck'], note: 'You taped the street for the man on the radio.',
        reply: ['What does a street sound like?', 'No, go and find out. I’ll keep the tape running.'], wait: 'It’s been running. So far it’s mostly me asking if it’s running.',
        steps: [{ kind: 'hold', at: 'ring', hint: 'Stand in the middle of the ring of stones, arms out, and listen.' }],
        thanks: ['Wind. A broom. Somebody saying “twenty to ten” under his breath.', 'And four bars of something in the middle. I don’t know where that got in.', 'I made two. One for him.'],
      },
      { id: 'off', say: 'Switch it off. Get some sleep.', steps: [], gives: ['mask'], note: 'You told Mika to switch it off and sleep.', reply: ['Off.', 'I’ve never tried off.', 'You’d better have this, then. I only wore it to listen in the dark.'] },
    ],
  },
  {
    id: 'column', who: 'oz', name: 'The other column', needs: ['oz_ledger'], early: ['oz_lit', 'pocket_key'],
    ask: ['Here’s the page. Gone, gone, gone, gone.', 'There’s bits of it still about, if you know where the ground’s thin. Hold your arms out and it remembers.', 'There’s room for one of them by my wall. Only one. Which?'],
    answers: [
      {
        id: 'bakery', say: 'The bakery.', gives: ['bakery', 'beanie'], note: 'You brought back the bakery sign.', reply: ['The bakery.', 'It was the sandwich that did it, wasn’t it.'], wait: 'Far side of the lake. You could smell it from here, Saturdays.',
        steps: [{ kind: 'hold', at: 'bakery', loads: 'bakery', hint: 'On the far side of the lake, where the bakery was. Arms out.' }],
        thanks: ['It’s only the sign.', 'I stood under it for a bit. I was fourth in the queue.', 'Hat’s for you. It’s cold, being out early for bread.'],
      },
      {
        id: 'elm', say: 'An elm.', gives: ['elm', 'beanie'], note: 'You brought back an elm.', reply: ['An elm. There were two. One’s a start.'], wait: 'East, past the tall mast. They leaned a bit. Toward each other, people said.',
        steps: [{ kind: 'hold', at: 'elm', loads: 'elm', hint: 'East, beyond the first mast, where two elms leaned. Arms out.' }],
        thanks: ['It’s smaller than I had down.', 'I’ll have to write that it’s growing. I haven’t got a column for growing.', 'Wear the hat. You’ll be out watering it.'],
      },
      {
        id: 'corner', say: 'The corner.', gives: ['corner', 'beanie'], note: 'You brought back a street corner.', reply: ['The corner. Nobody ever says the corner.', 'It was a good one. You could wait on it.'], wait: 'South, a long way past the portals. You’ll feel like you’re about to meet somebody.',
        steps: [{ kind: 'hold', at: 'corner', loads: 'corner', hint: 'Far to the south, past the portals. It feels like somewhere to wait. Arms out.' }],
        thanks: ['There. Now things can be round it.', 'I’ve crossed it out. That’s twice I’ve needed the eraser this year.', 'Have the hat. You wait better in a hat.'],
      },
    ],
  },
  {
    id: 'elbow', who: 'wren', name: 'Somebody’s elbow', needs: ['wren_pocket'],
    ask: ['This elbow’s been in my pocket a year. I’ve got fond of it.', 'It ought to be somewhere, though. It’s only half a photograph. Where would you put it?'],
    answers: [
      {
        id: 'owner', say: 'With whoever it belongs to.', gives: ['photo-elbow', 'headscarf'], note: 'You found whose elbow it was.', reply: ['Whose is it, then? Try somebody who used to stand near people.'], wait: 'Somebody who stood near a lot of people. All day. For money.',
        steps: [{ kind: 'talk', who: 'ferris', hint: 'Show it to someone who used to stand near a lot of people.', lines: ['Let me see.', 'That’s mine. That’s my good jacket.', 'Last day of the six stops. Someone took it from the platform. I didn’t know I was in it.', 'I didn’t know I looked like that.'] }],
        thanks: ['Ferris. Well, I never. He’s got a happy elbow.', 'He had it copied, did he? Then that’s yours. And have a scarf, for the dust.'],
      },
      {
        id: 'post', say: 'Up where people can see it.', gives: ['photo-elbow', 'glasses'], note: 'You pinned it to your lamp.', reply: ['On a post, like a lost cat. I like that.'], wait: 'Your lamp’s the one with your name on. Seems fair to give it a face. Well. An elbow.',
        steps: [{ kind: 'use', at: 'lamp', label: 'Pin it to the post', hint: 'Pin it to your own streetlight.' }],
        thanks: ['I went and had a look. Two people were already looking.', 'I’ve these glasses, too. Nobody’s elbow. They suit you.'],
      },
      {
        id: 'sweep', say: 'Let it go. It’s dust.', gives: ['broom'], note: 'You let it go in the lake.', reply: ['Hm.', 'You do it, then. I’ve tried.'], wait: 'It’s all right if you can’t, either.',
        steps: [{ kind: 'use', at: 'dock', label: 'Let it go', hint: 'Let the photograph go, off the end of the dock.' }],
        thanks: ['Gone, is it.', 'I thought I’d mind. I do mind. That’s all right, too.', 'You’ve a sweeper’s nerve. That’s my second-best broom.'],
      },
    ],
  },
  {
    id: 'chair', who: 'ferris', name: 'The chair', needs: ['ferris_chair'], skip: { flag: 'ferris_chair_back', answer: 'back' },
    ask: ['I’m not cross. I’ll say that first.', 'I sat down out of habit this morning, that’s all. It’s further than you’d think.', 'What are you going to do about it?'],
    answers: [
      {
        id: 'back', say: 'Bring back the one I took.', gives: ['folding-chair', 'conductor-cap'], note: 'You carried the free chair back to Ferris.', reply: ['It’s not the same one, you know. But bring it.'], wait: 'No hurry. I’m standing.',
        steps: [{ kind: 'flag', flag: 'ferris_chair_back', hint: 'Carry the free chair to the tram stop. It’s where you put it down, or where Tam stands.' }],
        thanks: ['I’d a second folding one, in the shelter. For a passenger who wanted to sit near the front.', 'Nobody ever did. You have it. And the cap. You can’t give a chair to somebody without a cap.'],
      },
      { id: 'keep', say: 'I like it. I’m keeping it.', steps: [], gives: ['free-chair', 'free-cap'], note: 'You kept the free chair.', reply: ['Right you are.', 'It’s a good chair. Everyone says so. In those words.', 'They left a hat with it.'] },
      {
        id: 'new', say: 'Build you one that squeaks.', gives: ['rocker', 'whistle'], note: 'You built Ferris a chair that squeaks.', reply: ['You can’t build a squeak. A squeak has to happen to you.', 'But go on.'], wait: 'Listen to that. Nothing. That’s what’s wrong with it.',
        steps: [{ kind: 'bring', what: 'boards', from: 'planks', to: 'platform', take: 'Take the planks', put: 'Build a chair', hint: 'There are planks in the grass east of the tram stop, down the line.' }],
        thanks: ['...', 'It squeaks.', 'It’s the wrong note. I’ll get used to it. I’d like to.', 'There were planks left for another. That one rocks. And take the whistle, you’ve earned a departure.'],
      },
    ],
  },
  {
    id: 'letter', who: 'odile', name: 'The one that came up', needs: ['odile_catch'],
    ask: ['This came up tonight. It’s sealed. It’s got your street on it.', 'It hasn’t got a name. It’s got “whoever’s in”.', 'I throw them back, as a rule.'],
    answers: [
      {
        id: 'back', say: 'Then throw it back.', gives: ['lake-jar', 'fishing-hat'], note: 'You gave the letter back to the lake.', reply: ['You do it. It’s your street.'], wait: 'Gently. They don’t like being thrown. It’s only an expression.',
        steps: [{ kind: 'use', at: 'dock', label: 'Let it go', hint: 'Put the letter back in the water, off the dock.' }],
        thanks: ['Did you see? It went straight down, like it knew the way.', 'I caught you some of the light it made. It’ll keep, in a jar.', 'And a hat. You’ve the patience for it.'],
      },
      {
        id: 'read', say: 'I’m in. I’ll read it.', steps: [], gives: ['paper-boat'], note: 'You read it.',
        reply: ['Go on, then. Quietly.', { who: 'letter', text: 'We’ve gone on ahead. They say there’s a house for everybody and you don’t even have to want it.' }, { who: 'letter', text: 'I left the windows open, so you’ll hear the street. Play something.' }, 'Hm. Fold it up small. It’ll float, if it’s folded right.'],
      },
      {
        id: 'deliver', say: 'Deliver it.', gives: ['letterbox', 'cape'], note: 'You delivered it.', reply: ['To who?', 'No. You’re right. It isn’t up to the post to know.'], wait: 'It says your street. Start with your lamp.',
        steps: [{ kind: 'use', at: 'lamp', label: 'Leave it here', hint: 'Leave the letter at your own lamp. Someone will be in.' }],
        thanks: ['There was somebody in, then. In the end.', 'You’ll want a box, if you’re going to get post. And it’s wet work.'],
      },
    ],
  },
  {
    id: 'color', who: 'tam', name: 'Blue or green', needs: ['tam_met'],
    ask: ['I’m supposed to have an answer from you.', 'Blue, or green. It’s only for the form.', 'There’s no wrong one. There’s just the one most people say.'],
    answers: [
      { id: 'blue', say: 'Blue.', steps: [], gives: ['paint-blue'], note: 'You said blue.', reply: ['Blue! Lovely! That’s—', 'That’s everyone, then. I can stop asking.', 'Here’s the blue. You’ll recognize it.'] },
      { id: 'green', say: 'Green.', steps: [], gives: ['paint-green'], note: 'You said green.', reply: ['Green.', 'I’ve had to turn the form over. There’s a box on the back.', 'It’s empty. It’s very clean. Here’s your green. You might be the only one.'] },
      {
        id: 'ask', say: 'What do you like?', gives: ['paint-yellow', 'tam-gray'], note: 'You asked Tam what he liked.', reply: ['What do I—', 'It isn’t on the form.', 'There’s a color on the hill past the tram stop. In the grass. I don’t know its name. I look at it on my break.'], wait: 'You don’t have to. I just thought, if you were going past.',
        steps: [{ kind: 'bring', what: 'buttercups', from: 'buttercups', to: 'tam', take: 'Pick some', put: 'Give him these', hint: 'Something small and yellow grows on the hill south of the tram stop.' }],
        thanks: ['Yellow.', 'That’s what I like, then. I’ll have to tell someone. I’ve told you.', 'Take the coat. It’s the gray they give you. I don’t think I need all of it.'],
      },
    ],
  },
]);

/** @type {Readonly<Record<string, Quest>>} */
export const QUEST = Object.freeze(Object.fromEntries(QUESTS.map((q) => [q.id, q])));
/** Tam doesn't stand anywhere special, so where he stands is a place too. */
export const TAM = Object.freeze({ x: 40, z: 90 });

/** @param {string} q @param {string} a */
export const answerOf = (q, a) => (Object.hasOwn(QUEST, q) ? QUEST[q].answers.find((x) => x.id === a) : undefined);
/** Where a step happens. @param {Step} step @param {number} lot */
export function stepPlace(step, lot) {
  if (step.kind === 'bring') return step.to === 'tam' ? TAM : placeOf(step.to, lot);
  if (step.kind === 'use' || step.kind === 'hold') return placeOf(step.at, lot);
  return step.kind === 'talk' ? whereIs(step.who, lot) : null;
}

// ── Whose story it is ─────────────────────────────────────────

/** @returns {Mine} */
export const fresh = () => ({ pocket: '', log: {}, have: [], lost: [], been: [], samples: 0 });

/** What comes back from a save, with anything that's no longer in the game left out. @param {any} m @returns {Mine} */
export function tidy(m) {
  const list = (/** @type {any} */ v) => (Array.isArray(v) ? v : []);
  const out = fresh();
  if (!m || typeof m !== 'object') return out;
  if (isPocket(m.pocket)) out.pocket = m.pocket;
  out.have = [...new Set(list(m.have).filter((v) => typeof v === 'string'))];
  out.lost = [...new Set(list(m.lost).filter((v) => Number.isInteger(v) && LOST[v]))];
  out.been = [...new Set(list(m.been).filter((v) => typeof v === 'string' && Object.hasOwn(REGIONS, v)))];
  out.samples = m.samples === 1 ? 1 : 0;
  for (const [q, e] of Object.entries(m.log ?? {})) {
    const a = answerOf(q, e?.a);
    if (a) out.log[q] = { a: a.id, n: Math.max(0, Math.min(a.steps.length, Number.isInteger(e.n) ? e.n : 0)), done: e.done === true, free: e.free === true };
  }
  return out;
}

const give = (/** @type {Mine} */ m, /** @type {string[]} */ items) => { for (const id of items) if (!m.have.includes(id)) m.have.push(id); };

/** @param {Mine} m @param {string} id @returns {boolean} whether it happened; so for all of these */
export function pocket(m, id) {
  if (m.pocket || !isPocket(id)) return false;
  m.pocket = id;
  if (id === 'sample') m.samples = 1;
  give(m, [POCKET[/** @type {keyof typeof POCKET} */ (id)].item]);
  return true;
}

/** Asked and answered, not yet finished. @param {Mine} m */
export const open = (m) => QUESTS.filter((q) => m.log[q.id] && !m.log[q.id].done);

/** Whether they'd ask you now. @param {Mine} m @param {Quest} q @param {(flag: string) => boolean} has */
export function mayAsk(m, q, has) {
  if (m.log[q.id] || has('end_finish')) return false;
  const ready = (/** @type {string[] | undefined} */ needs) => !!needs && needs.every(has);
  if (!ready(q.needs) && !ready(q.early) && !(q.skip && has(q.skip.flag))) return false;
  const now = open(m);
  return now.length < MAX_OPEN && !now.some((o) => o.who === q.who);
}

function finished(/** @type {Mine} */ m, /** @type {string} */ q) {
  const e = m.log[q];
  e.done = true;
  give(m, answerOf(q, e.a)?.gives ?? []);
}

/** @param {Mine} m @param {string} q @param {string} a @param {(flag: string) => boolean} has */
export function choose(m, q, a, has) {
  const answer = answerOf(q, a);
  if (!answer || !mayAsk(m, QUEST[q], has)) return false;
  m.log[q] = { a, n: 0, done: false, free: false };
  if (!answer.steps.length) finished(m, q);
  return true;
}

/** The step someone is on, whether it's still needed or only to put right what was done for them. @param {Mine} m @param {string} q @returns {Step | undefined} */
export function stepOf(m, q) {
  const e = m.log[q];
  return e && (!e.done || e.free) ? answerOf(q, e.a)?.steps[e.n] : undefined;
}
/** @param {Mine} m @param {string} q @param {number} n */
export function step(m, q, n) {
  if (!Object.hasOwn(m.log, q) || m.log[q].n !== n || !stepOf(m, q)) return false;
  const e = m.log[q];
  e.n++;
  // Done by hand after all: the gray goes.
  if (e.done && !stepOf(m, q)) e.free = false;
  return true;
}
/** Every step taken; what's left is to go back. @param {Mine} m @param {string} q */
export const ready = (m, q) => Object.hasOwn(m.log, q) && !m.log[q].done && !stepOf(m, q);
/** @param {Mine} m @param {string} q */
export function finish(m, q) {
  if (!ready(m, q)) return false;
  finished(m, q);
  return true;
}
/** Somebody else does it for you, at once. Your street pays. @param {Mine} m @param {string} q @param {boolean} sample - with the one in your pocket */
export function letThem(m, q, sample) {
  if (!Object.hasOwn(m.log, q) || m.log[q].done || !stepOf(m, q) || (sample && !m.samples)) return false;
  if (sample) m.samples = 0;
  m.log[q].free = true;
  finished(m, q);
  return true;
}

/** What people know about you from all this, as story flags: `pocket_key`, `draft_door`. @param {Mine} m */
export const known = (m) => [
  ...(m.pocket ? [`pocket_${m.pocket}`] : []),
  ...Object.entries(m.log).filter(([, e]) => e.done).map(([q, e]) => `${q}_${e.a}`),
  ...(Object.values(m.log).some((e) => e.free) ? ['street_gray'] : []),
];
/** Every one of those there could be. @type {ReadonlySet<string>} */
export const KNOWN = new Set(['street_gray', ...Object.keys(POCKET).map((p) => `pocket_${p}`), ...QUESTS.flatMap((q) => q.answers.map((a) => `${q.id}_${a.id}`))]);

/** What anybody walking down your street can see of it. @param {Mine} m @returns {Street | null} */
export function streetOf(m) {
  /** @type {Street} */
  const s = {};
  if (m.pocket) s.lamp = m.pocket;
  // Hung as soon as it's hung, thanked or not.
  const hung = (/** @type {string} */ q) => (m.log[q] && (m.log[q].done || !stepOf(m, q)) ? m.log[q].a : '');
  if (hung('draft')) s.door = hung('draft');
  if (hung('column')) s.find = hung('column');
  if (hung('elbow') === 'post') s.photo = 1;
  const gray = Object.values(m.log).filter((e) => e.free).length;
  if (gray) s.gray = Math.min(3, gray);
  return Object.keys(s).length ? s : null;
}

/** How near a place counts as there, on the server's idea of where you are. */
export const NEAR = 34;
export const REGION_ARRIVE = 24;
/** Where the tram lets you off, just inside a far place on the side toward the Green. @param {string} id */
export function stopAt(id) {
  const r = REGIONS[/** @type {keyof typeof REGIONS} */ (id)];
  const d = Math.hypot(r.x, r.z);
  const k = (d - r.r + REGION_ARRIVE) / d;
  return { x: r.x * k, z: r.z * k, heading: Math.atan2(r.x, r.z) };
}
