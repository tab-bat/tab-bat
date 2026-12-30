import { describe, expect, it } from 'vitest';
import { entriesIn, newEntriesType } from './entry-drag';

describe('the mark of dragged entries', () => {
  it('tells the own view from others, and entries from anything else', () => {
    const own = newEntriesType();
    const other = newEntriesType();
    expect(other).not.toBe(own);
    // The browser keeps types in small letters.
    expect(own).toBe(own.toLowerCase());
    expect(entriesIn(['text/plain', own], own)).toBe('here');
    expect(entriesIn(['text/plain', other], own)).toBe('otherView');
    expect(entriesIn(['text/plain', 'text/uri-list', 'text/html'], own)).toBeUndefined();
    expect(entriesIn(['Files'], own)).toBeUndefined();
    expect(entriesIn([], own)).toBeUndefined();
    expect(entriesIn(undefined, own)).toBeUndefined();
  });
});
