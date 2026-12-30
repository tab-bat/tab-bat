/**
 * A tab that comes into a window and is there already, through the real queue and handlers
 * against a fake browser: after a move, copy, paste or drop in the tree the view is told, with
 * the way to keep only the older one; from the popup and the browser's menu it is asked first.
 * The older one keeps its place and gets the marks of the one that goes, one undo takes back all
 * of it, no next tab opens, and nothing of it is stored or logged for private windows.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import { confirmed, type FromViewMessage, type ToViewMessage } from '../messages';
import type { ListInfo } from '../tree/lists';
import { cleanItems } from '../tree/markdown';
import { windowOf } from '../tree/rules';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { WINDOW_CLOSE_GRACE_MS } from './context';
import { testBackground } from './test-background';
import { closesEmptied, fakeChrome, openWindow } from './test-chrome';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];
const tree = (t: Background) => t.state.sync.tree;
const tab = (t: Background, id: NodeId) => tree(t).get(id) as TabNode | undefined;
const children = (t: Background, id: NodeId) =>
  tree(t)
    .childrenOf(id)
    .map((n) => n.id);
const isOpen = (t: Background, id: NodeId) => (tab(t, id)?.chromeTabId ?? null) !== null;
const inWindow = (t: Background, id: NodeId) => windowOf(tree(t).map, id)?.id;
type NoticeMessage = Extract<ToViewMessage, { type: 'notice' }>;
const notices = (t: Background) => t.views.filter((m): m is NoticeMessage => m.type === 'notice');
const twice = (t: Background) => notices(t).findLast((m) => m.twice);
const ask = (t: Background) =>
  t.views.findLast((m) => m.type === 'link' && m.link?.ask) as
    Extract<ToViewMessage, { type: 'link' }> | undefined;

/** The saved window "Reading" with saved tabs r1, r2, r3. */
async function reading(t: Background, list: ListId = MAIN_LIST, more: Partial<WindowNode> = {}) {
  t.commit.enqueue(() => {
    const window = { id: 'r', type: 'window', name: 'Reading', chromeWindowId: null } as const;
    tree(t).insert({ ...window, createdAt: 0, listId: list, ...more }, ROOT_ID);
    for (const id of ['r1', 'r2', 'r3']) {
      const url = `https://example.com/${id}`;
      const saved = { chromeTabId: null, pinned: false, active: false } as const;
      tree(t).insert({ id, type: 'tab', url, title: id, ...saved }, 'r');
    }
  });
  await t.settle();
}

/** Window 1 with open tabs 11, 12, 13 and "Reading", whose r2 has the address of 11. */
async function world({
  list,
  incognito,
  window,
  marks = {},
  older = {},
}: {
  list?: ListId;
  incognito?: boolean;
  window?: Partial<WindowNode>;
  marks?: Partial<TabNode>;
  older?: Partial<TabNode>;
} = {}) {
  const t = await testBackground({ lists: LISTS });
  const a = await openWindow(t, 1, { tabs: 3, list, incognito });
  await reading(t, MAIN_LIST, window);
  const fake = fakeChrome(t);
  closesEmptied(t);
  const [one] = a.tabs as [NodeId];
  t.commit.enqueue(() => {
    tree(t).update<TabNode>('r2', { url: tab(t, one)!.url, ...older });
    if (Object.keys(marks).length > 0) tree(t).update<TabNode>(one, marks);
  });
  await t.settle();
  return { t, ...a, one, fake };
}

/** "Keep only the older one" in the notice shown last. */
async function keepOlder(t: Background) {
  const { pairs, key } = twice(t)!.twice!;
  await t.fromView({ type: 'keep-older', pairs, key });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('in the tree: done, then said', () => {
  it('every way in tells the view, with the step to undo', async () => {
    const page = 'https://example.com/r1';
    const items = cleanItems([{ kind: 'tab', url: page, text: 'A page', children: [] }]);
    const ways: ((one: NodeId) => FromViewMessage)[] = [
      (nodeId) => ({ type: 'move', nodeId, targetId: 'r1', position: 'after' }),
      (nodeId) => ({ type: 'move-to-target', nodeIds: [nodeId], targetId: 'r' }),
      (nodeId) => ({ type: 'copy', nodeId, targetId: 'r', position: 'inside' }),
      (nodeId) => ({
        type: 'batch',
        label: 'Move',
        messages: [{ type: 'move', nodeId, targetId: 'r', position: 'inside' }],
      }),
      () => ({ type: 'paste', items, rowId: 'r2' }),
      () => ({ type: 'paste', items, rowId: 'r2', position: 'before', open: true }),
    ];
    for (const way of ways) {
      const { t, one } = await world();
      await t.fromView(way(one));
      const said = twice(t);
      expect(said?.twice?.pairs).toHaveLength(1);
      expect(said?.transient).toBeUndefined();
      expect(said?.message).toContain('“Reading”');
      expect(said?.twice?.stepId).toBe(t.commit.latest('undo')?.id);
    }
  });

  it('merging a window says how many of its tabs are there', async () => {
    const { t, window } = await world();
    await t.fromView({ type: 'move', nodeId: window, targetId: 'r', position: 'inside' });
    expect(twice(t)?.message).toBe(
      texts.alreadyThere.twice('Title of https://example.com/11', 'Reading', 2),
    );
    const { t: u, window: other, tabs } = await world();
    u.commit.enqueue(() => {
      tree(u).update<TabNode>('r3', { url: tab(u, tabs[1]!)!.url });
    });
    await u.settle();
    await u.fromView({ type: 'move', nodeId: other, targetId: 'r', position: 'inside' });
    expect(twice(u)?.message).toBe(texts.alreadyThere.several(2, 3, 'Reading'));
  });

  it('says nothing for a copy within the window, with the setting off, and for undo and redo', async () => {
    const { t, one } = await world();
    await t.fromView({ type: 'copy', nodeId: 'r2', targetId: 'r', position: 'inside' });
    t.state.sayAlreadyThere = false;
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    t.state.sayAlreadyThere = true;
    await t.fromView({ type: 'undo' });
    await t.fromView({ type: 'redo' });
    expect(twice(t)).toBeUndefined();
  });

  it('a refused move says nothing of it', async () => {
    const { t, one } = await world({ list: VAULT });
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    expect(inWindow(t, one)).not.toBe('r');
    expect(twice(t)).toBeUndefined();
  });

  it('a window kept private is not named, nor the tab', async () => {
    const { t, one } = await world();
    t.commit.enqueue(() => {
      tree(t).update<WindowNode>('r', { listId: VAULT });
      t.commit.allowCrossing('user-move');
    });
    await t.settle();
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    expect(twice(t)?.message).toBe(texts.alreadyThere.twiceHere(2));
  });
});

describe('"Keep only the older one"', () => {
  it('the one that came goes and closes; the older one keeps its place; one undo takes back both', async () => {
    const { t, one, window } = await world({
      marks: { note: 'Read it', favoriteAt: 7 },
      older: { queueOrder: 3 },
    });
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    expect(isOpen(t, one)).toBe(true);
    await keepOlder(t);
    expect(tab(t, one)).toBeUndefined();
    expect(children(t, 'r')).toEqual(['r1', 'r2', 'r3']);
    expect(tab(t, 'r2')).toMatchObject({ note: 'Read it', favoriteAt: 7, queueOrder: 3 });
    // The window that opened with it is closed again, where it was in the list.
    expect(tree(t).get('r')).toMatchObject({ chromeWindowId: null });
    expect((tree(t).get('r') as WindowNode).archivedAt).toBeUndefined();
    expect(t.browserModel.tab(11)).toBeUndefined();
    expect(t.commit.undoState().undo).toHaveLength(1);

    await t.fromView({ type: 'undo' });
    expect(inWindow(t, one)).toBe(window);
    expect(isOpen(t, one)).toBe(true);
    expect(tab(t, one)).toMatchObject({ note: 'Read it', favoriteAt: 7 });
    expect(tab(t, 'r2')?.note).toBeUndefined();
    expect(children(t, 'r')).toEqual(['r1', 'r2', 'r3']);
    await t.fromView({ type: 'redo' });
    expect(tab(t, one)).toBeUndefined();
    expect(tab(t, 'r2')).toMatchObject({ note: 'Read it' });
    expect(t.browserModel.windows.get(1)!.tabs.map((x) => x.id)).toEqual([12, 13]);
    // Closed as it was, none of its saved tabs opened; the same in another round.
    for (const kind of ['undo', 'redo'] as const) {
      expect(tree(t).get('r')).toMatchObject({ chromeWindowId: null });
      expect(['r1', 'r2', 'r3'].filter((id) => isOpen(t, id))).toEqual([]);
      await t.fromView({ type: kind });
    }
    expect(tree(t).get('r')).toMatchObject({ chromeWindowId: null });
    expect(['r1', 'r2', 'r3'].filter((id) => isOpen(t, id))).toEqual([]);
  });

  it('each with its own note: both stay, and it says why', async () => {
    const { t, one } = await world({ marks: { note: 'One' }, older: { note: 'Two' } });
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    await keepOlder(t);
    expect(isOpen(t, one)).toBe(true);
    expect([tab(t, one)?.note, tab(t, 'r2')?.note]).toEqual(['One', 'Two']);
    expect(notices(t).at(-1)).toEqual({
      type: 'notice',
      message: texts.alreadyThere.bothNotes(1),
    });
  });

  it('tabs below it go below the older one', async () => {
    const { t, one, tabs } = await world();
    t.commit.enqueue(() => void tree(t).move(tabs[1]!, one));
    await t.settle();
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    await keepOlder(t);
    expect(tab(t, one)).toBeUndefined();
    expect(children(t, 'r2')).toEqual([tabs[1]]);
    expect(isOpen(t, tabs[1]!)).toBe(true);
    await t.fromView({ type: 'undo' });
    expect(children(t, one)).toEqual([tabs[1]]);
    expect(isOpen(t, one)).toBe(true);
    expect(isOpen(t, tabs[1]!)).toBe(true);
    expect(children(t, 'r2')).toEqual([]);
  });

  it('a page that asks before it is left: both stay as they are', async () => {
    const { t, one } = await world();
    // Another tab open there, so that only the tab closes and not the window.
    await t.fromView({ type: 'restore', nodeId: 'r1' });
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    vi.mocked(browser.tabs.remove).mockResolvedValue(undefined as never);
    await keepOlder(t);
    expect(isOpen(t, one)).toBe(true);
    expect(children(t, 'r')).toContain(one);
    expect(notices(t).at(-1)?.message).toBe(texts.alreadyThere.bothAsked);
  });

  it('one of them has gone on or is gone since: nothing goes', async () => {
    const { t, one } = await world();
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    t.commit.enqueue(() => void tree(t).update<TabNode>(one, { url: 'https://example.com/on' }));
    await t.settle();
    await keepOlder(t);
    expect(isOpen(t, one)).toBe(true);
    expect(notices(t).at(-1)?.message).toBe(texts.alreadyThere.bothChanged);
    await t.fromView({ type: 'delete', nodeId: 'r2' });
    await keepOlder(t);
    expect(isOpen(t, one)).toBe(true);
  });

  it('the last open tab of the window, and the page asks: both stay', async () => {
    const { t, one } = await world();
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    vi.mocked(browser.windows.remove).mockResolvedValue(undefined as never);
    await keepOlder(t);
    expect(tab(t, one)).toBeDefined();
    expect(t.browserModel.tab(11)).toBeDefined();
    expect(notices(t).at(-1)?.message).toBe(texts.alreadyThere.bothAsked);
  });

  it('moved on to another window since: it stays there', async () => {
    const { t, one, window } = await world();
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    const { pairs, key } = twice(t)!.twice!;
    await t.fromView({ type: 'move', nodeId: one, targetId: window, position: 'inside' });
    await t.fromView({ type: 'keep-older', pairs, key });
    expect(isOpen(t, one)).toBe(true);
    expect(notices(t).at(-1)?.message).toBe(texts.alreadyThere.bothChanged);
  });

  it('is not being done with a tab: no next one opens, and the reading mark stays', async () => {
    const { t, one } = await world({
      window: { nextOnClose: 'order' },
      older: { readingMark: true },
    });
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    await keepOlder(t);
    await t.settle();
    expect(['r1', 'r2', 'r3'].filter((id) => isOpen(t, id))).toEqual([]);
    expect(['r1', 'r2', 'r3'].filter((id) => tab(t, id)?.readingMark)).toEqual(['r2']);
  });

  it('a step came in between: it is a step of its own', async () => {
    const { t, one } = await world();
    await t.fromView({ type: 'move', nodeId: one, targetId: 'r', position: 'inside' });
    await t.fromView({ type: 'rename', nodeId: 'r', name: 'Later' });
    await keepOlder(t);
    expect(tab(t, one)).toBeUndefined();
    expect(t.commit.undoState().undo).toHaveLength(3);
    await t.fromView({ type: 'undo' });
    expect(inWindow(t, one)).toBe('r');
    expect(isOpen(t, one)).toBe(true);
  });
});

describe('from the popup: asked first', () => {
  const TOKEN = 'popup-1';
  const move = (t: Background, more: object = {}) =>
    t.fromView({ type: 'tab-to-target', token: TOKEN, tabId: 11, targetId: 'r', ...more });
  const answer = (t: Background, more: object) =>
    t.fromView({ type: 'link-add', token: TOKEN, targetId: 'r', confirmed: true, ...more });

  it('names the one there and its place; "Move anyway" moves it', async () => {
    const { t, one } = await world();
    await move(t);
    expect(ask(t)?.link?.ask).toMatchObject({
      already: { window: 'Reading', title: 'r2', at: 2, of: 3, open: false, tabs: 1, twice: 1 },
    });
    expect(inWindow(t, one)).not.toBe('r');
    // A yes that does not answer it asks again.
    await answer(t, {});
    expect(inWindow(t, one)).not.toBe('r');
    await answer(t, { already: 'anyway' });
    expect(inWindow(t, one)).toBe('r');
    expect(tab(t, 'r2')).toBeDefined();
  });

  it('"Close this tab, keep the one there": only closes, the target stays closed; one undo', async () => {
    const { t, one, window } = await world({ marks: { note: 'Read it' } });
    await move(t);
    await answer(t, { already: 'older' });
    expect(tab(t, one)).toBeUndefined();
    expect(t.browserModel.tab(11)).toBeUndefined();
    expect(tab(t, 'r2')).toMatchObject({ note: 'Read it', chromeTabId: null });
    expect(tree(t).get('r')).toMatchObject({ chromeWindowId: null });
    expect(t.commit.undoState().undo).toHaveLength(1);
    await t.fromView({ type: 'undo' });
    expect(inWindow(t, one)).toBe(window);
    expect(isOpen(t, one)).toBe(true);
    expect(tab(t, 'r2')?.note).toBeUndefined();
  });

  it('the one there is gone by then: nothing closes', async () => {
    const { t, one } = await world();
    await move(t);
    await t.fromView({ type: 'delete', nodeId: 'r2' });
    await answer(t, { already: 'older' });
    expect(isOpen(t, one)).toBe(true);
    expect(notices(t).at(-1)?.message).toBe(texts.alreadyThere.olderGone);
  });

  it('with tabs below it that are not there: those move, below the older one', async () => {
    const { t, one, tabs } = await world();
    t.commit.enqueue(() => void tree(t).move(tabs[1]!, one));
    await t.settle();
    await move(t);
    expect(ask(t)?.link?.ask?.already).toMatchObject({ tabs: 2, twice: 1 });
    await answer(t, { already: 'older' });
    expect(tab(t, one)).toBeUndefined();
    expect(children(t, 'r2')).toEqual([tabs[1]]);
    expect(isOpen(t, tabs[1]!)).toBe(true);
    expect(t.commit.undoState().undo).toHaveLength(1);
    await t.fromView({ type: 'undo' });
    expect(children(t, one)).toEqual([tabs[1]]);
    expect(isOpen(t, one)).toBe(true);
    expect(isOpen(t, tabs[1]!)).toBe(true);
  });

  /** The only tab of window 1 has the address of r2; its window named or not. */
  async function onlyTab(named: boolean) {
    const showTreeWindow = vi.fn(() => Promise.resolve());
    const t = await testBackground({ lists: LISTS, showTreeWindow });
    const a = await openWindow(t, 1, { tabs: 1 });
    await reading(t);
    fakeChrome(t);
    closesEmptied(t);
    const [one] = a.tabs as [NodeId];
    t.commit.enqueue(() => {
      if (named) tree(t).update<WindowNode>(a.window, { name: 'Here' });
      tree(t).update<TabNode>('r2', { url: tab(t, one)!.url });
    });
    await t.settle();
    return { t, one, window: a.window, showTreeWindow };
  }
  /** Past the time after which a window that closed is a step "Window closed". */
  const pastGrace = async (t: Background) => {
    await vi.advanceTimersByTimeAsync(WINDOW_CLOSE_GRACE_MS + 200);
    await t.settle();
  };

  it('the last tab of its window: one step, one undo brings both back', async () => {
    for (const named of [true, false]) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      const { t, one, window } = await onlyTab(named);
      await move(t);
      await answer(t, { already: 'older' });
      await pastGrace(t);
      expect(t.commit.undoState().undo).toHaveLength(1);
      await t.fromView({ type: 'undo' });
      expect(isOpen(t, one)).toBe(true);
      expect(inWindow(t, one)).toBe(window);
    }
  });

  it('the browser’s last tab: the Tab-Bat window is there before it closes', async () => {
    const { t, showTreeWindow } = await onlyTab(true);
    await move(t);
    const order: string[] = [];
    showTreeWindow.mockImplementation(() => Promise.resolve(void order.push('shown')));
    const remove = vi.mocked(browser.tabs.remove).getMockImplementation()!;
    vi.mocked(browser.tabs.remove).mockImplementation(((id: number[], done: () => void) => {
      order.push('closed');
      return remove(id, done);
    }) as never);
    await answer(t, { already: 'older' });
    expect(order).toEqual(['shown', 'closed']);
  });

  it('its page asks, and "Leave" comes later: saved, not done with; no next one opens', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { t, one, window } = await onlyTab(true);
    t.commit.enqueue(() => {
      const saved = { chromeTabId: null, pinned: false, active: false } as const;
      const url = 'https://example.com/next';
      tree(t).insert({ id: 'next', type: 'tab', url, title: 'next', ...saved }, window);
      tree(t).update<WindowNode>(window, { nextOnClose: 'order' });
    });
    await t.settle();
    await move(t);
    vi.mocked(browser.tabs.remove).mockResolvedValueOnce(undefined as never);
    await answer(t, { already: 'older' });
    expect(isOpen(t, one)).toBe(true);
    // As browsers do: they do not always say that the window closes with it.
    t.browserModel.windows.delete(1);
    t.events.tabRemoved(11, { isWindowClosing: false, windowId: 1 });
    t.events.windowRemoved(1);
    await pastGrace(t);
    expect(tab(t, one)).toMatchObject({ chromeTabId: null });
    expect(isOpen(t, 'next')).toBe(false);
  });

  it('asked before the question about many tabs, which only comes if the tab moves', async () => {
    const { t, one } = await world();
    t.state.moveIntoSaved = 'open-all';
    t.state.openWarning = 1;
    const last = () => t.views.findLast((m) => m.type !== 'patch' && m.type !== 'done');
    await move(t);
    expect(ask(t)?.link?.ask?.already).toBeDefined();
    expect(t.views.some((m) => m.type === 'confirm-open')).toBe(false);
    // "Move anyway" opens the window with all its tabs: asked now, and nothing moved yet.
    await answer(t, { already: 'anyway' });
    const many = last() as Extract<ToViewMessage, { type: 'confirm-open' }>;
    expect(many).toMatchObject({ type: 'confirm-open', count: 3 });
    expect(inWindow(t, one)).not.toBe('r');
    await t.fromView(confirmed(many.request));
    expect(inWindow(t, one)).toBe('r');

    const { t: u, one: other } = await world();
    u.state.moveIntoSaved = 'open-all';
    u.state.openWarning = 1;
    await move(u);
    await answer(u, { already: 'older' });
    expect(u.views.some((m) => m.type === 'confirm-open')).toBe(false);
    expect(tab(u, other)).toBeUndefined();
  });

  it('the last tab of a window worked tab by tab: no next one opens', async () => {
    const t = await testBackground({ lists: LISTS });
    const a = await openWindow(t, 1, { tabs: 1 });
    await reading(t);
    fakeChrome(t);
    closesEmptied(t);
    t.commit.enqueue(() => {
      const saved = { chromeTabId: null, pinned: false, active: false } as const;
      const url = 'https://example.com/next';
      tree(t).insert({ id: 'next', type: 'tab', url, title: 'next', ...saved }, a.window);
      tree(t).update<WindowNode>(a.window, { nextOnClose: 'order' });
      tree(t).update<TabNode>('r2', { url: tab(t, a.tabs[0]!)!.url });
    });
    await t.settle();
    await move(t);
    await answer(t, { already: 'older' });
    await t.settle();
    expect(tab(t, a.tabs[0]!)).toBeUndefined();
    expect(isOpen(t, 'next')).toBe(false);
  });

  it('a copy of its page: added only with the yes; back into its own window it is meant', async () => {
    const { t, one, window } = await world();
    await move(t, { copy: true });
    expect(ask(t)?.link?.ask?.already).toMatchObject({ title: 'r2' });
    expect(children(t, 'r')).toHaveLength(3);
    await answer(t, { already: 'anyway' });
    expect(children(t, 'r')).toHaveLength(4);
    t.views.length = 0;
    await t.fromView({
      type: 'tab-to-target',
      token: 'own',
      tabId: 11,
      targetId: window,
      copy: true,
    });
    expect(ask(t)).toBeUndefined();
    expect(isOpen(t, one)).toBe(true);
  });

  it('from a private window: one question for both, and nothing of it is stored or logged', async () => {
    const { t, one } = await world({ incognito: true, marks: { note: 'Secret note' } });
    await move(t);
    expect(ask(t)?.link).toMatchObject({ fromPrivate: {}, ask: { already: { title: 'r2' } } });
    // Without the yes to leaving, "keep the one there" gives it nothing of the private tab.
    await t.fromView({ type: 'link-add', token: TOKEN, targetId: 'r', already: 'older' });
    expect(isOpen(t, one)).toBe(true);
    expect(tab(t, 'r2')?.note).toBeUndefined();
    expect(JSON.stringify(await t.store.loadNodes())).not.toContain('Secret note');
    expect(JSON.stringify(t.logged)).not.toContain('example.com');
    await answer(t, { already: 'older', leave: true, reopen: true });
    expect(tab(t, one)).toBeUndefined();
    expect(tab(t, 'r2')?.note).toBe('Secret note');
  });

  it('the setting off: nothing is asked', async () => {
    const { t, one } = await world();
    t.state.sayAlreadyThere = false;
    await move(t);
    expect(inWindow(t, one)).toBe('r');
  });
});

describe('"Add link to" in the browser’s menu', () => {
  it('waits for the yes when the window has the link', async () => {
    const { t } = await world();
    const click = { menuItemId: 'tb-link:fav:t:r', linkUrl: 'https://example.com/r1#part' };
    t.links.clicked(click, { id: 12, windowId: 1, incognito: false });
    await t.settle();
    expect(children(t, 'r')).toHaveLength(3);
    const token = t.linkWindows.at(-1)!;
    await t.fromView({ type: 'link-ask', token });
    expect(ask(t)?.link?.ask).toMatchObject({
      already: {
        title: 'r1',
        differ: { here: 'example.com/r1#part', there: 'example.com/r1' },
      },
    });
    expect(ask(t)?.link?.ask?.leaves).toBeUndefined();
    await t.fromView({ type: 'link-add', token, targetId: 'r', already: 'anyway' });
    expect(children(t, 'r')).toHaveLength(4);
  });
});
