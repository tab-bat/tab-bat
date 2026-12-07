/**
 * The sticky window head: which window it names for the rows at the edge under it. The tree
 * is a virtual list; here its items are plain elements at places the test sets.
 */
import { render } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { TestTree } from '@/lib/tree/test-tree';
import { WINDOW_HEAD_HEIGHT } from '@/lib/tree/scroll-position';
import { connectedView } from '@/test/view';
import StickyWindow from './StickyWindow.svelte';

/** The height of the bar above the list. */
const TOP = 40;
const ROW = 24;

/** An item of the list: a row of an entry (`flat`), a list's head or a gap. */
interface Item {
  kind: 'flat' | 'list-head' | 'gap';
  /** The window the row belongs to. */
  window?: string;
  /** The entry of the row. */
  id?: string;
}

/**
 * The tree's list with `items`, one row high each. Gives a function that scrolls the list so
 * that an item is at the edge under the head.
 */
function list(items: Item[]) {
  const main = document.createElement('main');
  const ul = document.createElement('ul');
  ul.className = 'tree';
  main.append(ul);
  document.body.append(main);
  let offset = 0;
  ul.getBoundingClientRect = () =>
    ({ top: offset, bottom: offset + items.length * ROW }) as DOMRect;
  items.forEach((item, index) => {
    const li = document.createElement('li');
    li.className = item.kind;
    if (item.window !== undefined) li.dataset.window = item.window;
    li.getBoundingClientRect = () =>
      ({ top: offset + index * ROW, bottom: offset + (index + 1) * ROW }) as DOMRect;
    if (item.id !== undefined) {
      const row = document.createElement('div');
      row.className = 'row';
      row.dataset.id = item.id;
      row.getBoundingClientRect = li.getBoundingClientRect;
      li.append(row);
    }
    ul.append(li);
  });
  return async (index: number) => {
    offset = TOP + WINDOW_HEAD_HEIGHT - index * ROW - ROW / 2;
    window.dispatchEvent(new Event('scroll'));
    // A few frames (the client's own timers keep running, so not all of them).
    await vi.advanceTimersByTimeAsync(100);
  };
}

const head = () => document.querySelector('.sticky')?.textContent ?? null;

/**
 * Two lists, each under its head: "Alpha" with five tabs in the first, "Beta" with two in
 * the second, then a gap for rows not drawn.
 */
function twoLists(alpha: Parameters<TestTree['window']>[1] = {}) {
  const tree = new TestTree();
  tree.window('alpha', { chromeWindowId: null, name: 'Alpha', ...alpha });
  for (let i = 0; i < 5; i++) tree.tab(`a${i}`, 'alpha', { chromeTabId: null });
  tree.window('beta', { chromeWindowId: null, name: 'Beta' });
  for (let i = 0; i < 2; i++) tree.tab(`b${i}`, 'beta', { chromeTabId: null });
  const view = connectedView(tree.nodes);
  render(StickyWindow, { client: view.client, top: TOP });
  const scrollTo = list([
    { kind: 'list-head' },
    { kind: 'flat', window: 'alpha', id: 'alpha' },
    ...[0, 1, 2, 3, 4].map((i): Item => ({ kind: 'flat', window: 'alpha', id: `a${i}` })),
    { kind: 'list-head' },
    { kind: 'flat', window: 'beta', id: 'beta' },
    { kind: 'flat', window: 'beta', id: 'b0' },
    { kind: 'flat', window: 'beta', id: 'b1' },
    { kind: 'gap' },
  ]);
  return Object.assign(scrollTo, { receive: view.receive });
}

describe('the sticky window head', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) =>
      setTimeout(() => run(0), 16),
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('names the window whose tabs are at the edge while its row is above', async () => {
    const scrollTo = twoLists();
    await scrollTo(4);
    expect(head()).toContain('Alpha');
    await scrollTo(10);
    expect(head()).toContain('Beta');
  });

  it('shows none while the window row itself is at the edge', async () => {
    const scrollTo = twoLists();
    await scrollTo(1);
    expect(head()).toBeNull();
  });

  // Seen in 1.0.0: one scroll step from the tabs of a window straight to the next list's
  // head kept the head of that window over the list's name, with the next window's row in
  // view below.
  it('hides when the head of the next list reaches the edge', async () => {
    const scrollTo = twoLists();
    await scrollTo(5);
    expect(head()).toContain('Alpha');
    await scrollTo(7);
    expect(head()).toBeNull();
  });

  it('hides when scrolled back up onto that list head', async () => {
    const scrollTo = twoLists();
    await scrollTo(10);
    expect(head()).toContain('Beta');
    await scrollTo(7);
    expect(head()).toBeNull();
  });

  // In a long window its row is far above the rows in view: the head shows the mark.
  it('shows when its window opens again with its next tab', async () => {
    const scrollTo = twoLists({ nextOnClose: 'order' });
    await scrollTo(4);
    const mark = () => document.querySelector('.sticky [role="img"]');
    expect(mark()).toBeNull();
    scrollTo.receive({ type: 'next-opening', windows: [{ windowId: 'alpha', tabId: 'a4' }] });
    await vi.advanceTimersByTimeAsync(20);
    expect(mark()?.getAttribute('aria-label')).toBe('Opening the next tab …');
    expect(mark()?.querySelector('.spinner')?.getAttribute('aria-hidden')).toBe('true');
    // Not for another window's head.
    await scrollTo(10);
    expect(head()).toContain('Beta');
    expect(mark()).toBeNull();
    await scrollTo(4);
    scrollTo.receive({ type: 'next-opening', windows: [] });
    await vi.advanceTimersByTimeAsync(20);
    expect(head()).toContain('Alpha');
    expect(mark()).toBeNull();
  });

  it('keeps its window over a gap whose rows are about to be drawn', async () => {
    const scrollTo = twoLists();
    await scrollTo(10);
    expect(head()).toContain('Beta');
    await scrollTo(11);
    expect(head()).toContain('Beta');
  });
});
