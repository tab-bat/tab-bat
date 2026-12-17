/**
 * A move of a mixed selection into another list, through the real queue, lists and handlers,
 * against a fake browser: only what changes between private and normal windows closes and
 * opens again, the rest moves as it is, and the whole move is one step that undo takes back,
 * the private entries reopened privately, the step kept in memory only.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import { ghostPrint } from '../tree/ghost';
import { listOf, type ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type WindowNode,
} from '../tree/types';
import { persisted, testBackground } from './test-background';
import { UNDO_SESSION_KEY } from './undo-session';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT: ListId = listId('vault');
const WORK: ListId = listId('work');
const MARKER = 'secretMARKER';
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
  { id: WORK, name: 'Work', archiveSize: 50 },
];

/**
 * The browser's windows and tabs as far as closing and opening use them, kept in the
 * background's model of the browser. `refuse`: new windows are refused while it says so.
 */
function fakeChrome(t: Background, refuse = { now: false }) {
  const created: { id: number; incognito: boolean }[] = [];
  const removed: number[] = [];
  let nextTabId = 100;
  let nextWindowId = 5;
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data?: Browser.windows.CreateData) => {
    if (refuse.now) return Promise.reject(new Error('refused'));
    const id = nextWindowId++;
    const incognito = Boolean(data?.incognito);
    created.push({ id, incognito });
    t.browserModel.open(id, incognito);
    // With the address it is created with, else the browser's new tab page.
    const url = typeof data?.url === 'string' ? data.url : 'chrome://newtab/';
    const tab = t.browserModel.addTab(id, nextTabId++, url);
    return Promise.resolve({ id, incognito, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
    removed.push(id);
    t.browserModel.windows.delete(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) => {
    const window = t.browserModel.windows.get(id);
    return window
      ? Promise.resolve({ id, incognito: Boolean(window.incognito) })
      : Promise.reject(new Error('No window'));
  }) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) =>
    Promise.resolve(
      t.browserModel.addTab(props.windowId!, nextTabId++, props.url ?? 'chrome://newtab/'),
    )) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
    for (const id of [ids].flat()) t.browserModel.removeTab(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'move').mockResolvedValue([] as never);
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
  return { created, removed };
}

/** An open window with one tab, as the browser's events bring it; then into `list`. */
async function openWindow(
  t: Background,
  windowId: number,
  { incognito = false, list }: { incognito?: boolean; list?: ListId } = {},
): Promise<NodeId> {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  const url = `https://example.com/${incognito ? MARKER : 'normal'}-${windowId}`;
  t.events.tabCreated(t.browserModel.addTab(windowId, windowId * 10, url));
  await t.settle();
  const id = t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
  if (list !== undefined) {
    // Only between lists of the same kind here (the private windows into a private list).
    t.commit.enqueue(() => void t.state.sync.tree.update(id, { listId: list }));
    await t.settle();
  }
  return id;
}

/** A saved window with one tab in a list, straight into the tree and saved. */
async function savedWindow(t: Background, id: string, list: ListId): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list }, ROOT_ID);
    tree.insert(
      {
        id: `${id}-tab`,
        type: 'tab',
        chromeTabId: null,
        url: `https://example.com/${id}`,
        title: id,
        pinned: false,
        active: false,
      },
      id,
    );
  });
  await t.settle();
}

const listNow = (t: Background, id: NodeId) => listOf(t.state.sync.tree.map, id);
const windowNow = (t: Background, id: NodeId) => t.state.sync.tree.get(id) as WindowNode;
const incognitoOf = (t: Background, id: NodeId) =>
  t.browserModel.windows.get(windowNow(t, id).chromeWindowId!)?.incognito === true;
/** What the views were told last of the step undo and redo take next. */
const lastUndoState = (t: Background) => {
  const state = t.views.findLast((m) => m.type === 'undo-state');
  return { undo: state?.undo[0], redo: state?.redo[0] };
};

afterEach(() => vi.restoreAllMocks());

describe('a mixed move into a normal list', () => {
  it('reopens only what changes its kind of window; normal windows stay open', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const p = await openWindow(t, 2, { incognito: true, list: VAULT });
    await savedWindow(t, 'c', WORK);
    const fake = fakeChrome(t);
    const cBefore = structuredClone(t.state.sync.tree.get('c'));

    await t.fromView({
      type: 'move-to-list',
      nodeIds: [a, p, 'c'],
      listId: WORK,
      reopen: true,
      leave: true,
    });

    // Only the private window closed, and it opened again in a normal window.
    expect(fake.removed).toEqual([2]);
    expect(fake.created).toEqual([{ id: 5, incognito: false }]);
    expect(windowNow(t, a)).toMatchObject({ chromeWindowId: 1, listId: WORK });
    expect(windowNow(t, p)).toMatchObject({ chromeWindowId: 5, listId: WORK });
    // What was in the list already is not touched.
    expect(t.state.sync.tree.get('c')).toEqual(cBefore);
    // One step to undo.
    expect(t.commit.latest('undo')?.label).toBeDefined();
  });

  it('without the yes to the reload nothing moves, not even the normal window', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const p = await openWindow(t, 2, { incognito: true, list: VAULT });
    const fake = fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: [a, p], listId: WORK, leave: true });
    expect([listNow(t, a), listNow(t, p)]).toEqual([MAIN_LIST, VAULT]);
    expect(fake.removed).toEqual([]);
  });

  it('undo puts both back: the private one reopened privately, the step in memory only', async () => {
    const kept = persisted('move-across-undo', LISTS);
    const t = await testBackground({ lists: LISTS, persisted: kept });
    const a = await openWindow(t, 1);
    const p = await openWindow(t, 2, { incognito: true, list: VAULT });
    const fake = fakeChrome(t);
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [a, p],
      listId: WORK,
      reopen: true,
      leave: true,
    });
    expect(JSON.stringify(kept.session[UNDO_SESSION_KEY] ?? null)).not.toContain(p);
    // Back into the private list: it leaves no private list, so nothing to ask.
    expect(lastUndoState(t).undo).not.toHaveProperty('leaves');

    await t.fromView({ type: 'undo' });

    expect(windowNow(t, a)).toMatchObject({ chromeWindowId: 1, listId: MAIN_LIST });
    expect(listNow(t, p)).toBe(VAULT);
    // The normal window it was reopened in closed; it opened again privately.
    expect(fake.removed).toEqual([2, 5]);
    expect(fake.created.at(-1)).toMatchObject({ incognito: true });
    expect(incognitoOf(t, p)).toBe(true);
    expect(t.browserModel.windows.has(1)).toBe(true);
    // Neither the step nor its undo reach the session's memory.
    const session = JSON.stringify(kept.session[UNDO_SESSION_KEY] ?? null);
    expect(session).not.toContain(p);
    expect(session).not.toContain(MARKER);
    // Redo takes it out of the private list again: asked, as any move.
    expect(lastUndoState(t).redo).toMatchObject({ leaves: [VAULT] });
  });

  it('out of the private windows and back: kept nowhere again, nothing of it in the database', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const p = await openWindow(t, 2, { incognito: true });
    const fake = fakeChrome(t);
    const batch = {
      type: 'batch' as const,
      label: 'Moved',
      messages: [
        { type: 'move' as const, nodeId: a, targetId: 'w', position: 'after' as const },
        {
          type: 'move' as const,
          nodeId: p,
          targetId: a,
          position: 'after' as const,
          reopen: true,
          leave: true,
        },
      ],
    };
    await savedWindow(t, 'w', WORK);
    await t.fromView(batch);
    expect([listNow(t, a), listNow(t, p)]).toEqual([WORK, WORK]);
    expect((await t.store.loadNodes()).some((n) => n.id === p)).toBe(true);
    // A drop of a mixed selection is one step too.
    expect(t.commit.latest('undo')?.label).toBe('Moved');

    await t.fromView({ type: 'undo' });
    expect([listNow(t, a), listNow(t, p)]).toEqual([MAIN_LIST, PRIVATE_LIST]);
    expect(incognitoOf(t, p)).toBe(true);
    expect(fake.created.map((w) => w.incognito)).toEqual([false, true]);
    expect((await t.store.loadNodes()).some((n) => n.id === p)).toBe(false);
  });

  it('a window that cannot open again on undo stays saved in its list', async () => {
    const t = await testBackground({ lists: LISTS, onError: () => undefined });
    const p = await openWindow(t, 2, { incognito: true, list: VAULT });
    const refuse = { now: false };
    fakeChrome(t, refuse);
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [p],
      listId: WORK,
      reopen: true,
      leave: true,
    });
    refuse.now = true;
    await t.fromView({ type: 'undo' });
    expect(windowNow(t, p)).toMatchObject({ chromeWindowId: null, listId: VAULT });
    expect(t.state.sync.tree.descendantsOf(p)).toHaveLength(1);
    const stored = (await t.store.loadNodes()).find((n) => n.id === p);
    expect(stored).toMatchObject({ chromeWindowId: null, listId: VAULT });
  });
});

describe('undo of a move into a private list', () => {
  it('asks as any move out of it: not taken back without the yes', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const fake = fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: [a], listId: VAULT, reopen: true });
    expect(listNow(t, a)).toBe(VAULT);
    expect(incognitoOf(t, a)).toBe(true);
    expect(lastUndoState(t).undo).toMatchObject({ leaves: [VAULT] });

    await t.fromView({ type: 'undo' });
    expect(listNow(t, a)).toBe(VAULT);
    expect(t.commit.latest('undo')).toBeDefined();

    await t.fromView({ type: 'undo', leave: [VAULT] });
    expect(listNow(t, a)).toBe(MAIN_LIST);
    expect(incognitoOf(t, a)).toBe(false);
    expect(fake.created.map((w) => w.incognito)).toEqual([true, false]);
  });
});

describe('undo out of a list made private after the step', () => {
  /** A saved window moved from Main into Work (both normal), then Work made private. */
  async function movedThenPrivate() {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w'], listId: WORK });
    expect(listNow(t, 'w')).toBe(WORK);
    await t.lists.makePrivate(WORK, true);
    // As the background does when the lists change (the watch of the setting).
    t.commit.enqueue(() => undefined);
    await t.settle();
    return t;
  }

  it('the views are told at once that undo now leaves it', async () => {
    const t = await movedThenPrivate();
    expect(lastUndoState(t).undo).toMatchObject({ label: 'Moved', leaves: [WORK] });
  });

  it('with the yes the window goes back, nothing refused, the step kept in memory only', async () => {
    const t = await movedThenPrivate();
    await t.fromView({ type: 'undo' });
    expect(listNow(t, 'w')).toBe(WORK);
    expect(t.commit.latest('undo')?.label).toBe('Moved');

    await t.fromView({ type: 'undo', leave: [WORK] });
    expect(listNow(t, 'w')).toBe(MAIN_LIST);
    expect((await t.store.loadNodes()).find((n) => n.id === 'w')?.listId).toBe(MAIN_LIST);
    expect(t.logged.filter((entry) => entry.kind === 'crossing-refused')).toEqual([]);
    expect(t.commit.latest('undo')).toBeUndefined();
    expect(t.commit.latest('redo')?.crossing).toBeDefined();
  });

  it('a yes for other lists than the step leaves takes nothing back', async () => {
    const t = await movedThenPrivate();
    await t.fromView({ type: 'undo', leave: [VAULT] });
    expect(listNow(t, 'w')).toBe(WORK);
    expect(t.commit.latest('undo')?.label).toBe('Moved');
    expect(lastUndoState(t).undo).toMatchObject({ leaves: [WORK] });
  });
});

describe('a window opened from the archive', () => {
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 1 },
    { id: VAULT, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
  ];

  /** An open window from the archive, and an older window in its list's archive of one. */
  async function fromArchive(t: Background): Promise<NodeId> {
    const a = await openWindow(t, 1);
    await savedWindow(t, 'old', MAIN_LIST);
    t.commit.enqueue(() => {
      const tree = t.state.sync.tree;
      tree.update<WindowNode>('old', { archivedAt: 1 });
      tree.update<WindowNode>(a, { fromArchive: ghostPrint((id) => tree.get(id), a) });
    });
    await t.settle();
    expect(t.state.sync.isGhost(a)).toBe(true);
    return a;
  }

  it('moved between private and normal windows: a normal window, nothing pruned, no mark', async () => {
    const t = await testBackground({ lists });
    const a = await fromArchive(t);
    fakeChrome(t);

    await t.fromView({ type: 'move-to-list', nodeIds: [a], listId: VAULT, reopen: true });

    expect(windowNow(t, a)).toMatchObject({ listId: VAULT, archivedAt: undefined });
    expect(windowNow(t, a).fromArchive).toBeUndefined();
    expect(incognitoOf(t, a)).toBe(true);
    expect(t.state.sync.tree.get('old')).toMatchObject({ archivedAt: 1 });
  });

  it.each([
    [
      'moved between private and normal windows',
      (a: NodeId): FromViewMessage => ({
        type: 'move-to-list',
        nodeIds: [a],
        listId: VAULT,
        reopen: true,
      }),
    ],
    ['closed and kept', (a: NodeId): FromViewMessage => ({ type: 'save-close', nodeId: a })],
    ['deleted while open', (a: NodeId): FromViewMessage => ({ type: 'delete', nodeId: a })],
  ])(
    '%s, then undone: comes back as a normal window, the archive loses nothing',
    async (_, step) => {
      const t = await testBackground({ lists });
      const a = await fromArchive(t);
      fakeChrome(t);

      await t.fromView(step(a));
      // Out of the private list again: the yes the view asks for (decision 0004); other
      // steps leave no private list, and the yes changes nothing for them.
      await t.fromView({ type: 'undo', leave: [VAULT] });
      await t.settle();

      expect(t.state.sync.tree.get('old')).toMatchObject({ archivedAt: 1 });
      expect(windowNow(t, a)).toMatchObject({ listId: MAIN_LIST, archivedAt: undefined });
      expect(windowNow(t, a).fromArchive).toBeUndefined();
    },
  );
});

describe('a one-by-one window put back as it was', () => {
  /**
   * An open window, one by one and tab by tab in order: the saved tabs a and b, then the
   * open tab it came with. Gives its id and the addresses the browser is asked to open.
   */
  async function oneByOneOpen(t: Background) {
    const id = await openWindow(t, 1);
    t.commit.enqueue(() => {
      const tree = t.state.sync.tree;
      for (const [index, name] of ['a', 'b'].entries()) {
        tree.insert(
          {
            id: name,
            type: 'tab',
            chromeTabId: null,
            url: `https://example.com/${name}`,
            title: name,
            pinned: false,
            active: false,
          },
          id,
          index,
        );
      }
      tree.update<WindowNode>(id, { locked: true, nextOnClose: 'order' });
    });
    await t.settle();
    const fake = fakeChrome(t);
    // A window's first tab is created with the window.
    const opened = () =>
      [
        ...vi.mocked(browser.windows.create).mock.calls.map(([data]) => data?.url),
        ...vi.mocked(browser.tabs.create).mock.calls.map(([properties]) => properties.url),
      ].filter((url) => url !== undefined);
    return { id, fake, opened };
  }

  it('undo of its close opens the tab that was open, not its next tab; redo and undo again alike', async () => {
    const t = await testBackground({ lists: LISTS });
    const { id, fake, opened } = await oneByOneOpen(t);
    await t.fromView({ type: 'save-close', nodeId: id });
    expect(windowNow(t, id).chromeWindowId).toBeNull();

    await t.fromView({ type: 'undo' });
    expect(fake.created).toHaveLength(1);
    expect(opened()).toEqual(['https://example.com/normal-1']);
    expect(t.state.sync.tree.get('a')).toMatchObject({ chromeTabId: null });

    await t.fromView({ type: 'redo' });
    expect(windowNow(t, id).chromeWindowId).toBeNull();
    await t.fromView({ type: 'undo' });
    expect(opened()).toEqual(['https://example.com/normal-1', 'https://example.com/normal-1']);
  });

  it('a confirmed move into private windows opens the tab that was open there', async () => {
    const t = await testBackground({ lists: LISTS });
    const { id, fake, opened } = await oneByOneOpen(t);
    await t.fromView({ type: 'move-to-list', nodeIds: [id], listId: VAULT, reopen: true });
    expect(fake.created).toEqual([{ id: 5, incognito: true }]);
    expect(opened()).toEqual(['https://example.com/normal-1']);
    expect(t.views).not.toContainEqual(
      expect.objectContaining({ type: 'notice', message: expect.stringContaining('one by one') }),
    );
  });
});
