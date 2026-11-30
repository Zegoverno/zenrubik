import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAll, isSolved, solved, scramble } from './cube.js';
import { whiteCross } from './guide.js';
import { nextLesson, STEPS } from './lessons.js';

test('both lesson modes solve seeded scrambles without regressing stages', () => {
  let seed = 291;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    const initial = applyAll(solved(), scramble(random, 25));
    const cross = applyAll(initial, whiteCross(initial, { shortest: true }).moves);
    for (const shorter of [false, true]) {
      let state = cross, stage = 1;
      for (let j = 0; j < 20 && !isSolved(state); j++) {
        const plan = nextLesson(state, { shorter });
        assert.ok(plan.stage >= stage, 'stage must not regress');
        assert.ok(plan.moves?.length, 'every stage must be reachable');
        if (plan.stage === stage) {
          const other = nextLesson(state);
          if (shorter) assert.ok(plan.moves.length <= other.moves.length);
        }
        seen.add(stage = plan.stage);
        state = applyAll(state, plan.moves);
        assert.equal(whiteCross(state).count, 4);
      }
      assert.ok(isSolved(state), 'guided solve must finish');
    }
  }
  assert.equal(seen.size, STEPS.length - 1);
});
