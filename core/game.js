// The game around the cube: the turns the player made, the move count, undo, scramble and reset.
// Pure state, no DOM. The cube itself is core/cube.js.
import { apply, applyAll, fromString, inverse, isMove, isSolved, scramble, solved, toString, validate } from './cube.js';

export const MAX_HISTORY = 500;

export class Game {
  #state = solved();
  #history = [];
  #scrambled = false;
  #rng;

  constructor(rng = Math.random) { this.#rng = rng; }

  get state() { return Uint8Array.from(this.#state); }
  /** The player's turns since the last scramble or reset, oldest first. */
  get history() { return [...this.#history]; }
  /** The move count: one per turn the player made (a half turn is one), taken back by undo. */
  get moves() { return this.#history.length; }
  get isSolved() { return isSolved(this.#state); }
  /** Solved after a scramble: the player won. A solved cube nobody scrambled is only a fresh cube. */
  get won() { return this.#scrambled && this.isSolved; }
  get scrambled() { return this.#scrambled; }
  get canUndo() { return this.#history.length > 0; }

  /** Turns a face. Returns the move, or null when the history is full. */
  turn(move) {
    if (!isMove(move)) throw new Error(`not a move: ${String(move)}`);
    if (this.#history.length >= MAX_HISTORY) return null;
    this.#state = apply(this.#state, move);
    this.#history.push(move);
    return move;
  }

  /** Takes back the last turn. Returns the move that was applied to undo it, or null. */
  undo() {
    const last = this.#history.pop();
    if (!last) return null;
    const back = inverse(last);
    this.#state = apply(this.#state, back);
    return back;
  }

  /** From the current cube, a random scramble: returns its moves. The count starts again at 0. */
  scramble(length = 25) {
    const moves = scramble(this.#rng, length);
    this.#state = applyAll(this.#state, moves);
    this.#history = [];
    this.#scrambled = !isSolved(this.#state);
    return moves;
  }

  /** The solved cube, count 0. */
  reset() { this.#state = solved(); this.#history = []; this.#scrambled = false; }

  /** What to save: a validated, small, plain object. */
  snapshot() { return { v: 1, cube: toString(this.#state), history: this.history, scrambled: this.#scrambled }; }

  /** The game saved by snapshot(), or null when it is not a reachable cube with a sane history. */
  static restore(data, rng) {
    try {
      if (!data || data.v !== 1 || typeof data.cube !== 'string' || !Array.isArray(data.history)) return null;
      if (data.history.length > MAX_HISTORY || !data.history.every(isMove) || !validate(data.cube).ok) return null;
      const g = new Game(rng);
      g.#state = fromString(data.cube);
      g.#history = data.history.slice();
      g.#scrambled = data.scrambled === true;
      return g;
    } catch { return null; }
  }
}
