import { describe, expect, it } from 'vitest';
import { clearOfBottom, scrollDelta } from './scroll-position';

// A page from 100 (below the toolbar) to 700: 600 high, so 80 px stay above a window.
const view = { viewTop: 100, viewBottom: 700, stickyHeight: 28 };

describe('scrollDelta', () => {
  it('puts a window row near the top, with a little above it in view', () => {
    const row = { top: 1500, bottom: 1526 };
    expect(scrollDelta({ ...view, row, windowRow: row })).toBe(1500 - 180);
  });

  it('keeps less above it on a small page', () => {
    const row = { top: 1500, bottom: 1526 };
    expect(scrollDelta({ viewTop: 0, viewBottom: 200, row, windowRow: row })).toBe(1500 - 30);
  });

  it('scrolls up as well', () => {
    const row = { top: -400, bottom: -374 };
    expect(scrollDelta({ ...view, row, windowRow: row })).toBe(-400 - 180);
  });

  it('shows a tab together with its window when it fits', () => {
    const windowRow = { top: 1000 };
    const row = { top: 1300, bottom: 1326 };
    expect(scrollDelta({ ...view, row, windowRow })).toBe(1000 - 180);
  });

  it('puts a tab far down in its window into the middle, below the window head', () => {
    const windowRow = { top: 1000 };
    const row = { top: 2000, bottom: 2026 };
    // Middle of 128..700 is 414; the row's middle is 2013.
    expect(scrollDelta({ ...view, row, windowRow })).toBe(2013 - 414);
  });

  it('puts a row outside of windows into the middle', () => {
    const row = { top: 1000, bottom: 1026 };
    expect(scrollDelta({ ...view, row })).toBe(1013 - 400);
  });
});

describe('clearOfBottom', () => {
  // A notice covers the page from 640 down; the top ends at 100.
  it('scrolls a row under the notice up above it, with a gap', () => {
    expect(clearOfBottom({ top: 630, bottom: 656 }, 640, 100)).toBe(656 + 4 - 640);
  });

  it('leaves a row that is clear, and any row while nothing covers the bottom', () => {
    expect(clearOfBottom({ top: 500, bottom: 526 }, 640, 100)).toBe(0);
    expect(clearOfBottom({ top: 630, bottom: 656 }, undefined, 100)).toBe(0);
  });

  it('never takes the top of a tall element up under the top of the page', () => {
    expect(clearOfBottom({ top: 120, bottom: 700 }, 640, 100)).toBe(20);
    expect(clearOfBottom({ top: 90, bottom: 700 }, 640, 100)).toBe(0);
  });
});
