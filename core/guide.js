// White-cross planner. A state records only the oriented positions of the white edges
// being taught. Reverse BFS gives shortest sequences in face turns (a half turn counts once).
import { STICKERS, MOVES, inLayer, parseMove, quarterTurn, inverse } from './cube.js';

const key = (pos, normal) => `${pos}|${normal}`;
const isEdge = pos => pos.filter(Boolean).length === 2;
const edges = STICKERS.map((s, i) => ({ ...s, i })).filter(({ pos }) => isEdge(pos));
const ids = new Map(edges.map(({ pos, normal }, i) => [key(pos, normal), i]));
const mates = edges.map(({ pos, i }) => edges.find(e => e.i !== i && e.pos.join() === pos.join()).i);
const home = [1, 2, 4, 5].map(color => edges.findIndex((e, i) => e.i < 9 && Math.floor(mates[i] / 9) === color));
const transitions = MOVES.map(move => {
  const { face, turns } = parseMove(move);
  return Uint8Array.from(edges, ({ pos, normal }, i) => {
    if (!inLayer(face, pos)) return i;
    for (let t = 0; t < turns; t++) { pos = quarterTurn(face, pos); normal = quarterTurn(face, normal); }
    return ids.get(key(pos, normal));
  });
});
const inverseIndex = MOVES.map(move => MOVES.indexOf(inverse(move)));
const cache = new Map();
const radix = edges.length;
const encode = positions => positions.reduceRight((n, p) => n * radix + p, 0);

function step(id, permutation, count) {
  let out = 0, place = 1;
  for (let j = 0; j < count; j++) {
    out += permutation[id % radix] * place;
    id = Math.floor(id / radix);
    place *= radix;
  }
  return out;
}

function routes(indices) {
  const mask = indices.reduce((n, i) => n | (1 << i), 0);
  if (cache.has(mask)) return cache.get(mask);
  const count = indices.length, size = radix ** count;
  const table = new Uint8Array(size);
  const queue = new Uint32Array(size);
  let head = 0, tail = 0;
  const goal = encode(indices.map(i => home[i]));
  table[goal] = 255;
  queue[tail++] = goal;
  while (head < tail) {
    const id = queue[head++];
    for (let m = 0; m < MOVES.length; m++) {
      const next = step(id, transitions[m], count);
      if (table[next]) continue;
      table[next] = inverseIndex[m] + 1;
      queue[tail++] = next;
    }
  }
  cache.set(mask, table);
  return table;
}

const colors = [1, 2, 4, 5];
export function whiteCross(state, { shortest = false, focus = null } = {}) {
  const positions = colors.map(color => edges.findIndex((e, i) => state[e.i] === 0 && state[mates[i]] === color));
  const placed = home.map((p, i) => p === positions[i]);
  const count = placed.filter(Boolean).length;
  if (count === 4) return { count, target: null, moves: [], placed };
  // Keep working on the same edge even if the sequence temporarily moves a secured edge.
  const locked = focus && focus.indices.some(i => !placed[i]) ? focus : null;
  const target = locked?.target ?? placed.indexOf(false);
  const indices = shortest ? [0, 1, 2, 3]
    : locked?.indices ?? [0, 1, 2, 3].filter(i => placed[i] || i === target);
  const table = routes(indices);
  let id = encode(indices.map(i => positions[i]));
  const moves = [];
  while (table[id] && table[id] !== 255) {
    const m = table[id] - 1;
    moves.push(MOVES[m]);
    id = step(id, transitions[m], indices.length);
  }
  const { pos, normal, i } = edges[positions[target]];
  return { count, placed, target: colors[target], targetFace: Math.floor(i / 9), pos, normal, moves,
    focus: { target, indices } };
}
