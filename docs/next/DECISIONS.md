# Decisions made while the owner slept

- **The sea is replaced by the unloaded plain.** The island's edge is now where loading stops, which is the whole premise.
- **Every player gets a real lot on a shared street,** and Mika and Oz live beside each player's own lot. The world stays
  shared and permanent without one player's story breaking another's.
- **Lots are 128 units wide** (they were 24), limit 4,000 pieces.
- **Hold T to broadcast.** The T-pose run stays as it is.
- **The world is 6,000 units each way, not 3,000,** so there are 2,593 lots before anyone is turned away.
- **The studio fanned out once the opening worked,** before building did. The regions don't depend on building.
- **Levels, stardust, streaks and the journal are off.** Counters are what made the last version feel like a toy. What
  you've done shows in the world instead.
- **Floating islands, the whale, fireworks and the plaza's crystal are off.** They were the "flying things".
- **Loading ground is `3 × people²` tiles.** You can always do it alone; together is plainly better, and nobody says so.
- **New players get a plain name** (Wren, Ash, Juno), because it's engraved on a lamp.
- **Accounts are a name and a password, no email.** Offered in the menu only once your lamp is lit. No reset exists,
  and the panel says so. Adding email later means picking a mail service, which costs money, so that's yours to decide.
- **The party-hat wardrobe goes.** Real clothes and colors replace it.
- **The game opens on the famous picture** (asked for by the owner): tower, cathedral, mint hills, blue sky, you up
  close. It holds until you touch something, so it can always be screenshotted. New players then watch it unload;
  returning players go home. The Head is hidden by day and in the opening.
- **Homes from the first version come back as real houses,** rebuilt from the new pieces on a lot of their own, once, the
  first time their owner returns. The old saves are copied to `DATA_DIR/v1` before anything is written and never touched.
- **An invite link leads to the lamp of whoever sent it,** in or not. The visitor is lent the nearest free lot.
- **Your crew can edit what you build, strangers can only add** (the owner's rule). Letting someone in is one-way and enough:
  they may add, change and take away anything on your lot. Anyone else may add up to 24 pieces to a lot, 4 of them machines,
  120 from all strangers together, never in a doorway, against the lamp or over something that's there, and take back only their own, and only if nothing
  of anyone else's comes down with it. Their cables join only their own machines. The owner and crew can take any addition
  away, one at a time or all of that person's at once; what's cleared away still counts toward that person's 24, so nobody has to keep
  clearing. Undo brings it back.
- **Clothes are changed at a mirror,** a piece like any other. The menu has the same choices, and your name.

## Restraint pass

- **Portals wait to be chosen.** They stood glowing on the horizon in every direction and took you away if you brushed
  one. Now they're a row of thin dark rings off the path, and leaving takes a press of E.
- **The hoverboard is put away.** Nobody found it or earned it: it was a button. The riding code stays, so it can come
  back as something you're given. The glider stays because you only meet it by falling.
- **Nothing sits over the opening picture on a phone,** and afterward the stick and the jump button are outlines.
- **Nobody "walked in".** You see them walk in. Only friends are still announced.
- **The light you carry is a light.** On the first night it's the only one, so it shows in your hands and on the grass.
- **One hint that the world grows.** Whoever has woken a neighbor and stops at the edge of loaded ground sees the prompt
  that lit the lamp, until the first time it works. After that it's theirs to remember.
- **Neon Ward keeps its weather to itself by day.** From the Green it's a hazy skyline, not a hole in the sky.
- **Talking is a shot of two people.** The camera steps to one side, and gives itself back the moment you look around.

## Second restraint pass

- **Walls hold the camera, small things open.** Only walls, floors, hills and towers stop it. A post, a
  lamp, a crate or a trunk between you and it opens around you. With nowhere to stand back it goes over your shoulder,
  and if you leave it alone it drifts round to where there's room. People never dissolve.
- **You walk round narrow things.** Running straight at a post or a crate takes you past it. A wall still stops you.
- **The canal in Neon Ward is a way in.** Its low footbridge was a wall to anyone running straight from the Green, so
  both bridges are high now.
- **One window next door keeps trying.** After your lamp it's Mika's, on the side that faces you; after Mika, one of
  Oz's. No marker, no text. It lights the grass, you can hear it, and it does better the nearer you are.
- **The tram stop keeps its light on.** At night it's the one warm place on the Green. It uses the streetlights' own
  light, which goes to whichever lamp you're nearest, so it costs nothing.
- **Three lots are never given out.** Numbers 3, 6 and 7 ran into the great hills, so the fourth, seventh and eighth
  people to arrive would have found a house half buried. The numbers stay, so nobody else moves.
- **The drawn ball is only there when you're near it,** unless it's lit.

## Third restraint pass

- **A first house is a fixed walk of fourteen clicks.** Ground, walls, a window, a way in, a roof, a generator, a lamp,
  one line at a time. The view tips down over the lot when you start, walls go to the edge you point at, and roof
  slopes lean inward, so the first try comes out as a house.
- **Indoors the camera stays in the room you're in** and follows you through a door instead of backing out of one.
- **Talking comes in close.** Near enough for a face. A hand resting on the mouse doesn't end it; looking round does.
  A friend standing with you is kept out of the lens.
- **Thirteen people, thirteen faces.** Shape, eyebrows, eyes, lips, lines and freckles are set by hand for each of the
  cast and drawn over the one head we have. All invented.
- **E is for the person you came to.** The high five waits until nothing else is in reach.
- **A crowd thins out in front of you.** Named people never dissolve; strangers between the lens and you do.
- **Whoever is talking has a little light on their face,** only as much as the place is short of. It's a term in the
  people's own material, not a lamp, and by day it does nothing.
- **The ice at the gate offers the hold key** to someone who has stood there seven seconds, and not before.
- **Players aren't handed a name that one of the cast has.**

## The first lamp

- **Your first lit lamp brings the evening.** Building the room ended on a lamp switched on in daylight, where a lamp does nothing. Now dusk comes over ten seconds, stays for about a minute, and gives way to the shared time over three more. Only that player sees it, and only once in their life.
- **It is one player's view and nothing else.** Solar panels, fish and storms still go by the shared clock (`env.clockNight`), so nobody's power or luck changes. It lives in memory, so leaving or reloading halfway simply comes back to the shared sky, and it doesn't play again.
- **When in doubt, nothing.** A home that already had light when it loaded, a lamp somebody else connected while the owner was away, or one lit during the opening all count as had. If it's already dark, the sky is left alone.
- **Mika says one line, about tea.** Only awake, unoccupied and within earshot; otherwise silence. No message or sound, since the light is the reward.

## Opening it to the public

- **Other players see only the game's own avatars.** Anyone could make everybody's browser download any file by naming it
  as their avatar. Visitors who bring a model through a portal see it themselves; others see the usual body. List sites
  you trust in `AVATAR_HOSTS` to show theirs.
- **Changing your password signs out every other browser,** because the usual reason to change it is that someone else is in.

## Sol's legs

- **He races with his arms behind him; you hold yours out.** Two wrong ways to run, side by side.
- **He's slower than a good sprint, honestly.** He eases off when far ahead and pushes when behind, but nothing is
  fixed: run well and you win. Dawdle and he had you finishing there, to the inch.
- **Winning is part of the story.** It's the fifth time out of five he has been hoping for, so the third ending asks for it.
- **He goes when you go.** No countdown, no timer, no marker. There's one lamp at the end of the street.

## Keeping what people make

- **One server, one disk.** Deploys stop the old server before starting the new one. A minute away is better than two
  servers writing over each other's saves.

## Tokens

- **One resource, one number.** In the top corner with its icon, on the strip while you build, and lit for a moment when it
  changes. The owner asked for it: it's the one counter on an otherwise empty screen.
- **Taking down gives back everything,** to whoever paid. A price should make you choose, not make you afraid to try.
- **A first house is 90 of the 400 you start with.** Scarcity is for the big house, not the first evening.
- **Racks make tokens, generators only make power.** So a good income is a wiring and cooling puzzle, which building already
  was. They hold a limited amount and somebody has to come home and empty them. Standing about earns nothing.
- **Everyone has their own go at loose ground,** and two people at the same one each get more. Nobody races for it.
- **An account before the first piece of your own house.** The owner asked for it. Looking round, the lamp, the jobs and helping
  in somebody else's house stay open to everyone. A house started before this rule carries on without one.

## The camera stays behind you

- **It always comes round to your back,** on foot, on the board and under the glider. The owner asked for it. It's a
  spring that eases in and doesn't overshoot, and it trails a bend by about 20 degrees on foot, so you see yourself turn.
- **What you're holding keeps its way across the ground while the view turns.** Down turns you about and you run on;
  without this you'd spin on the spot. Holding sideways goes on turning, so one key steers round a bend.
- **Looking around is still yours.** Drag or use the look keys and it lets go. It comes back 0.8 seconds after you stop,
  once you're moving. Standing still, it stays where you left it. The numbers are `CAMERA_FOLLOW_*` and `STEER_*`.

## Hold back the dark

- **Every night the ground round the lamp on the Green starts to go, and people hold it back with their arms out.** The owner
  asked for something a stranger understands the moment they arrive and a stream wants to come back to. It's the opening's own
  gesture, so there is nothing new to learn.
- **One streak for the whole world,** in one line at the top near the lamp and while the dark is out. The owner asked for it.
- **Wanted, not owed.** Skip a night and you lose nothing. Your house, tokens and clothes are never at stake. A night nobody
  turns up for doesn't count either way. Holding pays 15 tokens, trying pays 5, and a call that brings a friend pays both 10.
- **The names of whoever held it last are on the lamp,** and every night with its names is under "The nights".
- **Alone you can win.** Up to three neighbors come out and link arms, and go home as people arrive. If you lose alone, the
  world keeps its streak. If two or more held and lost, it falls to the last multiple of five.
- **The day is 12 minutes, not 20,** so nobody waits long for the next one.
- **Updates say so.** The server tells everyone before it goes, and their page comes back by itself where they stood.

## Choices and the notebook

- **People ask, and you answer.** This reverses "there are no dialog choices anywhere". The owner asked for choices, with
  plenty of them near the start.
- **A small notebook in the menu (J)** says what you promised, where to look and what you said. This reverses "no quest
  log". There are still no arrows, markers or exclamation marks in the world.
- **Final answers, but nothing locked by them.** Whichever item you pocket, every quest is open to you.
- **Nothing anyone could already use was taken away.** Only new pieces, clothes and paints have to be given to you. The
  server refuses the ones you haven't been given; the owner's crew may use the owner's.
- **Free has a price you can see.** Same reward, no work, and your street goes gray where visitors can see it. It can be undone.
- **People who already have a home** find the four things by their lamp on their next visit, and keep all they had.

## Who you are, at your own lamp

- **The intro asks for a name and offers a look at yourself.** The owner asked for both. They come one at a time, in the
  world: a blank plate on the post before the light, a puddle after it. No form, no screen of its own.
- **Both can be left alone.** An empty plate keeps the name you were given; "That's me, all right" keeps the clothes.
- **The look starts on whatever you were just given,** so the first thing you try on is your own.
- **Names go through the filter messages do,** and are refused, not starred out: the plate asks for another, and anyone who
  brings a bad one in from outside keeps their last good one. Names already saved are checked when the server starts.
  "Isis" is let through; "Dick" on its own is not.

## Lots nobody came back to

- **A lot is given back when its lamp was lit, nothing was built and its owner has been away thirty days.** The owner of the
  game asked for it. One piece, a guest's included, or a server's tokens, and it's kept for good.
- **Whoever it was still comes back to a lit lamp,** on the same lot if it's free and otherwise on another, and is told so in one
  line. Clothes, quests, tokens and ground they loaded stay theirs.
- **When in doubt, it's kept:** no record of the owner, or any sign there was a house.

## Messages on the ground

- **Anyone can leave a few words anywhere, and whoever finds them sees the writer walk up.** The owner asked for it, after the
  messages in Elden Ring, with who wrote it and what they were doing. The mark lies on the ground and nothing floats; the
  figure and its footprints only come for the one nearest you.
- **Free words, and a strict filter.** The owner chose typing over set phrases. A message with a bad word, a link, an email or a
  phone number is refused, not starred out. When the filter in `server/word-filter.js` grows, old messages go through it too
  the next time the server starts. Who people are is never a bad word.
- **Thirty days, a week more for every thank-you, ninety at most.** Ten each; the oldest makes room.
- **Three reports take one down,** and it's gone for whoever reported it at once. Whose lot it lies on can clear it, and so can
  their crew.
- **The steps come from the server,** which has seen everyone's position anyway: the last twelve seconds of doing something,
  within 100 units. The box says so before you write.
- **It teaches itself.** A message near the lamp, signed by the game, says you can leave one, and so does every message you read.
