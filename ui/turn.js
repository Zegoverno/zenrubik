// How a move looks in space: which cubies it carries and the rotation it gives them.
// Kept apart from three.js's scene so a test can check that the picture turns the way the model says.
import { inLayer, parseMove, STICKERS } from '../core/cube.js';

const AXIS = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };

/** Every cubie position (26: no hidden center), once. */
export const CUBIES = (() => {
  const seen = new Map();
  for (const { pos } of STICKERS) seen.set(pos.join(), pos);
  return [...seen.values()];
})();

/** { axis, angle, cubies } for a move: a clockwise quarter turn (as seen on its face) is -90 degrees about the outward axis (right-hand rule). */
export function turnOf(move) {
  const { face, turns } = parseMove(move);
  // The model counts clockwise quarters modulo four; animate the inverse by the short path.
  const signedTurns = turns === 3 ? -1 : turns;
  return { axis: AXIS[face], angle: -signedTurns * Math.PI / 2, cubies: CUBIES.filter(p => inLayer(face, p)) };
}
