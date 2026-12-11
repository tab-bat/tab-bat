/**
 * The labels of undo steps that name their entries: one name, or one name and how many more
 * ("Moved “Work” and 3 more"). Names of entries of lists kept private stay out of the
 * session's memory: a step carries the lists of the entries it names (`labelLists`), and
 * `undo-session.ts` keeps out every step naming one of them.
 */
import type { ListId } from './tree/types';

/** A name in a label is cut after this many characters; the history cuts it further. */
export const LABEL_NAME_MAX = 80;

/** A step's text with a name in it: the first entry's name, and how many more there are. */
export type NamedText = (name: string, more: number) => string;

/** The kinds of steps on a selection a view may ask the background to name (a batch). */
export const NAMED_STEPS = [
  'moved',
  'copied',
  'deleted',
  'closed',
  'closedOrDeleted',
  'opened',
  'merged',
  'flattened',
] as const;
export type NamedStep = (typeof NAMED_STEPS)[number];

export function isNamedStep(value: unknown): value is NamedStep {
  return (NAMED_STEPS as readonly unknown[]).includes(value);
}

/** A name for a label: on one line, without spaces around it, cut with "…" when long. */
export function shortName(name: string, max = LABEL_NAME_MAX): string {
  const line = name.replace(/\s+/g, ' ').trim();
  const chars = [...line];
  return chars.length <= max ? line : `${chars.slice(0, max - 1).join('')}…`;
}

/**
 * A step's label naming its entries: `text` with the first non-empty name and how many more
 * entries there are; without any name, `plain` (the step's label as before).
 */
export function namedLabel(text: NamedText, plain: string, names: readonly string[]): string {
  const index = names.findIndex((name) => shortName(name) !== '');
  if (index < 0) return plain;
  return text(shortName(names[index]!), names.length - 1);
}

/** The lists of the entries a label names, each once; left out when none. */
export function labelListsOf(lists: readonly ListId[]): { labelLists?: ListId[] } {
  const unique = [...new Set(lists)];
  return unique.length > 0 ? { labelLists: unique } : {};
}
