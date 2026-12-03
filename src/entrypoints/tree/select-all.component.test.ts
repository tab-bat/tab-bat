/**
 * Ctrl+A in the whole tree view: each press widens the selection by a step (the window, its
 * list, all lists, everything with the archive), from a row, a list's head or the archive's
 * head; Esc and a click start over; the read-only lists are never part of it.
 */
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ToViewMessage } from '@/lib/messages';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { PRIVATE_LIST, type NodeId } from '@/lib/tree/types';
import App from './App.svelte';

const WORK = listId('work');

/**
 * My list: w1 (a, b), w2 (c); Work: w3 (d); private windows: p (e); archive: x (g).
 */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.window('w2');
  tree.tab('c', 'w2');
  tree.window('w3', { listId: WORK });
  tree.tab('d', 'w3');
  tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
  tree.tab('e', 'p', { chromeTabId: 9 });
  tree.window('x', { archivedAt: 5 });
  tree.tab('g', 'x');
  return tree.nodes;
}

const MINE = ['w1', 'a', 'b', 'w2', 'c'];
const LISTS = [...MINE, 'w3', 'd', 'p', 'e'];
const ALL = [...LISTS, 'x', 'g'];

/** The tree view behind a fake background that sent the sample tree. */
async function treeView() {
  const listeners: ((message: ToViewMessage) => void)[] = [];
  const port = {
    name: 'tree-view',
    postMessage: () => undefined,
    onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
    onDisconnect: { addListener: () => undefined },
    disconnect: () => undefined,
  };
  vi.spyOn(browser.runtime, 'connect').mockReturnValue(port as unknown as Browser.runtime.Port);
  const view = render(App);
  await tick();
  const other = new TestTree();
  other.window('r1');
  other.tab('r', 'r1');
  for (const listener of listeners) {
    listener({ type: 'snapshot', nodes: [...sample().values()] });
    // A read-only list, under "Other lists".
    listener({
      type: 'remotes',
      remotes: [
        {
          machine: { id: 'list:old', name: 'Old', browser: 'Chrome', app: '1.0.0' },
          writtenAt: 1,
          nodes: [...other.nodes.values()],
        },
      ],
    });
  }
  // The lists come from storage, after the first rendering.
  await vi.waitFor(() => expect(document.querySelector('[data-list-head="work"]')).not.toBe(null));
  return view;
}

/** The ids of the selected rows, top to bottom. */
const selected = () =>
  [...document.querySelectorAll('[role="treeitem"][aria-selected="true"]')].map(
    (item) => item.closest<HTMLElement>('.row')!.dataset.id!,
  );

const rowOf = (id: NodeId) =>
  document.querySelector(`.row[data-id="${id}"] [role="treeitem"]`) as HTMLElement;

/** A key pressed on an element, as the browser sends it: bubbling, cancelable. */
async function press(target: Element, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  await tick();
  return event;
}

/** Ctrl+A on a target, as many times as asked, with the selection after each. */
async function ctrlA(target: () => Element, times: number) {
  const after: NodeId[][] = [];
  for (let i = 0; i < times; i++) {
    const event = await press(target(), { key: 'a', ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    after.push(selected());
  }
  return after;
}

describe('Ctrl+A step by step', () => {
  beforeEach(async () => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.0.0',
    });
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(fakeBrowser.extension, 'isAllowedIncognitoAccess').mockResolvedValue(true as never);
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
    await fakeBrowser.storage.local.set({
      lists: [
        { id: 'main', name: '' },
        { id: WORK, name: 'Work' },
      ],
    });
    localStorage.setItem('tab-bat:archive-open', 'true');
  });
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('from a tab: its window, its list, all lists, everything; then it stays', async () => {
    await treeView();
    await fireEvent.click(rowOf('a'));
    expect(await ctrlA(() => rowOf('a'), 5)).toEqual([['w1', 'a', 'b'], MINE, LISTS, ALL, ALL]);
  });

  it('from a window of another list: its list is the window, so on to all lists', async () => {
    await treeView();
    await fireEvent.click(rowOf('w3'));
    expect(await ctrlA(() => rowOf('w3'), 3)).toEqual([['w3', 'd'], LISTS, ALL]);
  });

  it('from a private window: the private windows, then all lists', async () => {
    await treeView();
    await fireEvent.click(rowOf('e'));
    expect(await ctrlA(() => rowOf('e'), 3)).toEqual([['p', 'e'], LISTS, ALL]);
  });

  it('from the archive: the window, then everything', async () => {
    await treeView();
    await fireEvent.click(rowOf('g'));
    expect(await ctrlA(() => rowOf('g'), 2)).toEqual([['x', 'g'], ALL]);
  });

  it("from a list's head: its windows first", async () => {
    await treeView();
    await fireEvent.click(rowOf('a'));
    const head = () => document.querySelector('[data-list-head="work"] button')!;
    expect(await ctrlA(head, 3)).toEqual([['w3', 'd'], LISTS, ALL]);
    const own = () => document.querySelector('[data-list-head="main"] button')!;
    await press(document.body, { key: 'Escape' });
    expect(await ctrlA(own, 1)).toEqual([MINE]);
  });

  it("from the archive's head: the archive, then everything", async () => {
    await treeView();
    const head = () => document.querySelector('[data-archive-head] button')!;
    expect(await ctrlA(head, 2)).toEqual([['x', 'g'], ALL]);
  });

  it('Esc and a click start over at the window', async () => {
    await treeView();
    await fireEvent.click(rowOf('a'));
    await ctrlA(() => rowOf('a'), 3);
    await press(rowOf('a'), { key: 'Escape' });
    expect(selected()).toEqual([]);
    expect(await ctrlA(() => rowOf('a'), 1)).toEqual([['w1', 'a', 'b']]);
    await fireEvent.click(rowOf('c'));
    expect(await ctrlA(() => rowOf('c'), 1)).toEqual([['w2', 'c']]);
  });

  it('the read-only lists are not part of it, nor does Ctrl+A in them select the tree', async () => {
    await treeView();
    const remote = await vi.waitFor(() => {
      const button = document.querySelector('.remotes button');
      expect(button).not.toBe(null);
      return button!;
    });
    const event = await press(remote, { key: 'a', ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(selected()).toEqual([]);
    // Everything in the tree is everything of the own lists and the archive.
    await fireEvent.click(rowOf('a'));
    expect((await ctrlA(() => rowOf('a'), 4)).at(-1)).toEqual(ALL);
    expect(document.querySelectorAll('.remotes .row.selected')).toHaveLength(0);
  });
});
