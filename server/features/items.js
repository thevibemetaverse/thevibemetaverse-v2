/** Global "how many people looked at this" counters (the chest freezer brisket). */
export function register(hub) {
  const store = hub.openStore('items', { views: {} });

  hub.onJoin((_client, welcome) => {
    welcome.itemViewCounts = store.data.views;
  });

  hub.on('item_viewed', (_client, msg) => {
    if (typeof msg.itemId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(msg.itemId)) return;
    const views = store.data.views;
    if (!Object.hasOwn(views, msg.itemId) && Object.keys(views).length >= 100) return;
    views[msg.itemId] = (Object.hasOwn(views, msg.itemId) ? views[msg.itemId] : 0) + 1;
    store.save();
    hub.broadcast({ type: 'item_view_count', itemId: msg.itemId, count: views[msg.itemId] });
  }, { perSecond: 1, burst: 5 });
}
