/**
 * The search in the help: which lines of the help hold the words, which parts to show,
 * where Enter goes next and which pieces of a text to mark. Pure functions; the help
 * dialog reads its lines from the page and applies the result.
 */
import { matcher } from './tree/smart-search';

/** A heading or a line of the help (an item, a paragraph, a table row), in its part. */
export interface HelpBlock {
  part: string;
  text: string;
}

export interface HelpFound {
  /** The words searched for, in lower case; none while nothing is searched. */
  terms: string[];
  /** The lines that hold every word, as indices into the lines, in their order. */
  matches: number[];
  /** The parts to show, in their order: those with a match, or all while nothing is searched. */
  parts: string[];
}

/**
 * The lines that hold every word of the query, as the tree's search without "own words"
 * finds them (`matcher`): a line matches when each word is in it, in any case.
 */
export function findInHelp(blocks: readonly HelpBlock[], query: string): HelpFound {
  const all = [...new Set(blocks.map((block) => block.part))];
  const { terms, scoreLower } = matcher(query);
  if (terms.length === 0) return { terms, matches: [], parts: all };
  const matches = blocks.flatMap((block, index) =>
    scoreLower(block.text.toLocaleLowerCase()) > 0 ? [index] : [],
  );
  const hit = new Set(matches.map((index) => blocks[index]!.part));
  return { terms, matches, parts: all.filter((part) => hit.has(part)) };
}

/**
 * The match Enter (`step` 1) or Shift+Enter (-1) goes to, from the current one, around the
 * ends; the first or the last when none is current; none when there are no matches.
 */
export function stepMatch(current: number | undefined, count: number, step: 1 | -1) {
  if (count === 0) return undefined;
  if (current === undefined || current < 0 || current >= count) return step > 0 ? 0 : count - 1;
  return (current + step + count) % count;
}

/**
 * Where the words are in a text, as [start, end) pairs in order, overlaps joined. None when
 * lowering the text changes its length (as for "İ"): the places would not fit the text.
 */
export function termRanges(text: string, terms: readonly string[]): [number, number][] {
  const lower = text.toLocaleLowerCase();
  if (lower.length !== text.length) return [];
  const found: [number, number][] = [];
  for (const term of terms) {
    if (!term) continue;
    for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + 1)) {
      found.push([at, at + term.length]);
    }
  }
  return joinRanges(found);
}

/** [start, end) pairs in order, those that overlap or touch joined to one. */
export function joinRanges(ranges: readonly [number, number][]): [number, number][] {
  const sorted = ranges.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  const joined: [number, number][] = [];
  for (const range of sorted) {
    const last = joined.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else joined.push([...range]);
  }
  return joined;
}
