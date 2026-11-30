import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solved, applyAll, scramble } from './cube.js';
import { whiteCross } from './guide.js';

test('white-cross plans complete legal scrambles in both modes', () => {
  let seed = 947;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  assert.equal(whiteCross(solved()).count, 4);
  for (let i = 0; i < 12; i++) {
    const state = applyAll(solved(), scramble(random, 25));
    const best = whiteCross(state, { shortest: true });
    assert.equal(whiteCross(applyAll(state, best.moves)).count, 4);
    let current = state, length = 0;
    for (let stage = 0; stage < 4; stage++) {
      const lesson = whiteCross(current);
      if (lesson.count === 4) break;
      assert.ok(lesson.moves.length);
      current = applyAll(current, lesson.moves);
      length += lesson.moves.length;
      const after = whiteCross(current);
      assert.ok(after.count > lesson.count);
      assert.ok(lesson.placed.every((p, j) => !p || after.placed[j]));
    }
    assert.equal(whiteCross(current).count, 4);
    assert.ok(best.moves.length <= length);
  }
});
