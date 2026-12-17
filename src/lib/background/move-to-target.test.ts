/**
 * Moving tabs and tab groups to a target, through the real queue, lists and handlers against a
 * fake browser: "Move ›" of the tree (`move-to-target`) and "Tab-Bat: Move this tab to ›" of the
 * browser's menu on a page. Each does what dropping the entries at the end of the target does:
 * open tabs move into an open window, a closed one opens with them or keeps them saved (saved
 * before they close), what is below them comes along, one step undo takes back; out of a private
 * list and between private and normal windows only with the yes; the target joins the targets
 * used last, unless it is kept private.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import type { ToViewMessage } from '../messages';
import type { ListInfo } from '../tree/lists';
import { windowOf } from '../tree/rules';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT: ListId = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];

/**
 * The browser's windows and tabs as moving, closing and opening use them: `tabs.move` moves
 * them in the model too. `removed` notes, for each tab closed, whether its entry was saved
 * (no browser id any more) at that moment.
 */
function fakeChrome(t: Background) {
  let nextTabId = 100;
  let nextWindowId = 50;
  const removed: { id: number; savedFirst: boolean }[] = [];
  const moves: number[] = [];
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data?: Browser.windows.CreateData) => {
    const id = nextWindowId++;
    const incognito = Boolean(data?.incognito);
    t.browserModel.open(id, incognito);
    let tab: Browser.tabs.Tab;
    if (data?.tabId !== undefined) {
      const moved = t.browserModel.tab(data.tabId)!;
      t.browserModel.removeTab(data.tabId);
      tab = t.browserModel.addTab(id, data.tabId, moved.url!);
    } else {
      tab = t.browserModel.addTab(id, nextTabId++, 'chrome://newtab/');
    }
    return Promise.resolve({ id, incognito, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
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
    for (const id of [ids].flat()) {
      const node = t.state.sync.nodeOfTab(id);
      removed.push({ id, savedFirst: node === undefined });
      t.browserModel.removeTab(id);
    }
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'move').mockImplementation(((
    ids: number | number[],
    props: { windowId?: number; index: number },
  ) => {
    [ids].flat().forEach((id, i) => {
      const tab = t.browserModel.tab(id)!;
      const windowId = props.windowId ?? tab.windowId;
      t.browserModel.removeTab(id);
      t.browserModel.addTab(windowId, id, tab.url!);
      // At the index asked (-1: the end), as the browser puts it.
      const strip = t.browserModel.windows.get(windowId)!.tabs;
      const moved = strip.pop()!;
      strip.splice(props.index < 0 ? strip.length : props.index + i, 0, moved);
    });
    moves.push(...[ids].flat());
    return Promise.resolve([]);
  }) as never);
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
  return { removed, moves };
}

/** An open window with tabs (ids windowId * 10 + 1 …), as the browser's events bring it. */
async function openWindow(
  t: Background,
  windowId: number,
  { incognito = false, list, tabs = 2 }: { incognito?: boolean; list?: ListId; tabs?: number } = {},
): Promise<{ window: NodeId; tabs: NodeId[] }> {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (let n = 1; n <= tabs; n++) {
    const tabId = windowId * 10 + n;
    t.events.tabCreated(t.browserModel.addTab(windowId, tabId, `https://example.com/${tabId}`));
  }
  await t.settle();
  const window = t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
  if (list !== undefined) {
    t.commit.enqueue(() => {
      // Put there as the user's own move would be.
      t.commit.allowCrossing('user-move');
      t.state.sync.tree.update(window, { listId: list });
    });
    await t.settle();
    expect(t.state.sync.tree.get(window)?.listId).toBe(list);
  }
  return { window, tabs: t.state.sync.tree.childrenOf(window).map((n) => n.id) };
}

/** A saved window with one saved tab, straight into the tree. */
async function savedWindow(t: Background, id: string, list: ListId = MAIN_LIST): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list }, ROOT_ID);
    tree.insert(
      {
        id: `${id}-1`,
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

const tree = (t: Background) => t.state.sync.tree;
const childIds = (t: Background, id: NodeId) =>
  tree(t)
    .childrenOf(id)
    .map((n) => n.id);
const tabIdOf = (t: Background, id: NodeId) => {
  const node = tree(t).get(id);
  return node?.type === 'tab' ? node.chromeTabId : undefined;
};
const notices = (t: Background) =>
  t.views.flatMap((m: ToViewMessage) => (m.type === 'notice' ? [m.message] : []));

afterEach(() => vi.restoreAllMocks());

describe('"Move ›" to a target in the tree', () => {
  it('an open tab goes to the end of an open window with its tabs below; one step to undo', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1, { tabs: 3 });
    const b = await openWindow(t, 2);
    const fake = fakeChrome(t);
    // The second tab of A below the first.
    t.commit.enqueue(() => void tree(t).move(a.tabs[1]!, a.tabs[0]!));
    await t.settle();

    await t.fromView({ type: 'move-to-target', nodeIds: [a.tabs[0]!], targetId: b.window });
    expect(childIds(t, b.window)).toEqual([...b.tabs, a.tabs[0]]);
    expect(childIds(t, a.tabs[0]!)).toEqual([a.tabs[1]]);
    expect(t.browserModel.windows.get(2)!.tabs.map((tab) => tab.id)).toEqual([21, 22, 11, 12]);
    expect(t.linkTargetsUsed()).toEqual([b.window]);
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.moved('Title of https://example.com/11', 0),
    );

    fake.moves.length = 0;
    await t.fromView({ type: 'undo' });
    // Back where they were, the tab below the first again: moved back open, the same tabs (not
    // closed and loaded anew, which would lose their history).
    expect(childIds(t, a.window)).toEqual([a.tabs[0], a.tabs[2]]);
    expect(childIds(t, a.tabs[0]!)).toEqual([a.tabs[1]]);
    expect(tabIdOf(t, a.tabs[0]!)).toBe(11);
    expect(tabIdOf(t, a.tabs[1]!)).toBe(12);
    expect(fake.removed).toEqual([]);
    expect(fake.moves).toEqual([11, 12]);
    expect(t.browserModel.windows.get(1)!.tabs.map((tab) => tab.id)).toEqual([11, 12, 13]);
    expect(childIds(t, b.window)).toEqual(b.tabs);

    // Redo moves them again, still open.
    await t.fromView({ type: 'redo' });
    expect(childIds(t, b.window)).toEqual([...b.tabs, a.tabs[0]]);
    expect(t.browserModel.windows.get(2)!.tabs.map((tab) => tab.id)).toEqual([21, 22, 11, 12]);
    expect(fake.removed).toEqual([]);
  });

  it('the only tab of a window: the emptied window is no step; undo brings it back', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1, { tabs: 1 });
    const b = await openWindow(t, 2);
    const fake = fakeChrome(t);
    await t.fromView({ type: 'move-to-target', nodeIds: [a.tabs[0]!], targetId: b.window });
    // The browser closes the emptied window.
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    // Closed at once, not left closing for the grace that would make it "Window closed".
    const left = tree(t).get(a.window);
    expect(left?.type === 'window' ? left.closingSince : undefined).toBeUndefined();
    expect(t.commit.undoState().undo).toHaveLength(1);
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.moved('Title of https://example.com/11', 0),
    );

    await t.fromView({ type: 'undo' });
    const back = windowOf(tree(t).map, a.tabs[0]!);
    expect(back?.id).toBe(a.window);
    expect(back?.type === 'window' && back.chromeWindowId).toBe(50);
    expect(tabIdOf(t, a.tabs[0]!)).toBe(11);
    expect(fake.removed).toEqual([]);

    // Redo empties the window again: no step "Window closed" of its own either, which would
    // clear the redo list and be what the next undo takes back.
    await t.fromView({ type: 'redo' });
    expect(childIds(t, b.window)).toEqual([...b.tabs, a.tabs[0]]);
    // Marked before the browser closes it: its closing then finishes at once, no step.
    expect(t.state.movedAway.get(50)).toBe(a.window);
    t.browserModel.windows.delete(50);
    t.events.windowRemoved(50);
    await t.settle();
    const again = tree(t).get(a.window);
    expect(again?.type === 'window' ? again.closingSince : undefined).toBeUndefined();
    expect(t.commit.undoState().undo).toHaveLength(1);
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.moved('Title of https://example.com/11', 0),
    );
    await t.fromView({ type: 'undo' });
    expect(windowOf(tree(t).map, a.tabs[0]!)?.id).toBe(a.window);
    expect(tabIdOf(t, a.tabs[0]!)).toBe(11);
  });

  it('several tabs of two windows: one step, in their order', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    const c = await openWindow(t, 3);
    fakeChrome(t);
    await t.fromView({
      type: 'move-to-target',
      nodeIds: [b.tabs[1]!, a.tabs[0]!],
      targetId: c.window,
    });
    expect(childIds(t, c.window)).toEqual([...c.tabs, b.tabs[1], a.tabs[0]]);
    expect(t.commit.undoState().undo).toHaveLength(1);
  });

  it('is said to the view that asked: what moved and where; a private list is not named', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1, { tabs: 4 });
    await savedWindow(t, 's');
    t.commit.enqueue(() => void tree(t).update('s', { name: 'Work' } as Partial<WindowNode>));
    const vault = await openWindow(t, 3, { list: VAULT });
    fakeChrome(t);
    const said = async (nodeIds: NodeId[], targetId: NodeId) => {
      t.views.length = 0;
      await t.fromView({ type: 'move-to-target', nodeIds, targetId });
      return notices(t);
    };
    const { moved, movedHere, movedWhat } = texts.linkMenu.move;
    expect(await said([a.tabs[0]!], 's')).toEqual([moved(movedWhat(1, false), 'Work')]);
    expect(await said([a.tabs[1]!, a.tabs[2]!], 's')).toEqual([moved(movedWhat(2, false), 'Work')]);
    // Already in that window: put at its end, no move.
    expect(await said([a.tabs[0]!], 's')).toEqual([]);
    expect(await said([a.tabs[3]!], vault.window)).toEqual([movedHere(movedWhat(1, false))]);
  });

  it('into a closed window: it opens with the tab, or keeps it saved, saved before it closes', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    await savedWindow(t, 's');
    fakeChrome(t);
    await t.fromView({ type: 'move-to-target', nodeIds: [a.tabs[0]!], targetId: 's' });
    expect(tree(t).get('s')).toMatchObject({ chromeWindowId: 50 });
    expect(childIds(t, 's')).toEqual(['s-1', a.tabs[0]]);
    expect(tabIdOf(t, a.tabs[0]!)).toBe(11);

    const u = await testBackground({ lists: LISTS });
    const ua = await openWindow(u, 1);
    await savedWindow(u, 's');
    const fake = fakeChrome(u);
    u.state.moveIntoSaved = 'close';
    await u.fromView({ type: 'move-to-target', nodeIds: [ua.tabs[0]!], targetId: 's' });
    expect(tree(u).get('s')).toMatchObject({ chromeWindowId: null });
    expect(childIds(u, 's')).toEqual(['s-1', ua.tabs[0]]);
    expect(fake.removed).toEqual([{ id: 11, savedFirst: true }]);
    const stored = await u.store.loadNodes();
    expect(stored.find((n) => n.id === ua.tabs[0])?.parentId).toBe('s');

    await u.fromView({ type: 'undo' });
    expect(childIds(u, ua.window)).toContain(ua.tabs[0]);
    expect(tabIdOf(u, ua.tabs[0]!)).not.toBe(null);
  });

  it('into a tab group of a closed window: at its end', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    await savedWindow(t, 's');
    fakeChrome(t);
    t.state.moveIntoSaved = 'close';
    t.commit.enqueue(() => {
      tree(t).insert(
        { id: 'g', type: 'group', chromeGroupId: null, title: 'Read', color: 'blue' },
        's',
      );
      tree(t).insert(
        {
          id: 'g1',
          type: 'tab',
          chromeTabId: null,
          url: 'https://example.com/g1',
          title: 'g1',
          pinned: false,
          active: false,
        },
        'g',
      );
    });
    await t.settle();
    await t.fromView({ type: 'move-to-target', nodeIds: [a.tabs[0]!], targetId: 'g' });
    expect(childIds(t, 'g')).toEqual(['g1', a.tabs[0]]);
    expect(t.linkTargetsUsed()).toEqual(['g']);
  });

  it('a target gone is said; nothing moves', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    fakeChrome(t);
    await t.fromView({ type: 'move-to-target', nodeIds: [a.tabs[0]!], targetId: 'gone' });
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(notices(t)).toContain(texts.linkMenu.move.targetGone);
    expect(t.linkTargetsUsed()).toEqual([]);
  });
});

describe('"Move ›" with private windows and lists', () => {
  it('out of a private window only with the yes to reopen it; then it opens as a normal tab', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true });
    const b = await openWindow(t, 2);
    fakeChrome(t);
    expect(tree(t).get(p.window)?.listId).toBe(PRIVATE_LIST);

    await t.fromView({ type: 'move-to-target', nodeIds: [p.tabs[0]!], targetId: b.window });
    // The yes to leaving the private windows alone is not the yes to reopen it.
    await t.fromView({
      type: 'move-to-target',
      nodeIds: [p.tabs[0]!],
      targetId: b.window,
      leave: true,
    });
    expect(childIds(t, p.window)).toEqual(p.tabs);
    expect(t.linkTargetsUsed()).toEqual([]);

    await t.fromView({
      type: 'move-to-target',
      nodeIds: [p.tabs[0]!],
      targetId: b.window,
      reopen: true,
      leave: true,
    });
    expect(childIds(t, b.window)).toEqual([...b.tabs, p.tabs[0]]);
    expect(tabIdOf(t, p.tabs[0]!)).not.toBe(71);
    // The target is a normal window: it is kept, and nothing of the private one.
    expect(t.linkTargetsUsed()).toEqual([b.window]);
  });

  it('out of a private window into a closed window: as "Open tabs moved into a closed window" says', async () => {
    const moved = async (mode: 'open-moved' | 'open-all' | 'close') => {
      const t = await testBackground({ lists: LISTS });
      const p = await openWindow(t, 7, { incognito: true });
      await savedWindow(t, 's');
      const fake = fakeChrome(t);
      t.state.moveIntoSaved = mode;
      await t.fromView({
        type: 'move',
        nodeId: p.tabs[0]!,
        targetId: 's',
        position: 'inside',
        reopen: true,
        leave: true,
      });
      expect(childIds(t, 's')).toEqual(['s-1', p.tabs[0]]);
      // Saved before it closed in the private window.
      expect(fake.removed).toEqual([{ id: 71, savedFirst: true }]);
      return { t, p };
    };
    const one = await moved('open-moved');
    expect(tree(one.t).get('s')).toMatchObject({ chromeWindowId: 50 });
    expect(tabIdOf(one.t, one.p.tabs[0]!)).not.toBe(null);
    expect(tabIdOf(one.t, 's-1')).toBe(null);
    // Undo closes that window again and opens the tab in a private window.
    await one.t.fromView({ type: 'undo' });
    expect(tree(one.t).get('s')).toMatchObject({ chromeWindowId: null });
    expect(windowOf(tree(one.t).map, one.p.tabs[0]!)?.id).toBe(one.p.window);
    expect(tabIdOf(one.t, one.p.tabs[0]!)).not.toBe(null);

    const all = await moved('open-all');
    expect(tree(all.t).get('s')).toMatchObject({ chromeWindowId: 50 });
    expect(tabIdOf(all.t, all.p.tabs[0]!)).not.toBe(null);
    expect(tabIdOf(all.t, 's-1')).not.toBe(null);

    const closed = await moved('close');
    expect(tree(closed.t).get('s')).toMatchObject({ chromeWindowId: null });
    expect(tabIdOf(closed.t, closed.p.tabs[0]!)).toBe(null);
    expect(closed.t.browserModel.windows.size).toBe(1);
  });

  it('the last tab of a private window into a closed window: the private window goes; undo opens it privately again', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true, tabs: 1 });
    await savedWindow(t, 's');
    fakeChrome(t);
    const [moved] = p.tabs;
    await t.fromView({
      type: 'move',
      nodeId: moved!,
      targetId: 's',
      position: 'inside',
      reopen: true,
      leave: true,
    });
    // The browser closes the private window with its last tab, as it does.
    t.browserModel.windows.delete(7);
    t.events.tabRemoved(71, { windowId: 7, isWindowClosing: true });
    t.events.windowRemoved(7);
    await t.settle();
    expect(tree(t).get(p.window)).toBeUndefined();
    expect(childIds(t, 's')).toEqual(['s-1', moved]);
    expect(tree(t).get('s')).toMatchObject({ chromeWindowId: 50 });
    expect(t.browserModel.windows.get(50)?.incognito).toBeFalsy();

    await t.fromView({ type: 'undo' });
    const back = windowOf(tree(t).map, moved!);
    expect(back?.listId).toBe(PRIVATE_LIST);
    expect(back?.chromeWindowId).not.toBe(null);
    expect(t.browserModel.windows.get(back!.chromeWindowId!)?.incognito).toBe(true);
    expect(tabIdOf(t, moved!)).not.toBe(null);
    expect(tree(t).get('s')).toMatchObject({ chromeWindowId: null });
  });

  it('a normal tab into a closed window of a list that opens privately: it opens privately there', async () => {
    const opens: ListInfo[] = [
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: VAULT, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
    ];
    const t = await testBackground({ lists: opens });
    const a = await openWindow(t, 1);
    await savedWindow(t, 's', VAULT);
    const fake = fakeChrome(t);
    await t.fromView({
      type: 'move',
      nodeId: a.tabs[0]!,
      targetId: 's',
      position: 'inside',
      reopen: true,
    });
    expect(fake.removed).toEqual([{ id: 11, savedFirst: true }]);
    expect(childIds(t, 's')).toEqual(['s-1', a.tabs[0]]);
    const opened = tree(t).get('s');
    expect(opened?.type === 'window' && opened.chromeWindowId).not.toBe(null);
    const windowId = opened?.type === 'window' ? opened.chromeWindowId : null;
    expect(t.browserModel.windows.get(windowId!)?.incognito).toBe(true);
    expect(tabIdOf(t, a.tabs[0]!)).not.toBe(null);
    expect(tabIdOf(t, 's-1')).toBe(null);
  });

  /** The browser closed a window, as its events say once Tab-Bat closed it. */
  async function closedInBrowser(t: Background, windowId: number, tabIds: number[]): Promise<void> {
    for (const id of tabIds) t.events.tabRemoved(id, { windowId, isWindowClosing: true });
    t.events.windowRemoved(windowId);
    await t.settle();
  }

  const merge = (nodeId: NodeId, targetId: NodeId) =>
    ({ type: 'move', nodeId, targetId, position: 'inside', reopen: true, leave: true }) as const;

  it.each(['open-moved', 'open-all', 'close'] as const)(
    'a whole private window merged into a closed window follows the setting too (%s); undo opens it privately again',
    async (mode) => {
      const t = await testBackground({ lists: LISTS });
      const p = await openWindow(t, 7, { incognito: true });
      await savedWindow(t, 's');
      fakeChrome(t);
      t.state.moveIntoSaved = mode;
      await t.fromView(merge(p.window, 's'));
      await closedInBrowser(t, 7, [71, 72]);

      expect(t.browserModel.windows.has(7)).toBe(false);
      expect(tree(t).get(p.window)).toBeUndefined();
      expect(childIds(t, 's')).toEqual(['s-1', ...p.tabs]);
      const opens = mode !== 'close';
      expect(tree(t).get('s')).toMatchObject({ chromeWindowId: opens ? 50 : null });
      expect(p.tabs.map((id) => tabIdOf(t, id) !== null)).toEqual([opens, opens]);
      expect(tabIdOf(t, 's-1') !== null).toBe(mode === 'open-all');
      expect(t.browserModel.windows.size).toBe(opens ? 1 : 0);
      if (opens) expect(t.browserModel.windows.get(50)?.incognito).toBe(false);

      await t.fromView({ type: 'undo' });
      expect(tree(t).get('s')).toMatchObject({ chromeWindowId: null });
      expect(childIds(t, 's')).toEqual(['s-1']);
      const back = tree(t).get(p.window);
      const backId = back?.type === 'window' ? back.chromeWindowId : null;
      expect(back).toMatchObject({ listId: PRIVATE_LIST });
      expect(t.browserModel.windows.get(backId!)?.incognito).toBe(true);
      expect(childIds(t, p.window)).toEqual(p.tabs);
      expect(p.tabs.map((id) => tabIdOf(t, id) !== null)).toEqual([true, true]);
      expect(t.browserModel.windows.size).toBe(1);
      // Private again: nothing of it stays in the database.
      const stored = (await t.store.loadNodes()).map((n) => n.id);
      for (const id of [p.window, ...p.tabs]) expect(stored).not.toContain(id);
    },
  );

  it('a whole private window merged into an open window opens its tabs there, the one in front last; undo takes only those back', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true });
    const b = await openWindow(t, 2);
    t.commit.enqueue(() => {
      tree(t).update<TabNode>(p.tabs[0]!, { active: true });
      tree(t).update<TabNode>(p.tabs[1]!, { active: false });
    });
    await t.settle();
    fakeChrome(t);
    await t.fromView(merge(p.window, b.window));
    await closedInBrowser(t, 7, [71, 72]);
    expect(childIds(t, b.window)).toEqual([...b.tabs, ...p.tabs]);
    expect(t.browserModel.windows.get(2)?.tabs).toHaveLength(4);
    expect(vi.mocked(browser.tabs.update).mock.calls.at(-1)).toEqual([
      tabIdOf(t, p.tabs[0]!),
      { active: true },
    ]);

    await t.fromView({ type: 'undo' });
    expect(childIds(t, b.window)).toEqual(b.tabs);
    expect(t.browserModel.windows.get(2)?.tabs.map((tab) => tab.id)).toEqual([21, 22]);
    const back = tree(t).get(p.window);
    expect(back?.type === 'window' && back.chromeWindowId).not.toBe(null);
    expect(p.tabs.map((id) => tabIdOf(t, id) !== null)).toEqual([true, true]);
  });

  it('a whole private window merged, the closed window refused: its tabs stay saved there', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true });
    await savedWindow(t, 's');
    fakeChrome(t);
    vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('refused'));
    await t.fromView(merge(p.window, 's'));
    await closedInBrowser(t, 7, [71, 72]);
    expect(childIds(t, 's')).toEqual(['s-1', ...p.tabs]);
    expect(p.tabs.map((id) => tabIdOf(t, id))).toEqual([null, null]);
    // Said once, not once per tab.
    expect(notices(t).filter((text) => text === texts.background.windowNotOpened)).toHaveLength(1);
    expect(t.commit.latest('undo')).toMatchObject({ reopen: [p.window] });
  });

  it('a normal window merged into a closed window of a list that opens privately opens it privately; undo opens the normal one again', async () => {
    const t = await testBackground({
      lists: [LISTS[0]!, { ...LISTS[1]!, openPrivately: true }],
    });
    const a = await openWindow(t, 1);
    await savedWindow(t, 's', VAULT);
    fakeChrome(t);
    await t.fromView(merge(a.window, 's'));
    await closedInBrowser(t, 1, [11, 12]);
    expect(childIds(t, 's')).toEqual(['s-1', ...a.tabs]);
    expect(tree(t).get('s')).toMatchObject({ chromeWindowId: 50 });
    expect(t.browserModel.windows.get(50)?.incognito).toBe(true);
    expect(tabIdOf(t, 's-1')).toBe(null);

    await t.fromView({ type: 'undo', leave: [VAULT] });
    expect(tree(t).get('s')).toMatchObject({ chromeWindowId: null });
    const back = tree(t).get(a.window);
    const backId = back?.type === 'window' ? back.chromeWindowId : null;
    expect(t.browserModel.windows.get(backId!)?.incognito).toBe(false);
    expect(childIds(t, a.window)).toEqual(a.tabs);
  });

  it('out of a private window to a target gone or refused: nothing closes, and it is said', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true, tabs: 1 });
    await savedWindow(t, 's');
    const fake = fakeChrome(t);
    const agreed = { reopen: true, leave: true } as const;
    // The target went away while the question was open (here, another view, or a device).
    t.commit.enqueue(() => void tree(t).remove('s'));
    await t.settle();
    await t.fromView({
      type: 'move',
      nodeId: p.tabs[0]!,
      targetId: 's',
      position: 'inside',
      ...agreed,
    });
    // A tab before a window of the top level: a place it may not go.
    await savedWindow(t, 'r');
    await t.fromView({
      type: 'move',
      nodeId: p.tabs[0]!,
      targetId: 'r',
      position: 'before',
      ...agreed,
    });
    expect(fake.removed).toEqual([]);
    expect(childIds(t, p.window)).toEqual(p.tabs);
    expect(tabIdOf(t, p.tabs[0]!)).toBe(71);
    const gone = (t: Background) =>
      notices(t).filter((notice) => notice === texts.background.moveTargetGone);
    expect(gone(t)).toHaveLength(2);

    // The whole private window: it stays open as it is.
    const remove = vi.mocked(browser.windows.remove);
    await t.fromView({
      type: 'move',
      nodeId: p.window,
      targetId: 'gone',
      position: 'inside',
      ...agreed,
    });
    await t.fromView({
      type: 'move',
      nodeId: p.window,
      targetId: 'r-1',
      position: 'inside',
      ...agreed,
    });
    expect(remove).not.toHaveBeenCalled();
    expect(tree(t).get(p.window)).toMatchObject({ chromeWindowId: 7 });
    expect(tabIdOf(t, p.tabs[0]!)).toBe(71);
  });

  it('out of a private window onto a list gone meanwhile: nothing closes, and it is said', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true, tabs: 1 });
    const fake = fakeChrome(t);
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [p.window],
      listId: listId('gone'),
      reopen: true,
      leave: true,
    });
    expect(vi.mocked(browser.windows.remove)).not.toHaveBeenCalled();
    expect(fake.removed).toEqual([]);
    expect(tree(t).get(p.window)).toMatchObject({ chromeWindowId: 7, listId: PRIVATE_LIST });
    expect(notices(t).filter((n) => n === texts.background.moveTargetGone)).toHaveLength(1);
  });

  it('into a private list: only that, never kept among the targets used last', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const v = await openWindow(t, 2, { list: VAULT });
    fakeChrome(t);
    await t.fromView({ type: 'move-to-target', nodeIds: [a.tabs[0]!], targetId: v.window });
    expect(childIds(t, v.window)).toEqual([...v.tabs, a.tabs[0]]);
    expect(t.linkTargetsUsed()).toEqual([]);
  });

  it('out of a private list only with the yes to leave it', async () => {
    const t = await testBackground({ lists: LISTS });
    const v = await openWindow(t, 2, { list: VAULT });
    const a = await openWindow(t, 1);
    fakeChrome(t);
    await t.fromView({ type: 'move-to-target', nodeIds: [v.tabs[0]!], targetId: a.window });
    expect(childIds(t, v.window)).toEqual(v.tabs);
    await t.fromView({
      type: 'move-to-target',
      nodeIds: [v.tabs[0]!],
      targetId: a.window,
      leave: true,
    });
    expect(childIds(t, a.window)).toEqual([...a.tabs, v.tabs[0]]);
  });
});

describe('"Tab-Bat: Move this tab to ›" in the browser\'s menu', () => {
  it('is built with the targets of the other menus, under its own ids, on pages', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    await openWindow(t, 2, { list: VAULT });
    await t.links.build();
    // Beside "Add this page to": both under Tab-Bat's own entry, with short titles.
    expect(t.linkMenuItems.get('tb-pages')).toMatchObject({ title: 'Tab-Bat', contexts: ['page'] });
    const root = t.linkMenuItems.get('tb-move');
    expect(root).toMatchObject({
      title: texts.linkMenu.move.windowTitle,
      contexts: ['page'],
      parentId: 'tb-pages',
    });
    expect(t.linkMenuItems.has(`tb-move:open:t:${a.window}`)).toBe(true);
    // No target of a list kept private.
    expect([...t.linkMenuItems.keys()].filter((id) => id.startsWith('tb-move:open:t:'))).toEqual([
      `tb-move:open:t:${a.window}`,
    ]);
  });

  it('moves the tab the menu was used in, says where, and keeps the target', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.links.clicked({ menuItemId: `tb-move:open:t:${b.window}` }, { id: 11, incognito: false });
    await t.settle();
    expect(childIds(t, b.window)).toEqual([...b.tabs, a.tabs[0]]);
    expect(notices(t).at(-1)).toMatch(/^Tab moved to “/);
    expect(t.linkTargetsUsed()).toEqual([b.window]);
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.moved('Title of https://example.com/11', 0),
    );
    expect(t.linkWindows).toEqual([]);
  });

  it('a tab Tab-Bat does not know is said, nothing waits', async () => {
    const t = await testBackground({ lists: LISTS });
    const b = await openWindow(t, 2);
    t.links.clicked({ menuItemId: `tb-move:open:t:${b.window}` }, { id: 999, incognito: false });
    await t.settle();
    expect(notices(t)).toContain(texts.linkMenu.move.notInTree);
    expect(t.linkWindows).toEqual([]);
  });

  it('"Find a target …" and a target gone open the small window; a pick moves it', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.links.clicked({ menuItemId: 'tb-move:find' }, { id: 11, incognito: false });
    t.links.clicked({ menuItemId: 'tb-move:open:t:gone' }, { id: 11, incognito: false });
    await t.settle();
    expect(t.linkWindows).toHaveLength(2);
    const [token] = t.linkWindows;
    expect(t.links.view(token!)).toMatchObject({
      link: { nodeId: a.tabs[0], url: 'https://example.com/11' },
    });
    await t.fromView({ type: 'link-add', token: token!, targetId: b.window });
    expect(childIds(t, b.window)).toEqual([...b.tabs, a.tabs[0]]);
    expect(t.views).toContainEqual({ type: 'link', token, added: true });
  });

  /** A tab of window 1 waiting in the small window, opened with "Find a target …". */
  async function finding(t: Background): Promise<{ a: NodeId[]; token: string }> {
    const a = await openWindow(t, 1);
    t.links.clicked({ menuItemId: 'tb-move:find' }, { id: 11, incognito: false });
    await t.settle();
    return { a: a.tabs, token: t.linkWindows.at(-1)! };
  }
  /** A saved window that was maximized when it closed. */
  async function savedMaximized(t: Background): Promise<void> {
    await savedWindow(t, 's');
    t.commit.enqueue(() => void tree(t).update<WindowNode>('s', { state: 'maximized' }));
    await t.settle();
  }

  it('the small window closes at the pick, before the move starts', async () => {
    const t = await testBackground({ lists: LISTS });
    const { a, token } = await finding(t);
    await savedMaximized(t);
    fakeChrome(t);
    const before = childIds(t, 's');
    let atClose: unknown;
    t.whenLinkWindowCloses.run = () => {
      atClose = {
        inTree: childIds(t, 's'),
        created: vi.mocked(browser.windows.create).mock.calls.length,
        told: t.views.some((m) => m.type === 'link' && m.token === token && m.added === true),
      };
    };
    await t.fromView({ type: 'link-add', token, targetId: 's' });
    expect(atClose).toEqual({ inTree: before, created: 0, told: true });
    expect(t.linkWindowsClosed).toEqual([token]);
    expect(childIds(t, 's')).toEqual([...before, a[0]]);
    // How long the browser took for the steps after that: times only.
    for (const kind of ['move-maximized', 'move-groups']) {
      const entry = t.logged.find((one) => one.kind === kind);
      expect(entry?.data).toEqual({ node: 's', ms: expect.any(Number) });
    }
  });

  it('a small window gone by the answer, and a target window gone meanwhile, stop nothing: the move is one step', async () => {
    const t = await testBackground({ lists: LISTS });
    const { a, token } = await finding(t);
    await savedMaximized(t);
    fakeChrome(t);
    vi.mocked(browser.windows.update).mockRejectedValue(new Error('No window'));
    vi.mocked(browser.tabs.query).mockRejectedValue(new Error('No window'));
    const port = {
      postMessage: () => {
        throw new Error('Attempting to use a disconnected port object');
      },
    };
    t.commit.enqueue(() => t.links.answer(token, 's', { leave: false }, port));
    await t.settle();
    expect(childIds(t, 's')).toEqual(['s-1', a[0]]);
    expect(t.commit.latest('undo')).toMatchObject({ close: ['s'], reopen: [a[0]] });
  });

  it('out of a private window, the opened window gone meanwhile: the move is one step all the same', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true });
    await savedMaximized(t);
    fakeChrome(t);
    t.state.moveIntoSaved = 'open-all';
    vi.mocked(browser.windows.update).mockRejectedValue(new Error('No window'));
    vi.mocked(browser.tabs.update).mockRejectedValue(new Error('No tab'));
    await t.fromView({
      type: 'move',
      nodeId: p.window,
      targetId: 's',
      position: 'inside',
      reopen: true,
      leave: true,
    });
    expect(childIds(t, 's')).toEqual(['s-1', ...p.tabs]);
    expect(t.commit.latest('undo')).toMatchObject({ close: ['s'], reopen: [p.window] });
  });

  it('a move that fails after the small window closed is said in the Tab-Bat window when no view is open', async () => {
    const failed = async (open: boolean) => {
      const t = await testBackground({ lists: LISTS });
      const { token } = await finding(t);
      await savedWindow(t, 's');
      fakeChrome(t);
      t.noticeView.open = open;
      vi.mocked(browser.windows.create).mockRejectedValue(new Error('refused'));
      await t.fromView({ type: 'link-add', token, targetId: 's' });
      expect(t.linkWindowsClosed).toEqual([token]);
      expect(notices(t)).toContain(texts.background.movingRefused);
      return t.broughtUp;
    };
    expect(await failed(false)).toEqual([texts.background.movingRefused]);
    expect(await failed(true)).toEqual([]);
  });

  it('a move that breaks off after the small window closed is said too; a move done brings nothing up', async () => {
    const errors: unknown[] = [];
    const t = await testBackground({ lists: LISTS, onError: (error) => errors.push(error) });
    const { token } = await finding(t);
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.noticeView.open = false;
    const move = vi.spyOn(t.state.sync, 'move').mockImplementationOnce(() => {
      throw new Error('broken');
    });
    await t.fromView({ type: 'link-add', token, targetId: b.window });
    expect(errors).toHaveLength(1);
    expect(t.broughtUp).toEqual([texts.background.movingRefused]);

    move.mockRestore();
    t.links.clicked({ menuItemId: 'tb-move:find' }, { id: 11, incognito: false });
    await t.settle();
    await t.fromView({ type: 'link-add', token: t.linkWindows.at(-1)!, targetId: b.window });
    expect(childIds(t, b.window)).toHaveLength(3);
    expect(t.broughtUp).toHaveLength(1);
  });

  it('a move between private and normal windows that is refused: only that is said, and the target is not kept', async () => {
    const t = await testBackground({
      lists: [LISTS[0]!, { ...LISTS[1]!, openPrivately: true }],
    });
    const { a, token } = await finding(t);
    await savedWindow(t, 'd', VAULT);
    fakeChrome(t);
    vi.mocked(browser.windows.create).mockRejectedValue(new Error('refused'));
    await t.fromView({ type: 'link-add', token, targetId: 'd', reopen: true, leave: true });
    // Kept in that list, saved: it did not open there.
    expect(tabIdOf(t, a[0]!)).toBe(null);
    expect(notices(t).at(-1)).toBe(texts.background.privateNotAllowed);

    const u = await testBackground({ lists: LISTS });
    const p = await openWindow(u, 7, { incognito: true });
    await savedWindow(u, 's');
    fakeChrome(u);
    vi.mocked(browser.windows.create).mockRejectedValue(new Error('refused'));
    const nodeIds = [p.tabs[0]!];
    await u.fromView({ type: 'move-to-target', nodeIds, targetId: 's', reopen: true, leave: true });
    expect(u.linkTargetsUsed()).toEqual([]);
  });

  it('a move done whose tab group the browser refused waits for the Tab-Bat window; nothing opens it', async () => {
    const t = await testBackground({ lists: LISTS });
    const { a, token } = await finding(t);
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.noticeView.open = false;
    vi.spyOn(t.state.sync, 'move').mockImplementationOnce((...given) => {
      t.said(texts.background.groupingRefused, { outcome: 'partly' });
      t.said(texts.background.backupFailed('full'));
      return t.state.sync.move(...given);
    });
    await t.fromView({ type: 'link-add', token, targetId: b.window });
    expect(childIds(t, b.window)).toContain(a[0]);
    expect(t.broughtUp).toEqual([]);
    expect(t.noticesWaiting).toEqual([texts.background.groupingRefused]);
  });

  it('from a private window: asked in the small window, always; moved only with the yes', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true });
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.links.clicked({ menuItemId: `tb-move:open:t:${b.window}` }, { id: 71, incognito: true });
    await t.settle();
    expect(t.linkWindows).toHaveLength(1);
    const [token] = t.linkWindows;
    expect(t.links.view(token!)).toMatchObject({
      link: { nodeId: p.tabs[0], ask: { targetId: b.window }, fromPrivate: {} },
    });
    expect(childIds(t, p.window)).toEqual(p.tabs);
    expect(t.linkTargetsUsed()).toEqual([]);

    // A yes to leaving only does not reopen it: asked again.
    await t.fromView({ type: 'link-add', token: token!, targetId: b.window, leave: true });
    expect(childIds(t, p.window)).toEqual(p.tabs);
    expect(t.linkWindowsClosed).toEqual([]);
    await t.fromView({
      type: 'link-add',
      token: token!,
      targetId: b.window,
      leave: true,
      reopen: true,
      confirmed: true,
    });
    expect(childIds(t, b.window)).toEqual([...b.tabs, p.tabs[0]]);
    expect(t.views).toContainEqual({ type: 'link', token, added: true });
  });

  it('out of a private list: asked in the small window; moved only with the yes to leave it', async () => {
    const t = await testBackground({ lists: LISTS });
    const v = await openWindow(t, 3, { list: VAULT });
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.links.clicked({ menuItemId: `tb-move:open:t:${b.window}` }, { id: 31, incognito: false });
    await t.settle();
    expect(t.linkWindows).toHaveLength(1);
    const [token] = t.linkWindows;
    expect(childIds(t, v.window)).toEqual(v.tabs);
    await t.fromView({ type: 'link-add', token: token!, targetId: b.window, leave: true });
    expect(childIds(t, b.window)).toEqual([...b.tabs, v.tabs[0]]);
  });

  it('into the private windows from a list that opens privately: asked, then moved', async () => {
    const opens: ListInfo[] = [
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: VAULT, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
    ];
    const t = await testBackground({ lists: opens });
    const v = await openWindow(t, 3, { incognito: true, list: VAULT });
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    t.links.clicked({ menuItemId: 'tb-move:find' }, { id: 31, incognito: true });
    await t.settle();
    const [token] = t.linkWindows;
    await t.fromView({ type: 'link-add', token: token!, targetId: p.window });
    expect(t.links.view(token!)).toMatchObject({ link: { ask: { targetId: p.window } } });
    expect(childIds(t, v.window)).toEqual(v.tabs);
    await t.fromView({ type: 'link-add', token: token!, targetId: p.window, confirmed: true });
    expect(childIds(t, p.window)).toEqual([...p.tabs, v.tabs[0]]);
    expect(t.linkTargetsUsed()).toEqual([]);
  });

  it('a tab gone while it waited: nothing waits any more', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.links.clicked({ menuItemId: 'tb-move:find' }, { id: 11, incognito: false });
    await t.settle();
    const [token] = t.linkWindows;
    t.commit.enqueue(() => void tree(t).remove(a.tabs[0]!));
    await t.settle();
    await t.fromView({ type: 'link-add', token: token!, targetId: b.window });
    expect(childIds(t, b.window)).toEqual(b.tabs);
    expect(t.views.at(-1)).toEqual({ type: 'link', token });
    expect(t.links.view(token!)).toEqual({ type: 'link', token });
  });
});
