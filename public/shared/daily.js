// @ts-check
/**
 * Daily quests and streak rules, shared by the journal (client) and the referee (server).
 * Everything derives from the UTC day number, so everyone gets the same three quests.
 */

export const DAY_MS = 86_400_000;

/** One world unit in metres (the avatar is 10 units tall). */
export const METRES_PER_UNIT = 0.17;

/** @param {number} ms epoch @returns {number} UTC day number */
export function utcDay(ms) {
  return Math.floor(ms / DAY_MS);
}

/**
 * @typedef {Object} Quest
 * @property {string} id
 * @property {string} text - what to do
 * @property {string} [hint] - where or how
 * @property {number} goal
 * @property {string} [unit] - shown after the count: "840 / 2000 m"
 * @property {number} dust
 * @property {boolean} [reported] - the client says it happened (small reward); otherwise the server watches for it
 */

/** One quest a day comes from each group, so every day mixes wandering, moving and doing. */
/** @type {readonly (readonly Quest[])[]} */
const POOL = Object.freeze([
  [
    { id: 'dust', text: 'Collect 20 stardust', hint: 'Follow the paths, then look up.', goal: 20, dust: 40 },
    { id: 'zones', text: 'Visit 3 landmarks', hint: 'Plaza, lake, dance floor, race gate, neighborhood.', goal: 3, dust: 35 },
    { id: 'altitude', text: 'Reach 20 m above the ground', hint: 'Bounce pads and gliders both help.', goal: 20, unit: 'm', dust: 45 },
    { id: 'company', text: 'Hang out for 2 minutes', hint: 'At the plaza, or right beside another player.', goal: 120, unit: 's', dust: 35 },
  ],
  [
    { id: 'travel', text: 'Travel 2 km', hint: 'On foot, by board, by air. It all counts.', goal: 2000, unit: 'm', dust: 50 },
    { id: 'glide', text: 'Glide for 40 seconds', hint: 'Jump, jump again, then hold.', goal: 40, unit: 's', dust: 45 },
    { id: 'board', text: 'Hoverboard for 1 km', hint: 'Bring out the board and pick a direction.', goal: 1000, unit: 'm', dust: 45 },
    { id: 'swim', text: 'Swim for 20 seconds', hint: 'The lake is west of the plaza.', goal: 20, unit: 's', dust: 40 },
    { id: 'landings', text: 'Stand on 3 high places', hint: 'Anything more than 5 m up counts.', goal: 3, dust: 60 },
  ],
  [
    { id: 'race_finish', text: 'Finish a Sky Race', hint: 'The gate is just left of where you arrive.', goal: 1, dust: 40, reported: true },
    { id: 'photo', text: 'Take a photo', hint: 'Tap the camera and find a good angle.', goal: 1, dust: 30, reported: true },
    { id: 'fish', text: 'Catch 2 fish', hint: 'Cast from the dock at the lake.', goal: 2, dust: 40, reported: true },
    { id: 'emote', text: 'Use 5 emotes', hint: 'The smile button has them all.', goal: 5, dust: 30, reported: true },
    { id: 'build', text: 'Place 5 things on your plot', hint: 'The neighborhood is east of the plaza.', goal: 5, dust: 40, reported: true },
    { id: 'heart', text: 'Leave a heart on someone’s home', hint: 'Walk up to a house you like.', goal: 1, dust: 30, reported: true },
    { id: 'whale', text: 'Ride the whale', hint: 'Watch the sky. It always comes back.', goal: 1, dust: 40, reported: true },
    { id: 'lantern', text: 'Send up a lantern', hint: 'The stand is just west of the plaza.', goal: 1, dust: 30, reported: true },
    { id: 'dance', text: 'Dance at the Pulse for 10 seconds', hint: 'Follow the music, then pick the dance emote.', goal: 1, dust: 30, reported: true },
  ],
]);

/** Paid once all three quests are claimed. */
export const CHEST_DUST = 60;

/**
 * @param {number} day - UTC day number
 * @returns {Quest[]} always three; no quest repeats on consecutive days
 */
export function questsForDay(day) {
  // Group sizes are 4, 5 and 9: coprime, so the full combination only repeats every 180 days.
  return POOL.map((group) => group[day % group.length]);
}

/** Dust for day 1..7 of a streak; every later day pays STREAK_DAILY. */
export const STREAK_REWARDS = Object.freeze([10, 15, 20, 30, 40, 60, 100]);
export const STREAK_DAILY = 50;
/** A saver covers one missed day, then recharges for this many days. */
export const SAVER_RECHARGE_DAYS = 7;

/** @param {number} count - length of the streak, 1-based */
export function streakReward(count) {
  return STREAK_REWARDS[count - 1] ?? STREAK_DAILY;
}
