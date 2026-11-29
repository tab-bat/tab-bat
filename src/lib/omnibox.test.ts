import { describe, expect, it } from 'vitest';
import { escapeXml, freshSearch, omniboxHits, omniboxSuggestion, pickedNode } from './omnibox';
import { TestTree, listId } from './tree/test-tree';
import { PRIVATE_LIST } from './tree/types';

const labels = { open: 'open', saved: 'saved', window: 'window' };

/** w1 open "Trip" with an open and a saved tab; w2 in a private list; an archived window. */
function sample() {
  const t = new TestTree();
  t.window('w1', { chromeWindowId: 1, name: 'Trip' });
  t.tab('a', 'w1', { title: 'Train to Rome', url: 'https://rail.example/rome', chromeTabId: 10 });
  t.tab('b', 'w1', { title: 'Hotel Rome', url: 'https://hotel.example/' });
  t.window('w2', { listId: listId('secret') });
  t.tab('c', 'w2', { title: 'Rome secret', url: 'https://x.example/' });
  t.window('p', { listId: PRIVATE_LIST, chromeWindowId: 2 });
  t.tab('d', 'p', { title: 'Rome private', url: 'https://y.example/', chromeTabId: 20 });
  t.window('old', { archivedAt: 1 });
  t.tab('e', 'old', { title: 'Rome old', url: 'https://z.example/' });
  return t.nodes;
}
const notPrivate = (listId: string) => listId !== 'secret' && listId !== PRIVATE_LIST;

describe('the search from the address bar', () => {
  it('finds tabs and windows, not in private lists or windows, not in the archive', () => {
    const hits = omniboxHits(sample(), 'rome', notPrivate);
    expect(hits.map((hit) => hit.nodeId).sort()).toEqual(['a', 'b']);
    expect(hits.find((hit) => hit.nodeId === 'a')).toMatchObject({ kind: 'tab', open: true });
    expect(omniboxHits(sample(), 'trip', notPrivate)).toEqual([
      { nodeId: 'w1', kind: 'window', title: 'Trip', open: true },
    ]);
  });

  it('nothing for an empty query, and no more than the limit', () => {
    expect(omniboxHits(sample(), '  ', () => true)).toEqual([]);
    expect(omniboxHits(sample(), 'rome', () => true, 1)).toHaveLength(1);
  });

  it('a suggestion carries the node, and comes back from what the browser hands over', () => {
    const [hit] = omniboxHits(sample(), 'hotel', notPrivate);
    const chrome = omniboxSuggestion(hit!, { markup: true, labels });
    expect(chrome.description).toBe(
      'Hotel Rome <dim>(saved)</dim> <url>https://hotel.example/</url>',
    );
    expect(pickedNode(chrome.content)).toBe('b');
    const firefox = omniboxSuggestion(hit!, { markup: false, labels });
    expect(firefox.description).toBe('Hotel Rome – saved – https://hotel.example/');
    expect(pickedNode('hotel rome')).toBeUndefined();
  });

  it('Chrome reads the description as XML', () => {
    expect(escapeXml(`a<b>&"c'`)).toBe('a&#60;b&#62;&#38;&#34;c&#39;');
  });

  // XML forbids these, even as references; one title with them and Chrome refuses every
  // suggestion.
  it('characters XML does not allow become spaces; tabs, line breaks and emoji stay', () => {
    expect(escapeXml('a\u0000b\u0007c\u001Fd\u000Be\uFFFFf')).toBe('a b c d e f');
    expect(escapeXml('a\uD800b\uDC00c')).toBe('a b c');
    expect(escapeXml('a\tb\nc\rd 🦇')).toBe('a\tb\nc\rd 🦇');
  });

  it('a request to search in the tree counts only for a while', () => {
    expect(freshSearch({ query: 'rome', at: 0 }, 1000)).toBe(true);
    expect(freshSearch({ query: 'rome', at: 0 }, 60_000)).toBe(false);
    expect(freshSearch({ query: ' ', at: 0 }, 0)).toBe(false);
    expect(freshSearch(null, 0)).toBe(false);
  });

  it('the request is kept in memory only, never on disk', async () => {
    const { fakeBrowser } = await import('wxt/testing/fake-browser');
    const { searchRequestSetting } = await import('./omnibox');
    fakeBrowser.reset();
    await searchRequestSetting.setValue({ query: 'typed in a private window', at: 1 });
    expect(await fakeBrowser.storage.local.get(null)).toEqual({});
    expect(await fakeBrowser.storage.session.get('searchRequest')).toEqual({
      searchRequest: { query: 'typed in a private window', at: 1 },
    });
  });
});
