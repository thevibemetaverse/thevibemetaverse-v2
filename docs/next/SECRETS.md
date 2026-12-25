# Secrets

Spoilers, all of it. Tell the owner only that this file exists. Nothing here belongs in the pull request, in
STATUS.md, or in comments under `public/`, which players can read.

The server decides everything shared (`server/features/wonder.js`), from movement and signals it already gets;
there are no client messages to forge. Numbers both sides need are in `public/shared/wonder.js`. Each secret has
its own `public/modules/wonder-*.js`, loaded once the player is walking.

| # | What happens | Cause | File |
|---|---|---|---|
| 1 | The rain stops in mid-air for about 60 units around, each drop a lens. It falls again when either moves | Two people stand still and look at each other for 6 s in the rain (2 to 14 units apart, arms down) | `wonder-rain` |
| 2 | Each flash shows what used to stand on the unloaded plain: streets, lit windows, elms, a big wheel, people walking home who are further along by the next flash | Dry nights with lightning (about one 10-minute slot in five) | `wonder-flash` |
| 3 | Alone, two pale figures join you, one each side. With two people the ring of ten closes over 7 s, then the world falls away to wire around the stones. It loads back when someone lets go, or after 15 s. Rests 90 s | Arms out, in the worn footprints on the ring of forty stones | `wonder-ring` |
| 4 | Your shape goes up as a constellation, hand, head, hands, head, hand, and stays for good, turning with the stars. A group has one; doing it again moves it. The latest 90 are kept | Two or more people linked by the fingertips for 7 s at night, away from the stones | `wonder-stars` |
| 5 | Your shadow stays under the lamp, every night, arms out if they were. The last two people per lamp are kept | Stand still for 8 s by a lit street lamp, at any hour, then leave | `wonder-lamp` |
| 6 | A mug from Mika at the foot of your lamp for each day you were gone, up to seven. Only the last is still warm | Come back after 20 hours or more, with your lamp lit and Mika's too | `wonder-lamp` |
| 7 | Robins land on your arms, then one on your head, and startle when you drop them | Hold the T-pose still by day, dry weather: 30 s alone, 15 s linked | `wonder-birds` |
| 8 | The 9:40 comes. No tram: the rails light up, two bells, window light slides over the platform, people block it, somebody gets off, it leaves | Be at the tram stop at 09:40 or 21:40 UTC. The stop's clock says 9:39. It is always sunrise in the game | `wonder-stop` |
| 9 | Wet bare footprints come up from the lake to the middle of the ring, one at a time. None go back. They dry in 75 s | About one night in three, a minute and a half into the night | `wonder-steps` |

`node tools/smoke-server.mjs wonder` runs the server's side on a clock of its own. To see the timed ones in a
browser, start the server with `Date.now` shifted; the whole world follows the server's clock.

## Games

- Two people on the dock at night can bring up the old fish.
- Returning the lake letter, or lighting the last lamp, gives Odile or Juno something new to say.
- A different person's touch counts double on the wire ball.
- The two framed end doors on the east rim lead to each other.
- The plank in the Ward plaza can throw you level with the Head.
