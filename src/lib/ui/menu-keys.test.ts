import { describe, expect, it } from 'vitest';
import { nextIndex, scrolledSince } from './menu-keys';

describe('keys in menus', () => {
  it('moves round, jumps to the ends, ignores other keys', () => {
    expect(nextIndex('ArrowDown', -1, 3)).toBe(0);
    expect(nextIndex('ArrowDown', 2, 3)).toBe(0);
    expect(nextIndex('ArrowUp', 0, 3)).toBe(2);
    expect(nextIndex('ArrowUp', -1, 3)).toBe(2);
    expect(nextIndex('Home', 1, 3)).toBe(0);
    expect(nextIndex('End', 0, 3)).toBe(2);
    expect(nextIndex('a', 0, 3)).toBeUndefined();
    expect(nextIndex('ArrowDown', 0, 0)).toBeUndefined();
  });
});

describe('scrolling closes a menu', () => {
  it('only when the page moved since the menu opened', () => {
    // A late scroll event of scrolling from before the menu opened: the page stands still.
    expect(scrolledSince({ x: 0, y: 153 }, { x: 0, y: 153 })).toBe(false);
    expect(scrolledSince({ x: 0, y: 153 }, { x: 0, y: 160 })).toBe(true);
    expect(scrolledSince({ x: 0, y: 0 }, { x: 4, y: 0 })).toBe(true);
    // Position unknown: closes, as before.
    expect(scrolledSince(undefined, { x: 0, y: 0 })).toBe(true);
  });
});
