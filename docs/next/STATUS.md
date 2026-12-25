# Status

Resume here. Read `BRIEF.md`, `PLAN.md`, then this.

**Done and checked in a real browser**
- Calm screen: no dock, pills, banners or tutorial; one menu (Tab or Esc). Tokens are the one counter, by the menu button
- World 6,000 each way, the sea is gone, the unloaded plain, `load-field.js`, land and lots on the server
- First view: the famous picture (`vista.js`, `opening.js`), then it unloads
- Accounts (name and password), clothes
- Opening: carry the light, fit it, hold T, the street loads in with the sky; name on the post; saved
- People and story: Mika, Oz, Wren, Ferris, Odile, Tam, dialogue, saved flags (`STORY.md`). The other
  regions' cast is placed, except Joy (Default)
- Art pass "Late Light" (`ART.md`): light, haze, weather, ground, trees, lake, the first mast
- Neon Ward: streets, club, ramen rush, four people, skyline from the Green (its music has not been listened to)
- Cold Storage and Chip Mesa: the walk up him, the room, all three endings reached by playing, diner, track, spire
- Building and power: 459-piece show home, snapping, support, cables, doors, saved per lot; the first lesson
- Fishing, Juno's run, three toys
- Friends: invite links, crews, visiting, returning homes rebuilt from the first version, a mirror for clothes
- Building rule: crew edit everything, strangers only add (24 pieces each), the owner can clear what they added
- The first lamp in a player's own home brings evening, once
- Final tour of every region in one sitting, Cold Storage first and again: no page errors, no missing files
- The video: `docs/media/`
- Phones: no page zoom, controls that let go, building by thumb, an outline that leads to a first house
- Sol's legs: a race round the lamp at Cold Storage and back. It counts in his story
- Saves on AWS go to a disk that outlives deploys (`ci/cfn/ecs-pipeline.yaml`). Not yet seen running there
- Tokens: pieces cost them and give all of them back; loose ground, jobs and server racks make more. Delete mode (X) marks what goes
  before it goes. A first house asks for an account
- Restraint pass 3: a first house in fourteen clicks, thirteen faces, the camera through doors, two players in one talk
- Restraint pass 2: camera holds in tight places, a neighbor's window leads on from the lamp, traps and buried lots fixed
- Restraint pass 1: hoverboard, grabbing portals and join lines cut; two-shot conversations; seated pose; Ward faces
- Growing the world: signals at the edge load ground; two linked browsers load four times as much
- Hold back the dark: the nightly event at the lamp, neighbors, streak, history, calls for help (`tools/smoke/night.mjs`). Never
  played by real people yet, so how hard it gets (`hardness` in `shared/night.js`) is a guess tuned on simulated ones
- Messages on the ground, each with a figure showing how its writer got there (`tools/smoke/notes.mjs`)
- A screen while the server restarts, and for returning visitors who open the link meanwhile. First-time visitors still get the
  browser's own error, because nothing but the game server answers on that address
- `tools/play.mjs` drives the real game on its own clock; server checks per feature in `tools/smoke/`

**Server, hardened for a public address** (`tools/smoke/safety.mjs`)
- Survives a full or broken disk, floods, people who never read, and somebody guessing another player's public id
- Nobody builds on ground inside someone else's lot, even if they loaded it
- Measured on one machine with bots all together on the Green: 60 players took 5% of one core and 21 KB/s each, 120 took 7%
  and 37 KB/s each. With 1,000 lived-in lots, 14%
- Code no player could reach is deleted: the first version's plots, race, whale, islands, wardrobe and so on. Their server
  halves still run, because old saves and their checks need them
- First visit: 169 requests and 1.9 MB before the opening picture, 2.2 MB in all. It was 179 and 2.3 MB, all before the picture

- Choices, first part: four things in the grass, eight questions on the Green with 25 answers, 40 things to unlock for your
  house or yourself, the free way and its gray, a notebook (`tools/smoke/quests.mjs`)
- The intro asks your name on the lamp's plate, then offers a look at yourself (`whoami.js`)
- Names go through the word filter (`server/names.js`); empty lots left for a month are given back (`server/features/land.js`)

**Still to do**
- Choices, second part: Neon Ward, Cold Storage and Chip Mesa, gifts between friends, a night market, a vote on the tram.
  Third part: Default, the twist, what the endings give you. Until gifts exist, an answer you didn't pick is out of reach
- Run `?bench=1` on real computers and phones. Nothing here was ever measured on a real graphics card
- `default` is on hold; fewer regions is the agreed cut
- Nobody has listened to the music or the voices yet
- Players and unnamed people still share one face; the named cast has thirteen of its own
- A script could still take all 2,593 lots, for a month. Nor is there a way to ban someone, or a page for reading reports
- `CLAUDE.md` still lists files that are gone (`models.js`, `dev-tools.js`, `avatar-picker.js`)

**Film.** `tools/film.mjs`, `tools/film-shots.mjs`, `tools/film-edits.mjs` and `tools/film-cut.mjs`. How to use them is in
`docs/ARCHITECTURE.md`. About 3 s a frame at 1080p with the machine quiet.
