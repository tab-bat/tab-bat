/**
 * The archive in the tree view as a place to drag windows to (and to move them with Ctrl+X), and
 * the way back out of it: what is sent, what is marked, where the keyboard goes on.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import type { NodeId, TreeNode, WindowNode } from '@/lib/tree/types';
import App from './App.svelte';

/** The list: w1 (a), w2 (b), a section; the archive: new (n), old (o). */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1');
  tree.window('w2');
  tree.tab('b', 'w2');
  tree.separator('s');
  tree.window('old', { archivedAt: 1 });
  tree.tab('o', 'old', { title: 'Orchard' });
  tree.window('new', { archivedAt: 2 });
  tree.tab('n', 'new');
  return tree.nodes;
}

async function treeView({ open = true } = {}) {
  const listeners: ((message: ToViewMessage) => void)[] = [];
  const sent: FromViewMessage[] = [];
  const port = {
    name: 'tree-view',
    postMessage: (message: FromViewMessage) => sent.push(message),
    onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
    onDisconnect: { addListener: () => undefined },
    disconnect: () => undefined,
  };
  vi.spyOn(browser.runtime, 'connect').mockReturnValue(port as unknown as Browser.runtime.Port);
  render(App);
  await tick();
  const nodes = sample();
  const receive = (message: ToViewMessage) => {
    for (const listener of listeners) listener(message);
  };
  receive({ type: 'snapshot', nodes: [...nodes.values()] });
  await vi.waitFor(() => expect(rowOf('w2')).not.toBe(null));
  if (open) {
    await fireEvent.click(head().querySelector('button')!);
    await vi.waitFor(() => expect(rowOf('old')).not.toBe(null));
  }
  sent.length = 0;
  return { sent, receive, nodes };
}

const rowOf = (id: NodeId) =>
  document.querySelector<HTMLElement>(`.row[data-id="${id}"] [role="treeitem"]`)!;
const head = () => document.querySelector<HTMLElement>('[data-archive-head]')!;
const marked = () => head().classList.contains('drop');
const moved = (sent: FromViewMessage[]) =>
  sent.filter((m) => ['move', 'move-to-archive', 'take-from-archive'].includes(m.type));

/**
 * A drag event as the browser sends it (happy-dom's own knows neither the point nor the keys);
 * gives whether a drop is taken there.
 */
function drag(type: string, element: HTMLElement, init: MouseEventInit = {}) {
  const event: MouseEvent & { dataTransfer?: DataTransfer } = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY: 1,
    ...init,
  });
  const data = new DataTransfer();
  // happy-dom has no drag image; the browser takes the chip a drag starts with.
  data.setDragImage = () => undefined;
  Object.defineProperty(event, 'dataTransfer', { value: data });
  element.dispatchEvent(event);
  flushSync();
  return event.dataTransfer!.dropEffect !== 'none';
}

/** Drags an entry over an element; gives whether a drop is taken there. */
function dragOver(id: NodeId, element: HTMLElement, init: MouseEventInit = {}) {
  drag('dragstart', rowOf(id));
  return drag('dragover', element, init);
}

async function cut(id: NodeId) {
  await fireEvent.click(rowOf(id));
  await fireEvent.keyDown(rowOf(id), { key: 'x', ctrlKey: true });
}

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
  await fakeBrowser.storage.local.set({ language: 'en' });
  // Rows have a size, so that the place within them can be told.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 300, 20),
  );
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('dragging into the archive', () => {
  it.each([
    ['a window there', () => rowOf('old')],
    ['a tab there', () => rowOf('o')],
    ['its heading', head],
  ])('a window on %s goes to the archive, marked at its top', async (_, place) => {
    const { sent } = await treeView();
    expect(dragOver('w1', place())).toBe(true);
    expect(marked()).toBe(true);
    drag('drop', place());
    expect(moved(sent)).toEqual([{ type: 'move-to-archive', nodeIds: ['w1'] }]);
    flushSync();
    expect(marked()).toBe(false);
  });

  it('collapsed, its heading takes a window', async () => {
    const { sent } = await treeView({ open: false });
    expect(dragOver('w2', head())).toBe(true);
    expect(marked()).toBe(true);
    drag('drop', head());
    expect(moved(sent)).toEqual([{ type: 'move-to-archive', nodeIds: ['w2'] }]);
  });

  it('takes no section, no window of its own, no copy; leaving it ends the mark', async () => {
    const { sent } = await treeView();
    expect(dragOver('s', head())).toBe(false);
    expect(dragOver('old', rowOf('new'))).toBe(false);
    expect(dragOver('old', head())).toBe(false);
    expect(dragOver('w1', rowOf('old'), { ctrlKey: true })).toBe(false);
    expect(marked()).toBe(false);
    drag('drop', rowOf('old'), { ctrlKey: true });
    expect(moved(sent)).toEqual([]);

    dragOver('w1', rowOf('old'));
    expect(marked()).toBe(true);
    drag('dragleave', rowOf('old'), { relatedTarget: rowOf('w2') });
    flushSync();
    expect(marked()).toBe(false);
  });

  it('a tab goes into a window there as into any other', async () => {
    const { sent } = await treeView();
    expect(dragOver('a', rowOf('old'), { clientY: 10 })).toBe(true);
    expect(marked()).toBe(false);
    drag('drop', rowOf('old'), { clientY: 10 });
    expect(moved(sent)).toMatchObject([{ type: 'move', nodeId: 'a', targetId: 'old' }]);
  });
});

describe('dragging out of the archive', () => {
  it('a window lands between those of the list', async () => {
    const { sent } = await treeView();
    expect(dragOver('old', rowOf('w2'), { clientY: 1 })).toBe(true);
    drag('drop', rowOf('w2'), { clientY: 1 });
    // The top of w2 is the gap below w1's block: after w1, the same spot as before w2.
    expect(moved(sent)).toMatchObject([
      { type: 'move', nodeId: 'old', targetId: 'w1', position: 'after' },
    ]);
  });
});

describe('with Ctrl+X', () => {
  it('Enter with the focus in the archive, a click there, and the heading take a window', async () => {
    const { sent } = await treeView();
    const there = [{ type: 'move-to-archive', nodeIds: ['w1'] }];
    await cut('w1');
    // Down past the list: a, w2, b, the section, new, n, old, o.
    for (let i = 0; i < 8; i++) await fireEvent.keyDown(rowOf('w1'), { key: 'ArrowDown' });
    await fireEvent.keyDown(rowOf('o'), { key: 'Enter' });
    expect(moved(sent)).toEqual(there);

    for (const place of [rowOf('old'), head().querySelector('button')!]) {
      sent.length = 0;
      await cut('w1');
      await fireEvent.click(place);
      expect(moved(sent)).toEqual(there);
    }
    // The heading placed the window and did not fold the archive.
    expect(rowOf('old')).not.toBe(null);
  });

  it('Ctrl+V with the heading focused takes it, also while the archive is collapsed', async () => {
    const { sent } = await treeView({ open: false });
    await cut('w1');
    const event = new Event('paste', { bubbles: true, cancelable: true });
    head().querySelector('button')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(moved(sent)).toEqual([{ type: 'move-to-archive', nodeIds: ['w1'] }]);
  });

  it('a click there with a window of the archive itself does nothing', async () => {
    const { sent } = await treeView();
    await cut('old');
    await fireEvent.click(rowOf('new'));
    expect(moved(sent)).toEqual([]);
  });
});

describe('“Move back to the list”', () => {
  const button = (id: NodeId) =>
    rowOf(id)
      .closest('.row')!
      .querySelector<HTMLElement>(`[aria-label="${t.contextMenu.takeFromArchive}"]`);

  it('stands on the windows there only; the keyboard goes on in the archive', async () => {
    const { sent, receive, nodes } = await treeView();
    expect(button('w1')).toBe(null);
    expect(button('o')).toBe(null);
    const back = (id: NodeId): TreeNode => {
      const node = { ...(nodes.get(id) as WindowNode), keepInList: true };
      delete node.archivedAt;
      return node;
    };
    await fireEvent.click(button('new')!);
    expect(moved(sent)).toEqual([{ type: 'take-from-archive', nodeIds: ['new'] }]);
    receive({ type: 'patch', upserts: [back('new')], deletes: [] });
    await vi.waitFor(() => expect(document.activeElement).toBe(rowOf('old')));

    // The last one: the heading, which is still there.
    await fireEvent.click(button('old')!);
    receive({ type: 'patch', upserts: [back('old')], deletes: [] });
    await vi.waitFor(() => expect(document.activeElement).toBe(head().querySelector('button')));
    expect(screen.queryByText(t.dialogs.archiveEmptyHint)).not.toBe(null);
  });

  it('the last match of a search: the archive goes, the focus to the window in the list', async () => {
    const { sent, receive, nodes } = await treeView();
    const field = document.querySelector<HTMLInputElement>('.search input')!;
    await fireEvent.input(field, { target: { value: 'orchard' } });
    await vi.waitFor(() => expect(rowOf('w1')).toBe(null));
    await fireEvent.click(button('old')!);
    expect(moved(sent)).toEqual([{ type: 'take-from-archive', nodeIds: ['old'] }]);
    const node = { ...(nodes.get('old') as WindowNode), keepInList: true };
    delete node.archivedAt;
    receive({ type: 'patch', upserts: [node], deletes: [] });
    await vi.waitFor(() => expect(head()).toBe(null));
    await vi.waitFor(() => expect(document.activeElement).toBe(rowOf('old')));
  });
});
