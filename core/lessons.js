import { FACES, STICKERS, applyAll, inverse } from './cube.js';

const identity = Uint8Array.from({ length: 54 }, (_, i) => i);
const side = 'FRBL';
const around = (move, j) => {
  const i = side.indexOf(move[0]);
  return i < 0 ? move : side[(i + j) % 4] + move.slice(1);
};
const yellowUp = { U: 'D', D: 'U', F: 'B', B: 'F', R: 'R', L: 'L' };
const macros = (strings, { flip = false, setup = true } = {}) => {
  const out = setup ? [['D'], ["D'"], ['D2']] : [];
  for (const string of strings) for (let j = 0; j < 4; j++) {
    const moves = string.split(' ').map(m => flip ? yellowUp[m[0]] + m.slice(1) : m).map(m => around(m, j));
    out.push(moves, [...moves].reverse().map(inverse));
  }
  return out.map(moves => {
    const permutation = new Uint8Array(54);
    applyAll(identity, moves).forEach((source, dest) => { permutation[source] = dest; });
    return { moves, permutation };
  });
};

const byPosition = new Map();
STICKERS.forEach(({ pos }, i) => {
  const k = pos.join();
  if (!byPosition.has(k)) byPosition.set(k, { pos, slots: [] });
  byPosition.get(k).slots.push(i);
});
const cubies = [...byPosition.values()];
const faceOf = i => Math.floor(i / 9);
const pieces = (predicate, first = null) => cubies.filter(predicate).map(({ slots }) => {
  const home = first == null ? slots[0] : slots.find(i => faceOf(i) === first);
  return { home, colors: [faceOf(home), ...slots.filter(i => i !== home).map(faceOf)] };
});
const whiteCorners = pieces(p => p.slots.length === 3 && p.pos[1] === 1, 0);
const middleEdges = pieces(p => p.slots.length === 2 && p.pos[1] === 0);
const yellowEdges = pieces(p => p.slots.length === 2 && p.pos[1] === -1, 3);
const yellowCorners = pieces(p => p.slots.length === 3 && p.pos[1] === -1, 3);
const locate = (state, piece) => {
  for (const { slots } of cubies) if (slots.length === piece.colors.length && piece.colors.every(c => slots.some(i => state[i] === c))) {
    return slots.find(i => state[i] === piece.colors[0]);
  }
  throw new Error('Missing lesson piece');
};
const facingYellow = i => FACES[faceOf(i)] === 'D';
const atHome = (i, p) => i === p.home;

export const STEPS = [
  { title: 'White cross', description: 'Match each white edge to the white center and its side center.', clue: 'The white sticker is only half the check. Line up the edge’s other color with its center before bringing the edge onto white.' },
  { title: 'White corners', description: 'Place each white corner between its three matching centers to finish the first layer.', clue: 'Find the corner’s three centers first. Bring the corner below that slot on the yellow layer; a short turn sequence lifts it in and restores the white cross.', pieces: whiteCorners,
    algorithms: macros(["R' D' R D"]), oneAtATime: true },
  { title: 'Middle-layer edges', description: 'Insert the four edges without white or yellow between their matching side centers.', clue: 'Bring the edge to the yellow layer and match one sticker to its side center. The other sticker tells you whether the edge needs to go to the left or right of that center.', pieces: middleEdges,
    algorithms: macros(["U R U' R' U' F' U F", "U' L' U L U F U' F'"], { flip: true }), oneAtATime: true },
  { title: 'Yellow cross', description: 'Turn the yellow edge stickers toward the yellow center. The side colors do not have to match yet.', clue: 'Ignore the corners. Look only at the yellow edge stickers: a dot, an L, or a line can each be changed into a cross. Side colors can wait.', pieces: yellowEdges,
    algorithms: macros(["F R U R' U' F'"], { flip: true }), goal: facingYellow },
  { title: 'Yellow face', description: 'Turn the four yellow corners so the entire yellow face is one color. They may still be in the wrong slots.', clue: 'Look for a corner that already shows yellow on the yellow face. A short sequence twists corners while keeping the cross. Their order can wait.', pieces: yellowCorners,
    algorithms: macros(["R U R' U R U2 R'"], { flip: true }), goal: facingYellow },
  { title: 'Yellow corners', description: 'Move the oriented corners into their correct slots, matching both side colors.', clue: 'Look for two corners with matching side stickers on the same face. Use them as a reference for placing the other corners. Ignore the middle edge for now.', pieces: yellowCorners,
    algorithms: macros(["R U R' U' R' F R2 U' R' U' R U R' F'"], { flip: true }) },
  { title: 'Final edges', description: 'Cycle the last edges into their matching slots without disturbing the corners.', clue: 'Check which side centers already match their yellow edge. If one matches, keep it as your reference while cycling the other three.', pieces: yellowEdges,
    algorithms: macros(["R U' R U R U R U' R' U' R2"], { flip: true, setup: false }) },
];

const encode = positions => positions.reduce((n, p) => n * 54 + p, 0);

/** Search in whole beginner algorithms, never reconsider a milestone mid-algorithm. */
function findRoute(positions, algorithms, done, shorter) {
  // Bucketed Dijkstra: each algorithm costs one in the teaching mode, or
  // its number of face turns in the shorter mode.
  const queue = [[{ positions, previous: null, via: null }]];
  const seen = new Map([[encode(positions), 0]]);
  for (let cost = 0; cost < queue.length; cost++) for (const node of queue[cost] ?? []) {
    if (seen.get(encode(node.positions)) !== cost) continue;
    if (done(node.positions)) {
      const chunks = [];
      for (let n = node; n.previous; n = n.previous) chunks.push(n.via.moves);
      return chunks.reverse().flat();
    }
    for (const algorithm of algorithms) {
      const next = node.positions.map(p => algorithm.permutation[p]);
      const id = encode(next), nextCost = cost + (shorter ? algorithm.moves.length : 1);
      if ((seen.get(id) ?? Infinity) <= nextCost) continue;
      seen.set(id, nextCost);
      (queue[nextCost] ??= []).push({ positions: next, previous: node, via: algorithm });
    }
  }
  return null;
}

export function nextLesson(state, { shorter = false } = {}) {
  for (let stage = 1; stage < STEPS.length; stage++) {
    const step = STEPS[stage], goal = step.goal ?? atHome;
    const all = step.pieces.map(p => locate(state, p));
    const placed = all.map((p, i) => goal(p, step.pieces[i]));
    const count = placed.filter(Boolean).length;
    if (count === 4) continue;
    const target = placed.indexOf(false);
    const indices = [0, 1, 2, 3].filter(i => !step.oneAtATime || placed[i] || i === target);
    const moves = findRoute(indices.map(i => all[i]), step.algorithms, positions =>
      positions.every((p, j) => goal(p, step.pieces[indices[j]])), shorter);
    return { stage, count, moves, colors: step.oneAtATime ? step.pieces[target].colors : null };
  }
  return { stage: STEPS.length, count: 4, moves: [] };
}
