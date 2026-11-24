import { describe, expect, it } from 'vitest';
import { movesToOrder } from './mirror';

/** Does the moves as `tabs.move` would, one after another. */
function play(strip: number[], moves: { id: number; index: number }[]): number[] {
  const now = [...strip];
  for (const { id, index } of moves) {
    now.splice(now.indexOf(id), 1);
    now.splice(index, 0, id);
  }
  return now;
}

describe('movesToOrder', () => {
  it('nothing to do when the order fits', () => {
    expect(movesToOrder([1, 2, 3], [1, 2, 3])).toEqual([]);
  });

  it('moves only the tab that moved', () => {
    const moves = movesToOrder([1, 2, 3, 4], [1, 4, 2, 3]);
    expect(moves).toEqual([{ id: 4, index: 1 }]);
  });

  it('leaves tabs alone that are not in the tree (Tab-Bat’s own page)', () => {
    const strip = [9, 1, 2, 3];
    const result = play(strip, movesToOrder(strip, [3, 1, 2]));
    expect(result.filter((id) => id !== 9)).toEqual([3, 1, 2]);
  });

  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`brings any strip into any order (run ${seed})`, () => {
      let x = seed * 7919;
      const rand = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
      const strip = Array.from({ length: 20 }, (_, i) => i + 1).sort(() => rand() - 0.5);
      const wanted = strip.filter(() => rand() < 0.9).sort(() => rand() - 0.5);
      const moves = movesToOrder(strip, wanted);
      const result = play(strip, moves);
      expect(result.filter((id) => wanted.includes(id))).toEqual(wanted);
      expect([...result].sort((a, b) => a - b)).toEqual([...strip].sort((a, b) => a - b));
      expect(moves.length).toBeLessThanOrEqual(wanted.length);
    });
  }
});
