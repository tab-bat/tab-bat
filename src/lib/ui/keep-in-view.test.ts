// Where the menus are placed in a real page (narrow, with a scrollbar) is checked by the
// browser tests (state-filter, undo).
import { describe, expect, it } from 'vitest';
import { rightShift, VIEW_MARGIN } from './keep-in-view';

describe('rightShift', () => {
  it('leaves a menu that is inside where it is', () => {
    expect(rightShift(VIEW_MARGIN)).toBeUndefined();
    expect(rightShift(100)).toBeUndefined();
  });

  it('moves a menu cut on the left right by what is missing up to the margin', () => {
    expect(rightShift(-11)).toBe(-11 - VIEW_MARGIN);
    expect(rightShift(3)).toBe(3 - VIEW_MARGIN);
  });
});
