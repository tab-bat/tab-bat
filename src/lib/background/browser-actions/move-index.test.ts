import { describe, expect, it } from 'vitest';
import type { TabMove } from '../../shared/mirror';
import { moveIndex, movesLikeTree, movesWithin } from './move-index';

/** A strip after the moves, each done as the browser does one: out, then in at the index. */
function apply(strip: readonly number[], moves: readonly TabMove[]): number[] {
  const now = [...strip];
  for (const { id, index } of moves) {
    now.splice(now.indexOf(id), 1);
    now.splice(index < 0 ? now.length : index, 0, id);
  }
  return now;
}

/** Moves tabs within a strip in front of `next` (or behind `previous`), as the actions do. */
function moveInStrip(
  strip: readonly number[],
  tabIds: readonly number[],
  { next, previous }: { next?: number; previous?: number },
): number[] {
  const indexOf = (id: number | undefined) => (id === undefined ? undefined : strip.indexOf(id));
  const index = moveIndex({
    next: indexOf(next),
    previous: indexOf(previous),
    sameWindow: true,
    moved: tabIds.map(indexOf),
  });
  return apply(strip, movesWithin(strip, tabIds, index));
}

describe('the index for moving tabs', () => {
  it('before the next neighbour, else after the previous one, else at the end', () => {
    const moved: number[] = [];
    expect(moveIndex({ next: 4, previous: 2, sameWindow: false, moved })).toBe(4);
    expect(moveIndex({ previous: 2, sameWindow: false, moved })).toBe(3);
    expect(moveIndex({ sameWindow: false, moved })).toBe(-1);
    expect(moveIndex({ sameWindow: true, moved: [0, 1] })).toBe(-1);
  });

  it('within a window, the moved tabs before the spot shift it to the left', () => {
    // Strip 10 11 12 13 14: 10 and 11 go before 14 (index 4).
    expect(moveIndex({ next: 4, sameWindow: true, moved: [0, 1] })).toBe(2);
    // Moved tabs after the spot shift nothing.
    expect(moveIndex({ next: 1, sameWindow: true, moved: [3, 4] })).toBe(1);
    // One before, one after.
    expect(moveIndex({ next: 2, sameWindow: true, moved: [0, 4] })).toBe(1);
    // A moved tab that is gone shifts nothing.
    expect(moveIndex({ next: 4, sameWindow: true, moved: [undefined, 1] })).toBe(3);
  });

  it('from another window, the indexes there shift nothing here', () => {
    expect(moveIndex({ next: 2, sameWindow: false, moved: [0, 1] })).toBe(2);
  });
});

describe('moving tabs within a window, one by one', () => {
  const strip = [10, 11, 12, 13, 14, 15];

  it('to the right: in their order, right before the neighbour', () => {
    expect(moveInStrip(strip, [10, 11], { next: 14 })).toEqual([12, 13, 10, 11, 14, 15]);
    expect(moveInStrip(strip, [11, 10], { next: 15 })).toEqual([12, 13, 14, 11, 10, 15]);
  });

  it('to the left: in their order, right before the neighbour', () => {
    expect(moveInStrip(strip, [14, 15], { next: 11 })).toEqual([10, 14, 15, 11, 12, 13]);
  });

  it('from both sides of the spot', () => {
    expect(moveInStrip(strip, [10, 15], { next: 13 })).toEqual([11, 12, 10, 15, 13, 14]);
  });

  it('after the previous neighbour, or to the end', () => {
    expect(moveInStrip(strip, [10, 12], { previous: 14 })).toEqual([11, 13, 14, 10, 12, 15]);
    expect(moveInStrip(strip, [10, 11], {})).toEqual([12, 13, 14, 15, 10, 11]);
  });

  it('several tabs given to the browser at once would come out mixed up', () => {
    // What Chrome does with move([10, 11], { index: 2 }): each to the index plus its place.
    const atOnce = apply(strip, [
      { id: 10, index: 2 },
      { id: 11, index: 3 },
    ]);
    expect(atOnce).not.toEqual(moveInStrip(strip, [10, 11], { next: 14 }));
  });

  it('tabs already in place do not move', () => {
    expect(movesWithin(strip, [12, 13], 2)).toEqual([]);
  });
});

describe('tabs back to where the tree has them', () => {
  const back = (strip: number[], order: number[], moving: number[]) =>
    apply(strip, movesLikeTree(strip, order, new Set(moving)));

  it('each after the one before it in the tree, the others as the browser has them', () => {
    expect(back([2, 3, 1, 4], [1, 2, 3, 4], [1])).toEqual([1, 2, 3, 4]);
    expect(back([3, 4, 1, 2], [1, 2, 3, 4], [1, 2])).toEqual([1, 2, 3, 4]);
    // 4 and 3 were swapped meanwhile, and 9 is new to the tree: they stay.
    expect(back([2, 4, 3, 1, 9], [1, 2, 3, 4], [1])).toEqual([1, 2, 4, 3, 9]);
    expect(movesLikeTree([1, 2, 3], [1, 2, 3], new Set([2]))).toEqual([]);
  });

  it('one gone from the strip is left out; all of them moving keep the order of the tree', () => {
    expect(back([2, 3], [1, 2, 3], [1, 3])).toEqual([2, 3]);
    expect(back([3, 2, 1], [1, 2, 3], [1, 2, 3])).toEqual([1, 2, 3]);
  });
});
