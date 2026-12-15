import { describe, expect, it } from 'vitest';
import { dropTargetFor } from './drop-target';
import {
  chipWords,
  depthOf,
  dropPlace,
  dropWords,
  edgeScrollStep,
  entryName,
  FAINTEST,
  faintPlaces,
  faintTier,
  levelAtEnd,
  levelsUp,
  NO_AIDS,
  opensOnRest,
  OPEN_ON_REST_MS,
  previewShown,
  rowPlaces,
  shortened,
  STEADY_PX,
  takesDrop,
  targetBlock,
  inDragged,
  type DropAids,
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

const aids = (extra: Partial<DropAids>): DropAids => ({ ...NO_AIDS, ...extra });

describe('dropPlace', () => {
  it('without helps is what dropTargetFor says', () => {
    const nodes = sample();
    for (const row of ROWS) {
      for (const ratio of [0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.8, 0.9, 1]) {
        for (const dragged of [['d'], ['w2'], ['s'], ['n']]) {
          expect(dropPlace(nodes, dragged, over(row, ratio), NO_AIDS)).toEqual(
            dropTargetFor(nodes, dragged, row, ratio),
          );
        }
      }
    }
  });

  it('thirds make before and after bigger where into is allowed', () => {
    const nodes = sample();
    const thirds = aids({ zones: 'thirds' });
    // 0.3 of the row: into with quarters, before with thirds.
    expect(dropPlace(nodes, ['d'], over('a', 0.3), NO_AIDS)?.position).toBe('inside');
    expect(dropPlace(nodes, ['d'], over('a', 0.3), thirds)?.position).toBe('before');
    expect(dropPlace(nodes, ['d'], over('a', 0.7), thirds)?.position).toBe('after');
    expect(dropPlace(nodes, ['d'], over('a', 0.5), thirds)?.position).toBe('inside');
    expect(dropTargetFor(nodes, ['d'], 'a', 0.34, { zones: 'thirds' })?.position).toBe('inside');
    // Without into (a window over a window's tab is nowhere; a note over a heading): halves.
    expect(dropPlace(nodes, ['n'], over('s', 0.4), thirds)?.position).toBe('before');
    expect(dropPlace(nodes, ['n'], over('s', 0.6), thirds)?.position).toBe('after');
  });

  describe('the gap as one place', () => {
    it('"before B" is "after A" when A is the sibling right above', () => {
      const nodes = sample();
      const gap = aids({ gap: true });
      expect(dropPlace(nodes, ['d'], over('a', 0.1), NO_AIDS)).toEqual({
        id: 'a',
        position: 'before',
      });
      // a's top: the row above (w1) is its parent, not a sibling: it stays "before a".
      expect(dropPlace(nodes, ['d'], over('a', 0.1), gap)).toEqual({ id: 'a', position: 'before' });
      // b's top and a's bottom: the same place, after a.
      expect(dropPlace(nodes, ['d'], over('b', 0.1), gap)).toEqual({ id: 'a', position: 'after' });
      expect(dropPlace(nodes, ['d'], over('a', 0.9), gap)).toEqual({ id: 'a', position: 'after' });
      // b1's top: its parent is above, so before b1.
      expect(dropPlace(nodes, ['d'], over('b1', 0.1), gap)).toEqual({
        id: 'b1',
        position: 'before',
      });
      // c's top: b2 above is not its sibling (the end of b's block): before c, as before.
      expect(dropPlace(nodes, ['d'], over('c', 0.1), gap)).toEqual({ id: 'c', position: 'before' });
      // w2's top: the row above is c, the last tab of w1: before w2, as before.
      expect(dropPlace(nodes, ['w3'], over('w2', 0.1), gap)).toEqual({
        id: 'w2',
        position: 'before',
      });
      // A heading after a window with a note: before the heading, the row above is the note.
      expect(dropPlace(nodes, ['w2'], over('s', 0.1), gap)).toEqual({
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
      expect(dropPlace(nodes, ['z'], at('y', 0.1), aids({ gap: true }))).toEqual({
        id: 'x',
        position: 'after',
      });
      // Not when the dragged one is the row above: after itself is nowhere, before y stays.
      expect(dropPlace(nodes, ['x'], at('y', 0.1), aids({ gap: true }))).toEqual({
        id: 'y',
        position: 'before',
      });
    });
  });

  describe('the level at the end of a block', () => {
    const level = aids({ byLevel: true });
    // The pointer reaches left to the list's edge: a row of level 3 starts two indents and
    // the list's padding (about half an indent) in from there, so dx goes down to about -2.5.

    it('below the last child, the pointer further left goes a level up', () => {
      const nodes = sample();
      // b2 is the last row of b's block; c follows on b's level.
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 3), level)).toEqual({
        id: 'b2',
        position: 'after',
      });
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 0.5), level)).toEqual({
        id: 'b',
        position: 'after',
      });
      // Further left than c's level is not offered: c follows on b's level.
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, -2.4), level)).toEqual({
        id: 'b',
        position: 'after',
      });
      // Without the help: after b2.
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, -2.4), NO_AIDS)).toEqual({
        id: 'b2',
        position: 'after',
      });
    });

    it('at the end of a window, a tab cannot go to the top level; a note can', () => {
      const nodes = sample();
      // c is w1's last tab; w2 follows on the top level.
      expect(dropPlace(nodes, ['d'], over('c', 0.9, -1.4), level)).toEqual({
        id: 'c',
        position: 'after',
      });
      expect(dropPlace(nodes, ['n'], over('c', 0.9, -1.4), level)).toEqual({
        id: 'w1',
        position: 'after',
      });
    });

    it('in the middle of a block and below an expanded entry it changes nothing', () => {
      const nodes = sample();
      expect(dropPlace(nodes, ['d'], over('a', 0.9, -1.4), level)).toEqual({
        id: 'a',
        position: 'after',
      });
      // After b: below its whole block, its children follow; the level is not asked.
      expect(dropPlace(nodes, ['d'], over('b', 0.9, -1.4), level)).toEqual({
        id: 'b',
        position: 'after',
      });
    });

    it('with the gap, the top of the row below picks the level too', () => {
      const nodes = sample();
      const both = aids({ byLevel: true, gap: true });
      // c's top: the gap below b2. Measured from c's row, b2's row starts a level further in.
      expect(dropPlace(nodes, ['d'], over('c', 0.1, 4), both)).toEqual({
        id: 'b2',
        position: 'after',
      });
      expect(dropPlace(nodes, ['d'], over('c', 0.1, 0.5), both)).toEqual({
        id: 'b',
        position: 'after',
      });
      // Without the gap, c's top is before c, as before.
      expect(dropPlace(nodes, ['d'], over('c', 0.1, 0.5), level)).toEqual({
        id: 'c',
        position: 'before',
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
      const gap = aids({ gap: true });
      expect(dropPlace(nodes, ['a', 'c'], over('b', 0.1), gap)).toEqual({
        id: 'b',
        position: 'before',
      });
      expect(dropPlace(nodes, ['d', 'a'], over('b', 0.1), gap)).toEqual({
        id: 'b',
        position: 'before',
      });
      // With the level too: the gap below b2 for d and b2 offers b's level only.
      const both = aids({ byLevel: true, gap: true });
      expect(dropPlace(nodes, ['d', 'b2'], over('c', 0.1, 4), both)).toEqual({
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
    const steady = aids({ steady: STEADY_PX });

    it('changes only a few pixels past the border inside a row', () => {
      const nodes = sample();
      // The border between before and into is at 0.25 (6.5 px of 26).
      const previous = { id: 'a', position: 'before' } as const;
      // 2 px past it: still before.
      expect(dropPlace(nodes, ['d'], over('a', 8.5 / 26), steady, { previous })).toEqual(previous);
      // 5 px past it: into.
      expect(dropPlace(nodes, ['d'], over('a', 11.5 / 26), steady, { previous })).toEqual({
        id: 'a',
        position: 'inside',
      });
      // Without the help it changes at the border.
      expect(dropPlace(nodes, ['d'], over('a', 8.5 / 26), NO_AIDS, { previous })).toEqual({
        id: 'a',
        position: 'inside',
      });
      // Without a previous place, or one far away, the place is where the pointer is.
      expect(dropPlace(nodes, ['d'], over('a', 8.5 / 26), steady)?.position).toBe('inside');
      expect(
        dropPlace(nodes, ['d'], over('a', 13 / 26), steady, {
          previous: { id: 'w2', position: 'inside' },
        }),
      ).toEqual({ id: 'a', position: 'inside' });
    });

    it('holds across the border between two rows', () => {
      const nodes = sample();
      const previous = { id: 'a', position: 'after' } as const;
      // 2 px into b's top: still after a.
      expect(dropPlace(nodes, ['d'], over('b', 2 / 26), steady, { previous })).toEqual(previous);
      // 6 px into b: before b.
      expect(dropPlace(nodes, ['d'], over('b', 6 / 26), steady, { previous })).toEqual({
        id: 'b',
        position: 'before',
      });
      // And upwards: 2 px into a's bottom from before b.
      const before = { id: 'b', position: 'before' } as const;
      expect(dropPlace(nodes, ['d'], over('a', 24 / 26), steady, { previous: before })).toEqual(
        before,
      );
    });

    it('holds the level a few pixels left or right', () => {
      const nodes = sample();
      const both = aids({ steady: STEADY_PX, byLevel: true });
      const previous = { id: 'b2', position: 'after' } as const;
      // The border is at dx 1 (17 px): 2 px left of it still holds b2's level.
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 1 - 2 / 17), both, { previous })).toEqual(
        previous,
      );
      expect(dropPlace(nodes, ['d'], over('b2', 0.9, 1 - 6 / 17), both, { previous })).toEqual({
        id: 'b',
        position: 'after',
      });
    });
  });

  it('a whole section gets no helps: its mark shows where it lands', () => {
    const nodes = sample();
    const all = aids({ zones: 'thirds', gap: true, byLevel: true });
    for (const ratio of [0.1, 0.5, 0.9]) {
      expect(dropPlace(nodes, ['s'], over('w2', ratio, -3), all)).toEqual(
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

describe('faintTier', () => {
  it('fades with the distance and stops after the chosen number of rows', () => {
    expect(faintTier('off', 0)).toBeUndefined();
    expect(faintTier('one', 0)).toEqual({ opacity: 1, frames: true });
    expect(faintTier('one', 1)?.opacity).toBeLessThan(1);
    expect(faintTier('one', 2)).toBeUndefined();
    expect(faintTier('two', -2)?.opacity).toBeLessThan(faintTier('two', 1)!.opacity);
    expect(faintTier('two', 3)).toBeUndefined();
    expect(faintTier('three', 3)).toEqual({ opacity: FAINTEST, frames: true });
    expect(faintTier('three', 4)).toBeUndefined();
  });

  it('the previews show no faint places', () => {
    for (const shown of ['preview', 'placeholder'] as const) {
      expect(previewShown(shown)).toBe(true);
      expect(faintTier(shown, 0)).toBeUndefined();
      expect(faintPlaces(shown, 0, { before: true, inside: true, after: true })).toBeUndefined();
    }
  });

  it('only the two previews put a row in where the entries land', () => {
    for (const shown of ['off', 'one', 'two', 'three', 'threeLines'] as const) {
      expect(previewShown(shown)).toBe(false);
    }
  });

  it('three with lines only: the outer rows show no frames', () => {
    expect(faintTier('threeLines', 0)?.frames).toBe(true);
    expect(faintTier('threeLines', -1)?.frames).toBe(true);
    expect(faintTier('threeLines', 2)?.frames).toBe(false);
    expect(faintTier('threeLines', -3)).toEqual({ opacity: FAINTEST, frames: false });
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
    expect(OPEN_ON_REST_MS.medium).toBe(700);
  });
});

it('depthOf: 1 on the top level, 0 for the root', () => {
  const nodes = sample();
  expect(depthOf(nodes, 'w1')).toBe(1);
  expect(depthOf(nodes, 'b1')).toBe(3);
  expect(depthOf(nodes, 'root')).toBe(0);
  expect(depthOf(nodes, 'gone')).toBe(0);
});

describe('faintPlaces', () => {
  const all = { before: true, inside: true, after: true };

  it('a frame for into, a line above for before, and below the last row of the range', () => {
    expect(faintPlaces('one', 0, all)).toEqual({
      opacity: 1,
      frame: true,
      lineAbove: true,
      lineBelow: false,
    });
    expect(faintPlaces('one', 1, all)).toMatchObject({ lineAbove: true, lineBelow: true });
    // Above the pointer, the first row of the range has no line below.
    expect(faintPlaces('one', -1, all)?.lineBelow).toBe(false);
    expect(faintPlaces('one', 2, all)).toBeUndefined();
    expect(faintPlaces('off', 0, all)).toBeUndefined();
  });

  it('only what the row offers; nothing for a row that takes nothing', () => {
    expect(faintPlaces('two', 0, { before: false, inside: true, after: false })).toEqual({
      opacity: 1,
      frame: true,
      lineAbove: false,
      lineBelow: false,
    });
    expect(faintPlaces('two', 0, { before: false, inside: false, after: false })).toBeUndefined();
    // Lines only for the outer rows of 1.4.
    expect(faintPlaces('threeLines', 2, all)?.frame).toBe(false);
    expect(faintPlaces('threeLines', 2, { ...all, before: false })).toBeUndefined();
  });
});
