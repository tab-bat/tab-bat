import { describe, expect, it } from 'vitest';
import { isOpenedPrivately, matchOpened, openedPrivately } from './opened-privately';
import type { TabNode } from './types';

const entry = (id: string, url: string): TabNode => ({
  id,
  type: 'tab',
  parentId: 'w',
  children: [],
  chromeTabId: null,
  url,
  title: id,
  pinned: false,
  active: false,
});
const A = 'https://example.com/a';
const B = 'https://example.com/b';

describe('openedPrivately', () => {
  it('pairs entries and tabs in order, without an address in what is kept', () => {
    const opened = openedPrivately([entry('a', A), entry('b', B)], [{ id: 1 }, { id: 2 }]);
    expect(opened.map(({ id, tabId }) => [id, tabId])).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
    expect(JSON.stringify(opened)).not.toContain('example');
    expect(opened.every(isOpenedPrivately)).toBe(true);
  });

  it('knows of none when the browser does not name one tab for each', () => {
    const entries = [entry('a', A), entry('b', B)];
    expect(openedPrivately(entries, [{ id: 1 }])).toEqual([]);
    expect(openedPrivately(entries, undefined)).toEqual([]);
    // A tab without an id: only that entry is not known.
    expect(openedPrivately(entries, [{}, { id: 2 }]).map(({ id }) => id)).toEqual(['b']);
  });
});

describe('isOpenedPrivately', () => {
  it.each([
    null,
    'a',
    ['a', 1],
    { id: '', tabId: 1, print: 'x' },
    { id: 'a', tabId: '1', print: 'x' },
    { id: 'a', tabId: 1.5, print: 'x' },
    { id: 'a', tabId: 1 },
  ])('refuses %j', (value) => expect(isOpenedPrivately(value)).toBe(false));
});

describe('matchOpened', () => {
  const opened = openedPrivately([entry('a', A), entry('b', B)], [{ id: 1 }, { id: 2 }]);

  it('the tab an entry opened as comes before one of the same address', () => {
    // Tab 1 went on to b, a new tab shows a.
    const { entryOf, gone } = matchOpened(
      [entry('a', A), entry('b', B)],
      [
        { id: 9, url: A },
        { id: 1, url: B },
        { id: 2, url: B },
      ],
      opened,
    );
    expect([...entryOf]).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    expect(gone).toEqual([]);
  });

  it('a page closed and opened again there is its entry, before a twin that did not open', () => {
    const { entryOf, gone } = matchOpened(
      [entry('twin', A), entry('a', A), entry('b', B)],
      [
        { id: 9, url: A },
        { id: 2, url: B },
      ],
      opened,
    );
    expect(entryOf.get(9)).toBe('a');
    expect(gone).toEqual([]);
  });
});
