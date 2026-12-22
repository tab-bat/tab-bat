/**
 * The history of undo and redo as the views show it: per step its label, when it was made
 * and the private lists taking it back would take entries out of. No node, title or address
 * beyond the label, which the Undo button's tooltip shows as well.
 */
import type { ListId } from './tree/types';

/** One step of the history, as the background tells the views. */
export interface HistoryStep {
  label: string;
  /** When the step was made (an undo: when it was taken back), in milliseconds. */
  at: number;
  /** The private lists taking it back would take entries out of; left out when none. */
  leaves?: ListId[];
}

/** Undo and redo of the history, each with the step it takes next first. */
export interface UndoHistory {
  undo: HistoryStep[];
  redo: HistoryStep[];
}

/** At most this many steps per stack, undo and redo each. */
export const UNDO_STEPS_KEPT = 30;

/**
 * Steps only about the private windows count for themselves, with this limit: they do not push
 * out the normal ones, nor the other way round.
 */
export const PRIVATE_STEPS_KEPT = 30;

/** The most steps a stack can hold. */
export const MOST_STEPS = UNDO_STEPS_KEPT + PRIVATE_STEPS_KEPT;

export const NO_HISTORY: UndoHistory = { undo: [], redo: [] };

/**
 * The steps of a stack as the views get them: the one taken next first. `leaves` gives what
 * taking a step back would leave (see `privateListsUndoLeaves`).
 */
export function historyOf<S extends { label: string; at: number }>(
  steps: readonly S[],
  leaves: (step: S) => ListId[],
): HistoryStep[] {
  return [...steps].reverse().map((step) => {
    const left = leaves(step);
    return { label: step.label, at: step.at, ...(left.length > 0 ? { leaves: left } : {}) };
  });
}

/**
 * The private lists that taking back the first `count` steps leaves, each once: one question
 * for all of them. The background asks each step again as it comes to it.
 */
export function leavesUpTo(steps: readonly HistoryStep[], count: number): ListId[] {
  return [...new Set(steps.slice(0, count).flatMap((step) => step.leaves ?? []))];
}

/**
 * How many steps a view asks to take back at once, from its message: a whole number from 1
 * to `max` (the steps kept); anything else is 1, the step the button takes.
 */
export function stepCount(value: unknown, max: number): number {
  return Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= max
    ? (value as number)
    : 1;
}

/** One row of the history's menu: a step, or the line between undo and redo. */
export type HistoryRow = StepRow | { kind: 'now' };

/** A step's row: a click on it takes back `count` steps of its side. */
export interface StepRow {
  kind: 'undo' | 'redo';
  step: HistoryStep;
  count: number;
  /**
   * The step's own key, the same while steps come and go before it: the row (and the focus
   * or pointer on it) stays with its step, its `count` follows. Its time and label, with how
   * many steps of the same time and label are older (one stack, unique within it).
   */
  key: string;
}

/** The keys of a stack's steps (the one taken next first), counted from the oldest. */
function stepKeys(steps: readonly HistoryStep[]): string[] {
  const seen = new Map<string, number>();
  return [...steps]
    .reverse()
    .map((step) => {
      const base = `${step.at}\u0000${step.label}`;
      const older = seen.get(base) ?? 0;
      seen.set(base, older + 1);
      return `${base}\u0000${older}`;
    })
    .reverse();
}

/**
 * The rows of the menu, top to bottom, as a timeline: the steps to undo, the oldest first and
 * the one undo takes next last, right above the line "Now"; below it the steps to redo, the
 * one redo takes next first. So what Ctrl+Z and Ctrl+Y would do stands next to the line. `count` is how many steps a
 * click on the row takes back: every step of its side from the one taken next up to and
 * including it.
 */
export function historyRows(history: UndoHistory): HistoryRow[] {
  const side = (kind: StepRow['kind'], steps: readonly HistoryStep[]): StepRow[] => {
    const keys = stepKeys(steps);
    return steps.map((step, i) => ({ kind, step, count: i + 1, key: keys[i]! }));
  };
  return [...side('undo', history.undo).reverse(), { kind: 'now' }, ...side('redo', history.redo)];
}
