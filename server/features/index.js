import { register as items } from './items.js';
import { register as progress } from './progress.js';
import { register as social } from './social.js';
import { register as accounts } from './accounts.js';
import { register as clothes } from './clothes.js';
import { register as land } from './land.js';
import { register as returning } from './returning.js';
import { register as builds } from './builds.js';
import { register as plots } from './plots.js';
import { register as race } from './race.js';
import { register as events } from './events.js';
import { register as fishing } from './fishing.js';
import { register as ward } from './ward.js';
import { register as story } from './story.js';
import { register as lake } from './lake.js';
import { register as run } from './run.js';
import { register as toys } from './toys.js';
import { register as wonder } from './wonder.js';
import { register as tokens } from './tokens.js';
import { register as night } from './night.js';
import { register as quests } from './quests.js';
import { register as notes } from './notes.js';

/** Order only matters for join hooks: progress stamps streaks before others read them, and an old home is moved before land says where home is. */
const FEATURES = [progress, tokens, items, social, accounts, clothes, returning, land, builds, plots, race, events, fishing, story, ward, lake, run, toys, wonder, night, notes, quests];

export function registerFeatures(hub) {
  for (const register of FEATURES) register(hub);
}
