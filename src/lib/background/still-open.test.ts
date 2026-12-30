/**
 * A page can ask before it is left, and the user can stay: a window or tab Tab-Bat closes stays
 * open then, and no event tells of it. What the browsers do was tried in both: Chrome says at
 * once that the window is closed, Firefox gives no answer until the window is gone.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { CLOSE_LOOK_MS } from '../tree/still-open';
import { MAIN_LIST, ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { listId } from '../tree/test-tree';
import type { FromViewMessage } from '../messages';
import { CLOSE_WAIT_MS, closeTabs, closeWindows } from './browser-io';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT = listId('vault');
const LISTS = [
  { id: MAIN_LIST, name: 'Main' },
  { id: VAULT, name: 'Vault', private: true },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Time passes, in steps: what is stored meanwhile takes real turns, not the test's clock. */
const passes = async (ms: number) => {
  for (let left = ms; left >= 0; left -= 500) {
    await vi.advanceTimersByTimeAsync(Math.min(left, 500));
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
  }
};

/** The browsers' closing: windows in `asking` stay open, with or without an answer to the call. */
function closing(t: Background, { answers }: { answers: boolean }) {
  const asking = new Set<number>();
  const asked: number[] = [];
  const close = (id: number) => {
    const tabs = t.browserModel.windows.get(id)?.tabs.map((tab) => tab.id) ?? [];
    t.browserModel.windows.delete(id);
    for (const tab of tabs) t.events.tabRemoved(tab, { windowId: id, isWindowClosing: true });
    t.events.windowRemoved(id);
  };
  const remove = (id: number) => {
    asked.push(id);
    if (asking.has(id)) return answers ? Promise.resolve() : new Promise<void>(() => undefined);
    close(id);
    return Promise.resolve();
  };
  vi.spyOn(browser.windows, 'remove').mockImplementation(remove as never);
  const all = () =>
    Promise.resolve([...t.browserModel.windows.keys()].map((id) => ({ id, type: 'normal' })));
  vi.spyOn(browser.windows, 'getAll').mockImplementation(all as never);
  return { asking, asked, close };
}

async function openWindow(t: Background, windowId: number): Promise<NodeId> {
  t.browserModel.open(windowId, false);
  t.events.windowCreated({ id: windowId, incognito: false });
  for (const tabId of [windowId * 10 + 1, windowId * 10 + 2]) {
    t.events.tabCreated(t.browserModel.addTab(windowId, tabId, `https://example.com/${tabId}`));
  }
  await passes(100);
  return entryOf(t, windowId)!.id;
}

const entryOf = (t: Background, windowId: number) =>
  t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n): n is WindowNode => n.type === 'window' && n.chromeWindowId === windowId);

const said = (t: Background) =>
  t.views.flatMap((m) => (m.type === 'notice' && /did not close/.test(m.message) ? [m] : []));

/** The entries Tab-Bat set out to open in a new window. */
const openedAnew = (t: Background) =>
  t.logged.flatMap((entry) => {
    const data = entry.data as { node?: NodeId; plan?: string } | undefined;
    return entry.kind === 'restore' && data?.plan === 'window' ? [data.node] : [];
  });

const view = (t: Background, message: FromViewMessage) => {
  void t.fromView(message);
  return passes(0);
};

describe.each([
  ['the browser says it is closed (Chrome)', true],
  ['the browser gives no answer (Firefox)', false],
])('a window that stays open as a page asks: %s', (_, answers) => {
  it.each([
    ['closed and kept', (id: NodeId): FromViewMessage => ({ type: 'save-close', nodeId: id })],
    ['deleted', (id: NodeId): FromViewMessage => ({ type: 'delete', nodeId: id })],
    [
      'moved to the archive',
      (id: NodeId): FromViewMessage => ({ type: 'move-to-archive', nodeIds: [id] }),
    ],
  ])('%s: back in the tree, followed again, said once', async (_way, message) => {
    const t = await testBackground({ lists: LISTS });
    const id = await openWindow(t, 1);
    closing(t, { answers }).asking.add(1);
    await view(t, message(id));
    expect(entryOf(t, 1)).toBeUndefined();

    await passes(CLOSE_LOOK_MS + 200);
    expect(entryOf(t, 1)?.id).toBe(id);
    expect(entryOf(t, 1)?.archivedAt).toBeUndefined();
    expect(said(t)).toHaveLength(1);
    // Counts only in the log.
    expect(t.logged.find((entry) => entry.kind === 'window-stayed-open')?.data).toEqual({
      windowCount: 1,
    });
    t.events.tabCreated(t.browserModel.addTab(1, 13, 'https://example.com/13'));
    await passes(100);
    expect(t.state.sync.nodeOfTab(13)?.parentId).toBe(id);
  });

  it('everything else goes on meanwhile: the queue does not wait for the answer', async () => {
    const t = await testBackground({ lists: LISTS });
    const id = await openWindow(t, 1);
    await openWindow(t, 2);
    closing(t, { answers }).asking.add(1);
    await view(t, { type: 'save-close', nodeId: id });
    t.events.tabCreated(t.browserModel.addTab(2, 23, 'https://example.com/23'));
    await passes(CLOSE_WAIT_MS + 100);
    expect(t.state.sync.nodeOfTab(23)).toBeDefined();
  });

  it('all windows closed: the one that stays comes back, the others stay saved', async () => {
    const t = await testBackground({ lists: LISTS });
    const [one, two, three] = [
      await openWindow(t, 1),
      await openWindow(t, 2),
      await openWindow(t, 3),
    ];
    const { asking } = closing(t, { answers });
    asking.add(1).add(3);
    await view(t, { type: 'save-close-all' });
    await passes(CLOSE_LOOK_MS + 200);
    expect(entryOf(t, 1)?.id).toBe(one);
    expect(entryOf(t, 3)?.id).toBe(three);
    expect(t.state.sync.tree.get(two!)).toMatchObject({ chromeWindowId: null });
    expect(said(t).map((m) => m.message)).toEqual([expect.stringMatching(/^2 windows/)]);
  });

  it('"Save all and quit" asks it once, not a second time', async () => {
    const t = await testBackground({ lists: LISTS });
    const id = await openWindow(t, 1);
    await openWindow(t, 2);
    const { asking, asked } = closing(t, { answers });
    asking.add(1);
    await view(t, { type: 'save-close-quit' });
    await passes(CLOSE_LOOK_MS + 200);
    expect(asked.filter((windowId) => windowId === 1)).toHaveLength(1);
    expect(entryOf(t, 1)?.id).toBe(id);
  });

  it('undo afterwards opens nothing a second time', async () => {
    const t = await testBackground({ lists: LISTS });
    const id = await openWindow(t, 1);
    closing(t, { answers }).asking.add(1);
    await view(t, { type: 'delete', nodeId: id });
    await passes(CLOSE_LOOK_MS + 200);
    await view(t, { type: 'undo' });
    await passes(CLOSE_WAIT_MS);
    expect(openedAnew(t)).toEqual([]);
    expect(entryOf(t, 1)?.id).toBe(id);
    expect((t.state.sync.tree.childrenOf(id) as TabNode[]).map((n) => n.chromeTabId)).toEqual([
      11, 12,
    ]);
  });

  it.each([500, 1500])('undo while it still is open, %i ms after: the same window', async (ms) => {
    const t = await testBackground({ lists: LISTS });
    const id = await openWindow(t, 1);
    closing(t, { answers }).asking.add(1);
    await view(t, { type: 'delete', nodeId: id });
    await passes(ms);
    await view(t, { type: 'undo' });
    await passes(CLOSE_LOOK_MS + 2000);
    expect(openedAnew(t)).toEqual([]);
    expect(entryOf(t, 1)?.id).toBe(id);
    expect(t.state.sync.tree.childrenOf(ROOT_ID)).toHaveLength(1);
    // The user took it back: nothing to say.
    expect(said(t)).toEqual([]);
  });

  it('several selected windows: asked together, one notice, the queue held up once', async () => {
    const t = await testBackground({ lists: LISTS });
    const ids = [await openWindow(t, 1), await openWindow(t, 2), await openWindow(t, 3)];
    const { asking, asked } = closing(t, { answers });
    asking.add(1).add(2).add(3);
    await view(t, {
      type: 'batch',
      label: 'Closed',
      messages: ids.map((nodeId, i) =>
        i === 1 ? { type: 'delete', nodeId } : { type: 'save-close', nodeId },
      ),
    });
    expect(asked).toEqual([1, 2, 3]);
    await passes(CLOSE_LOOK_MS + 200);
    expect(said(t).map((m) => m.message)).toEqual([expect.stringMatching(/^3 windows/)]);
    expect([1, 2, 3].map((windowId) => entryOf(t, windowId)?.id)).toEqual(ids);
  });

  it('answered "Leave" later: it is gone as it was to be', async () => {
    const t = await testBackground({ lists: LISTS });
    const id = await openWindow(t, 1);
    const { asking, close } = closing(t, { answers });
    asking.add(1);
    await view(t, { type: 'save-close', nodeId: id });
    await passes(CLOSE_LOOK_MS + 5000);
    close(1);
    await passes(10_000);
    const node = t.state.sync.tree.get(id) as WindowNode;
    expect(node).toMatchObject({ chromeWindowId: null });
    expect(node.archivedAt).toBeUndefined();
    expect(t.state.sync.tree.childrenOf(id)).toHaveLength(2);
  });
});

it('a window back later than the look counts in no later notice', async () => {
  const t = await testBackground({ lists: LISTS });
  const one = await openWindow(t, 1);
  const two = await openWindow(t, 2);
  closing(t, { answers: true }).asking.add(1).add(2);
  // Not readable at the look: nothing is told then.
  const model = t.browserModel.windows.get(1)!;
  t.browserModel.windows.delete(1);
  await view(t, { type: 'save-close', nodeId: one });
  await passes(CLOSE_LOOK_MS + 200);
  t.browserModel.windows.set(1, model);
  t.events.tabCreated(t.browserModel.addTab(1, 13, 'https://example.com/13'));
  await passes(100);
  expect(entryOf(t, 1)?.id).toBe(one);
  await view(t, { type: 'save-close', nodeId: two });
  await passes(CLOSE_LOOK_MS + 200);
  expect(said(t).map((m) => m.message)).toEqual([expect.stringMatching(/^The window/)]);
});

it('undo of a tab closed and kept that is still open: the same tab', async () => {
  const t = await testBackground({ lists: LISTS });
  await openWindow(t, 1);
  const { id } = t.state.sync.nodeOfTab(11)!;
  vi.spyOn(browser.tabs, 'remove').mockImplementation(
    (() => new Promise(() => undefined)) as never,
  );
  vi.spyOn(browser.tabs, 'get').mockImplementation(((tabId: number) =>
    Promise.resolve(t.browserModel.tab(tabId))) as never);
  const create = vi.spyOn(browser.tabs, 'create');
  await view(t, { type: 'save-close', nodeId: id });
  await passes(CLOSE_WAIT_MS + 500);
  await view(t, { type: 'undo' });
  await passes(1000);
  expect(create).not.toHaveBeenCalled();
  expect(t.state.sync.nodeOfTab(11)?.id).toBe(id);
});

it('undo right after a close without a question opens the window anew', async () => {
  const t = await testBackground({ lists: LISTS });
  const id = await openWindow(t, 1);
  const { asking, close } = closing(t, { answers: true });
  asking.add(1);
  vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
  const create = vi
    .spyOn(browser.windows, 'create')
    .mockResolvedValue({ id: 9, tabs: [{ id: 91, windowId: 9 }] } as never);
  await view(t, { type: 'save-close', nodeId: id });
  await view(t, { type: 'undo' });
  // The browser takes a moment to close it.
  await passes(200);
  close(1);
  await passes(2000);
  expect(openedAnew(t)).toEqual([id]);
  expect(create).toHaveBeenCalledTimes(1);
});

it('a timer that fires a little before its time by the clock: looked at all the same', async () => {
  const t = await testBackground({ lists: LISTS });
  const id = await openWindow(t, 1);
  closing(t, { answers: true }).asking.add(1);
  await view(t, { type: 'save-close', nodeId: id });
  vi.setSystemTime(Date.now() - 5);
  await passes(CLOSE_LOOK_MS + 200);
  expect(entryOf(t, 1)?.id).toBe(id);
  expect(said(t)).toHaveLength(1);
});

it('a window that closes slowly but without a question is not said to be open', async () => {
  const t = await testBackground({ lists: LISTS });
  const id = await openWindow(t, 1);
  const { asking, close } = closing(t, { answers: true });
  asking.add(1);
  await view(t, { type: 'save-close', nodeId: id });
  await passes(1500);
  close(1);
  await passes(CLOSE_LOOK_MS);
  expect(said(t)).toEqual([]);
  expect(t.state.sync.tree.get(id)).toMatchObject({ chromeWindowId: null });
});

it('closing is waited for only so long, and one that is gone is no error', async () => {
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) =>
    id === 1 ? new Promise(() => undefined) : Promise.reject(new Error('No window'))) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(
    (() => new Promise(() => undefined)) as never,
  );
  const over: string[] = [];
  void closeWindows([1, 2]).then(() => over.push('windows'));
  void closeTabs(3).then(() => over.push('tab'));
  void closeTabs([4, 5]).then(() => over.push('tabs'));
  await closeWindows([2]);
  await closeTabs([]);
  await passes(CLOSE_WAIT_MS - 1);
  expect(over).toEqual([]);
  await passes(1);
  expect(over.sort()).toEqual(['tab', 'tabs', 'windows']);
});

it('windows and tabs are closed only with the time limit', () => {
  // The start window holds an empty tab; the tabs for titles have limits of their own.
  const own = new Set(['browser-io.ts', 'title-tabs.ts', 'tracker.ts']);
  const files = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !/test/.test(file) && !own.has(file),
  );
  expect(files.length).toBeGreaterThan(50);
  const direct = files.filter((file) =>
    /browser\.(windows|tabs)\.remove\(/.test(readFileSync(join(import.meta.dirname, file), 'utf8')),
  );
  expect(direct).toEqual([]);
});
