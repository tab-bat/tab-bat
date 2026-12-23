import { describe, expect, it } from 'vitest';
import help from './i18n/messages/help';
import { textsIn } from './i18n/define';
import { listId } from './tree/test-tree';
import {
  historyOf,
  historyRows,
  leavesUpTo,
  PRIVATE_STEPS_KEPT,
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
      { id: 'old', label: 'old', at: 1, secret: 'x' },
      { id: 'new', label: 'new', at: 2, secret: 'y' },
    ];
    expect(historyOf(steps, (step) => (step.label === 'old' ? [VAULT] : []))).toEqual([
      { id: 'new', label: 'new', at: 2 },
      { id: 'old', label: 'old', at: 1, leaves: [VAULT] },
    ]);
    // The stack itself stays in its order.
    expect(steps.map((s) => s.label)).toEqual(['old', 'new']);
  });

  it('asks once for the lists of every step taken back, each list once', () => {
    const steps: HistoryStep[] = [
      { id: 'a', label: 'a', at: 3 },
      { id: 'b', label: 'b', at: 2, leaves: [VAULT] },
      { id: 'c', label: 'c', at: 1, leaves: [VAULT, DIARY] },
    ];
    expect(leavesUpTo(steps, 1)).toEqual([]);
    expect(leavesUpTo(steps, 2)).toEqual([VAULT]);
    expect(leavesUpTo(steps, 3)).toEqual([VAULT, DIARY]);
    expect(leavesUpTo(steps, 10)).toEqual([VAULT, DIARY]);
  });

  it('rows as a timeline: undo oldest first, the line, redo next first, each with how many it takes', () => {
    const rows = historyRows({
      undo: [
        { id: 'u1', label: 'u1', at: 3 },
        { id: 'u2', label: 'u2', at: 2 },
      ],
      redo: [{ id: 'r1', label: 'r1', at: 4 }],
    });
    expect(
      rows.map((row) => (row.kind === 'now' ? 'now' : `${row.step.label}:${row.count}`)),
    ).toEqual(['u2:2', 'u1:1', 'now', 'r1:1']);
    expect(historyRows({ undo: [], redo: [] })).toEqual([{ kind: 'now' }]);
  });
});
