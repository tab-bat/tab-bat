/**
 * Entries dragged from one Tab-Bat view over another (the window and a side panel, another
 * browser window's side panel, another profile's Tab-Bat): refused, and the label says so.
 * Links from outside still come in. What the browser does with a real drag between two pages
 * is in tests/browser/drag-between-views.test.mjs.
 */
import { cleanup, render } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import type { NodeId } from '@/lib/tree/types';
import App from './App.svelte';

/** The list: w1 (a, b), w2 (c), the archive: old (o). */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1', { url: 'https://secret.example/' });
  tree.tab('b', 'w1');
  tree.window('w2');
  tree.tab('c', 'w2');
  tree.window('old', { archivedAt: 1 });
  tree.tab('o', 'old');
  return tree.nodes;
}

/** A tree view of its own, as another window or side panel opens one. */
async function treeView() {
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
  const receive = (message: ToViewMessage) => {
    for (const listener of listeners) listener(message);
  };
  receive({ type: 'snapshot', nodes: [...sample().values()] });
  await vi.waitFor(() => expect(rowOf('w2')).not.toBe(null));
  sent.length = 0;
  return { sent, receive };
}

const rowOf = (id: NodeId) =>
  document.querySelector<HTMLElement>(`.row[data-id="${id}"] [role="treeitem"]`)!;
const label = () => document.querySelector('[data-drop-label]')?.textContent.trim();
const announced = () => document.querySelector('[data-drop-announce]')?.textContent.trim();
const changes = (sent: FromViewMessage[]) =>
  sent.filter((m) =>
    ['paste', 'move', 'copy', 'move-to-list', 'move-to-archive', 'queue'].includes(m.type),
  );

function newData(): DataTransfer {
  const data = new DataTransfer();
  data.setDragImage = () => undefined;
  return data;
}

/** A drag event with what is dragged; gives whether a drop is taken there. */
function drag(type: string, element: Element, data: DataTransfer, init: MouseEventInit = {}) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 40,
    clientY: 1,
    ...init,
  }) as MouseEvent & { dataTransfer: DataTransfer };
  data.dropEffect = 'copy' as DataTransfer['dropEffect'];
  Object.defineProperty(event, 'dataTransfer', { value: data });
  element.dispatchEvent(event);
  flushSync();
  return event.defaultPrevented && data.dropEffect !== 'none';
}

/** What a drag of an entry carries out of a view, that view then closed here. */
async function draggedElsewhere(id: NodeId): Promise<DataTransfer> {
  await treeView();
  const data = newData();
  drag('dragstart', rowOf(id), data);
  cleanup();
  return data;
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
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 300, 20),
  );
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('entries dragged over from another Tab-Bat view', () => {
  it.each<[string, () => Element]>([
    ['a tab', () => rowOf('c')],
    ['a window', () => rowOf('w2')],
    ['the archive', () => document.querySelector('[data-archive-head]')!],
    ['the page beside the rows', () => document.body],
    ['the search field', () => document.querySelector('input')!],
  ])('are refused over %s, and the label says why', async (_, place) => {
    const data = await draggedElsewhere('a');
    const { sent } = await treeView();
    expect(drag('dragover', place(), data)).toBe(false);
    expect(label()).toBe(t.tree.dropRefused.otherView);
    expect(announced()).toBe(t.tree.dropRefused.otherView);
    // The browser sends no drop there; one that comes all the same does nothing.
    drag('drop', place(), data);
    expect(changes(sent)).toEqual([]);
    expect(label()).toBeUndefined();
  });

  it('are refused also while entries wait here to be moved with Ctrl+X', async () => {
    const data = await draggedElsewhere('a');
    const { sent } = await treeView();
    rowOf('b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    rowOf('b').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'x', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    flushSync();
    expect(drag('dragover', rowOf('c'), data)).toBe(false);
    drag('drop', rowOf('c'), data);
    expect(changes(sent)).toEqual([]);
  });

  it('the label goes when the drag leaves the view, or ends elsewhere', async () => {
    const data = await draggedElsewhere('a');
    await treeView();
    drag('dragover', rowOf('c'), data);
    // From row to row it stays.
    drag('dragleave', rowOf('c'), data, { relatedTarget: rowOf('b') });
    expect(label()).toBeDefined();
    drag('dragleave', rowOf('c'), data);
    expect(label()).toBeUndefined();

    vi.useFakeTimers();
    drag('dragover', rowOf('c'), data);
    expect(label()).toBeDefined();
    vi.advanceTimersByTime(1500);
    flushSync();
    expect(label()).toBeUndefined();
  });
});

describe('drags that go on as before', () => {
  it('a link from a page or another program comes in at the mark', async () => {
    const { sent } = await treeView();
    const data = newData();
    data.setData('text/uri-list', 'https://page.example/');
    data.setData('text/plain', 'https://page.example/');
    expect(drag('dragover', rowOf('c'), data)).toBe(true);
    drag('drop', rowOf('c'), data);
    expect(changes(sent)).toMatchObject([{ type: 'paste', open: true }]);
  });

  it('entries within the view move, also the text goes along for other programs', async () => {
    const { sent } = await treeView();
    const data = newData();
    drag('dragstart', rowOf('a'), data);
    expect(data.getData('text/plain')).toBe('https://secret.example/');
    expect(drag('dragover', rowOf('c'), data)).toBe(true);
    drag('drop', rowOf('c'), data);
    expect(changes(sent)).toMatchObject([{ type: 'move', nodeId: 'a' }]);
  });

  it('an entry that goes while it is dragged (its private window closed) adds nothing', async () => {
    const { sent, receive } = await treeView();
    const data = newData();
    drag('dragstart', rowOf('a'), data);
    receive({ type: 'patch', upserts: [], deletes: ['a'] });
    flushSync();
    expect(drag('dragover', rowOf('c'), data)).toBe(false);
    expect(label()).toBe(t.tree.dropRefused.here);
    drag('drop', rowOf('c'), data);
    expect(changes(sent)).toEqual([]);
  });
});
