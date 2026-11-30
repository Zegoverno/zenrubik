import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, MAX_HISTORY } from './game.js';
import { applyAll, isSolved, solved, toString } from './cube.js';

const seeded = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

test('a new game is a solved cube, count 0, nothing to undo, not won', () => {
  const g = new Game();
  assert.ok(g.isSolved); assert.equal(g.moves, 0); assert.equal(g.canUndo, false); assert.equal(g.won, false);
  assert.equal(g.undo(), null);
});

test('turns count, undo takes them back, one at a time', () => {
  const g = new Game();
  g.turn('R'); g.turn("U'"); g.turn('F2');
  assert.equal(g.moves, 3);
  assert.deepEqual(g.history, ['R', "U'", 'F2']);
  assert.equal(g.undo(), 'F2'); assert.equal(g.moves, 2);
  assert.equal(g.undo(), 'U'); assert.equal(g.undo(), "R'");
  assert.equal(g.moves, 0); assert.ok(g.isSolved);
});

test('turn refuses a bad move and a full history', () => {
  const g = new Game();
  assert.throws(() => g.turn('Q'));
  assert.equal(g.moves, 0);
  for (let i = 0; i < MAX_HISTORY; i++) g.turn(i % 2 ? "R'" : 'R');
  assert.equal(g.turn('U'), null);
  assert.equal(g.moves, MAX_HISTORY);
});

test('scramble: a different cube, count back to 0, the scramble itself cannot be undone', () => {
  const g = new Game(seeded(5));
  g.turn('R');
  const moves = g.scramble();
  assert.equal(moves.length, 25);
  assert.equal(g.moves, 0); assert.equal(g.canUndo, false);
  assert.equal(g.isSolved, false); assert.ok(g.scrambled); assert.equal(g.won, false);
  assert.equal(g.undo(), null);
});

test('solving a scramble wins; the count is the player\'s turns', () => {
  const g = new Game(seeded(11));
  const moves = g.scramble(8);
  const solution = [...moves].reverse().map(m => m.endsWith("'") ? m[0] : m.endsWith('2') ? m : m + "'");
  solution.forEach(m => g.turn(m));
  assert.ok(g.won); assert.equal(g.moves, 8);
  g.undo();
  assert.equal(g.won, false); assert.equal(g.moves, 7);
});

test('reset: solved cube, count 0, not a win', () => {
  const g = new Game(seeded(2));
  g.scramble(); g.turn('U');
  g.reset();
  assert.ok(g.isSolved); assert.equal(g.moves, 0); assert.equal(g.scrambled, false); assert.equal(g.won, false); assert.equal(g.canUndo, false);
});

test('state is a copy: changing it does not change the game', () => {
  const g = new Game();
  g.state[0] = 3; g.history.push('R');
  assert.ok(g.isSolved); assert.equal(g.moves, 0);
});

test('snapshot and restore round-trip; bad data is refused', () => {
  const g = new Game(seeded(8));
  g.scramble(); g.turn('R'); g.turn('U2');
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  const r = Game.restore(snap);
  assert.equal(toString(r.state), toString(g.state));
  assert.deepEqual(r.history, g.history); assert.equal(r.scrambled, true);
  r.undo(); r.undo();
  const back = applyAll(r.state, []);
  assert.ok(!isSolved(back));
  for (const bad of [null, 5, {}, { ...snap, v: 2 }, { ...snap, cube: 'x' }, { ...snap, history: ['Z'] }, { ...snap, history: 'R' },
    { ...snap, cube: toString(solved()).replace('UUUUUUUUU', 'UUUUUUUUD') }, { ...snap, history: new Array(MAX_HISTORY + 1).fill('R') }]) {
    assert.equal(Game.restore(bad), null);
  }
});
