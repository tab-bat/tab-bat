/**
 * The badge on the toolbar icon, as one text: a "!" when saving fails (always) or when the
 * sync needs attention (if so set), otherwise the number of open tabs (if so set), otherwise
 * nothing. The badge holds one text, so the "!" wins. Pure; the background applies it
 * (`src/lib/background/toolbar-badge.ts`).
 */
import type { TreeNode } from './tree/types';

/** The red of a problem, with white text above 4.5:1. */
export const BADGE_PROBLEM_COLOR = '#c5221f';
/** A quiet grey for the count, with white text above 4.5:1. */
export const BADGE_COUNT_COLOR = '#5f6368';

export interface Badge {
  text: string;
  /** The background; none for an empty badge. */
  color?: string;
}

/** What the badge depends on; undefined: not read yet. */
export interface BadgeInputs {
  /** Saving fails now, or failed in a run that stopped before a view said so. */
  saveFailing: boolean;
  /** The sync needs attention (`syncNeedsAttention`). */
  syncProblem: boolean | undefined;
  /** The settings: a "!" for the sync, the number of open tabs. */
  showSync: boolean | undefined;
  showTabs: boolean | undefined;
  /** The open tabs Tab-Bat shows; undefined before the tree is loaded. */
  openTabs: number | undefined;
}

const PROBLEM: Badge = { text: '!', color: BADGE_PROBLEM_COLOR };
const NONE: Badge = { text: '' };

/**
 * The badge for these inputs, or undefined when what decides it is not known yet: then the
 * badge stays as it is rather than showing or clearing something it does not know.
 */
export function badgeOf(inputs: BadgeInputs): Badge | undefined {
  if (inputs.saveFailing) return PROBLEM;
  if (inputs.showSync === undefined) return undefined;
  if (inputs.showSync) {
    if (inputs.syncProblem === undefined) return undefined;
    if (inputs.syncProblem) return PROBLEM;
  }
  if (inputs.showTabs === undefined) return undefined;
  if (!inputs.showTabs) return NONE;
  if (inputs.openTabs === undefined) return undefined;
  return inputs.openTabs > 0
    ? { text: countText(inputs.openTabs), color: BADGE_COUNT_COLOR }
    : NONE;
}

/**
 * A count in the few characters a badge has room for: exact up to 999, then in thousands
 * ("1k" from 1000, "12k"), at most "99k+".
 */
export function countText(count: number): string {
  if (count < 1000) return String(Math.max(0, Math.floor(count)));
  const thousands = Math.floor(count / 1000);
  return thousands > 99 ? '99k+' : `${thousands}k`;
}

/**
 * The open tabs among the tree's entries. Tabs of private windows are among them only when
 * the browser lets Tab-Bat see those windows, that is when Tab-Bat shows them anyway.
 */
export function openTabCount(nodes: Iterable<TreeNode>): number {
  let count = 0;
  for (const node of nodes) if (node.type === 'tab' && node.chromeTabId !== null) count++;
  return count;
}
