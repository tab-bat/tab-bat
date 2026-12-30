/**
 * The history of undo and redo as the views show it: per step its label, when it was made
 * and the private lists taking it back would take entries out of. No node, title or address
 * beyond the label, which the Undo button's tooltip shows as well.
 */
import type { ListId } from './tree/types';

/** One step of the history, as the background tells the views. */
export interface HistoryStep {
  /** Names the step (random): the same while steps come and go before it. */
  id: string;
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

/**
 * The two histories: one of the private windows, and the normal one for everything else, also
 * for private lists and for what goes between the private windows and a list.
 */
export type HistoryArea = 'normal' | 'private';
export const HISTORY_AREAS = ['normal', 'private'] as const;

/** Undo and redo of both histories. */
export type UndoHistories = Record<HistoryArea, UndoHistory>;

/** The history a view's message means; anything unknown is the normal one. */
export const areaMeant = (area: unknown): HistoryArea =>
  area === 'private' ? 'private' : 'normal';

/** At most this many steps per stack: undo and redo each, of each history. */
export const UNDO_STEPS_KEPT = 30;

export const NO_HISTORY: UndoHistory = { undo: [], redo: [] };

/** How many steps a history has, those to redo too. */
export const stepCount = ({ undo, redo }: UndoHistory): number => undo.length + redo.length;

/**
 * The steps of a stack as the views get them: the one taken next first. `leaves` gives what
 * taking a step back would leave (see `privateListsUndoLeaves`).
 */
export function historyOf<S extends { id: string; label: string; at: number }>(
  steps: readonly S[],
  leaves: (step: S) => ListId[],
): HistoryStep[] {
  return [...steps].reverse().map((step) => {
    const left = leaves(step);
    return {
      id: step.id,
      label: step.label,
      at: step.at,
      ...(left.length > 0 ? { leaves: left } : {}),
    };
  });
}

/**
 * The private lists that taking back the first `count` steps leaves, each once: one question
 * for all of them. The background asks each step again as it comes to it.
 */
export function leavesUpTo(steps: readonly HistoryStep[], count: number): ListId[] {
  return [...new Set(steps.slice(0, count).flatMap((step) => step.leaves ?? []))];
}

/** One row of the history's menu: a step, or the line between undo and redo. */
export type HistoryRow = StepRow | { kind: 'now' };

/** A step's row: a click on it takes back its side's steps up to it, `count` by now. */
export interface StepRow {
  kind: 'undo' | 'redo';
  step: HistoryStep;
  count: number;
}

/**
 * The rows of the menu, top to bottom, as a timeline: the steps to undo, the oldest first and
 * the one undo takes next last, right above the line "Now"; below it the steps to redo, the
 * one redo takes next first. So what Ctrl+Z and Ctrl+Y would do stands next to the line. `count` is how many steps a
 * click on the row takes back: every step of its side from the one taken next up to and
 * including it.
 */
export function historyRows(history: UndoHistory): HistoryRow[] {
  const side = (kind: StepRow['kind'], steps: readonly HistoryStep[]): StepRow[] =>
    steps.map((step, i) => ({ kind, step, count: i + 1 }));
  return [...side('undo', history.undo).reverse(), { kind: 'now' }, ...side('redo', history.redo)];
}
