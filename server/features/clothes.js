import { defaultLook, fitLook, isLook, mayWear } from '../../public/shared/clothes.js';

/**
 * Client → server: wear {look}
 * Server → client: welcome.look · players[].look · player_look {id, look}
 */
export function register(hub) {
  const lookOf = (client) => fitLook(client.profile.ext.look) ?? defaultLook(client.profile.pid);
  hub.onDescribe((client, info) => { info.look = lookOf(client); });
  hub.onJoin((client, welcome) => { welcome.look = lookOf(client); });
  hub.on('wear', (client, msg) => {
    if (!isLook(msg.look) || !mayWear(msg.look, (item) => hub.quests.has(client.profile, item))) return;
    client.profile.ext.look = msg.look;
    hub.saveProfiles();
    hub.broadcast({ type: 'player_look', id: client.id, look: msg.look }, client);
  }, { perSecond: 6, burst: 20 });
}
