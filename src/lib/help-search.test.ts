import { describe, expect, it } from 'vitest';
import { findInHelp, stepMatch, termRanges, type HelpBlock } from './help-search';

const blocks: HelpBlock[] = [
  { part: 'states', text: 'Open, saved, archived' },
  { part: 'states', text: 'Closed windows go to the archive.' },
  { part: 'search', text: 'Search' },
  { part: 'search', text: 'Ctrl+F goes to the search.' },
  { part: 'copy', text: 'Copy and paste' },
  { part: 'copy', text: 'Ctrl+C copies the selected entries.' },
];

describe('findInHelp', () => {
  it('finds the lines that hold every word, in any case, and their parts in order', () => {
    expect(findInHelp(blocks, 'ARCHIVE')).toEqual({
      terms: ['archive'],
      matches: [0, 1],
      parts: ['states'],
    });
    expect(findInHelp(blocks, 'ctrl the')).toEqual({
      terms: ['ctrl', 'the'],
      matches: [3, 5],
      parts: ['search', 'copy'],
    });
  });

  it('a line needs every word: words spread over two lines are no match', () => {
    expect(findInHelp(blocks, 'archive search').matches).toEqual([]);
    expect(findInHelp(blocks, 'archive search').parts).toEqual([]);
  });

  it('nothing searched: no match, every part shown', () => {
    for (const query of ['', '   ']) {
      expect(findInHelp(blocks, query)).toEqual({
        terms: [],
        matches: [],
        parts: ['states', 'search', 'copy'],
      });
    }
  });

  it('no lines: nothing found', () => {
    expect(findInHelp([], 'x')).toEqual({ terms: ['x'], matches: [], parts: [] });
  });
});

describe('stepMatch', () => {
  it('goes on and back around the ends', () => {
    expect(stepMatch(0, 3, 1)).toBe(1);
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
    expect(stepMatch(1, 3, -1)).toBe(0);
  });

  it('starts at the first or the last when none is current, or the current is gone', () => {
    expect(stepMatch(undefined, 3, 1)).toBe(0);
    expect(stepMatch(undefined, 3, -1)).toBe(2);
    expect(stepMatch(5, 3, 1)).toBe(0);
    expect(stepMatch(-1, 3, -1)).toBe(2);
  });

  it('no matches: none', () => {
    expect(stepMatch(undefined, 0, 1)).toBeUndefined();
    expect(stepMatch(0, 0, -1)).toBeUndefined();
  });
});

describe('termRanges', () => {
  it('finds every place of every word, in any case, in order', () => {
    expect(termRanges('Tab and TAB and tab', ['tab'])).toEqual([
      [0, 3],
      [8, 11],
      [16, 19],
    ]);
    expect(termRanges('Copy and paste', ['paste', 'copy'])).toEqual([
      [0, 4],
      [9, 14],
    ]);
  });

  it('joins places that overlap or touch', () => {
    expect(termRanges('archived', ['arch', 'chive'])).toEqual([[0, 7]]);
    expect(termRanges('aaaa', ['aa'])).toEqual([[0, 4]]);
    expect(termRanges('abcd', ['ab', 'cd'])).toEqual([[0, 4]]);
  });

  it('nothing for no words, an empty word or a word not there', () => {
    expect(termRanges('text', [])).toEqual([]);
    expect(termRanges('text', [''])).toEqual([]);
    expect(termRanges('text', ['other'])).toEqual([]);
  });

  it('nothing where lowering changes the length, so no place is off', () => {
    expect('İ'.toLocaleLowerCase().length).not.toBe(1);
    expect(termRanges('İstanbul', ['stanbul'])).toEqual([]);
  });
});
