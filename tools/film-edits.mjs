/**
 * The cuts: which shot, from which second of it, for how long, and the words over it. Everything sits on a 120 bpm grid,
 * so a cut is always on a beat. `head` marks what a cut without the likeness swaps out.
 * @typedef {{ shot: string, from: number, dur: number, text?: string, at?: [number, number], end?: boolean }} Piece
 */

/** @type {Record<string, { size: [number, number], pieces: Piece[], loop?: boolean }>} */
export const edits = {
  /** Sol found some legs. */
  run: {
    size: [1920, 1080],
    pieces: [
      { shot: 'run-face', from: 0.8, dur: 1 },
      { shot: 'run-face', from: 1.8, dur: 2, text: 'Don’t look up. He’ll think\nwe’re talking about him.', at: [0.1, 1.95] },
      { shot: 'run-talk', from: 0, dur: 2, text: 'I’ve worked out the fastest way to run.', at: [0.1, 1.95] },
      { shot: 'run-near', from: 0, dur: 2.5, text: 'The arms go behind.', at: [0.4, 2.3] },
      { shot: 'run-go', from: 0, dur: 4 },
      { shot: 'run-side', from: 0, dur: 3 },
      { shot: 'run-lamp', from: 0, dur: 2 },
      { shot: 'run-back', from: 0, dur: 3.5 },
      { shot: 'run-end', from: 0.2, dur: 3, text: 'I had you second.', at: [0.9, 2.8] },
      { shot: 'run-last', from: 0, dur: 4, end: true },
    ],
  },
  main: {
    size: [1920, 1080],
    pieces: [
      { shot: 'picture', from: 0.36, dur: 3.5, text: 'Remember the metaverse?', at: [0.2, 1.9] },
      { shot: 'lamp', from: 0, dur: 5, text: 'We’re starting over.', at: [-0.9, 1.3] },
      { shot: 'house', from: 0.5, dur: 7, text: 'Build a home, piece by piece.', at: [0.6, 3.4] },
      { shot: 'wired', from: 0.5, dur: 4.5, text: 'Wire it up.', at: [0.4, 2.6] },
      { shot: 'links', from: 0.1, dur: 4.5, text: 'Reach out, and the world grows.', at: [2.4, 4.3] },
      { shot: 'ward', from: 0, dur: 4.5 },
      { shot: 'club', from: 0, dur: 5 },
      { shot: 'glide', from: 0.5, dur: 4 },
      { shot: 'lake', from: 0, dur: 3.5 },
      { shot: 'mesa', from: 0, dur: 3 },
      { shot: 'head', from: 0, dur: 6, text: 'Someone was here before you.', at: [2.6, 5.4] },
      { shot: 'skyline', from: 0, dur: 6.5, end: true },
    ],
  },
  vertical: {
    size: [1080, 1920],
    pieces: [
      { shot: 'picture', from: 0.86, dur: 3, text: 'Remember the\nmetaverse?', at: [0.1, 1.5] },
      { shot: 'lamp', from: 0, dur: 4, text: 'We’re starting over.', at: [-0.9, 1.3] },
      { shot: 'house', from: 1.5, dur: 5, text: 'Build a home,\npiece by piece.', at: [0.3, 3] },
      { shot: 'links', from: 0.6, dur: 3.5, text: 'Reach out, and\nthe world grows.', at: [1.8, 3.3] },
      { shot: 'ward', from: 0.5, dur: 2 },
      { shot: 'club', from: 0, dur: 3.5 },
      { shot: 'head', from: 1.5, dur: 4 },
      { shot: 'skyline', from: 0, dur: 4, end: true },
    ],
  },
};
edits['run-tall'] = { size: [1080, 1920], pieces: edits.run.pieces.map((p) => ({ ...p, text: p.text?.replace('fastest way', 'fastest\nway') })) };

/** What stands in for the Head when a cut goes without it. Shots listed here are filmed again with it switched off. */
const REFILMED = new Set(['lamp', 'wired', 'glide']);
export const suffix = (/** @type {Piece} */ p, /** @type {boolean} */ tall, /** @type {boolean} */ nohead) =>
  `${p.shot}${tall ? '-tall' : ''}${nohead && REFILMED.has(p.shot) ? '-nohead' : ''}`;

/** Its six seconds go to places that would like a longer look. @returns {Piece[]} */
export function without(/** @type {Piece[]} */ pieces, tall = false) {
  const more = /** @type {Record<string, number>} */ ({ club: 1, glide: 0.5, lake: 2.5, mesa: 2 });
  return pieces.flatMap((p) => {
    if (p.shot === 'head') return tall ? [{ shot: 'glide', from: 0.5, dur: p.dur }] : [];
    return [{ ...p, dur: p.dur + (tall ? 0 : more[p.shot] ?? 0) }];
  });
}
