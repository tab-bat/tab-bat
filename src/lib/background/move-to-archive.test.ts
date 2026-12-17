/**
 * "Move to the archive" through the real queue, lists and handlers against a fake browser: open
 * windows are saved before they close, the whole is one step undo takes back (the open ones open
 * again, what a full archive deleted comes back), and what happened is said.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import type { ToViewMessage } from '../messages';
import type { ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId, type WindowNode } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT: ListId = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 2 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 2 },
];

/**
 * The browser as closing and opening windows use it. `closed` notes for each window closed
 * whether its entry was in the archive already.
 */
function fakeChrome(t: Background, { refuses = false } = {}) {
  let nextTabId = 100;
  let nextWindowId = 50;
  const closed: { id: number; savedFirst: boolean }[] = [];
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data?: { incognito?: boolean }) => {
    const id = nextWindowId++;
    t.browserModel.open(id, Boolean(data?.incognito));
    const tab = t.browserModel.addTab(id, nextTabId++, 'chrome://newtab/');
    return Promise.resolve({ id, incognito: false, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
    const open = (t.state.sync.tree.childrenOf(ROOT_ID) as WindowNode[]).some(
      (n) => n.chromeWindowId === id,
    );
    closed.push({ id, savedFirst: !open });
    if (refuses) return Promise.resolve();
    const tabs = t.browserModel.windows.get(id)!.tabs.map((tab) => tab.id);
    t.browserModel.windows.delete(id);
    for (const tab of tabs) t.events.tabRemoved(tab, { windowId: id, isWindowClosing: true });
    t.events.windowRemoved(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) =>
    t.browserModel.windows.has(id)
      ? Promise.resolve({ id, incognito: false })
      : Promise.reject(new Error('No window'))) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: {
    windowId?: number;
    url?: string;
  }) =>
    Promise.resolve(
      t.browserModel.addTab(props.windowId!, nextTabId++, props.url ?? 'chrome://newtab/'),
    )) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
    for (const id of [ids].flat()) t.browserModel.removeTab(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      (t.browserModel.windows.get(query.windowId!)?.tabs ?? []).map((tab) =>
        t.browserModel.tab(tab.id)!,
      ),
    )) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = t.browserModel.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
  return { closed };
}

/** An open window with two tabs, as the browser's events bring it. */
async function openWindow(t: Background, windowId: number): Promise<NodeId> {
  t.browserModel.open(windowId, false);
  t.events.windowCreated({ id: windowId, incognito: false });
  for (const n of [1, 2]) {
    const tabId = windowId * 10 + n;
    t.events.tabCreated(t.browserModel.addTab(windowId, tabId, `https://example.com/${tabId}`));
  }
  await t.settle();
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
}

/** A saved window with one tab, straight into the tree. */
async function savedWindow(
  t: Background,
  id: string,
  extra: Partial<WindowNode> = {},
): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert(
      { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST, ...extra },
      ROOT_ID,
    );
    const url = `https://example.com/${id}`;
    tree.insert(
      {
        id: `${id}-1`,
        type: 'tab',
        chromeTabId: null,
        url,
        title: id,
        pinned: false,
        active: false,
      },
      id,
    );
  });
  await t.settle();
}

const node = (t: Background, id: NodeId) => t.state.sync.tree.get(id) as WindowNode | undefined;
const archived = (t: Background, id: NodeId) => node(t, id)?.archivedAt !== undefined;
const lastNotice = (t: Background) =>
  t.views.flatMap((m: ToViewMessage) => (m.type === 'notice' ? [m] : [])).at(-1);
const said = texts.background.movedToArchive;

afterEach(() => vi.restoreAllMocks());

describe('"Move to the archive"', () => {
  it('open and saved windows go as one step; undo opens the open ones again, redo closes them', async () => {
    const t = await testBackground({ lists: LISTS });
    const open = await openWindow(t, 1);
    await savedWindow(t, 'trip', { name: 'Trip', favoriteAt: 5 });
    await savedWindow(t, 'there', { archivedAt: 7 });
    const fake = fakeChrome(t);

    await t.fromView({ type: 'move-to-archive', nodeIds: [open, 'trip', 'there', 'gone'] });
    expect(fake.closed).toEqual([{ id: 1, savedFirst: true }]);
    expect(archived(t, open)).toBe(true);
    expect(node(t, 'trip')).toMatchObject({ name: 'Trip', favoriteAt: 5 });
    expect(archived(t, 'trip')).toBe(true);
    // The one that was there is left alone.
    expect(node(t, 'there')?.archivedAt).toBe(7);
    expect(lastNotice(t)).toMatchObject({ message: said(2, 0, 0), transient: true });
    expect(t.commit.latest('undo')?.label).toContain(texts.contextMenu.moveToArchive);

    await t.fromView({ type: 'undo' });
    await t.settle();
    expect(archived(t, 'trip')).toBe(false);
    expect(node(t, 'trip')).toMatchObject({ name: 'Trip', favoriteAt: 5, chromeWindowId: null });
    expect(archived(t, open)).toBe(false);
    expect(node(t, open)?.chromeWindowId).toBe(50);
    expect(t.browserModel.windows.get(50)?.tabs).toHaveLength(2);

    await t.fromView({ type: 'redo' });
    await t.settle();
    expect([archived(t, open), archived(t, 'trip')]).toEqual([true, true]);
    expect(t.browserModel.windows.size).toBe(0);
    expect(t.state.sync.tree.childrenOf(open)).toHaveLength(2);
  });

  it('a full archive deletes its oldest and says so; undo brings them back', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'old', { archivedAt: 1 });
    await savedWindow(t, 'newer', { archivedAt: 2 });
    for (const id of ['a', 'b', 'c']) await savedWindow(t, id);
    await t.fromView({ type: 'move-to-archive', nodeIds: ['a'] });
    expect([node(t, 'old'), archived(t, 'newer'), archived(t, 'a')]).toEqual([
      undefined,
      true,
      true,
    ]);
    expect(lastNotice(t)).toMatchObject({ message: said(1, 1, 0), transient: true });
    await t.fromView({ type: 'undo' });
    expect(archived(t, 'old')).toBe(true);
    expect(archived(t, 'a')).toBe(false);

    // More than it keeps: the rest stays in the list, which is said.
    await t.fromView({ type: 'move-to-archive', nodeIds: ['a', 'b', 'c'] });
    expect(['a', 'b', 'c'].map((id) => archived(t, id))).toEqual([true, true, false]);
    expect(lastNotice(t)?.message).toBe(said(2, 2, 1));
    // It stays until it is closed.
    expect(lastNotice(t)?.transient).toBeFalsy();
  });

  it('a view gone meanwhile hears nothing, but the step is done whole, with its undo', async () => {
    const t = await testBackground({ lists: LISTS });
    const open = await openWindow(t, 1);
    for (const [id, at] of [
      ['old', 1],
      ['newer', 2],
    ] as const) {
      await savedWindow(t, id, { archivedAt: at });
    }
    const fake = fakeChrome(t);
    t.viewGone();
    await t.fromView({ type: 'move-to-archive', nodeIds: [open] });
    expect(archived(t, open)).toBe(true);
    expect(fake.closed).toEqual([{ id: 1, savedFirst: true }]);
    expect(node(t, 'old')).toBeUndefined();
    await t.fromView({ type: 'undo' });
    await t.settle();
    expect(archived(t, 'old')).toBe(true);
    expect(node(t, open)?.chromeWindowId).toBe(50);
  });

  it('the name cleared in the archive: the newest there now, in the same step', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'trip', { name: 'Trip', archivedAt: 1 });
    await savedWindow(t, 'other', { archivedAt: 5 });
    await savedWindow(t, 'a');
    await t.fromView({ type: 'rename', nodeId: 'trip', name: '' });
    expect(node(t, 'trip')!.archivedAt).toBeGreaterThan(5);
    await t.fromView({ type: 'undo' });
    expect(node(t, 'trip')).toMatchObject({ name: 'Trip', archivedAt: 1 });
    await t.fromView({ type: 'redo' });
    // The archive keeps two: the other one is the oldest now.
    await t.fromView({ type: 'move-to-archive', nodeIds: ['a'] });
    expect([node(t, 'other'), archived(t, 'trip')]).toEqual([undefined, true]);
  });

  it('dragged there with a section: the window goes, and that the section stays is said', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'a');
    await savedWindow(t, 'there', { archivedAt: 7 });
    t.commit.enqueue(() => {
      t.state.sync.tree.insert({ id: 's', type: 'separator', text: 'Section' }, ROOT_ID);
    });
    await t.fromView({ type: 'move-to-archive', nodeIds: ['a', 's', 'there'] });
    expect(archived(t, 'a')).toBe(true);
    expect(t.state.sync.tree.get('s')).toBeDefined();
    expect(lastNotice(t)?.message).toBe(said(1, 0, 0, 1));
  });

  it('taken back: in the list without being opened, said, one step for all of them', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'a', { archivedAt: 1 });
    await savedWindow(t, 'secret', { archivedAt: 2, listId: VAULT });
    await savedWindow(t, 'saved');
    await t.fromView({ type: 'take-from-archive', nodeIds: ['a', 'secret', 'saved', 'gone'] });
    for (const id of ['a', 'secret']) {
      expect(node(t, id)).toMatchObject({ chromeWindowId: null, keepInList: true });
      expect(archived(t, id)).toBe(false);
    }
    expect(node(t, 'secret')).toMatchObject({ listId: VAULT });
    expect(node(t, 'saved')?.keepInList).toBeUndefined();
    expect(lastNotice(t)).toMatchObject({
      message: texts.background.takenFromArchive(2),
      transient: true,
    });
    await t.fromView({ type: 'undo' });
    await t.fromView({
      type: 'take-from-archive',
      nodeIds: ['a', 'secret'],
      folded: { count: 1, name: 'Reading' },
    });
    expect(lastNotice(t)?.message).toBe(
      '2 windows moved back to the list. 1 of them is under “Reading” (collapsed).',
    );
    await t.fromView({ type: 'undo' });
    expect(node(t, 'a')).toMatchObject({ archivedAt: 1 });
    expect(node(t, 'a')?.keepInList).toBeUndefined();
    expect(archived(t, 'secret')).toBe(true);

    const before = t.commit.latest('undo');
    await t.fromView({ type: 'take-from-archive', nodeIds: ['saved'] });
    expect(t.commit.latest('undo')).toEqual(before);
  });

  it('dragged out: where it was dropped, also in another list and on a list’s head', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'a');
    await savedWindow(t, 'b');
    await savedWindow(t, 'v', { listId: VAULT });
    await savedWindow(t, 'old', { archivedAt: 1 });
    const order = () =>
      t.state.sync.tree.childrenOf(ROOT_ID).flatMap((n) => (n.listId === VAULT ? [] : [n.id]));
    const move = (targetId: NodeId) =>
      t.fromView({ type: 'move', nodeId: 'old', targetId, position: 'after' });
    await move('a');
    expect(order()).toEqual(['a', 'old', 'b']);
    expect(node(t, 'old')).toMatchObject({ keepInList: true, listId: MAIN_LIST });
    expect(archived(t, 'old')).toBe(false);
    await t.fromView({ type: 'undo' });
    expect(archived(t, 'old')).toBe(true);

    await move('v');
    expect(node(t, 'old')).toMatchObject({ keepInList: true, listId: VAULT });
    expect(archived(t, 'old')).toBe(false);
    // Out of a private list only with the user's yes.
    await t.fromView({ type: 'undo', leave: [VAULT] });

    await t.fromView({ type: 'move-to-list', nodeIds: ['old'], listId: MAIN_LIST });
    expect(order()).toEqual(['a', 'b', 'old']);
    expect(node(t, 'old')?.keepInList).toBe(true);
    expect(archived(t, 'old')).toBe(false);
    await t.fromView({ type: 'undo' });

    // The other way round, a place between the archive's windows is refused.
    await t.fromView({ type: 'move', nodeId: 'b', targetId: 'old', position: 'before' });
    expect(archived(t, 'b')).toBe(false);
    expect(order()).toEqual(['a', 'b', 'old']);
  });

  it('nothing that can go there: no step and not a word', async () => {
    const t = await testBackground({ lists: [{ id: MAIN_LIST, name: 'Main', archiveSize: 0 }] });
    await savedWindow(t, 'a');
    await t.fromView({ type: 'move-to-archive', nodeIds: ['a', 'a-1'] });
    expect(archived(t, 'a')).toBe(false);
    expect(t.commit.latest('undo')).toBeUndefined();
    expect(lastNotice(t)).toBeUndefined();
  });

  it('a window of a private list goes to the archive of that list', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'secret', { listId: VAULT });
    await t.fromView({ type: 'move-to-archive', nodeIds: ['secret'] });
    expect(node(t, 'secret')).toMatchObject({ listId: VAULT });
    expect(archived(t, 'secret')).toBe(true);
  });

  it('a window whose page keeps it open is in the archive all the same, with all its tabs', async () => {
    const t = await testBackground({ lists: LISTS });
    const open = await openWindow(t, 1);
    fakeChrome(t, { refuses: true });
    await t.fromView({ type: 'move-to-archive', nodeIds: [open] });
    // The browser still reports on the window that stayed: nothing of the entry changes.
    t.events.tabCreated(t.browserModel.addTab(1, 13, 'https://example.com/13'));
    await t.settle();
    expect(archived(t, open)).toBe(true);
    expect(t.state.sync.tree.childrenOf(open)).toHaveLength(2);
  });
});
