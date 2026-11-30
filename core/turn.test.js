import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FACES } from './cube.js';
import { turnOf } from '../ui/turn.js';

test('face animations take the shortest path in the requested direction', () => {
  for (const face of FACES) {
    assert.equal(turnOf(face).angle, -Math.PI / 2);
    assert.equal(turnOf(face + "'").angle, Math.PI / 2);
    assert.equal(turnOf(face + '2').angle, -Math.PI);
  }
});
