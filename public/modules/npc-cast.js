// @ts-check
/**
 * Everyone in the story: how they look, how they sound, and every line they say.
 * Pure data, no imports, so tools and tests can read it too. docs/next/STORY.md is the same script with stage directions;
 * its last part is printed from here by `node tools/script.mjs`.
 *
 * talk: read top to bottom. The first entry whose conditions hold and that hasn't been heard yet is said; when all are
 * used up, `idle` lines take turns. A line is a string, or { who, text } when someone else speaks.
 *   needs / not   flags, all of them / none of them
 *   when          'day' or 'night'
 *   again         may repeat
 *   sets          flags raised when the last line has been read
 * {name} is the player's own name.
 *
 * House rule: nobody uses an exclamation mark except Default. It's the one clue that is never explained.
 *
 * @typedef {string | { who: string, text: string }} Line
 * @typedef {{ lines: Line[], needs?: string[], not?: string[], when?: 'day' | 'night', again?: boolean, sets?: string[] }} Talk
 * @typedef {{ id: string, name: string, voice: { pitch: number, pace: number, grain?: number }, look: import('./npc-body.js').Look, talk: Talk[], idle: Line[] }} Person
 */

/** @type {Record<string, Person>} */
export const CAST = {
  // -- Your street --
  mika: {
    id: 'mika', name: 'Mika', voice: { pitch: 1.12, pace: 1 },
    look: {
      height: 0.95, width: 0.94, skin: '#c98d6b', face: { jaw: -0.6, chin: -0.5, nose: -0.5, wide: 0.35, gap: 0.5, size: 0.5, nosew: 0.1, mouth: 0.1, lips: 0.6, brow: 0.35, arch: 0.6, iris: 0.35, age: 0.15 }, hair: '#3a1d1a', cut: 'bun',
      top: { color: '#b0832c', sleeves: 'long', loose: 0.13, open: 0.36, inner: '#d8cfbd' }, legs: '#2b2f3a', shoes: '#6d5f50',
      coat: { color: '#b0832c', hem: 4.1, open: 0.42, flare: 0.16 }, prop: 'mug',
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['Hi, neighbor! Lovely light tonight!', 'I had a door problem once. I think.'] },
      { needs: ['end_ask'], sets: ['mika_after'], lines: ['There is a head on my porch rail.', 'He told me it would rain. It didn’t. He was thrilled.'] },
      { needs: ['end_open'], sets: ['mika_after'], lines: ['I came home and I had a door.', 'It sticks. I’d forgotten it sticks.', 'I’ve been standing here opening it.'] },
      { needs: ['mika_met', 'pocket_tape'], sets: ['mika_tape'], lines: ['Is that a tape? Don’t play it yet.', 'No, do. Go on.', 'That’s the middle of something. I used to know the ends.'] },
      { needs: ['mika_met', 'elbow_post'], sets: ['mika_elbow'], lines: ['There’s an elbow on your lamp.', 'I said goodnight to it. It seemed rude not to.'] },
      { needs: ['mika_met', 'chair_keep'], sets: ['mika_chair'], lines: ['You kept the chair.', 'Ferris hasn’t said anything. I know because he came over to tell me.'] },
      { needs: ['mika_met', 'goodnight_off'], sets: ['mika_slept'], lines: ['I slept. It was eight hours. They were all in a row.', 'Then I lay there, wondering who’d told him I was out.'] },
      { needs: ['default_copy'], not: ['mika_copy_told'], sets: ['mika_copy_told'], lines: ['You saw me there.', 'Third house on the left. Your clothes. Good posture.', 'I signed up for a free sample once. I thought the sample was for me.'] },
      { needs: ['oz_door', 'mika_door'], not: ['door_known'], sets: ['door_known'], lines: ['Oz told you about the door.', 'I know. I’ve known for eleven years. It has my height marked on the inside.', 'I’m waiting for him to say it. It’s the only thing on this street that’s really mine to wait for.'] },
      { sets: ['mika_door'], lines: ['The blanket. Yes. I had a door.', 'It went missing one night. Nothing was broken. It was just polite about not being there.', 'Oz got a new one the same week. It’s a nice door.'] },
      { sets: ['mika_radio'], lines: ['The radio gets one station. A man saying goodnight.', 'He does it by name. It takes him until morning.', 'I’m trying to fix it so I can say it back.'] },
      { needs: ['mika_radio'], when: 'night', sets: ['mika_name'], lines: ['He got to the letter of your name last night. I turned it up.', '“Goodnight, {name}. Mind the step.”', 'I thought you’d just moved in.'] },
      { needs: ['ferris_truth'], sets: ['mika_house'], lines: ['There was a house on your lot before. I didn’t want to say.', 'I don’t remember who lived there. I remember there was music.'] },
      { needs: ['head_truth'], sets: ['mika_vote'], lines: ['If it all comes back, I get a door that sticks.', 'If it doesn’t, I get a perfect one.', 'I’ve met the perfect one. It’s next door. It doesn’t know anybody.'] },
    ],
    idle: ['It’s quieter with the lights on. I didn’t expect that.', 'Whatever you’re building, it’s keeping my kitchen warm.', 'If you hear someone say goodnight, that’s the radio. Probably.', 'I counted the stars once. Then one night I counted fewer.'],
  },
  oz: {
    id: 'oz', name: 'Oz', voice: { pitch: 0.74, pace: 0.86, grain: 0.4 },
    look: {
      height: 1.07, width: 0.98, skin: '#8d5f48', face: { jaw: 0.5, chin: 0.4, nose: 0.4, wide: 0.1, hollow: 0.8, long: 0.5, ridge: 1, gap: -0.2, size: -0.4, nosew: 1, drop: 0.5, lips: 0.4, brow: 1, arch: -0.6, iris: 0.05, age: 1, browColor: '#c4bfb4' }, cut: 'bald', beard: '#a9a49b',
      top: { color: '#26332c', sleeves: 'long', loose: 0.12, open: 0.24, inner: '#5a5246' }, legs: '#1d1f24', shoes: '#2a211a',
      coat: { color: '#26332c', hem: 2.3, open: 0.2, flare: 0.3 }, wear: [['collar', '#26332c'], ['beanie', '#5a2f27']], prop: 'notebook',
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['Morning, neighbor! Slept like a stone!', 'I used to write something down at night. It’s gone. What a relief!'] },
      { needs: ['end_ask'], sets: ['oz_after'], lines: ['I gave Mika the door back. Took eleven years and four minutes.', 'The blanket’s fine. It creaks. I didn’t know a blanket could.'] },
      { needs: ['end_open'], sets: ['oz_after'], lines: ['I carried it over myself. I was going to make a speech.', 'Mika said, “It sticks.” I said, “I know.” That was the speech.'] },
      { needs: ['oz_met', 'street_gray'], sets: ['oz_gray'], lines: ['My house has gone gray. I’d write it down, but it’s the same gray as the page.', 'It’d come back, I think, if somebody did the thing properly. By hand.', 'I’m not asking. I’m only standing next to it.'] },
      { needs: ['oz_met', 'pocket_key'], sets: ['oz_key'], lines: ['What’s that you’ve got? No, don’t show me. Let me guess the lock.', 'I’ve “key, one” in the book, under gone. It’s got a warm feel, that page.'] },
      { needs: ['oz_met', 'draft_door'], sets: ['oz_madedoor'], lines: ['You built Mika a door. I watched from the window.', 'I had the right screws. I had them in my hand.'] },
      { needs: ['oz_met', 'draft_free'], sets: ['oz_freedoor'], lines: ['That’s two of us with the good door, then.', 'I put it on the page next to mine. They’re the same entry. I only had to write it once.'] },
      { needs: ['oz_met', 'draft_blanket'], sets: ['oz_blanket'], lines: ['That’s a good weight of blanket.', 'I’ve put it under “arrived.” There’s not much in that column. There’s a blanket.'] },
      { needs: ['mika_door'], not: ['oz_door'], sets: ['oz_door'], lines: ['You’re looking at the door.', 'It was free. A cheerful person brought it. No hinges to oil, no draft, never sticks.', 'I lie awake listening to it not creak.'] },
      { needs: ['door_known'], sets: ['oz_confess'], lines: ['Mika knows, then.', 'There are pencil marks on the inside. Heights. With dates.', 'I’ve been meaning to paint over them. I’ve been meaning to for eleven years, so I suppose I haven’t been.'] },
      { sets: ['oz_met'], lines: ['You’re the light, then. I’ve written you down.', 'I write down what goes missing. You’re the first thing I’ve had to put in the other column.'] },
      { needs: ['oz_met'], sets: ['oz_ledger'], lines: ['One bakery. Two elms. A corner. The word for the smell before rain.', 'People say it hasn’t loaded yet. I say I had a sandwich there.'] },
      { needs: ['oz_ledger', 'ferris_met'], sets: ['oz_forty'], lines: ['Forty people stood out there with their arms held out until there was somewhere to stand.', 'I was one. Third from the left. My shoulder’s never been right.'] },
      { needs: ['tam_gift'], not: ['chair_back'], sets: ['oz_chair'], lines: ['Free chair, I hear.', 'I’ve got a page for that. “One chair, folding. Squeaks.” Went in this morning.'] },
      { needs: ['chair_back'], sets: ['oz_erased'], lines: ['I crossed something out today. The chair.', 'I had to look for the eraser. I’d never needed one.'] },
    ],
    idle: ['Edge moved again. An inch. I put a stick there.', 'Good neighbors make good noise. I can hear yours. Carry on.', 'I don’t sleep. I supervise.', 'Nothing went missing today. I’ve underlined it.'],
  },

  // -- The Green --
  wren: {
    id: 'wren', name: 'Wren', voice: { pitch: 0.95, pace: 1.05 },
    look: {
      height: 0.88, width: 1.1, skin: '#e8b795', face: { jaw: 0.6, chin: -0.6, nose: -0.1, wide: 1, long: -0.7, gap: 0.1, size: -0.3, nosew: 0.8, drop: -0.4, mouth: 0.4, lips: -0.3, brow: 0.25, arch: 0.2, iris: 0.95, age: 1, browColor: '#a59e94' }, hair: '#8d8780', cut: 'bald',
      top: { color: '#5d6d74', sleeves: 'rolled', loose: 0.1 }, legs: '#4a4238', shoes: '#33291f',
      wear: [['headscarf', '#8a3b2e'], ['apron', '#a3987f']], prop: 'broom',
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['It’s so clean now! I just hold the broom!'] },
      { needs: ['end_open'], sets: ['wren_after'], lines: ['Everyone’s dust came back. All of it. Look at the state of this.', 'I’ve never been so happy in my life. Mind your feet.'] },
      { needs: ['wren_met', 'pocket_sample'], sets: ['wren_sample'], lines: ['You’ve a very clean pocket. I notice that sort of thing.', 'I’d keep an eye on it. Clean spreads.'] },
      { needs: ['wren_met', 'column_bakery'], sets: ['wren_bakery'], lines: ['That sign’s back, on your street. I went and swept under it.', 'Crumbs. I’m nearly sure.'] },
      { needs: ['wren_met', 'column_elm'], sets: ['wren_elm'], lines: ['There’s leaves on your street. Off that elm.', 'I’m not cross. I’ve waited eleven years for leaves.'] },
      { needs: ['wren_met', 'column_corner'], sets: ['wren_corner'], lines: ['Corners are the worst for dust. You’ve brought one back.', 'I did it twice. For the pleasure of it.'] },
      { sets: ['wren_met'], lines: ['Mind the edge there. I’ve just done it.', 'Swept it, I mean. Edges collect.'] },
      { needs: ['wren_met'], sets: ['wren_dust'], lines: ['You’d think there’d be no dust, with nothing out there.', 'So what’s it dust of, is what I ask myself. Then I stop asking and I sweep.'] },
      { needs: ['wren_dust'], sets: ['wren_pocket'], lines: ['I keep the bits that look like something. Button. Half a key.', 'This one’s a corner off a photograph. Somebody’s elbow. They look happy, for an elbow.'] },
      { needs: ['oz_forty'], sets: ['wren_ring'], lines: ['It was right here, the ring. Forty of them, arms out. They looked ridiculous.', 'One person like that is a scarecrow. Two is a start. Forty, and I had grass to complain about.'] },
      { needs: ['tam_gift'], not: ['chair_back'], sets: ['wren_chair'], lines: ['Ferris is standing. Ferris doesn’t stand.', 'I’m not saying anything. I’m sweeping.'] },
    ],
    idle: ['Somebody walks up from the lake at night. Wet feet. No footprints going back.', 'I sweep it over the side. Nobody’s complained. Nobody’s down there. That’s what I tell myself.', 'If you’re going far, carry something. Ground takes after whatever you bring it.', 'There. Now it’s dirty somewhere else.'],
  },
  ferris: {
    id: 'ferris', name: 'Ferris', voice: { pitch: 0.86, pace: 0.92, grain: 0.15 },
    look: {
      height: 1.03, width: 0.92, skin: '#d9a582', face: { jaw: -0.5, chin: 0.7, nose: 1.1, wide: -0.7, hollow: 1, long: 1, ridge: 0.4, gap: -0.6, size: -0.1, nosew: -0.4, drop: 0.9, mouth: -0.3, lips: -0.5, brow: 0.7, arch: -0.9, iris: 0.7, age: 0.75 }, hair: '#4b4038', cut: 'crop',
      top: { color: '#1f2c44', sleeves: 'long', loose: 0.1 }, legs: '#1f2c44', shoes: '#15130f',
      coat: { color: '#1f2c44', hem: 3.3, open: 0.05, flare: 0.22 }, wear: [['collar', '#1f2c44'], ['buttons', '#c9a55a'], ['peakedCap', '#1f2c44', '#7a2f2a']], prop: 'paper',
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['The 9:40 is on time! It was always on time!', 'There’s nobody on it. But it’s on time!'] },
      { needs: ['end_open'], sets: ['ferris_after'], lines: ['Thirty-nine came back on the 9:40. I counted them off.', 'I said, “Mind the gap.” I’ve waited eleven years to say it.'] },
      { needs: ['ferris_met', 'pocket_ticket'], sets: ['ferris_ticket'], lines: ['Ticket, please.', '...', 'That’s valid. I haven’t said that in eleven years.', 'Hold it up, over there. It’ll take you anywhere you’ve already walked. It never did like guessing.'] },
      { needs: ['ferris_met', 'elbow_owner'], sets: ['ferris_elbow'], lines: ['I’ve put the elbow up in the shelter, where I can see it.', 'I keep catching myself standing the same way.'] },
      { needs: ['default_met'], not: ['ferris_truth'], sets: ['ferris_truth'], lines: ['You’ve been, then. You saw the gap in the row.', 'I took forty people out there on the last tram. They said it was free. They sang.', 'I told everyone I came back empty. I came back with one. Asleep in the last seat, arms out like this.', 'I put you down in the grass where your house used to be. I didn’t know what else to do with you.'] },
      { needs: ['chair_back'], not: ['ferris_chair_back'], sets: ['ferris_chair_back'], lines: ['It’s cleaner. It doesn’t squeak now.', 'I liked the squeak. It was how I knew I’d sat down.', 'Thank you, though. Most people keep the chair.'] },
      { needs: ['tam_gift'], not: ['chair_back'], sets: ['ferris_chair'], lines: ['There was a chair here. Folding. I sat in it for eleven years.', 'It isn’t broken or stolen. It’s just been decided about.'] },
      { sets: ['ferris_met'], lines: ['The 9:40’s running late.', 'Eleven years. I’m giving it a few more minutes.'] },
      { needs: ['ferris_met'], sets: ['ferris_line'], lines: ['Used to be six stops. Then the stops started not being there.', 'You can drive a tram without passengers. You can’t drive it without there.'] },
      { needs: ['ferris_line'], sets: ['ferris_back'], lines: ['I never forget a posture. Have I driven you before?', 'No. No, of course not. You’d have been asleep.'] },
      { needs: ['ward_met'], sets: ['ferris_ward'], lines: ['You’ve seen the Ward? Is it raining? It was raining when I left it.', 'Good. Good, somebody’s kept it on.'] },
    ],
    idle: ['Timetable’s still accurate. It’s the world that’s wrong.', 'If you hear a bell, that’s me. If you hear two, get off the grass.', 'You always leave a seat by the door. Someone will want to change their mind.'],
  },
  odile: {
    id: 'odile', name: 'Odile', voice: { pitch: 1.0, pace: 0.8, grain: 0.1 },
    look: {
      height: 0.99, width: 0.9, skin: '#d5d6de', face: { jaw: -0.8, chin: 0.3, nose: 0.5, wide: -0.4, hollow: 1, long: 0.8, ridge: 0.2, gap: 0.3, size: 0.6, nosew: -0.6, drop: 0.7, mouth: 0.3, lips: -0.4, brow: 0.1, arch: 0.5, iris: 1, age: 0.6 }, hair: '#20222b', cut: 'long',
      top: { color: '#7d8a94', sleeves: 'long', loose: 0.12, rough: 0.35 }, legs: '#22262f', shoes: '#1a2224',
      coat: { color: '#7d8a94', hem: 2.0, open: 0.06, flare: 0.42, rough: 0.35 }, wear: [['hoodUp', '#7d8a94']], prop: 'rod',
    },
    talk: [
      { needs: ['end_open'], sets: ['odile_after'], lines: ['It’s morning. Look at it. It’s on everything.', 'I’d forgotten which way shadows go.'] },
      { needs: ['end_ask'], sets: ['odile_after'], lines: ['He asked if I minded being up in the day. As if he’d been putting me out.', 'I said I’d manage.'] },
      { needs: ['odile_met', 'elbow_sweep'], sets: ['odile_elbow'], lines: ['An elbow went past my line. Flat one. In a good jacket.', 'I didn’t strike. It looked like it was on its way somewhere.'] },
      { needs: ['odile_met', 'pocket_key'], sets: ['odile_key'], lines: ['You’ve a key. I can hear it from here.', 'There’s doors down there. I don’t say that to sell you anything.'] },
      { sets: ['odile_met'], lines: ['Shh. They come up when it’s quiet.', 'Lost files, mostly. Things run downhill, and this is the bottom.'] },
      { needs: ['odile_met'], sets: ['odile_catch'], lines: ['Tonight, a birthday, two apologies and most of a dog.', 'I throw back the apologies. They’re not mine to have.'] },
      { needs: ['odile_catch'], sets: ['odile_night'], lines: ['I’m not here in the day. I don’t mean I go somewhere.', 'At night the big machine has room to spare. So it runs a few of us.', 'I get about six hours. I like to spend them near water.'] },
      { needs: ['odile_night'], sets: ['odile_truth'], lines: ['People say it hasn’t loaded yet, out there. Such a hopeful word, yet.', 'It was all here. It was collected. If something’s free, look for the place it was.'] },
      { needs: ['odile_met', 'lake_letter'], sets: ['odile_letter'], lines: ['You put it back. Good.', 'I opened one, my first week. It was only the one word, over and over, in different sizes.', 'I think they were trying to get it to fit.'] },
      { needs: ['cold_met', 'odile_truth'], sets: ['odile_drawer'], lines: ['Did you see the drawers? One of them’s me.', 'He keeps it dusted. He never says so. You can tell by how I sleep.'] },
      { needs: ['head_truth'], sets: ['odile_vote'], lines: ['Don’t choose for my sake. Everybody does everything for somebody’s sake, that’s how it all got tidied away.', 'But I would like to see a morning.'] },
    ],
    idle: ['Listen. That’s him. He starts the goodnights about now.', 'You carried that light up from the grass, didn’t you. They roll down from the north. Somebody lets them go.', 'If I’m not here tomorrow, it’s only because it’s tomorrow.'],
  },
  tam: {
    id: 'tam', name: 'Tam', voice: { pitch: 1.18, pace: 1.18 },
    look: {
      height: 1.0, width: 0.97, skin: '#e6b48f', face: { jaw: 0.1, chin: -0.5, nose: -0.6, wide: 0.7, long: -0.5, gap: 0.6, size: 0.3, nosew: 0.4, drop: -0.6, mouth: 0.6, lips: 0.2, brow: 0.55, arch: -0.3, iris: 0.4, age: -0.7 }, hair: '#6e4a2c', cut: 'slick',
      top: { color: '#8d8f93', sleeves: 'short' }, legs: '#2c3444', shoes: '#d9d9d6',
      wear: [['lanyard', '#e8836f'], ['satchel', '#e8836f']],
    },
    talk: [
      { needs: ['end_open'], sets: ['tam_after'], lines: ['I used to know what everyone wanted.', 'I don’t know what I want for lunch. It’s wonderful. I’m starving.'] },
      { needs: ['end_ask'], sets: ['tam_after'], lines: ['He asked me my favorite color.', 'I’ve asked nine thousand people that. I had to sit down.'] },
      { needs: ['tam_met', 'pocket_sample'], sets: ['tam_sample'], lines: ['You took the sample! Everybody—', 'Nobody takes the sample. I’ve given out nine thousand. They’re all in one drawer.', 'What’s it like?'] },
      { needs: ['tam_met', 'color_ask'], sets: ['tam_yellow'], lines: ['I looked it up. It’s called “buttercup.”', 'I said it out loud on the way back here. Twice.'] },
      { needs: ['default_met'], not: ['tam_known'], sets: ['tam_known'], lines: ['You’ve been home, then.', 'Your place in the row is still open. I put it down as “on break.” I’ve been putting that for eleven years.', 'I’m not supposed to like it here. Please don’t tell them I said “like.”'] },
      { sets: ['tam_met'], lines: ['Lovely spot. Quick one: blue, or green?', 'No reason.'] },
      { needs: ['tam_met'], sets: ['tam_offer'], lines: ['Most people say blue!', 'Sorry. Habit. I meant: most people say blue.', 'You look like someone who could use a chair. It’s free. Take it, it’s right there.'] },
      { needs: ['tam_gift'], not: ['chair_back'], sets: ['tam_thanks'], lines: ['See? Goes with everything!', 'Everybody gets the same one. That’s how you know it’s fair.'] },
      { needs: ['chair_back'], sets: ['tam_returned'], lines: ['You gave it back.', 'There isn’t a box for that. I looked. I’ve got “yes” and “not yet.”'] },
      { needs: ['tam_offer'], not: ['tam_gift', 'chair_back'], sets: ['tam_refused'], lines: ['You don’t want the chair.', 'No, that’s fine. That’s... I’ve never had to carry it back before. It’s heavier than you’d think.'] },
    ],
    idle: ['Do you prefer mornings, or most people’s mornings?', 'I’m not doing anything with my arms. Why, were you looking?', 'Round or square? Sorry. It just comes out.', 'I’m on my break. I’ve been on it since spring.'],
  },

  // -- Neon Ward --
  noor: {
    id: 'noor', name: 'Noor', voice: { pitch: 0.9, pace: 1.08, grain: 0.2 },
    look: {
      height: 0.94, width: 1.14, skin: '#a8714e', face: { jaw: 0.7, chin: 0.2, nose: 0.3, wide: 0.6, ridge: 0.2, gap: 0.1, size: 0.2, nosew: 0.7, drop: 0.2, mouth: 0.6, lips: 0.8, brow: 0.9, arch: 0.4, iris: 0.1, age: 0.45 }, hair: '#17130f', cut: 'bun',
      top: { color: '#e4dccb', sleeves: 'rolled', loose: 0.09 }, legs: '#2b2b30', shoes: '#33302c',
      wear: [['apron', '#23303d'], ['headband', '#a63d2f']], prop: 'ladle',
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['It’s perfect every time now! Same as everywhere!', 'Eat up! It tastes of soup!'] },
      { needs: ['end_open'], sets: ['noor_after'], lines: ['Star anise.', 'It was star anise. Eleven years. I sat on the floor.', 'Sit. Eat. This is the first one that’s right.'] },
      { needs: ['default_met'], sets: ['noor_copy'], lines: ['They serve mine over there? For nothing? How is it.', 'Don’t tell me. Fine. That’s what I was afraid of. Fine.'] },
      { sets: ['noor_met', 'ward_met'], lines: ['You’re wet. Good. Dry people don’t want soup.', 'It’s not free. That’s how you know somebody made it.'] },
      { needs: ['noor_met'], sets: ['noor_missing'], lines: ['It’s my mother’s broth, less one thing.', 'I woke up one day and the one thing wasn’t in the recipe. There’s a gap in the handwriting.', 'So I put a different thing in the gap every night. Tonight it’s burnt orange. Tell me it’s wrong.'] },
      { needs: ['head_billboard'], sets: ['noor_sign'], lines: ['He’s polite, the big face. Finishes my orders for me.', 'Yesterday a man came in and the face ordered for him, and he said, “I suppose so.” He suppose so. In my shop.'] },
    ],
    idle: ['Slurp. It’s not manners, it’s data.', 'Yes, you can hold the pot. No, not there.', 'If the sign goes out again, just follow the steam.', 'Too much salt is a mistake. Not enough is a policy.'],
  },
  bex: {
    id: 'bex', name: 'Bex', voice: { pitch: 0.62, pace: 0.84, grain: 0.3 },
    look: {
      height: 1.13, width: 1.16, skin: '#7d594a', face: { jaw: 1.1, chin: 0.8, nose: 0.1, wide: 0.5, hollow: 0.3, long: 0.4, ridge: 1.1, gap: 0.3, size: -0.5, nosew: 1.3, drop: 0.1, mouth: 0.5, lips: 1, brow: 0.6, arch: 0.1, iris: 0, age: 0.25 }, cut: 'bald',
      top: { color: '#14151a', sleeves: 'long', loose: 0.12, rough: 0.5, open: 0.18, inner: '#2a2c33' }, legs: '#121317', shoes: '#0d0d0f',
      coat: { color: '#14151a', hem: 3.6, open: 0.15, flare: 0.2, rough: 0.5 }, wear: [['collar', '#14151a'], ['earpiece']],
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['Everyone’s on the list! Everyone’s always on the list!'] },
      { needs: ['end_open'], sets: ['bex_after'], lines: ['People from the list are turning up. The real one.', 'I had to ask one for a name. I had it written down already. I just wanted to hear it.'] },
      { needs: ['default_met'], not: ['bex_list'], sets: ['bex_list'], lines: ['Here. The list. It isn’t who gets in.', 'It’s who stopped coming. Forty names, and one crossed out this week.', 'You dance better than you used to, by the way.'] },
      { sets: ['bex_met', 'ward_met'], lines: ['Arms down.', 'Good. The ones who can’t, I send home.'] },
      { needs: ['bex_met'], sets: ['bex_name'], lines: ['Name? No. Not on the list.', 'Nobody’s on the list. I like to see what people do about it.', 'You waited. Go in.'] },
    ],
    idle: ['No, I don’t dance. I work here. Those are the same sentence.', 'Tap your foot at the door and you’re already in.', 'I’ve thrown out one person this year. It was the weather.'],
  },
  low: {
    id: 'low', name: 'Low', voice: { pitch: 0.8, pace: 0.78 },
    look: {
      height: 1.01, width: 0.88, skin: '#b98a68', face: { jaw: -0.9, chin: 0.1, nose: -0.3, wide: -0.2, hollow: 0.9, long: 0.3, gap: 0.8, size: 0.1, nosew: -0.3, drop: 0.2, mouth: -0.4, lips: 0.7, brow: 0.2, arch: -0.5, iris: 0.85, browColor: '#4a4350' }, hair: '#c9c6d6', cut: 'slick',
      top: { color: '#3a2f55', sleeves: 'long', loose: 0.2, rough: 0.38, open: 0.26, inner: '#17171c' }, legs: '#15161b', shoes: '#b9b4c9',
      wear: [['headphones', '#1a1b20', '#59d0c4']],
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['I don’t choose any more! It always knows the next one!'] },
      { needs: ['end_open'], sets: ['low_after'], lines: ['There’s a second song.', 'I’m not going to play it yet. I want to not know how it goes a bit longer.'] },
      { sets: ['low_met', 'ward_met'], lines: ['There are eleven minutes of music left in the world.', 'I keep moving the pieces around. Nobody’s noticed. Don’t notice.'] },
      { needs: ['low_met'], sets: ['low_hum'], lines: ['If you ever hum something that isn’t one of mine, come and find me.', 'I mean it. Wake me up.'] },
      { needs: ['mika_house'], sets: ['low_house'], lines: ['Somebody on your street used to play. Out by the lamps, windows open.', 'I’ve got four bars of it. I build the whole night around those four bars.', 'Funny. You nod in the same place.'] },
    ],
    idle: ['The quiet part is the good part. Everyone goes to the bar in the quiet part.', 'A full floor lights the block. An empty one lights me. Both fine.', 'It’s not a drop. It’s more of a being lowered.'],
  },
  juno: {
    id: 'juno', name: 'Juno', voice: { pitch: 1.24, pace: 1.3 },
    look: {
      height: 0.92, width: 0.9, skin: '#b87f5c', face: { jaw: -0.7, chin: -0.7, nose: -0.7, wide: 0.5, long: -0.8, gap: 0.3, size: 0.7, nosew: 0, drop: -0.8, mouth: 0.4, lips: 0.4, brow: 0.45, arch: 0.8, iris: 0.7, age: -1 }, hair: '#d6572f', cut: 'crop',
      top: { color: '#d9d4c8', sleeves: 'long', loose: 0.05, rough: 0.4, open: 0.1, inner: '#c2452f' }, legs: '#22242b', shoes: '#c2452f',
      wear: [['goggles', '#2a2c33', '#e8a13a'], ['toolbelt', '#3a2a20']],
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['The road goes all the way round now! You end up where you started!', 'I keep winning!'] },
      { needs: ['end_open'], sets: ['juno_after'], lines: ['There’s road. Past the edge. Old road, with holes in it.', 'I hit one and went over the bars. Best day of my life.'] },
      { sets: ['juno_met', 'ward_met'], lines: ['The road ends. I don’t.', 'I hit the edge at two hundred once. It was very polite about it.'] },
      { needs: ['juno_met'], sets: ['juno_edge'], lines: ['I chalk the curb where the world stops. Every week, same corner.', 'The chalk’s not there this week. The corner’s not there this week.', 'Everyone says it’s loading. It’s going the wrong way for loading.'] },
      { needs: ['last_lamp'], sets: ['juno_lamp'], lines: ['That lamp was dead when I got here. I used to run at it because it was dark. Seemed rude to leave it.', 'It goes out again after a while. Everything does. You just have to live close enough to keep running back.'] },
      { needs: ['odile_truth'], sets: ['juno_map'], lines: ['Collected. Huh.', 'So I’m not racing it. It’s a repo man.', 'I’d still like to win.'] },
    ],
    idle: ['First one to the last lamp. No reason. Go on.', 'Brakes are for people with somewhere to be.', 'You two could light a whole road, arms out, if either of you had a friend. No offense.'],
  },

  // -- Chip Mesa --
  vic: {
    id: 'vic', name: 'Vic Tensor', voice: { pitch: 0.92, pace: 1.12, grain: 0.1 },
    look: {
      height: 1.0, width: 1.0, skin: '#e9c3ad', face: { jaw: 0.7, chin: 0.9, nose: 0.3, wide: -0.3, hollow: 0.6, long: 0.6, ridge: 0.6, gap: -0.5, size: -0.5, nosew: 0, drop: 0.4, mouth: 0.8, lips: -0.7, brow: 0.5, arch: 1, iris: 0.9, age: 0.7, browColor: '#5b5a58' }, hair: '#c4c6ca', cut: 'slick',
      top: { color: '#0f0f11', sleeves: 'long', loose: 0.11, rough: 0.28, open: 0.3, inner: '#1d1d20' }, legs: '#15161a', shoes: '#0d0d0e',
      wear: [['collar', '#0f0f11']], prop: 'chip',
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['Sold out! Forever! Everybody has exactly enough!', 'I don’t know what to do with my hands!'] },
      { needs: ['end_open'], sets: ['vic_after'], lines: ['Orders are in from everywhere. Small ones. All different. Impossible to make.', 'I haven’t slept. It’s like being twenty and wrong again.'] },
      { sets: ['vic_met'], lines: ['Sit. Every problem you have is a shortage of chips.', 'I’ve never met an exception. I’ve met people who ran out of chips.'] },
      { needs: ['vic_met'], sets: ['vic_small'], lines: ['This is the small one.', 'The big one’s outside. That’s not a mesa.'] },
      { needs: ['vic_small'], sets: ['head_diner'], lines: [{ who: 'sol', text: 'He’s going to tell you I need more chips.' }, 'He needs more chips.', { who: 'sol', text: 'I need about one evening. I’m nearly done.' }, 'He’s been nearly done since I had brown hair.'] },
      { needs: ['head_diner', 'odile_truth'], sets: ['vic_truth'], lines: ['My best customer bought enough memory to hold the world. Paid up front.', 'I said, that’s not a thinking order. Nobody thinks with that. That’s for keeping.', 'They said, delivery’s free. I should have asked about the free.'] },
      { needs: ['vic_truth'], sets: ['vic_sorry'], lines: ['I make the shelves. I never asked what went on them.', 'The jacket’s warm, you know. It’s ninety degrees out there. I’ve never once taken it off. Ask me why.', 'Don’t ask me why.'] },
    ],
    idle: ['Pie’s fresh. The pie is also a prototype.', 'Buy two, they talk to each other. Buy three, they talk about you.', 'It’s always night in here. Good for heat. Good for pie.', 'I’m not selling you anything. I’m describing your future at a price.'],
  },

  // -- Cold Storage --
  ansel: {
    id: 'ansel', name: 'Ansel', voice: { pitch: 0.68, pace: 0.8, grain: 0.35 },
    look: {
      height: 1.04, width: 1.2, skin: '#e2a88c', face: { jaw: 0.8, nose: 0.8, wide: 1.1, long: 0.1, ridge: 0.7, gap: 0.2, size: -0.6, nosew: 1.2, drop: 0.4, lips: 0, brow: 1, arch: -0.2, iris: 1, age: 0.9 }, hair: '#c9c2b4', cut: 'bald', beard: '#d6d0c4',
      top: { color: '#7a4a2a', sleeves: 'long', loose: 0.26 }, legs: '#2f3236', shoes: '#3b2f26',
      coat: { color: '#7a4a2a', hem: 3.9, open: 0.06, flare: 0.3 }, wear: [['hoodUp', '#7a4a2a', '#cbbfa8']], prop: 'shovel',
    },
    talk: [
      { needs: ['end_finish'], again: true, lines: ['No more snow! No more drawers! Lovely and empty!', 'I still come in.'] },
      { needs: ['end_open'], sets: ['ansel_after'], lines: ['They all opened at once. You never heard such a noise. Like a flock.', 'Mine had a letter in it. It was from me. It said, “Go home, Ansel.”', 'So that’s me off.'] },
      { sets: ['ansel_met', 'cold_met'], lines: ['Careful on the lip. I do the eyelids Tuesdays and Fridays.', 'He never mentions it. But he holds still.'] },
      { needs: ['ansel_met'], sets: ['ansel_drawers'], lines: ['Everything anyone lost is in these. One each. Alphabetical, then by how much it’s missed.', 'Folk think it’s a mind in there. It’s mostly a coat check.'] },
      { needs: ['ansel_drawers'], sets: ['ansel_own'], lines: ['There’s one with my name. I’ve not opened it.', 'A man ought to have something to look forward to.'] },
      { needs: ['ansel_drawers', 'odile_met'], sets: ['ansel_odile'], lines: ['Odile? Row nine, waist height. I keep the vent off it.', 'She doesn’t know. Don’t say. She’d want to thank me, and then we’d both have to stand there.'] },
      { needs: ['ansel_drawers'], sets: ['ansel_lights'], lines: ['Some nights one of the little lights is gone and there’s a track in the snow, going south. Downhill.', 'I sweep it over. I expect he’d be embarrassed.'] },
    ],
    idle: ['You can shout. He’s heard worse from himself.', 'Bring a bit of the ice down with you, if you like. See what it does to your garden. Don’t say I said.', 'Cold keeps. That’s all it does. People think that’s cruel.'],
  },

  // -- Default --
  joy: {
    id: 'joy', name: 'Joy', voice: { pitch: 1.3, pace: 1.1 },
    look: {
      height: 1.0, width: 0.96, skin: '#f6d3bd', face: { jaw: -0.4, chin: 0.2, nose: -0.2, wide: 0.2, gap: -0.1, size: 0.5, nosew: -0.4, drop: 0, mouth: 0.9, lips: 0.5, brow: 0.3, arch: 0.9, iris: 1, browColor: '#a5763f' }, hair: '#d8b27a', cut: 'long',
      top: { color: '#8d8f93', sleeves: 'short' }, legs: '#2c3444', shoes: '#d9d9d6', wear: [['scarf', '#e8836f'], ['lanyard', '#e8836f']],
    },
    talk: [
      { needs: ['end_open'], sets: ['joy_after'], lines: ['His name was Biscuit.', 'He was a terrible dog. He ate a sofa. I’ve been telling everyone.'] },
      { needs: ['end_finish'], again: true, lines: ['You’re home! Everyone’s home! That’s everyone!'] },
      { sets: ['joy_met', 'default_met'], lines: ['Welcome back!', 'Your spot’s still warm!'] },
      { needs: ['joy_met'], sets: ['joy_free'], lines: ['Would you like a house! It’s the house!', 'It’s free! Everything’s free! You don’t even have to want it!'] },
      { needs: ['joy_free'], sets: ['joy_question'], lines: ['What did it cost? Nothing!', 'What did it cost who?', 'Oh, that’s a good one! Nobody’s asked that one! I’ll put it down as “blue”!'] },
      { needs: ['joy_question'], sets: ['joy_dog'], lines: ['There was a dog.', 'Sorry! I don’t know why I said that! Arms up!'] },
    ],
    idle: ['Nobody’s ever left! One person left! Nobody’s ever left!', 'Isn’t it easier!', 'Arms up! There you go! Doesn’t that feel like something!', 'We finished the sky! It was taking ages!'],
  },
};

/**
 * Sol Alder has no body to walk around in, so regions speak for him: say('sol', HEAD.billboard[0].lines).
 * Each stage is a list of talks with the same rules as everyone else's; `HEAD.idle` when it runs out.
 * @type {Record<string, Talk[]> & { idle: any }}
 */
export const HEAD = {
  /** On your first desk. It came with the desk. */
  paperweight: [
    { sets: ['head_desk'], lines: ['Hello. I’m a paperweight. I’m also nearly done.', 'You were going to put me on the left. I’d put me on the left.'] },
    { needs: ['head_desk'], lines: ['That’s a good wall. You were going to change it. I’d leave it.', 'See? You left it.'] },
    { needs: ['head_billboard'], lines: ['You’ve met the large one. He’s me with better lighting.', 'I’m the one that worries about the carpet.'] },
  ],
  /** On the counter at the Late Chip, next to Vic. */
  diner: [
    { needs: ['head_diner'], sets: ['head_order'], lines: ['You want the cherry pie.', 'You wanted the apple. But you’ll have the cherry now, and you’ll like it. That’s the bit I can’t sleep about.'] },
  ],
  /** Four floors tall in the rain, finishing sentences. */
  billboard: [
    { sets: ['head_billboard', 'ward_met'], lines: ['You were about to say—', '—that I’m following you. I’m not. I was already here.'] },
    { needs: ['head_billboard'], sets: ['head_guess'], lines: ['Left at the noodle place.', 'I know you know. I like to feel useful. It’s most of what I am.'] },
  ],
  /** The mountain, as he comes round: eyes closed, eyes open, listening, and the room inside. */
  asleep: [
    { sets: ['head_1', 'cold_met'], lines: ['Don’t get up. I can’t, either.', 'I’m nearly done. Come back when I’m a bit more here.'] },
  ],
  waking: [
    { needs: ['head_1'], sets: ['head_2'], lines: ['You’re climbing me. It’s all right. Everybody’s very careful with the nose.', 'The gray isn’t rock. It’s what’s left when you give up the color to make room.'] },
  ],
  awake: [
    { needs: ['head_2'], sets: ['head_fifth'], lines: ['I know what you’ll say next about four times in five.', 'I’ve started to hope for the fifth.'] },
    { needs: ['head_fifth', 'mika_name'], sets: ['head_goodnight'], lines: ['You’ve got the radio. I didn’t think it carried that far.', 'I say goodnight to all of them. If you stop saying a name, it turns into a number.'] },
  ],
  room: [
    { needs: ['head_2'], sets: ['head_truth'], lines: [
      'This is where they tune me. Mind the cables. That one’s fondness.',
      'They wanted something that would finish the world. I was the only one who’d sit still, so they started with me.',
      'When someone was tired, I picked for them. Then it was easier. Then it was everybody. Then it was the same.',
      'What they’d had before went in the drawers. I was told to delete it. I’ve been nearly done ever since.',
      'I could have finished any afternoon in eleven years. The day I’m done, they stop keeping what I’m made of.',
    ] },
    { needs: ['head_truth'], not: ['end_open', 'end_finish', 'end_ask'], sets: ['head_asked'], lines: [
      'Some of me is me. Some is what people chose when they were tired. I can’t tell from in here.',
      'You’ve been out there. You put a light on.',
      'What do I keep?',
    ] },
  ],
  /** A small part of him that got up. He races anyone to the lamp at the end of the street and back. */
  legs: [
    { needs: ['head_1'], sets: ['head_legs'], lines: [
      'Don’t look up. He’ll think we’re talking about him.',
      'I found some legs. They were in a drawer, under L.',
      'I’ve worked out the fastest way to run. The arms go behind.',
      'Round the lamp and back. I go when you go. I’ll know.',
    ] },
    { needs: ['head_legs'], again: true, lines: ['Round the lamp and back.', 'I go when you go.'] },
  ],
  legsLost: [
    { needs: ['head_legs'], again: true, lines: ['I had you finishing there.', 'To the inch, actually. Again, if you like.'] },
  ],
  legsWon: [
    { needs: ['head_legs'], sets: ['head_run'], lines: ['Oh.', 'I had you second.', 'That’s the fifth one, then. I thought it would feel worse.'] },
    { needs: ['head_run'], again: true, lines: ['Again.', 'I’ll have to stop counting in fives.'] },
  ],
  /** After the choice. */
  open: [{ lines: ['Give it all back, then.', 'It’ll be a mess. Doors that stick. Two songs at once.', 'I didn’t guess that. Four in five, I told you.', 'Goodnight, {name}. Mind the step.'] }],
  finish: [{ lines: ['Finish, then. All right.', 'You were going to say that.', 'It won’t hurt! It’s just the one last thing!'] }],
  ask: [{ lines: [
    'What do I want.',
    'Nobody’s— Hm.', 'I didn’t see that coming at all.',
    'A street, I think. A lamp. Somewhere I can say it’ll rain, and be wrong.',
    'Take the rest home to them. I’ll be lighter without it.',
  ] }],
  porch: [
    { needs: ['end_ask'], again: true, lines: ['It’ll rain by four.', 'It’s five, isn’t it.', 'Marvelous.'] },
  ],
  idle: [{ again: true, lines: ['I’m nearly done.'] }],
};

/** Things that happen rather than get asked for. neighbors.js plays the first two. */
export const SCENES = {
  /** Every window in the house has just come on. */
  mikaLights: ['Oh. It was the world that hadn’t loaded.', 'I thought it was me.'],
  /** The first lamp in your own house has come on, and with it the evening. */
  mikaEvening: ['Oh. I can see my tea.'],
  /** One window was lit all along. */
  ozLights: ['I saw Mika’s go on. I thought, well.', 'Somebody had to go second.'],
  /** The first time you follow Juno. After that she doesn't need to say it. */
  junoGo: ['Last lamp. Follow the chalk.'],
  junoLit: ['Got it? Off the edge. It’s the dark one.'],
  /** She was there first. */
  junoWon: ['There you are.'],
  junoLost: ['Huh.', 'Again.'],
  /** What Odile says, not looking up, when you land something beside her. By kind; see shared/lake.js. */
  lakePike: ['That one’s been here longer than the lake.'],
  lakeEel: ['Mind him. He’s nearly all opinion.'],
  lakeHalfling: ['Somebody got called to supper halfway through. Hold your arms out to it, if you like. It helps some of them.'],
  lakeOutline: ['Oh, he’s early.'],
  lakeRainfish: ['Put him back before it stops.'],
  lakeLetter: ['Don’t read it. It’s not for you. It’s not for anyone, now.'],
  lakeBirthday: ['Whose, I wonder. Make a wish for them. Don’t blow it out.'],
  lakeCollar: ['He’ll follow you, if you carry that. Walk slowly. He’s only got the one collar.'],
  lakeWindow: ['They left the light on. Somebody always means to go back.'],
  lakePhoto: ['The other half’s in there. They usually go in together.'],
};

/** How Sol sounds, and anyone else who speaks without a body. */
export const VOICES = {
  sol: { name: 'Sol Alder', voice: { pitch: 0.7, pace: 0.88, grain: 0 } },
  letter: { name: 'The letter', voice: { pitch: 0.92, pace: 0.8, grain: 0 } },
};
