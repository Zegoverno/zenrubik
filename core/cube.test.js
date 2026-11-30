import test from 'node:test';
import assert from 'node:assert/strict';
import { FACES, MOVES, STICKERS, apply, applyAll, fromString, inverse, isSolved, parseMove, scramble, solved, toString, validate } from './cube.js';

const S = toString(solved());
const seeded = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const run = (alg, s = solved()) => applyAll(s, alg.split(' ').filter(Boolean));

test('layout: 54 stickers, solved is six uniform faces', () => {
  assert.equal(STICKERS.length, 54);
  assert.equal(S, 'U'.repeat(9) + 'R'.repeat(9) + 'F'.repeat(9) + 'D'.repeat(9) + 'L'.repeat(9) + 'B'.repeat(9));
  assert.ok(isSolved(solved()));
  assert.ok(validate(solved()).ok);
});

test('moves parse and invert', () => {
  assert.equal(MOVES.length, 18);
  assert.deepEqual(parseMove("R'"), { face: 'R', turns: 3 });
  assert.equal(inverse('R'), "R'"); assert.equal(inverse("R'"), 'R'); assert.equal(inverse('R2'), 'R2');
  for (const bad of ['', 'X', 'r', "R''", 'R3', 'RR', null, 5]) assert.throws(() => parseMove(bad));
});

test('apply does not change its input', () => {
  const s = solved(), copy = toString(s);
  apply(s, 'R'); apply(s, 'U2');
  assert.equal(toString(s), copy);
});

// Hand-written facts, from how a real cube turns, not from the tables.
test('R: the front right column goes up, the up right column goes back, the face turns clockwise', () => {
  const s = toString(run('R'));
  const face = (f) => s.slice(FACES.indexOf(f) * 9, FACES.indexOf(f) * 9 + 9);
  assert.equal(face('R'), 'RRRRRRRRR');
  assert.equal(face('U'), 'UUFUUFUUF');   // right column now F
  assert.equal(face('F'), 'FFDFFDFFD');   // right column now D
  assert.equal(face('D'), 'DDBDDBDDB');   // right column now B
  assert.equal(face('B'), 'UBBUBBUBB');   // B's left column (as seen from behind: the side next to R) now U
  assert.equal(face('L'), 'LLLLLLLLL');
});
test('U: the front top row goes left', () => {
  const s = toString(run('U'));
  assert.equal(s.slice(36, 39), 'FFF');   // L top row = old F
  assert.equal(s.slice(45, 48), 'LLL');   // B top row = old L
  assert.equal(s.slice(9, 12), 'BBB');    // R top row = old B
  assert.equal(s.slice(18, 21), 'RRR');   // F top row = old R
});
test('a face turn is clockwise as seen on that face: the top-left sticker goes to the top-right', () => {
  // mark F's top-left with a different colour in a legal-looking array (state need not be valid for apply)
  for (const f of FACES) {
    const s = solved(); const o = FACES.indexOf(f) * 9;
    s[o] = (FACES.indexOf(f) + 1) % 6;            // top-left marked
    const t = apply(s, f);
    assert.equal(t[o + 2], s[o], `${f}: top-left -> top-right`);
  }
});

test('every move: X X\' = identity, quarter turns have order 4, half turns order 2', () => {
  for (const f of FACES) {
    assert.equal(toString(run(`${f} ${f}'`)), S);
    assert.equal(toString(run(`${f} ${f} ${f} ${f}`)), S);
    assert.equal(toString(run(`${f}2 ${f}2`)), S);
    assert.equal(toString(run(`${f}2`)), toString(run(`${f} ${f}`)));
    assert.equal(toString(run(`${f}'`)), toString(run(`${f} ${f} ${f}`)));
    assert.notEqual(toString(run(f)), S);
  }
});

test('known algorithms: sexy move order 6, (R U) order 105, T-perm is an involution, superflip', () => {
  assert.equal(toString(run("R U R' U' ".repeat(6))), S);
  for (const n of [1, 2, 3, 5]) assert.notEqual(toString(run("R U R' U' ".repeat(n))), S);
  assert.equal(toString(run('R U '.repeat(105))), S);
  assert.notEqual(toString(run('R U '.repeat(35))), S);
  const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
  assert.notEqual(toString(run(T)), S);
  assert.equal(toString(run(`${T} ${T}`)), S);
  assert.ok(validate(run(T)).ok);
  // the superflip: every edge flipped in place, corners untouched
  const flip = run("U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2");
  assert.equal(toString(flip), 'UBULURUFURURFRBRDRFUFLFRFDFDFDLDRDBDLULBLFLDLBUBRBLBDB');
  assert.equal(validate(flip).ok, true);
  // the checkerboard: U2 D2 F2 B2 L2 R2, every face two colours
  assert.equal(toString(run('U2 D2 F2 B2 L2 R2')), 'UDUDUDUDURLRLRLRLRFBFBFBFBFDUDUDUDUDLRLRLRLRLBFBFBFBFB');
});

test('Sune has order 6 and keeps the cube valid', () => {
  const sune = "R U R' U R U2 R'";
  for (let n = 1; n < 6; n++) assert.notEqual(toString(run(Array(n).fill(sune).join(' '))), S);
  assert.equal(toString(run(Array(6).fill(sune).join(' '))), S);
  assert.ok(validate(run(sune)).ok);
});

test('stickers: reachable states are valid, whatever the scramble', () => {
  const rng = seeded(7);
  for (let n = 0; n < 400; n++) {
    const moves = scramble(rng, 1 + (n % 40));
    const s = applyAll(solved(), moves);
    const v = validate(s);
    assert.ok(v.ok, `${moves.join(' ')}: ${v.reason}`);
    // and back
    assert.ok(isSolved(applyAll(s, [...moves].reverse().map(inverse))));
  }
});

test('stickers: pure random move walks keep the invariants and conserve colours', () => {
  const rng = seeded(99);
  let s = solved();
  for (let n = 0; n < 3000; n++) {
    s = apply(s, MOVES[Math.floor(rng() * MOVES.length)]);
    if (n % 7 === 0) {
      assert.ok(validate(s).ok);
      for (let c = 0; c < 6; c++) assert.equal(Array.from(s).filter(x => x === c).length, 9);
    }
  }
});

test('validate refuses a cube that cannot be reached', () => {
  const ok = toString(run("R U F' L2"));
  const swap = (str, a, b) => { const t = [...str]; [t[a], t[b]] = [t[b], t[a]]; return t.join(''); };
  assert.ok(validate(ok).ok);
  // twist one corner (the three stickers of the U-R-F corner: 8, 9, 20)
  const twisted = (() => { const t = [...S]; t[8] = S[9]; t[9] = S[20]; t[20] = S[8]; return t.join(''); })();
  assert.match(validate(twisted).reason, /twisted/);
  // flip one edge (U-F edge: stickers 7 and 19)
  assert.match(validate(swap(S, 7, 19)).reason, /flipped/);
  // swap two edges (U-F and U-R: 7<->5, 19<->10)
  assert.match(validate(swap(swap(S, 7, 5), 19, 10)).reason, /swapped/);
  // a colour that is on no piece, a wrong count, a moved center, junk
  assert.equal(validate(swap(S, 8, 53)).ok, false);
  assert.equal(validate(S.slice(0, 53) + 'U').ok, false);
  assert.equal(validate(swap(S, 4, 13)).ok, false);
  assert.equal(validate('nope').ok, false);
  assert.equal(validate(new Uint8Array(54)).ok, false);
  assert.throws(() => fromString('x'));
});

test('scramble: right length, never the same face twice in a row, never solved, deterministic with a seed', () => {
  for (let n = 0; n < 200; n++) {
    const m = scramble(seeded(n), 25);
    assert.equal(m.length, 25);
    const axis = f => 'UD'.includes(f) ? 0 : 'RL'.includes(f) ? 1 : 2;
    m.forEach((x, i) => {
      if (i) assert.notEqual(x[0], m[i - 1][0]);
      if (i > 1) assert.ok(!(m[i - 2][0] === x[0] && axis(m[i - 1][0]) === axis(x[0])), `sandwich in ${m.join(' ')}`);
    });
    assert.ok(!isSolved(applyAll(solved(), m)));
  }
  assert.deepEqual(scramble(seeded(3)), scramble(seeded(3)));
  assert.notDeepEqual(scramble(seeded(3)), scramble(seeded(4)));
  assert.equal(scramble(seeded(1), 1).length, 1);
});
