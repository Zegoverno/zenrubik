// The exact 3x3 cube: no rendering, no DOM, no dependencies. The UI draws this state; it never owns it.
//
// A state is 54 stickers (Uint8Array), each holding a face colour 0..5 for U R F D L B, in the usual
// facelet order: U 0-8, R 9-17, F 18-26, D 27-35, L 36-44, B 45-53, each face read row by row as you look
// at it from outside (U with B at the top, D with F at the top). Centers never move, so the colour of a
// center names its face.
//
// Every sticker also has a fixed place in space (STICKERS: the cubie position and the outward normal, each
// coordinate -1, 0 or 1). A turn is derived from that geometry, not typed in: the stickers of the turned
// layer go round the face axis, and the table says which sticker lands where. The renderer uses the same
// STICKERS, so the picture and the model cannot disagree about where a sticker is.

export const FACES = 'URFDLB';
const AXIS = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };

/** The 54 stickers' places: { pos: [x,y,z] of the cubie, normal: [x,y,z] outward }. */
export const STICKERS = (() => {
  const at = {
    U: (r, c) => [[c - 1, 1, r - 1], AXIS.U],
    R: (r, c) => [[1, 1 - r, 1 - c], AXIS.R],
    F: (r, c) => [[c - 1, 1 - r, 1], AXIS.F],
    D: (r, c) => [[c - 1, -1, 1 - r], AXIS.D],
    L: (r, c) => [[-1, 1 - r, c - 1], AXIS.L],
    B: (r, c) => [[1 - c, 1 - r, -1], AXIS.B],
  };
  const out = [];
  for (const f of FACES) for (let i = 0; i < 9; i++) {
    const [pos, normal] = at[f](Math.floor(i / 3), i % 3);
    out.push(Object.freeze({ pos: Object.freeze(pos), normal: Object.freeze([...normal]) }));
  }
  return Object.freeze(out);
})();

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A quarter turn of `face`, clockwise as you look at that face: v -> -(a x v) + a (a . v). Integer-exact. */
export function quarterTurn(face, v) {
  const a = AXIS[face], c = cross(a, v), d = dot(a, v);
  return [-c[0] + a[0] * d, -c[1] + a[1] * d, -c[2] + a[2] * d];
}

/** Whether a cubie at `pos` is in the layer `face` turns. */
export const inLayer = (face, pos) => dot(AXIS[face], pos) === 1;

const key = (p, n) => `${p}|${n}`;
const INDEX = new Map(STICKERS.map((s, i) => [key(s.pos, s.normal), i]));

// SRC[face][j] = the sticker whose colour lands on sticker j after one clockwise quarter turn of `face`.
const SRC = {};
for (const f of FACES) {
  const src = new Uint8Array(54);
  STICKERS.forEach((s, i) => {
    if (!inLayer(f, s.pos)) { src[i] = i; return; }
    src[INDEX.get(key(quarterTurn(f, s.pos), quarterTurn(f, s.normal)))] = i;
  });
  SRC[f] = src;
}

/** Every move name: U, U', U2, R, ... (a quarter turn clockwise, counter-clockwise, a half turn). */
export const MOVES = Object.freeze([...FACES].flatMap(f => [f, f + "'", f + '2']));

/** 'R' -> { face: 'R', turns: 1 }, "R'" -> turns 3, 'R2' -> turns 2. Throws on anything else. */
export function parseMove(move) {
  if (typeof move !== 'string' || !/^[URFDLB]['2]?$/.test(move)) throw new Error(`not a move: ${String(move)}`);
  return { face: move[0], turns: move[1] === "'" ? 3 : move[1] === '2' ? 2 : 1 };
}
export const isMove = m => { try { parseMove(m); return true; } catch { return false; } };

export function inverse(move) {
  const { face, turns } = parseMove(move);
  return face + (turns === 1 ? "'" : turns === 3 ? '' : '2');
}

export const solved = () => Uint8Array.from({ length: 54 }, (_, i) => Math.floor(i / 9));

/** A new state: `state` after `move`. The input is not changed. */
export function apply(state, move) {
  const { face, turns } = parseMove(move);
  let s = state;
  for (let t = 0; t < turns; t++) { const src = SRC[face], n = new Uint8Array(54); for (let j = 0; j < 54; j++) n[j] = s[src[j]]; s = n; }
  return s === state ? Uint8Array.from(state) : s;
}
export const applyAll = (state, moves) => moves.reduce(apply, state);

/** Solved: each face one colour (centers never move, so this is the solved cube). */
export function isSolved(state) {
  for (let f = 0; f < 6; f++) for (let i = 1; i < 9; i++) if (state[f * 9 + i] !== state[f * 9]) return false;
  return true;
}

export const toString = state => Array.from(state, c => FACES[c]).join('');
export function fromString(text) {
  if (typeof text !== 'string' || !/^[URFDLB]{54}$/.test(text)) throw new Error('a cube is 54 letters from URFDLB');
  return Uint8Array.from(text, ch => FACES.indexOf(ch));
}

// ---- Validity: can this arrangement be reached by turning a solved cube? -------------------------------
// Independent of the move tables: it reads cubies (corner and edge pieces) off the stickers and checks the
// invariants every reachable cube has: each piece once, twists add to 0 mod 3, flips to 0 mod 2, and corners
// and edges permuted with equal parity.

const place = (cubie) => STICKERS.map((s, i) => ({ s, i })).filter(({ s }) => s.pos.join() === cubie.join());
const cubies = new Map();
for (const { pos } of STICKERS) cubies.set(pos.join(), pos);
const pieces = [...cubies.values()].map(pos => {
  const n = pos.filter(x => x).length;
  if (n < 2) return null;
  let at = place(pos);
  // Corners: clockwise from the U/D sticker. Edges: U/D (or F/B) sticker first.
  const prime = at.find(({ s }) => s.normal[1] !== 0) ?? at.find(({ s }) => s.normal[2] !== 0);
  const rest = at.filter(x => x !== prime);
  if (n === 3) {
    const second = rest.find(({ s }) => dot(cross(prime.s.normal, s.normal), pos) < 0);
    at = [prime, second, rest.find(x => x !== second)];
  } else at = [prime, rest[0]];
  return { pos, kind: n === 3 ? 'corner' : 'edge', stickers: at.map(x => x.i) };
}).filter(Boolean);
const corners = pieces.filter(p => p.kind === 'corner'), edges = pieces.filter(p => p.kind === 'edge');
// A piece's identity is the set of its colours; at home each sticker's colour is its own face.
const ident = list => [...list].sort().join('');
const homeId = new Map(pieces.map((p, k) => [ident(p.stickers.map(i => Math.floor(i / 9))), k]));
const isUD = c => c === 0 || c === 3, isFB = c => c === 2 || c === 5;

/** { ok: true } or { ok: false, reason } for a state (Uint8Array or the 54-letter string). */
export function validate(input) {
  let state;
  try { state = typeof input === 'string' ? fromString(input) : input; } catch (e) { return { ok: false, reason: e.message }; }
  if (!state || state.length !== 54 || Array.from(state).some(c => !(c >= 0 && c <= 5))) return { ok: false, reason: 'a cube is 54 stickers of 6 colours' };
  for (let f = 0; f < 6; f++) if (state[f * 9 + 4] !== f) return { ok: false, reason: 'the centers are fixed: the center of each face names it' };
  const read = (group, k0) => {
    const seen = new Set(), perm = [];
    let twist = 0;
    for (const p of group) {
      const colours = p.stickers.map(i => state[i]);
      const id = homeId.get(ident(colours));
      if (id === undefined || new Set(colours).size !== colours.length) return { reason: `a ${p.kind} piece shows colours that no piece has` };
      if (seen.has(id)) return { reason: `a ${p.kind} piece appears twice` };
      seen.add(id);
      perm.push(group.indexOf(pieces[id]));
      const lead = colours.findIndex(isUD) >= 0 ? colours.findIndex(isUD) : colours.findIndex(isFB);
      twist += lead;
    }
    return { perm, twist };
  };
  const c = read(corners), e = read(edges);
  if (c.reason || e.reason) return { ok: false, reason: c.reason ?? e.reason };
  if (c.twist % 3) return { ok: false, reason: 'one corner is twisted' };
  if (e.twist % 2) return { ok: false, reason: 'one edge is flipped' };
  const parity = p => { const seen = new Array(p.length).fill(false); let odd = 0; p.forEach((_, i) => { if (seen[i]) return; let len = 0; for (let j = i; !seen[j]; j = p[j]) { seen[j] = true; len++; } odd += len - 1; }); return odd % 2; };
  if (parity(c.perm) !== parity(e.perm)) return { ok: false, reason: 'two pieces are swapped' };
  return { ok: true };
}

// ---- Scramble ------------------------------------------------------------------------------------------

/** A random scramble of `length` moves; never two turns of one face in a row, nor a face-axis sandwich (U D U). */
export function scramble(rng = Math.random, length = 25) {
  const axisOf = f => 'UD'.includes(f) ? 0 : 'RL'.includes(f) ? 1 : 2;
  for (;;) {
    const out = [];
    while (out.length < length) {
      const f = FACES[Math.floor(rng() * 6)], prev = out.at(-1)?.[0], prev2 = out.at(-2)?.[0];
      if (f === prev || (prev2 === f && axisOf(prev) === axisOf(f))) continue;
      out.push(f + ["", "'", '2'][Math.floor(rng() * 3)]);
    }
    if (!isSolved(applyAll(solved(), out))) return out;
  }
}
