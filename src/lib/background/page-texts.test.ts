import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPageTexts, loadPageTexts, savePageText } from '../page-text';
import { listId, TestTree } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { PRIVATE_LIST, type ListId } from '../tree/types';
import { inPrivateList } from './diagnostics-file';
import { createPageTexts } from './page-texts';

const SECRET = listId('secret');
const NORMAL = 'https://example.com/normal';
const BOTH = 'https://example.com/both';
const HIDDEN = 'https://example.com/hidden';

/**
 * A normal window (tab 10, and tab 11 at an address a private list holds too), a window of
 * a private list that opens in normal windows (tabs 20 and 21) and a private window (30).
 */
function world({ on = true, text = 'what the page says' } = {}) {
  const made = new TestTree();
  made.window('w', { chromeWindowId: 1 });
  made.tab('n', 'w', { chromeTabId: 10, url: NORMAL });
  made.tab('nb', 'w', { chromeTabId: 11, url: BOTH });
  made.window('s', { chromeWindowId: 2, listId: SECRET });
  made.tab('h', 's', { chromeTabId: 20, url: HIDDEN });
  made.tab('hb', 's', { chromeTabId: 21, url: BOTH });
  made.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
  made.tab('pt', 'p', { chromeTabId: 30, url: 'https://example.com/private' });
  const tree = Tree.fromNodes(made.nodes.values());
  const state = { on, started: true, privateLists: new Set<ListId>([PRIVATE_LIST, SECRET]) };
  const extracted: number[] = [];
  /** Runs while the browser reads the page. */
  const during = { extract: () => undefined as void };
  const texts = createPageTexts({
    on: () => state.on,
    nodes: () => (state.started ? tree.all() : undefined),
    tabNode: (tabId) => [...tree.all()].find((n) => n.type === 'tab' && n.chromeTabId === tabId),
    isPrivate: (node) => inPrivateList(tree.map, (id) => state.privateLists.has(id))(node),
    extract: (tabId) => {
      extracted.push(tabId);
      during.extract();
      return Promise.resolve(text);
    },
  });
  return { texts, state, extracted, during, tree };
}

const stored = async () => [...(await loadPageTexts()).keys()].sort();

describe('the page texts in the background', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await clearPageTexts();
  });

  // Was a gap, closed in 0.48.19: only tabs of private windows were left out. The tabs of a
  // private list that opens in normal windows were read and their text kept, although
  // private data never reaches the page search.
  it('reads a tab of a normal list, never one of a private list or a private window', async () => {
    const w = world();
    await w.texts.read(10, NORMAL);
    await w.texts.read(20, HIDDEN);
    await w.texts.read(30, 'https://example.com/private');
    expect(w.extracted).toEqual([10]);
    expect(await stored()).toEqual([NORMAL]);
  });

  it('reads nothing while switched off, of a page that is no web page, or of a tab not known', async () => {
    const off = world({ on: false });
    await off.texts.read(10, NORMAL);
    const on = world();
    await on.texts.read(10, 'chrome://settings');
    await on.texts.read(10, undefined);
    // Not in the tree (yet): where it belongs is not known.
    await on.texts.read(99, NORMAL);
    expect([...off.extracted, ...on.extracted]).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it('keeps nothing when the browser gives no text', async () => {
    const w = world({ text: '' });
    await w.texts.read(10, NORMAL);
    expect(w.extracted).toEqual([10]);
    expect(await stored()).toEqual([]);
  });

  it('the list becomes private, or the search is switched off, while the page is read: nothing is kept', async () => {
    const w = world();
    w.state.privateLists.delete(SECRET);
    w.during.extract = () => void w.state.privateLists.add(SECRET);
    await w.texts.read(20, HIDDEN);
    expect(w.extracted).toEqual([20]);
    expect(await stored()).toEqual([]);
    w.during.extract = () => void (w.state.on = false);
    await w.texts.read(10, NORMAL);
    expect(await stored()).toEqual([]);
  });

  it('a list made private: what was kept for its pages goes, also at an address a normal list has', async () => {
    const w = world();
    for (const url of [NORMAL, BOTH, HIDDEN]) await savePageText(url, 'text');
    expect(await w.texts.dropPrivate()).toBe(2);
    expect(await stored()).toEqual([NORMAL]);
    // Nothing private kept: nothing to do.
    expect(await w.texts.dropPrivate()).toBe(0);
  });

  it('tidying up keeps the texts of pages in normal lists only', async () => {
    const w = world();
    for (const url of [NORMAL, BOTH, HIDDEN, 'https://example.com/gone']) {
      await savePageText(url, 'text');
    }
    expect(await w.texts.prune()).toBe(2);
    expect(await stored()).toEqual([BOTH, NORMAL]);
  });

  it('no private list: nothing is dropped', async () => {
    const w = world();
    w.state.privateLists.clear();
    await savePageText(HIDDEN, 'text');
    expect(await w.texts.dropPrivate()).toBe(0);
    expect(await stored()).toEqual([HIDDEN]);
  });

  it('before the tree is in use, or while switched off, nothing is dropped', async () => {
    await savePageText(HIDDEN, 'text');
    const early = world();
    early.state.started = false;
    expect(await early.texts.dropPrivate()).toBe(0);
    expect(await early.texts.prune()).toBe(0);
    const off = world({ on: false });
    expect(await off.texts.dropPrivate()).toBe(0);
    expect(await off.texts.prune()).toBe(0);
    expect(await stored()).toEqual([HIDDEN]);
  });

  it('the database fails: nothing is thrown, tried again later', async () => {
    const w = world();
    await savePageText(HIDDEN, 'text');
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('no database');
    });
    expect(await w.texts.dropPrivate()).toBe(0);
    expect(await w.texts.prune()).toBe(0);
    await w.texts.read(10, NORMAL);
    open.mockRestore();
    expect(await stored()).toEqual([HIDDEN]);
  });
});
