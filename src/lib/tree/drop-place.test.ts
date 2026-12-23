import { describe, expect, it } from 'vitest';
import { dropTargetFor } from './drop-target';
import {
  chipWords,
  depthOf,
  dropPlace,
  dropWords,
  edgeScrollStep,
  entryName,
  LABEL_RIGHT_PX,
  CURSOR_BOX,
  labelPlace,
  levelAtEnd,
  levelsUp,
  opensOnRest,
  OPEN_ON_REST_MS,
  rowPlaces,
  shortened,
  STEADY_PX,
  takesDrop,
  targetBlock,
  inDragged,
  type PointerOverRow,
} from './drop-place';
import { TestTree } from './test-tree';

/**
 * The rows as shown, all expanded:
 *   w1           level 1
 *     a          level 2
 *     b          level 2
 *       b1       level 3
 *       b2       level 3
 *     c          level 2
 *   w2           level 1
 *     d          level 2
 *   s            level 1 (a section heading)
 *   w3           level 1
 */
function sample() {
  const tree = new TestTree();
  tree.window('w1', { name: 'Research' });
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.tab('b1', 'b');
  tree.tab('b2', 'b');
  tree.tab('c', 'w1');
  tree.window('w2');
  tree.tab('d', 'w2', { title: '', url: 'https://example.org/d' });
  tree.separator('s', undefined, { text: 'Later' });
  tree.window('w3');
  tree.note('n', 'w3', { text: 'First line\nsecond line' });
  return tree.nodes;
}

const ROWS = ['w1', 'a', 'b', 'b1', 'b2', 'c', 'w2', 'd', 's', 'w3', 'n'];

/** The pointer over a row, with its neighbours in the view; 26 px high, 17 px per level. */
function over(rowId: string, ratio: number, dx = 3): PointerOverRow {
  const index = ROWS.indexOf(rowId);
  return {
    rowId,
    ratio,
    height: 26,
    dx,
    indent: 17,
    above: ROWS[index - 1],
    below: ROWS[index + 1],
  };
}

describe('dropPlace', () => {
  it('a quarter for before, half for into and a quarter for after, where into is allowed', () => {
    const nodes = sample();
    expect(dropPlace(nodes, ['d'], over('a', 0.2))?.position).toBe('before');
    expect(dropPlace(nodes, ['d'], over('a', 0.3))?.position).toBe('inside');
    expect(dropPlace(nodes, ['d'], over('a', 0.7))?.position).toBe('inside');
    expect(dropPlace(nodes, ['d'], over('a', 0.8))?.position).toBe('after');
    expect(dropTargetFor(nodes, ['d'], 'a', 0.26)?.position).toBe('inside');
    // Without into (a note over a heading): halves.
    expect(dropTargetFor(nodes, ['n'], 's', 0.4)?.position).toBe('before');
    expect(dropTargetFor(nodes, ['n'], 's', 0.6)?.position).toBe('after');
  });

  describe('the gap as one place', () => {
    it('"before B" is "after A" when A is the sibling right above', () => {
      const nodes = sample();
      expect(dropPlace(nodes, ['d'], over('a', 0.1))).toEqual({
        id: 'a',
        position: 'before',
      });
      // a's top: the row above (w1) is its parent, not a sibling: it stays "before a".
      expect(dropPlace(nodes, ['d'], over('a', 0.1))).toEqual({ id: 'a', position: 'before' });
      // b's top and a's bottom: the same place, after a.
      expect(dropPlace(nodes, ['d'], over('b', 0.1))).toEqual({ id: 'a', position: 'after' });
      expect(dropPlace(nodes, ['d'], over('a', 0.9))).toEqual({ id: 'a', position: 'after' });
      // b1's top: its parent is above, so before b1.
      expect(dropPlace(nodes, ['d'], over('b1', 0.1))).toEqual({
        id: 'b1',
        position: 'before',
      });
      // c's top: b2 above is not its sibling, but the end of b's block: the level by the
      // pointer (see below), here b2's own.
      expect(dropPlace(nodes, ['d'], over('c', 0.1))).toEqual({ id: 'b2', position: 'after' });
      // w2's top: the row above is c, the end of w1's block: a window goes after w1 there,
      // the same spot as before w2.
      expect(dropPlace(nodes, ['w3'], over('w2', 0.1))).toEqual({
        id: 'w1',
        position: 'after',
      });
      // A heading after a window with a note: before the heading, the row above is the note.
      expect(dropPlace(nodes, ['w2'], over('s', 0.1))).toEqual({
        id: 's',
        position: 'before',
      });
    });

    it('works between siblings without children, also for windows', () => {
      const tree = new TestTree();
      tree.window('x');
      tree.window('y');
      tree.window('z');
      const nodes = tree.nodes;
      const at = (row: string, ratio: number): PointerOverRow => ({
        rowId: row,
        ratio,
        height: 26,
        dx: 3,
        indent: 17,
        above: row === 'y' ? 'x' : undefined,
        below: row === 'x' ? 'y' : undefined,
      });
      expect(dropPlace(nodes, ['z'], at('y', 0.1))).toEqual({
        id: 'x',
        position: 'after',
      });
      // Not when the dragged one is the row above: after itself is nowhere, before y stays.
      expect(dropPlace(nodes, ['x'], at('y', 0.1))).toEqual({
        id: 'y',
        position: 'before',
      });
    });
  });

  describe('the level at the end of a block', () => {
    // The pointer reaches left to the list's edge: a row of level 3 starts two indents and
    // the list's padding (about half an indent) in from there, so dx goes down to about -2.5.

    it('below the last child, the pointer further left goes a level up', () => {
      const nodes = sample();
      // b2 is the last row of b's block; c follows on b's level.
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 3))).toEqual({
        id: 'b2',
        position: 'after',
      });
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 0.5))).toEqual({
        id: 'b',
        position: 'after',
      });
      // Further left than c's level is not offered: c follows on b's level.
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, -2.4))).toEqual({
        id: 'b',
        position: 'after',
      });
    });

    it('at the end of a window, a tab cannot go to the top level; a note can', () => {
      const nodes = sample();
      // c is w1's last tab; w2 follows on the top level.
      expect(dropPlace(nodes, ['d'], over('c', 0.9, -1.4))).toEqual({
        id: 'c',
        position: 'after',
      });
      expect(dropPlace(nodes, ['n'], over('c', 0.9, -1.4))).toEqual({
        id: 'w1',
        position: 'after',
      });
    });

    it('in the middle of a block and below an expanded entry it changes nothing', () => {
      const nodes = sample();
      expect(dropPlace(nodes, ['d'], over('a', 0.9, -1.4))).toEqual({
        id: 'a',
        position: 'after',
      });
      // After b: below its whole block, its children follow; the level is not asked.
      expect(dropPlace(nodes, ['d'], over('b', 0.9, -1.4))).toEqual({
        id: 'b',
        position: 'after',
      });
    });

    it('with the gap, the top of the row below picks the level too', () => {
      const nodes = sample();
      // c's top: the gap below b2. Measured from c's row, b2's row starts a level further in.
      expect(dropPlace(nodes, ['d'], over('c', 0.1, 4))).toEqual({
        id: 'b2',
        position: 'after',
      });
      expect(dropPlace(nodes, ['d'], over('c', 0.1, 0.5))).toEqual({
        id: 'b',
        position: 'after',
      });
    });

    it('levelAtEnd: the nearest allowed level, the deeper one of two as near', () => {
      const nodes = sample();
      expect(levelAtEnd(nodes, ['d'], 'b2', 'c', 3)).toEqual({ id: 'b2', position: 'after' });
      expect(levelAtEnd(nodes, ['d'], 'b2', 'c', 0)).toEqual({ id: 'b', position: 'after' });
      // Nothing ends below b (its children follow) or without anything dragged.
      expect(levelAtEnd(nodes, ['d'], 'b', 'b1', 0)).toBeUndefined();
      expect(levelAtEnd(nodes, [], 'b2', 'c', 0)).toBeUndefined();
      expect(levelAtEnd(nodes, ['d'], 'gone', 'c', 0)).toBeUndefined();
      // Nothing below in the view: up to the top level.
      expect(levelAtEnd(nodes, ['n'], 'b2', undefined, -2.4)).toEqual({
        id: 'w1',
        position: 'after',
      });
      // A window dragged may go only after a window.
      expect(levelAtEnd(nodes, ['w3'], 'c', 'w2', 3)).toEqual({ id: 'w1', position: 'after' });
      // A tab after a tab only: none for a window as the last entry.
      expect(levelAtEnd(nodes, ['w3'], 'b2', 'c', 3)).toBeUndefined();
    });

    it('never next to a dragged entry other than the first, nor inside one', () => {
      const nodes = sample();
      // d and b2 dragged: below b2 only b's level is left.
      expect(levelAtEnd(nodes, ['d', 'b2'], 'b2', 'c', 3)).toEqual({ id: 'b', position: 'after' });
      // d and b dragged: b2 moves with b, nothing ends there for them.
      expect(levelAtEnd(nodes, ['d', 'b'], 'b2', 'c', 3)).toBeUndefined();
      // a and c dragged in a window: the top of b is before b, not after a (which would put
      // c's place between them in the wrong order).
      expect(dropPlace(nodes, ['a', 'c'], over('b', 0.1))).toEqual({
        id: 'b',
        position: 'before',
      });
      expect(dropPlace(nodes, ['d', 'a'], over('b', 0.1))).toEqual({
        id: 'b',
        position: 'before',
      });
      // With the level too: the gap below b2 for d and b2 offers b's level only.
      expect(dropPlace(nodes, ['d', 'b2'], over('c', 0.1, 4))).toEqual({
        id: 'b',
        position: 'after',
      });
    });

    it('levelsUp: none right of the icon, one more per indent to the left', () => {
      expect(levelsUp(5)).toBe(0);
      expect(levelsUp(1)).toBe(0);
      expect(levelsUp(0.99)).toBe(1);
      expect(levelsUp(0)).toBe(1);
      expect(levelsUp(-0.5)).toBe(2);
      expect(levelsUp(-1)).toBe(2);
    });
  });

  it('inDragged: dragged entries and what is inside them', () => {
    const nodes = sample();
    expect(inDragged(nodes, ['d', 'b'], 'b')).toBe(true);
    expect(inDragged(nodes, ['d', 'b'], 'b2')).toBe(true);
    expect(inDragged(nodes, ['d', 'b'], 'c')).toBe(false);
    expect(inDragged(nodes, ['d', 'b'], 'w1')).toBe(false);
    expect(inDragged(nodes, [], 'gone')).toBe(false);
  });

  describe('holding the place near a border', () => {
    it('changes only a few pixels past the border inside a row', () => {
      const nodes = sample();
      expect(STEADY_PX).toBe(4);
      // The border between before and into is at 0.25 (6.5 px of 26).
      const previous = { id: 'a', position: 'before' } as const;
      // 2 px past it: still before.
      expect(dropPlace(nodes, ['d'], over('a', 8.5 / 26), { previous })).toEqual(previous);
      // 5 px past it: into.
      expect(dropPlace(nodes, ['d'], over('a', 11.5 / 26), { previous })).toEqual({
        id: 'a',
        position: 'inside',
      });
      // Without a previous place, or one far away, the place is where the pointer is.
      expect(dropPlace(nodes, ['d'], over('a', 8.5 / 26))?.position).toBe('inside');
      expect(
        dropPlace(nodes, ['d'], over('a', 13 / 26), {
          previous: { id: 'w2', position: 'inside' },
        }),
      ).toEqual({ id: 'a', position: 'inside' });
    });

    it('holds between the gap and into the row below', () => {
      const nodes = sample();
      const previous = { id: 'a', position: 'after' } as const;
      // 2 px into b's top: the gap, after a.
      expect(dropPlace(nodes, ['d'], over('b', 2 / 26), { previous })).toEqual(previous);
      // 2 px past the border to into b (at 6.5 px): still after a.
      expect(dropPlace(nodes, ['d'], over('b', 8.5 / 26), { previous })).toEqual(previous);
      // 12 px into b: into b.
      const into = { id: 'b', position: 'inside' } as const;
      expect(dropPlace(nodes, ['d'], over('b', 12 / 26), { previous })).toEqual(into);
      // And upwards: 2 px above that border from into b, still into b; 4 px above it, the gap.
      expect(dropPlace(nodes, ['d'], over('b', 4.5 / 26), { previous: into })).toEqual(into);
      expect(dropPlace(nodes, ['d'], over('b', 1 / 26), { previous: into })).toEqual(previous);
    });

    it('holds the level a few pixels left or right', () => {
      const nodes = sample();
      const previous = { id: 'b2', position: 'after' } as const;
      // The border is at dx 1 (17 px): 2 px left of it still holds b2's level.
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 1 - 2 / 17), { previous })).toEqual(previous);
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 1 - 6 / 17), { previous })).toEqual({
        id: 'b',
        position: 'after',
      });
    });
  });

  it('a whole section gets no helps: its mark shows where it lands', () => {
    const nodes = sample();
    for (const ratio of [0.1, 0.5, 0.9]) {
      expect(dropPlace(nodes, ['s'], over('w2', ratio, -3))).toEqual(
        dropTargetFor(nodes, ['s'], 'w2', ratio),
      );
    }
  });
});

describe('rowPlaces and takesDrop', () => {
  it('says which places a row offers', () => {
    const nodes = sample();
    expect(rowPlaces(nodes, ['d'], 'a')).toEqual({ before: true, inside: true, after: true });
    // A tab next to a window on the top level: only into it.
    expect(rowPlaces(nodes, ['d'], 'w1')).toEqual({ before: false, inside: true, after: false });
    // A window: next to windows, into a window (a merge), nowhere at a tab.
    expect(rowPlaces(nodes, ['w2'], 'w1')).toEqual({ before: true, inside: true, after: true });
    expect(takesDrop(nodes, ['w2'], 'a')).toBe(false);
    expect(takesDrop(nodes, ['w2'], 'w1')).toBe(true);
    // The dragged row and what is inside it take nothing.
    expect(takesDrop(nodes, ['b'], 'b')).toBe(false);
    expect(takesDrop(nodes, ['b'], 'b1')).toBe(false);
    expect(takesDrop(nodes, [], 'a')).toBe(false);
    expect(takesDrop(nodes, ['d'], 'gone')).toBe(false);
    // A section stays on the top level, beside entries there.
    expect(rowPlaces(nodes, ['s'], 'w1')).toEqual({ before: true, inside: false, after: true });
    expect(takesDrop(nodes, ['s'], 'a')).toBe(false);
    expect(takesDrop(nodes, ['s'], 'a', { alone: true })).toBe(true);
  });
});

describe('targetBlock', () => {
  const nodes = sample();
  it('into an entry: that entry and its block', () => {
    expect(targetBlock(nodes, { id: 'b', position: 'inside' })).toBe('b');
    expect(targetBlock(nodes, { id: 'w2', position: 'inside' })).toBe('w2');
  });
  it('before or after an entry: the window or entry that holds it', () => {
    expect(targetBlock(nodes, { id: 'a', position: 'before' })).toBe('w1');
    expect(targetBlock(nodes, { id: 'b2', position: 'after' })).toBe('b');
    expect(targetBlock(nodes, { id: 'c', position: 'after' })).toBe('w1');
  });
  it('none on the top level, for an unknown entry or without a place', () => {
    expect(targetBlock(nodes, { id: 'w1', position: 'after' })).toBeUndefined();
    expect(targetBlock(nodes, { id: 's', position: 'before' })).toBeUndefined();
    expect(targetBlock(nodes, { id: 'gone', position: 'inside' })).toBeUndefined();
    expect(targetBlock(nodes, undefined)).toBeUndefined();
  });
});

describe('the compact drag image', () => {
  const nodes = sample();
  it('names one entry, counts several by their kind', () => {
    expect(chipWords(nodes, ['a'])).toEqual({ kind: 'one', id: 'a' });
    expect(chipWords(nodes, ['a', 'b', 'd'])).toEqual({ kind: 'tabs', count: 3 });
    expect(chipWords(nodes, ['w1', 'w2'])).toEqual({ kind: 'windows', count: 2 });
    expect(chipWords(nodes, ['w1', 'a'])).toEqual({ kind: 'entries', count: 2 });
    expect(chipWords(nodes, ['n', 's'])).toEqual({ kind: 'entries', count: 2 });
  });
  it('leaves out entries that are gone, and has nothing to say for none', () => {
    expect(chipWords(nodes, ['gone', 'a'])).toEqual({ kind: 'one', id: 'a' });
    expect(chipWords(nodes, [])).toBeUndefined();
    expect(chipWords(nodes, ['gone'])).toBeUndefined();
  });
});

describe('the label', () => {
  it('says into, before, after, and below the parent as its last', () => {
    const nodes = sample();
    expect(dropWords(nodes, { id: 'w2', position: 'inside' })).toEqual({ kind: 'into', id: 'w2' });
    expect(dropWords(nodes, { id: 'a', position: 'before' })).toEqual({ kind: 'before', id: 'a' });
    expect(dropWords(nodes, { id: 'a', position: 'after' })).toEqual({ kind: 'after', id: 'a' });
    expect(dropWords(nodes, { id: 'b2', position: 'after' })).toEqual({ kind: 'last', id: 'b' });
    expect(dropWords(nodes, { id: 'c', position: 'after' })).toEqual({ kind: 'last', id: 'w1' });
    // On the top level there is no "below": after the window.
    expect(dropWords(nodes, { id: 'w3', position: 'after' })).toEqual({ kind: 'after', id: 'w3' });
    expect(dropWords(nodes, { id: 'gone', position: 'after' })).toEqual({
      kind: 'after',
      id: 'gone',
    });
  });

  it('names entries as their rows do, on one line', () => {
    const nodes = sample();
    expect(entryName(nodes, 'w1')).toBe('Research');
    expect(entryName(nodes, 'a')).toBe('a');
    // Without a title, the address.
    expect(entryName(nodes, 'd')).toBe('https://example.org/d');
    // An unnamed window: its sites.
    expect(entryName(nodes, 'w2')).toBe('example.org');
    expect(entryName(nodes, 'w2', 'favicons')).toBe('example.org');
    // A window of notes only: its first note's first line.
    expect(entryName(nodes, 'w3')).toBe('First line');
    expect(entryName(nodes, 'n')).toBe('First line');
    expect(entryName(nodes, 's')).toBe('Later');
    expect(entryName(nodes, 'gone')).toBe('');
  });

  it('shortens long names with "…"', () => {
    expect(shortened('short')).toBe('short');
    const long = 'x'.repeat(100);
    expect([...shortened(long)].length).toBe(48);
    expect(shortened(long).endsWith('…')).toBe(true);
    expect(shortened('one two three', 9)).toBe('one two…');
    // Characters outside the basic plane count once and are not cut in half.
    expect(shortened('😀'.repeat(10), 5)).toBe('😀😀😀😀…');
  });
});

describe('labelPlace', () => {
  const view = { width: 400, height: 600 };
  const label = { width: 120, height: 20 };

  it('starts right of the pointer, clear of the cursor, and below it', () => {
    expect(LABEL_RIGHT_PX).toBeGreaterThanOrEqual(24);
    expect(labelPlace({ x: 100, y: 200 }, label, view)).toEqual({
      left: 100 + LABEL_RIGHT_PX,
      top: 230,
    });
  });

  it('stays inside the view near the right edge and the bottom', () => {
    // Near the right edge it moves left, 4 px from the edge.
    expect(labelPlace({ x: 380, y: 200 }, label, view).left).toBe(400 - 120 - 4);
    // Near the bottom it goes above the pointer.
    expect(labelPlace({ x: 100, y: 580 }, label, view).top).toBe(580 - 20 - 12);
    // Never past the top or left edge.
    expect(labelPlace({ x: 0, y: 5 }, label, { width: 100, height: 40 })).toEqual({
      left: 4,
      top: 4,
    });
  });

  it('moved left at the right edge, it goes below the cursor box (above near the bottom)', () => {
    // A 420 px tree window, a 200 px label, the pointer over a title.
    const wide = { width: 200, height: 20 };
    const tree = { width: 420, height: 600 };
    expect(labelPlace({ x: 250, y: 200 }, wide, tree)).toEqual({
      left: 420 - 200 - 4,
      top: 200 + CURSOR_BOX.height + 2,
    });
    expect(labelPlace({ x: 250, y: 570 }, wide, tree).top).toBe(570 - 20 - 12);
    // Moved left only a little, still right of the box: as usual, just below the pointer.
    expect(labelPlace({ x: 190, y: 200 }, wide, tree)).toEqual({ left: 216, top: 230 });
  });

  it('never meets the cursor box, at any edge and for any width', () => {
    const view = { width: 420, height: 600 };
    const meets = (
      point: { x: number; y: number },
      place: { left: number; top: number },
      size: { width: number; height: number },
    ) =>
      place.left < point.x + CURSOR_BOX.width &&
      place.left + size.width > point.x &&
      place.top < point.y + CURSOR_BOX.height &&
      place.top + size.height > point.y;
    for (const width of [40, 120, 200, 260]) {
      const size = { width, height: 20 };
      for (let x = 0; x <= view.width; x += 10) {
        for (const y of [0, 10, 40, 200, 520, 560, 580, 600]) {
          const point = { x, y };
          const place = labelPlace(point, size, view);
          expect(meets(point, place, size), `${width} px at ${x}, ${y}`).toBe(false);
          // And inside the view.
          expect(place.left).toBeGreaterThanOrEqual(4);
          expect(place.left + width).toBeLessThanOrEqual(view.width - 4);
          expect(place.top + 20).toBeLessThanOrEqual(view.height);
        }
      }
    }
  });
});

describe('edgeScrollStep', () => {
  it('scrolls near the edges, faster the nearer, none in between', () => {
    expect(edgeScrollStep(300, 100, 700)).toBe(0);
    expect(edgeScrollStep(100, 100, 700)).toBe(-14);
    expect(edgeScrollStep(50, 100, 700)).toBe(-14);
    expect(edgeScrollStep(140, 100, 700)).toBeLessThan(0);
    expect(edgeScrollStep(140, 100, 700)).toBeGreaterThanOrEqual(-14);
    expect(edgeScrollStep(147, 100, 700)).toBe(-2);
    expect(edgeScrollStep(700, 100, 700)).toBe(14);
    expect(edgeScrollStep(660, 100, 700)).toBeGreaterThan(0);
    // A short view: smaller edges, so the middle stays still.
    expect(edgeScrollStep(150, 100, 200)).toBe(0);
    expect(edgeScrollStep(101, 100, 200)).toBeLessThan(0);
  });
});

describe('opening on rest', () => {
  it('opens only a collapsed entry with something inside', () => {
    const nodes = sample();
    expect(opensOnRest(nodes.get('b'), false)).toBe(true);
    expect(opensOnRest(nodes.get('b'), true)).toBe(false);
    expect(opensOnRest(nodes.get('a'), false)).toBe(false);
    expect(opensOnRest(undefined, false)).toBe(false);
    expect(opensOnRest(nodes.get('root'), false)).toBe(false);
    expect(OPEN_ON_REST_MS).toBe(700);
  });
});

it('depthOf: 1 on the top level, 0 for the root', () => {
  const nodes = sample();
  expect(depthOf(nodes, 'w1')).toBe(1);
  expect(depthOf(nodes, 'b1')).toBe(3);
  expect(depthOf(nodes, 'root')).toBe(0);
  expect(depthOf(nodes, 'gone')).toBe(0);
});
