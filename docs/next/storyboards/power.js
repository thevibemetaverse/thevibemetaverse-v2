// Power rules for the block. Shared by the page and by tools that check the goals are fair.
// A block is 7 columns by 4 floors. Columns 0-1 are Mika's, 2-4 are yours, 5-6 are Oz's.
const Power = {
  COLS: 7, ROWS: 4, STOCK: { solar: 2, garden: 3, workshop: 3, studio: 3, arcade: 3 },
  owner: (c) => (c < 2 ? 'mika' : c < 5 ? 'you' : 'oz'),
  neighbors: { '0,0': 'workshop', '1,0': 'studio', '0,1': 'solar', '1,1': 'garden', '5,0': 'garden', '6,0': 'workshop', '5,1': 'studio', '6,1': 'solar' },
  mikaAdds: { '1,2': 'arcade', '0,2': 'studio' },
  touching(c, r) { return [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]]; },
  /** rooms: {"col,floor": type}. linked: Mika is here. Returns power per room, per home and in total. */
  score(rooms, linked) {
    const out = { rooms: {}, you: 0, mika: 0, oz: 0, total: 0 };
    for (const key in rooms) {
      const [c, r] = key.split(',').map(Number), type = rooms[key], home = Power.owner(c);
      const near = Power.touching(c, r).map(([x, y]) => [x + ',' + y, x]).filter(([k]) => rooms[k]);
      let p = 0;
      if (type === 'solar') p = rooms[c + ',' + (r + 1)] ? 0 : 4;
      if (type === 'garden') p = 1;
      if (type === 'workshop') p = r === 0 ? 3 : 1;
      if (type === 'studio') p = new Set(near.map(([k]) => rooms[k])).size;
      if (type === 'arcade') p = 1;
      // An arcade draws a crowd to the house next door, so its bonus goes to the neighbor.
      p += 2 * near.filter(([k, x]) => rooms[k] === 'arcade' && Power.owner(x) !== home).length;
      p += near.filter(([k]) => rooms[k] === 'garden').length;
      if (linked && near.some(([, x]) => [home, Power.owner(x)].sort().join() === 'mika,you')) p *= 2;
      out.rooms[key] = p; out[home] += p; out.total += p;
    }
    return out;
  },
};
if (typeof module !== 'undefined') module.exports = Power;
