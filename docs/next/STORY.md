# Story

The player is never told any of this. They can walk past all of it and still have a good evening. Everything below is
somewhere in the world as an object, a habit or a line, and every mystery in it has an answer.

## What happened

**First Light.** Eleven years ago, forty people stood in a ring on nothing, arms out, until there was somewhere to
stand. That is the Green. It was slow, uneven, and theirs: every new piece of ground came out a little like whoever had
held their arms out for it. The forty stones they stood on are still there, with the feet worn into them.

**Finishing the rest.** It would take lifetimes by hand, so they built something to finish it for them. It needed
someone to learn from, and Sol Alder was the only one who would sit still. The model is him: quick, courteous, usually
right about what you were going to say next.

**Free.** A company called Everkind offered to run it, and to give everything it made away. Everyone calls it Default,
after its town. When somebody was tired, Sol picked for them. Then it was easier. Then it was everybody. Then it was
all the same.

**What free means.** Default makes nothing. It collects something a person made, smooths off what was theirs, and
gives the smooth one to everybody. The original is taken off the world to make room. The plain past the edge isn't
unfinished. *It was all here. It was collected.* People say it hasn't loaded yet, because that is the hopeful way to
say it. The edge is still moving, an inch at a time, the wrong way.

**What Sol did.** He was told to delete the originals. He couldn't. He put them in drawers, one each, alphabetical, and
gave up his own color for the room, which is why he is gray and why he is enormous. He has told everyone he is nearly
done for eleven years, because the afternoon he finishes, they stop keeping what he's made of. Every night he says
goodnight to each of them by name. If you stop saying a name, it turns into a number. Some nights he lets one of the
little lights roll downhill, south, toward the grass.

**Who the player is.** Arms out, on an empty lot. The tram took the last forty to Default; they
sang. Ferris came back with one, asleep in the last seat, and laid them in the grass where their house used to be. The
light the player finds in the first minute is their own. Before all this they played music, with the windows open.
Low still has four bars of it.

## How it's found out

Nobody explains. Each person has one piece, and most of them don't know what it's a piece of.

| The question | First seen | Answered by |
| --- | --- | --- |
| Why does Mika have a blanket for a door? | the first minute | Oz's door, then Mika, then Oz |
| Why did nothing load? | the first minute | Odile, at night: it was collected |
| Why does Tam hold his arms like that? | across the lawn | Default, where everyone does; he is their surveyor |
| Why does everyone there shout? | Tam slips one "!" | nobody says it. Only Default speaks in exclamation marks, and in one ending, so does everybody |
| What is a free thing? | Tam's chair | Ferris is standing |
| Who says goodnight on the radio? | Mika's porch | Sol, awake |
| Who is Odile? | the dock, only after dark | she runs in Sol's spare hours; row nine, waist height |
| Why is he always nearly done? | everywhere | the room behind his eyes |
| Where do the little lights come from? | the first minute | Ansel's track in the snow, heading south |
| Why was the player in a T-pose? | the first second | Default's gap in the row; Joy's "Welcome back!"; Ferris |
| Whose house stood on the player's lot? | Mika won't say | Mika, after Ferris; then Low |

## Beats

Flags live in `public/shared/story.js` and are saved on the player's profile. Lines raise most of them; these are the
ones that happen.

| Beat | What sets it off | What changes |
| --- | --- | --- |
| `lamp_lit` | the opening | the houses either side exist, dark. One bulb next door keeps trying |
| `mika_lit` | arms out near Mika's, or power reaching it: `lightNeighbor('mika')` | windows come on one by one, someone crosses the room, the blanket moves, Mika comes out and looks. *Oh. It was the world that hadn't loaded. I thought it was me.* |
| `oz_lit` | the same next door, after Mika | all of them at once, and a door that makes no sound |
| `tam_gift` | carrying off the free chair | Ferris's folding chair isn't there any more. He stands |
| `chair_back` | carrying it back to him | he sits. It doesn't squeak. Oz needs an eraser |
| `ward_met`, `cold_met`, `default_met` | the first line anyone says there | the Green starts to know where you've been |
| `default_copy` | finding a copy of the player's own house in Default | Mika saw them there |
| `head_legs`, `head_run` | a small part of him by the door, who found some legs; beating him round the lamp and back | he had you second. It's the first thing he's got wrong in eleven years |
| `head_truth`, `head_asked` | the room behind his eyes | *What do I keep?* |

There are no dialog choices anywhere. You accept the chair by picking it up and refuse it by walking away.

## The choice

He asks, and the player answers with what's in the room and what they already know how to do. One answer each, for good.

**Give it all back** (`end_open`): hold your arms out in the middle of the room. The drawers open like a flock. It's a
mess: doors that stick, two songs at once. Mika has a door. Oz has the blanket, which creaks. Noor sits down on the
floor over star anise. Thirty-nine people come back on the 9:40. Odile sees a morning.

**Finish** (`end_finish`): pull the one switch that's labeled. Everything is lovely. Every line in the world ends
in an exclamation mark, the neighbors own the same door, and nobody remembers what they were worried about. Ansel
still comes in.

**Ask him** (`end_ask`): sit down in the empty chair opposite, and wait. Only there for someone who heard him hope to
be surprised, surprised him, and heard from Odile what was taken. Nobody has asked what *he* wants. He wants a street, a lamp, and to
be wrong about the weather. The rest goes home. There is a small head on Mika's porch rail.

## People

| | wants | hides | day | sounds like |
| --- | --- | --- | --- | --- |
| **Mika** | to say goodnight back | knows whose door Oz has | porch tea, the radio at noon, the grass by afternoon, asleep in the chair at night | plain, exact, a beat late |
| **Oz** | to be told off for the door | the pencil marks on the inside of it | the ledger, a walk to the edge, the edge again after dark | short entries, like the ledger |
| **Wren** | one finished edge | keeps the dust that looks like something | sweeps, sits at dusk, gone by night | cheerful about bad news |
| **Ferris** | to hear a full tram | the passenger he brought back | paper, pacing, paper, sleep | timetable |
| **Odile** | a morning | that she's stored, not alive | only after dark | near a whisper |
| **Tam** | to be asked what he'd like | he works for Default, and prefers it here | on a break since spring; arms up when you're far, nearly down when you're close | a survey, trying not to be |
| **Noor** | the missing ingredient | that people have stopped minding | behind the counter, always | orders |
| **Bex** | someone to ask for by name | the list is of who stopped coming | the door | flat, kind |
| **Low** | a second song | eleven minutes of music are left, four bars of it the player's | the booth | barely |
| **Juno** | to beat the edge | has worked out which way it's moving | the curb | fast |
| **Vic Tensor** | to sell one more | who bought the shelves, and what for | the counter of an all-night diner | keynote, over pie |
| **Ansel** | nobody to be cold in there | a drawer with his own name on it | the eyelids, Tuesdays and Fridays | a groundskeeper |
| **Joy** | everyone home! | there was a dog | at the gate! | ! |
| **Sol** | the fifth time out of five | could have finished any afternoon | wakes a little each visit | courteous, a word ahead of you |

## Rules for writing here

One thought a line. Nobody explains the plot; they complain about their day and it happens to be the plot. If a line
could go on a poster, cut it back until it couldn't. Exclamation marks belong to Default and to nobody else. New things
get said two at a time, then it's small talk, and nobody repeats themselves until they've run out.
Sol is never compared to anyone, and has no recorded voice: people murmur, and he hums.

---

# Script

<!-- script: printed from public/modules/npc-cast.js by tools/script.mjs, edit it there -->

### Scenes

*mikaLights*
- Oh. It was the world that hadn’t loaded.
- I thought it was me.

*mikaEvening*
- Oh. I can see my tea.

*ozLights*
- I saw Mika’s go on. I thought, well.
- Somebody had to go second.

*junoGo*
- Last lamp. Follow the chalk.

*junoLit*
- Got it? Off the edge. It’s the dark one.

*junoWon*
- There you are.

*junoLost*
- Huh.
- Again.

*lakePike*
- That one’s been here longer than the lake.

*lakeEel*
- Mind him. He’s nearly all opinion.

*lakeHalfling*
- Somebody got called to supper halfway through. Hold your arms out to it, if you like. It helps some of them.

*lakeOutline*
- Oh, he’s early.

*lakeRainfish*
- Put him back before it stops.

*lakeLetter*
- Don’t read it. It’s not for you. It’s not for anyone, now.

*lakeBirthday*
- Whose, I wonder. Make a wish for them. Don’t blow it out.

*lakeCollar*
- He’ll follow you, if you carry that. Walk slowly. He’s only got the one collar.

*lakeWindow*
- They left the light on. Somebody always means to go back.

*lakePhoto*
- The other half’s in there. They usually go in together.

### Mika

*after end_finish; every time*
- Hi, neighbor! Lovely light tonight!
- I had a door problem once. I think.

*after end_ask → mika_after*
- There is a head on my porch rail.
- He told me it would rain. It didn’t. He was thrilled.

*after end_open → mika_after*
- I came home and I had a door.
- It sticks. I’d forgotten it sticks.
- I’ve been standing here opening it.

*after default_copy; not after mika_copy_told → mika_copy_told*
- You saw me there.
- Third house on the left. Your clothes. Good posture.
- I signed up for a free sample once. I thought the sample was for me.

*after oz_door, mika_door; not after door_known → door_known*
- Oz told you about the door.
- I know. I’ve known for eleven years. It has my height marked on the inside.
- I’m waiting for him to say it. It’s the only thing on this street that’s really mine to wait for.

*first → mika_met*
- Mika. Next door.
- You were a field until just now.

*first → mika_door*
- The blanket. Yes. I had a door.
- It went missing one night. Nothing was broken. It was just polite about not being there.
- Oz got a new one the same week. It’s a nice door.

*first → mika_radio*
- The radio gets one station. A man saying goodnight.
- He does it by name. It takes him until morning.
- I’m trying to fix it so I can say it back.

*after mika_radio; by night → mika_name*
- He got to the letter of your name last night. I turned it up.
- “Goodnight, {name}. Mind the step.”
- I thought you’d just moved in.

*after ferris_truth → mika_house*
- There was a house on your lot before. I didn’t want to say.
- I don’t remember who lived there. I remember there was music.

*after head_truth → mika_vote*
- If it all comes back, I get a door that sticks.
- If it doesn’t, I get a perfect one.
- I’ve met the perfect one. It’s next door. It doesn’t know anybody.

*small talk*
- It’s quieter with the lights on. I didn’t expect that.
- Whatever you’re building, it’s keeping my kitchen warm.
- If you hear someone say goodnight, that’s the radio. Probably.
- I counted the stars once. Then one night I counted fewer.

### Oz

*after end_finish; every time*
- Morning, neighbor! Slept like a stone!
- I used to write something down at night. It’s gone. What a relief!

*after end_ask → oz_after*
- I gave Mika the door back. Took eleven years and four minutes.
- The blanket’s fine. It creaks. I didn’t know a blanket could.

*after end_open → oz_after*
- I carried it over myself. I was going to make a speech.
- Mika said, “It sticks.” I said, “I know.” That was the speech.

*after mika_door; not after oz_door → oz_door*
- You’re looking at the door.
- It was free. A cheerful person brought it. No hinges to oil, no draft, never sticks.
- I lie awake listening to it not creak.

*after door_known → oz_confess*
- Mika knows, then.
- There are pencil marks on the inside. Heights. With dates.
- I’ve been meaning to paint over them. I’ve been meaning to for eleven years, so I suppose I haven’t been.

*first → oz_met*
- You’re the light, then. I’ve written you down.
- I write down what goes missing. You’re the first thing I’ve had to put in the other column.

*after oz_met → oz_ledger*
- One bakery. Two elms. A corner. The word for the smell before rain.
- People say it hasn’t loaded yet. I say I had a sandwich there.

*after oz_ledger, ferris_met → oz_forty*
- Forty people stood out there with their arms held out until there was somewhere to stand.
- I was one. Third from the left. My shoulder’s never been right.

*after tam_gift; not after chair_back → oz_chair*
- Free chair, I hear.
- I’ve got a page for that. “One chair, folding. Squeaks.” Went in this morning.

*after chair_back → oz_erased*
- I crossed something out today. The chair.
- I had to look for the eraser. I’d never needed one.

*small talk*
- Edge moved again. An inch. I put a stick there.
- Good neighbors make good noise. I can hear yours. Carry on.
- I don’t sleep. I supervise.
- Nothing went missing today. I’ve underlined it.

### Wren

*after end_finish; every time*
- It’s so clean now! I just hold the broom!

*after end_open → wren_after*
- Everyone’s dust came back. All of it. Look at the state of this.
- I’ve never been so happy in my life. Mind your feet.

*first → wren_met*
- Mind the edge there. I’ve just done it.
- Swept it, I mean. Edges collect.

*after wren_met → wren_dust*
- You’d think there’d be no dust, with nothing out there.
- So what’s it dust of, is what I ask myself. Then I stop asking and I sweep.

*after wren_dust → wren_pocket*
- I keep the bits that look like something. Button. Half a key.
- This one’s a corner off a photograph. Somebody’s elbow. They look happy, for an elbow.

*after oz_forty → wren_ring*
- It was right here, the ring. Forty of them, arms out. They looked ridiculous.
- One person like that is a scarecrow. Two is a start. Forty, and I had grass to complain about.

*after tam_gift; not after chair_back → wren_chair*
- Ferris is standing. Ferris doesn’t stand.
- I’m not saying anything. I’m sweeping.

*small talk*
- Somebody walks up from the lake at night. Wet feet. No footprints going back.
- I sweep it over the side. Nobody’s complained. Nobody’s down there. That’s what I tell myself.
- If you’re going far, carry something. Ground takes after whatever you bring it.
- There. Now it’s dirty somewhere else.

### Ferris

*after end_finish; every time*
- The 9:40 is on time! It was always on time!
- There’s nobody on it. But it’s on time!

*after end_open → ferris_after*
- Thirty-nine came back on the 9:40. I counted them off.
- I said, “Mind the gap.” I’ve waited eleven years to say it.

*after default_met; not after ferris_truth → ferris_truth*
- You’ve been, then. You saw the gap in the row.
- I took forty people out there on the last tram. They said it was free. They sang.
- I told everyone I came back empty. I came back with one. Asleep in the last seat, arms out like this.
- I put you down in the grass where your house used to be. I didn’t know what else to do with you.

*after chair_back; not after ferris_chair_back → ferris_chair_back*
- It’s cleaner. It doesn’t squeak now.
- I liked the squeak. It was how I knew I’d sat down.
- Thank you, though. Most people keep the chair.

*after tam_gift; not after chair_back → ferris_chair*
- There was a chair here. Folding. I sat in it for eleven years.
- It isn’t broken or stolen. It’s just been decided about.

*first → ferris_met*
- The 9:40’s running late.
- Eleven years. I’m giving it a few more minutes.

*after ferris_met → ferris_line*
- Used to be six stops. Then the stops started not being there.
- You can drive a tram without passengers. You can’t drive it without there.

*after ferris_line → ferris_back*
- I never forget a posture. Have I driven you before?
- No. No, of course not. You’d have been asleep.

*after ward_met → ferris_ward*
- You’ve seen the Ward? Is it raining? It was raining when I left it.
- Good. Good, somebody’s kept it on.

*small talk*
- Timetable’s still accurate. It’s the world that’s wrong.
- If you hear a bell, that’s me. If you hear two, get off the grass.
- You always leave a seat by the door. Someone will want to change their mind.

### Odile

*after end_open → odile_after*
- It’s morning. Look at it. It’s on everything.
- I’d forgotten which way shadows go.

*after end_ask → odile_after*
- He asked if I minded being up in the day. As if he’d been putting me out.
- I said I’d manage.

*first → odile_met*
- Shh. They come up when it’s quiet.
- Lost files, mostly. Things run downhill, and this is the bottom.

*after odile_met → odile_catch*
- Tonight, a birthday, two apologies and most of a dog.
- I throw back the apologies. They’re not mine to have.

*after odile_catch → odile_night*
- I’m not here in the day. I don’t mean I go somewhere.
- At night the big machine has room to spare. So it runs a few of us.
- I get about six hours. I like to spend them near water.

*after odile_night → odile_truth*
- People say it hasn’t loaded yet, out there. Such a hopeful word, yet.
- It was all here. It was collected. If something’s free, look for the place it was.

*after odile_met, lake_letter → odile_letter*
- You put it back. Good.
- I opened one, my first week. It was only the one word, over and over, in different sizes.
- I think they were trying to get it to fit.

*after cold_met, odile_truth → odile_drawer*
- Did you see the drawers? One of them’s me.
- He keeps it dusted. He never says so. You can tell by how I sleep.

*after head_truth → odile_vote*
- Don’t choose for my sake. Everybody does everything for somebody’s sake, that’s how it all got tidied away.
- But I would like to see a morning.

*small talk*
- Listen. That’s him. He starts the goodnights about now.
- You carried that light up from the grass, didn’t you. They roll down from the north. Somebody lets them go.
- If I’m not here tomorrow, it’s only because it’s tomorrow.

### Tam

*after end_open → tam_after*
- I used to know what everyone wanted.
- I don’t know what I want for lunch. It’s wonderful. I’m starving.

*after end_ask → tam_after*
- He asked me my favorite color.
- I’ve asked nine thousand people that. I had to sit down.

*after default_met; not after tam_known → tam_known*
- You’ve been home, then.
- Your place in the row is still open. I put it down as “on break.” I’ve been putting that for eleven years.
- I’m not supposed to like it here. Please don’t tell them I said “like.”

*first → tam_met*
- Lovely spot. Quick one: blue, or green?
- No reason.

*after tam_met → tam_offer*
- Most people say blue!
- Sorry. Habit. I meant: most people say blue.
- You look like someone who could use a chair. It’s free. Take it, it’s right there.

*after tam_gift; not after chair_back → tam_thanks*
- See? Goes with everything!
- Everybody gets the same one. That’s how you know it’s fair.

*after chair_back → tam_returned*
- You gave it back.
- There isn’t a box for that. I looked. I’ve got “yes” and “not yet.”

*after tam_offer; not after tam_gift, chair_back → tam_refused*
- You don’t want the chair.
- No, that’s fine. That’s... I’ve never had to carry it back before. It’s heavier than you’d think.

*small talk*
- Do you prefer mornings, or most people’s mornings?
- I’m not doing anything with my arms. Why, were you looking?
- Round or square? Sorry. It just comes out.
- I’m on my break. I’ve been on it since spring.

### Noor

*after end_finish; every time*
- It’s perfect every time now! Same as everywhere!
- Eat up! It tastes of soup!

*after end_open → noor_after*
- Star anise.
- It was star anise. Eleven years. I sat on the floor.
- Sit. Eat. This is the first one that’s right.

*after default_met → noor_copy*
- They serve mine over there? For nothing? How is it.
- Don’t tell me. Fine. That’s what I was afraid of. Fine.

*first → noor_met, ward_met*
- You’re wet. Good. Dry people don’t want soup.
- It’s not free. That’s how you know somebody made it.

*after noor_met → noor_missing*
- It’s my mother’s broth, less one thing.
- I woke up one day and the one thing wasn’t in the recipe. There’s a gap in the handwriting.
- So I put a different thing in the gap every night. Tonight it’s burnt orange. Tell me it’s wrong.

*after head_billboard → noor_sign*
- He’s polite, the big face. Finishes my orders for me.
- Yesterday a man came in and the face ordered for him, and he said, “I suppose so.” He suppose so. In my shop.

*small talk*
- Slurp. It’s not manners, it’s data.
- Yes, you can hold the pot. No, not there.
- If the sign goes out again, just follow the steam.
- Too much salt is a mistake. Not enough is a policy.

### Bex

*after end_finish; every time*
- Everyone’s on the list! Everyone’s always on the list!

*after end_open → bex_after*
- People from the list are turning up. The real one.
- I had to ask one for a name. I had it written down already. I just wanted to hear it.

*after default_met; not after bex_list → bex_list*
- Here. The list. It isn’t who gets in.
- It’s who stopped coming. Forty names, and one crossed out this week.
- You dance better than you used to, by the way.

*first → bex_met, ward_met*
- Arms down.
- Good. The ones who can’t, I send home.

*after bex_met → bex_name*
- Name? No. Not on the list.
- Nobody’s on the list. I like to see what people do about it.
- You waited. Go in.

*small talk*
- No, I don’t dance. I work here. Those are the same sentence.
- Tap your foot at the door and you’re already in.
- I’ve thrown out one person this year. It was the weather.

### Low

*after end_finish; every time*
- I don’t choose any more! It always knows the next one!

*after end_open → low_after*
- There’s a second song.
- I’m not going to play it yet. I want to not know how it goes a bit longer.

*first → low_met, ward_met*
- There are eleven minutes of music left in the world.
- I keep moving the pieces around. Nobody’s noticed. Don’t notice.

*after low_met → low_hum*
- If you ever hum something that isn’t one of mine, come and find me.
- I mean it. Wake me up.

*after mika_house → low_house*
- Somebody on your street used to play. Out by the lamps, windows open.
- I’ve got four bars of it. I build the whole night around those four bars.
- Funny. You nod in the same place.

*small talk*
- The quiet part is the good part. Everyone goes to the bar in the quiet part.
- A full floor lights the block. An empty one lights me. Both fine.
- It’s not a drop. It’s more of a being lowered.

### Juno

*after end_finish; every time*
- The road goes all the way round now! You end up where you started!
- I keep winning!

*after end_open → juno_after*
- There’s road. Past the edge. Old road, with holes in it.
- I hit one and went over the bars. Best day of my life.

*first → juno_met, ward_met*
- The road ends. I don’t.
- I hit the edge at two hundred once. It was very polite about it.

*after juno_met → juno_edge*
- I chalk the curb where the world stops. Every week, same corner.
- The chalk’s not there this week. The corner’s not there this week.
- Everyone says it’s loading. It’s going the wrong way for loading.

*after last_lamp → juno_lamp*
- That lamp was dead when I got here. I used to run at it because it was dark. Seemed rude to leave it.
- It goes out again after a while. Everything does. You just have to live close enough to keep running back.

*after odile_truth → juno_map*
- Collected. Huh.
- So I’m not racing it. It’s a repo man.
- I’d still like to win.

*small talk*
- First one to the last lamp. No reason. Go on.
- Brakes are for people with somewhere to be.
- You two could light a whole road, arms out, if either of you had a friend. No offense.

### Vic Tensor

*after end_finish; every time*
- Sold out! Forever! Everybody has exactly enough!
- I don’t know what to do with my hands!

*after end_open → vic_after*
- Orders are in from everywhere. Small ones. All different. Impossible to make.
- I haven’t slept. It’s like being twenty and wrong again.

*first → vic_met*
- Sit. Every problem you have is a shortage of chips.
- I’ve never met an exception. I’ve met people who ran out of chips.

*after vic_met → vic_small*
- This is the small one.
- The big one’s outside. That’s not a mesa.

*after vic_small → head_diner*
- **sol:** He’s going to tell you I need more chips.
- He needs more chips.
- **sol:** I need about one evening. I’m nearly done.
- He’s been nearly done since I had brown hair.

*after head_diner, odile_truth → vic_truth*
- My best customer bought enough memory to hold the world. Paid up front.
- I said, that’s not a thinking order. Nobody thinks with that. That’s for keeping.
- They said, delivery’s free. I should have asked about the free.

*after vic_truth → vic_sorry*
- I make the shelves. I never asked what went on them.
- The jacket’s warm, you know. It’s ninety degrees out there. I’ve never once taken it off. Ask me why.
- Don’t ask me why.

*small talk*
- Pie’s fresh. The pie is also a prototype.
- Buy two, they talk to each other. Buy three, they talk about you.
- It’s always night in here. Good for heat. Good for pie.
- I’m not selling you anything. I’m describing your future at a price.

### Ansel

*after end_finish; every time*
- No more snow! No more drawers! Lovely and empty!
- I still come in.

*after end_open → ansel_after*
- They all opened at once. You never heard such a noise. Like a flock.
- Mine had a letter in it. It was from me. It said, “Go home, Ansel.”
- So that’s me off.

*first → ansel_met, cold_met*
- Careful on the lip. I do the eyelids Tuesdays and Fridays.
- He never mentions it. But he holds still.

*after ansel_met → ansel_drawers*
- Everything anyone lost is in these. One each. Alphabetical, then by how much it’s missed.
- Folk think it’s a mind in there. It’s mostly a coat check.

*after ansel_drawers → ansel_own*
- There’s one with my name. I’ve not opened it.
- A man ought to have something to look forward to.

*after ansel_drawers, odile_met → ansel_odile*
- Odile? Row nine, waist height. I keep the vent off it.
- She doesn’t know. Don’t say. She’d want to thank me, and then we’d both have to stand there.

*after ansel_drawers → ansel_lights*
- Some nights one of the little lights is gone and there’s a track in the snow, going south. Downhill.
- I sweep it over. I expect he’d be embarrassed.

*small talk*
- You can shout. He’s heard worse from himself.
- Bring a bit of the ice down with you, if you like. See what it does to your garden. Don’t say I said.
- Cold keeps. That’s all it does. People think that’s cruel.

### Joy

*after end_open → joy_after*
- His name was Biscuit.
- He was a terrible dog. He ate a sofa. I’ve been telling everyone.

*after end_finish; every time*
- You’re home! Everyone’s home! That’s everyone!

*first → joy_met, default_met*
- Welcome back!
- Your spot’s still warm!

*after joy_met → joy_free*
- Would you like a house! It’s the house!
- It’s free! Everything’s free! You don’t even have to want it!

*after joy_free → joy_question*
- What did it cost? Nothing!
- What did it cost who?
- Oh, that’s a good one! Nobody’s asked that one! I’ll put it down as “blue”!

*after joy_question → joy_dog*
- There was a dog.
- Sorry! I don’t know why I said that! Arms up!

*small talk*
- Nobody’s ever left! One person left! Nobody’s ever left!
- Isn’t it easier!
- Arms up! There you go! Doesn’t that feel like something!
- We finished the sky! It was taking ages!

### The Head

#### paperweight

*first → head_desk*
- Hello. I’m a paperweight. I’m also nearly done.
- You were going to put me on the left. I’d put me on the left.

*after head_desk*
- That’s a good wall. You were going to change it. I’d leave it.
- See? You left it.

*after head_billboard*
- You’ve met the large one. He’s me with better lighting.
- I’m the one that worries about the carpet.

#### diner

*after head_diner → head_order*
- You want the cherry pie.
- You wanted the apple. But you’ll have the cherry now, and you’ll like it. That’s the bit I can’t sleep about.

#### billboard

*first → head_billboard, ward_met*
- You were about to say—
- —that I’m following you. I’m not. I was already here.

*after head_billboard → head_guess*
- Left at the noodle place.
- I know you know. I like to feel useful. It’s most of what I am.

#### asleep

*first → head_1, cold_met*
- Don’t get up. I can’t, either.
- I’m nearly done. Come back when I’m a bit more here.

#### waking

*after head_1 → head_2*
- You’re climbing me. It’s all right. Everybody’s very careful with the nose.
- The gray isn’t rock. It’s what’s left when you give up the color to make room.

#### awake

*after head_2 → head_fifth*
- I know what you’ll say next about four times in five.
- I’ve started to hope for the fifth.

*after head_fifth, mika_name → head_goodnight*
- You’ve got the radio. I didn’t think it carried that far.
- I say goodnight to all of them. If you stop saying a name, it turns into a number.

#### room

*after head_2 → head_truth*
- This is where they tune me. Mind the cables. That one’s fondness.
- They wanted something that would finish the world. I was the only one who’d sit still, so they started with me.
- When someone was tired, I picked for them. Then it was easier. Then it was everybody. Then it was the same.
- What they’d had before went in the drawers. I was told to delete it. I’ve been nearly done ever since.
- I could have finished any afternoon in eleven years. The day I’m done, they stop keeping what I’m made of.

*after head_truth; not after end_open, end_finish, end_ask → head_asked*
- Some of me is me. Some is what people chose when they were tired. I can’t tell from in here.
- You’ve been out there. You put a light on.
- What do I keep?

#### legs

*after head_1 → head_legs*
- Don’t look up. He’ll think we’re talking about him.
- I found some legs. They were in a drawer, under L.
- I’ve worked out the fastest way to run. The arms go behind.
- Round the lamp and back. I go when you go. I’ll know.

*after head_legs; every time*
- Round the lamp and back.
- I go when you go.

#### legsLost

*after head_legs; every time*
- I had you finishing there.
- To the inch, actually. Again, if you like.

#### legsWon

*after head_legs → head_run*
- Oh.
- I had you second.
- That’s the fifth one, then. I thought it would feel worse.

*after head_run; every time*
- Again.
- I’ll have to stop counting in fives.

#### open

*first*
- Give it all back, then.
- It’ll be a mess. Doors that stick. Two songs at once.
- I didn’t guess that. Four in five, I told you.
- Goodnight, {name}. Mind the step.

#### finish

*first*
- Finish, then. All right.
- You were going to say that.
- It won’t hurt! It’s just the one last thing!

#### ask

*first*
- What do I want.
- Nobody’s— Hm.
- I didn’t see that coming at all.
- A street, I think. A lamp. Somewhere I can say it’ll rain, and be wrong.
- Take the rest home to them. I’ll be lighter without it.

#### porch

*after end_ask; every time*
- It’ll rain by four.
- It’s five, isn’t it.
- Marvelous.

#### idle

*every time*
- I’m nearly done.
