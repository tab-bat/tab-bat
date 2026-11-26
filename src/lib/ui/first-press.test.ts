import { describe, expect, it } from 'vitest';
import { FirstPress } from './first-press';

/** An element inside the row of an entry, or outside any row. */
function inRow(id: string | undefined): EventTarget {
  return {
    closest: (selector: string) => {
      expect(selector).toBe('.row[data-id]');
      return id === undefined ? null : { dataset: { id } };
    },
  } as unknown as EventTarget;
}

describe('FirstPress', () => {
  it('a double-click is for the row of its first press, though the second was on another', () => {
    const presses = new FirstPress();
    presses.press({ detail: 1, target: inRow('a') });
    // The list moved: the second press of the double-click lands on another row.
    presses.press({ detail: 2, target: inRow('b') });
    expect(presses.row).toBe('a');
  });

  it('each new series of clicks starts again', () => {
    const presses = new FirstPress();
    presses.press({ detail: 1, target: inRow('a') });
    presses.press({ detail: 1, target: inRow('b') });
    presses.press({ detail: 2, target: inRow('b') });
    expect(presses.row).toBe('b');
  });

  it('a first press beside the rows is for no row', () => {
    const presses = new FirstPress();
    expect(presses.row).toBeUndefined();
    presses.press({ detail: 1, target: inRow('a') });
    presses.press({ detail: 1, target: inRow(undefined) });
    presses.press({ detail: 2, target: inRow('a') });
    expect(presses.row).toBeUndefined();
    // Not an element at all: the page, or nothing.
    presses.press({ detail: 1, target: {} as EventTarget });
    expect(presses.row).toBeUndefined();
    presses.press({ detail: 1, target: null });
    expect(presses.row).toBeUndefined();
  });
});
