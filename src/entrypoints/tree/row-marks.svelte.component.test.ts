/**
 * The marks of the rows: a change of the view's selection, focus and their like is told to
 * the rows it concerns only. Run with Svelte's browser code: effects do not run otherwise.
 */
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { followMarks, MARKS, oneKey, RowIndex, type RowMarks } from './row-marks.svelte';

/** Counts how often a reader of one mark of one row runs. */
function reader(index: RowIndex<string>, key: string, mark: keyof RowMarks) {
  const watched = index.watch(key);
  const seen: boolean[] = [];
  const end = $effect.root(() => {
    $effect(() => {
      seen.push(watched.marks[mark]);
    });
  });
  flushSync();
  return {
    seen,
    stop: () => {
      end();
      watched.stop();
    },
  };
}

describe('the marks of the rows', () => {
  it('tells a change only to the rows whose answer changed', () => {
    const index = new RowIndex<string>();
    const rows = ['a', 'b', 'c'].map((key) => reader(index, key, 'focused'));
    index.set('focused', ['a']);
    flushSync();
    index.set('focused', ['b']);
    flushSync();
    // The same again: nobody is told.
    index.set('focused', ['b']);
    flushSync();
    expect(rows.map((row) => row.seen)).toEqual([[false, true, false], [false, true], [false]]);
    rows.forEach((row) => row.stop());
  });

  it('keeps the marks apart', () => {
    const index = new RowIndex<string>();
    const selected = reader(index, 'a', 'selected');
    index.set('dragged', ['a']);
    index.set('tabStop', ['a']);
    flushSync();
    expect(selected.seen).toEqual([false]);
    const { marks, stop } = index.watch('a');
    expect(MARKS.filter((mark) => marks[mark])).toEqual(['tabStop', 'dragged']);
    stop();
    selected.stop();
  });

  it('a row that comes later starts with what holds now', () => {
    const index = new RowIndex<string>();
    index.set('selected', ['a', 'b']);
    index.set('menuTarget', ['b']);
    const a = index.watch('a');
    const b = index.watch('b');
    const c = index.watch('c');
    expect([a.marks.selected, a.marks.menuTarget]).toEqual([true, false]);
    expect([b.marks.selected, b.marks.menuTarget]).toEqual([true, true]);
    expect([c.marks.selected, c.marks.menuTarget]).toEqual([false, false]);
    for (const row of [a, b, c]) row.stop();
  });

  it('two readers of a row share its marks; the row is forgotten after the last', () => {
    const index = new RowIndex<string>();
    const first = index.watch('a');
    const second = index.watch('a');
    expect(second.marks).toBe(first.marks);
    expect(index.size).toBe(1);
    first.stop();
    // Stopping twice counts once.
    first.stop();
    expect(index.size).toBe(1);
    index.set('selected', ['a']);
    expect(second.marks.selected).toBe(true);
    second.stop();
    expect(index.size).toBe(0);
    // Still marked for a row that comes back (undo brings an entry back with its id).
    const again = index.watch('a');
    expect(again.marks).not.toBe(first.marks);
    expect(again.marks.selected).toBe(true);
    again.stop();
  });

  it('a reader that stops late does not take the row of a newer reader with it', () => {
    const index = new RowIndex<string>();
    const old = index.watch('a');
    const newer = index.watch('a');
    old.stop();
    index.set('focused', ['a']);
    expect(newer.marks.focused).toBe(true);
    newer.stop();
  });

  it('follows the values of the view', () => {
    const index = new RowIndex<string>();
    let focus = $state<string | undefined>('a');
    let chosen = $state<string[]>([]);
    const end = followMarks(index, {
      selected: () => chosen,
      focused: () => oneKey(focus),
      tabStop: () => [],
      menuTarget: () => [],
      dragged: () => [],
      dropTarget: () => [],
      currentHit: () => [],
      renaming: () => [],
    });
    const a = reader(index, 'a', 'focused');
    const b = reader(index, 'b', 'selected');
    expect(a.seen).toEqual([true]);
    focus = undefined;
    chosen = ['b', 'c'];
    flushSync();
    expect(a.seen).toEqual([true, false]);
    expect(b.seen).toEqual([false, true]);
    end();
    focus = 'a';
    flushSync();
    expect(a.seen).toEqual([true, false]);
    a.stop();
    b.stop();
  });
});
