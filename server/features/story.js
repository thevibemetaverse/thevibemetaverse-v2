import { FLAGS, mayRaise } from '../../public/shared/story.js';

/**
 * Each player's own story: a list of flags on their profile (`ext.story.flags`). Nobody else sees them.
 *
 * Client → server: story {id}
 * Server → client: welcome.story {flags}
 */
export function register(hub) {
  const flagsOf = (client) => hub.ext(client, 'story', { flags: [] }).flags;

  hub.onJoin((client, welcome) => {
    // A line that was cut from the script takes its flag with it.
    welcome.story = { flags: flagsOf(client).filter((id) => FLAGS.has(id)) };
  });

  hub.on('story', (client, msg) => {
    if (typeof msg.id !== 'string') return;
    const flags = flagsOf(client);
    if (!mayRaise(msg.id, (id) => flags.includes(id))) return;
    flags.push(msg.id);
    hub.saveProfiles();
    if (msg.id === 'head_run') hub.tokens.pay(client, 'SOL');
  }, { perSecond: 4, burst: 40 });
}
