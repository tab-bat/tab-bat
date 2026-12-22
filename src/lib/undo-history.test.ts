import { describe, expect, it } from 'vitest';
import help from './i18n/messages/help';
import { textsIn } from './i18n/define';
import { fairIn, HOSTILE } from './test/hostile';
import { listId } from './tree/test-tree';
import {
  historyOf,
  historyRows,
  leavesUpTo,
  PRIVATE_STEPS_KEPT,
  stepCount,
  UNDO_STEPS_KEPT,
  type HistoryStep,
} from './undo-history';

const VAULT = listId('vault');
const DIARY = listId('diary');

describe('the undo history', () => {
  it('keeps the number of steps the help texts name', () => {
    for (const language of ['en', 'de'] as const) {
      const text = JSON.stringify(textsIn(help, language).undoText);
      expect(text).toMatch(new RegExp(`(last|letzten) ${UNDO_STEPS_KEPT} (steps|Schritte)`));
      expect(text).toMatch(new RegExp(`(have|es) ${PRIVATE_STEPS_KEPT} (of their own|eigene)`));
    }
  });

  it('gives a stack the next step first, with leaves only where there are some', () => {
    const steps = [
      { label: 'old', at: 1, secret: 'x' },
      { label: 'new', at: 2, secret: 'y' },
    ];
    expect(historyOf(steps, (step) => (step.label === 'old' ? [VAULT] : []))).toEqual([
      { label: 'new', at: 2 },
      { label: 'old', at: 1, leaves: [VAULT] },
    ]);
    // The stack itself stays in its order.
    expect(steps.map((s) => s.label)).toEqual(['old', 'new']);
  });

  it('asks once for the lists of every step taken back, each list once', () => {
    const steps: HistoryStep[] = [
      { label: 'a', at: 3 },
      { label: 'b', at: 2, leaves: [VAULT] },
      { label: 'c', at: 1, leaves: [VAULT, DIARY] },
    ];
    expect(leavesUpTo(steps, 1)).toEqual([]);
    expect(leavesUpTo(steps, 2)).toEqual([VAULT]);
    expect(leavesUpTo(steps, 3)).toEqual([VAULT, DIARY]);
    expect(leavesUpTo(steps, 10)).toEqual([VAULT, DIARY]);
  });

  it('rows as a timeline: undo oldest first, the line, redo next first, each with how many it takes', () => {
    const rows = historyRows({
      undo: [
        { label: 'u1', at: 3 },
        { label: 'u2', at: 2 },
      ],
      redo: [{ label: 'r1', at: 4 }],
    });
    expect(
      rows.map((row) => (row.kind === 'now' ? 'now' : `${row.step.label}:${row.count}`)),
    ).toEqual(['u2:2', 'u1:1', 'now', 'r1:1']);
    expect(historyRows({ undo: [], redo: [] })).toEqual([{ kind: 'now' }]);
  });

  it('keys each row by its step, the same while newer steps come; two alike apart', () => {
    const keysOf = (undo: HistoryStep[]) =>
      historyRows({ undo, redo: [] }).flatMap((row) => (row.kind === 'now' ? [] : [row.key]));
    const older = [
      { label: 'Rename', at: 5 },
      { label: 'Rename', at: 5 },
      { label: 'Import', at: 2 },
    ];
    const before = keysOf(older);
    expect(new Set(before).size).toBe(3);
    // A step arrives (as the next to undo): the rows that were there keep their keys.
    const after = keysOf([{ label: 'Rename', at: 5 }, ...older]);
    expect(after.slice(0, 3)).toEqual(before);
    expect(new Set(after).size).toBe(4);
  });

  it('a count from a view: a whole number from 1 to the steps kept, else 1', () => {
    expect(stepCount(3, 30)).toBe(3);
    expect(stepCount(30, 30)).toBe(30);
    expect(stepCount(31, 30)).toBe(1);
    for (const value of [undefined, 0, -1, 2.5, '3', Number.NaN, Infinity]) {
      expect(stepCount(value, 30)).toBe(1);
    }
    for (const hostile of HOSTILE) {
      const count = stepCount(hostile.value, 30);
      expect(Number.isSafeInteger(count) && count >= 1 && count <= 30, hostile.name).toBe(true);
      if (!fairIn(hostile, ['count'])) expect(count, hostile.name).toBe(1);
    }
  });
});
