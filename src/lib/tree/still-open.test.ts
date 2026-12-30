/**
 * A window Tab-Bat asked the browser to close and that stays open, as one of its pages asks
 * before leaving (`still-open.ts`, `TreeSync.syncWindow`): it comes back into the tree as it
 * was, and an answer that comes later still does what the user wanted.
 */
import { describe, expect, it } from 'vitest';
import { listOf, type ListInfo } from './lists';
import { listPrivacy } from './private-list';
import { Reopened } from './reopened';
import { CLOSE_ANSWER_MS, CLOSE_LOOK_MS } from './still-open';
import { TreeSync, type BrowserTab, type BrowserWindow } from './sync';
import { listId } from './test-tree';
import { Tree } from './tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type GroupNode,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from './types';

const VAULT: ListId = listId('vault');

function tab(id: number, windowId: number, extra: Partial<BrowserTab> = {}): BrowserTab {
  const url = `https://example.com/${id}`;
  return { id, windowId, url, title: `Tab ${id}`, pinned: false, active: false, ...extra };
}

function win(id: number, tabIds: number[], extra: Partial<BrowserWindow> = {}): BrowserWindow {
  return { id, tabs: tabIds.map((tabId) => tab(tabId, id)), ...extra };
}

/** A tree with window 1 open (tabs 10 and 11, a note on 10), its clock and its closing reports. */
function setup({ archiveSize = 20, name }: { archiveSize?: number; name?: string } = {}) {
  let count = 0;
  const clock = { now: 1000 };
  const asked: number[] = [];
  const lists: { now: ListInfo[] } = {
    now: [
      { id: MAIN_LIST, name: 'Main' },
      { id: VAULT, name: 'Vault', private: true },
    ],
  };
  const reopened = new Reopened(() => clock.now);
  const sync = new TreeSync(Tree.empty(), {
    newId: () => `n${++count}`,
    now: () => clock.now,
    archiveSize,
    privacy: listPrivacy(() => lists.now),
    onClosing: (windowId) => asked.push(windowId),
    reopened,
  });
  sync.syncWindow(win(2, [20]));
  sync.syncWindow(win(1, [10, 11]));
  sync.syncWindow(win(3, [30]));
  const id = sync.tree.childrenOf(ROOT_ID).find((n) => (n as WindowNode).chromeWindowId === 1)!.id;
  if (name) sync.rename(id, name);
  const noted = sync.nodeOfTab(10)!.id;
  sync.tree.update<TabNode>(noted, { note: 'keep me' });
  const passes = (ms: number) => (clock.now += ms);
  return { sync, id, noted, clock, passes, asked, lists, reopened };
}

/** The tree without the times, to compare whole states. */
const state = (sync: TreeSync) =>
  new Map([...sync.tree.map].map(([id, node]) => [id, structuredClone(node)]));

/** The entries that have a browser window or tab, by its id. */
const windowOfId = (sync: TreeSync, id: number) =>
  sync.tree.childrenOf(ROOT_ID).find((n) => (n as WindowNode).chromeWindowId === id) as
    WindowNode | undefined;

/** Everything in a map as text, maps and sets inside it too. */
const dump = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) => (v instanceof Map || v instanceof Set ? [...v] : v));

const ways = [
  ['closed and kept', (sync: TreeSync, id: NodeId) => sync.saveWindow(id)],
  ['moved to the archive', (sync: TreeSync, id: NodeId) => void sync.moveToArchive([id])],
  ['deleted', (sync: TreeSync, id: NodeId) => void sync.deleteNode(id)],
] as const;

describe.each(ways)('a window %s that stays open', (way, close) => {
  it('is in the tree again as it was, linked, once a read shows it still open', () => {
    const { sync, id, passes } = setup({ name: 'Taxes' });
    sync.tree.insert({ id: 'inside', type: 'note', text: 'in it' }, id);
    const before = state(sync);
    close(sync, id);

    // Right after: a late event of a window that is closing brings nothing back.
    passes(CLOSE_LOOK_MS - 1);
    sync.syncWindow(win(1, [10, 11]));
    expect(windowOfId(sync, 1)).toBeUndefined();

    passes(1);
    sync.syncWindow(win(1, [10, 11]));
    expect(state(sync)).toEqual(before);
    expect(sync.takeStayedOpen([1])).toEqual([id]);
    expect(sync.takeStayedOpen([1])).toEqual([]);
  });

  it('is followed again: a tab opened, closed and moved meanwhile, and after', () => {
    const { sync, id, noted, passes } = setup();
    close(sync, id);
    passes(CLOSE_LOOK_MS);
    // 11 closed meanwhile, 12 opened, and 10 went to another page.
    const read = win(1, [10, 12]);
    read.tabs[0]!.url = 'https://example.com/elsewhere';
    sync.syncWindow(read);

    const tabs = sync.tree.childrenOf(id) as TabNode[];
    expect(tabs.filter((n) => n.chromeTabId !== null).map((n) => n.chromeTabId)).toEqual([10, 12]);
    expect(sync.tree.get(noted)).toMatchObject({
      chromeTabId: 10,
      url: 'https://example.com/elsewhere',
      note: 'keep me',
    });
    // The one that closed is saved: nothing said that the user closed it.
    expect(tabs.find((n) => n.url === 'https://example.com/11')).toMatchObject({
      chromeTabId: null,
    });
    sync.syncWindow({ ...read, tabs: [...read.tabs, tab(13, 1)] });
    expect(sync.nodeOfTab(13)).toBeDefined();
  });

  it('answered "Leave" after all: as the user wanted, once it is sure the browser goes on', () => {
    const { sync, id, passes } = setup();
    close(sync, id);
    const wanted = state(sync);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    passes(20_000);
    sync.tabRemoved(10, { isWindowClosing: true });
    sync.tabRemoved(11, { isWindowClosing: true });
    sync.windowRemoved(1);
    // The browser may be quitting: it is only marked, as any window that closes.
    expect(sync.tree.get(id)).toMatchObject({ chromeWindowId: 1, closingSince: 24_000 });
    expect(sync.finishPendingClosings()).toEqual([id]);

    const now = state(sync);
    if (way === 'deleted') {
      // Closed later is no "delete" any more: the user stayed. Kept as any window is.
      const urls = [...sync.tree.all()].flatMap((n) => (n.type === 'tab' ? [n.url] : []));
      for (const one of [10, 11]) expect(urls).toContain(`https://example.com/${one}`);
      return;
    }
    if (way === 'moved to the archive') {
      expect((now.get(id) as WindowNode).archivedAt).toBeDefined();
      (now.get(id) as WindowNode).archivedAt = (wanted.get(id) as WindowNode).archivedAt;
    }
    expect(now).toEqual(wanted);
  });

  it('stayed on, and the browser quits soon after: the next session finds it as it was', () => {
    const { sync, id, noted, passes } = setup({ name: 'Taxes' });
    close(sync, id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    passes(10_000);
    for (const [windowId, tabIds] of [
      [1, [10, 11]],
      [2, [20]],
      [3, [30]],
    ] as const) {
      for (const tabId of tabIds) sync.tabRemoved(tabId, { isWindowClosing: true });
      sync.windowRemoved(windowId);
    }

    const next = new TreeSync(Tree.fromNodes([...state(sync).values()]), { now: () => 90_000 });
    const back = win(51, [10, 11]);
    back.tabs = back.tabs.map((one) => ({ ...one, id: one.id + 500 }));
    next.reconcile([back], { newSession: true });
    expect(windowOfId(next, 51)).toMatchObject({ id, name: 'Taxes' });
    expect(next.tree.get(noted)).toMatchObject({ chromeTabId: 510, note: 'keep me' });
    expect((next.tree.get(id) as WindowNode).archivedAt).toBeUndefined();
  });

  it.each([
    ['a tab opened in it since', { tabs: [10, 11, 12], after: 1000 }],
    ['long after', { tabs: [10, 11], after: CLOSE_ANSWER_MS + 1 }],
  ])('closed by the user later (%s): as any window, into the archive', (_, { tabs, after }) => {
    const { sync, id, passes } = setup();
    close(sync, id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    sync.syncWindow(win(1, tabs));
    passes(after);
    sync.windowRemoved(1);
    expect(sync.tree.get(id)).toMatchObject({ chromeWindowId: 1 });
    expect(sync.finishPendingClosings()).toEqual([id]);
    // The tab with a note stays in the window, the others are in the archive.
    const urls = [...sync.tree.all()].filter((n) => n.type === 'tab').map((n) => n.url);
    for (const tabId of tabs) expect(urls).toContain(`https://example.com/${tabId}`);
  });

  it('undone after it came back, a later "Leave" does not do it again', () => {
    const { sync, id, passes } = setup();
    const before = state(sync);
    close(sync, id);
    const after = state(sync);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    sync.undo(new Map([[id, before.get(id)!]]), new Map([[id, MAIN_LIST]]), {
      nodes: new Map([[id, after.get(id) ?? null]]),
    });
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    // As any window: its tab without a note goes to the archive.
    expect([...sync.tree.all()].filter((n) => n.type === 'window')).toHaveLength(4);
  });

  it('changed by the user after it came back, a later "Leave" deletes nothing', () => {
    const { sync, id, noted, passes } = setup();
    close(sync, id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    sync.tree.update<TabNode>(noted, { note: 'written since' });
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    expect([...sync.tree.all()].some((n) => (n as TabNode).note === 'written since')).toBe(true);
  });

  it('closes without a question: nothing comes back, nothing is said', () => {
    const { sync, id, passes, asked } = setup();
    close(sync, id);
    expect(asked).toEqual([1]);
    const wanted = state(sync);
    sync.windowRemoved(1);
    passes(CLOSE_LOOK_MS);
    expect(sync.isClosing(1)).toBe(false);
    expect(state(sync)).toEqual(wanted);
    expect(sync.takeStayedOpen([1])).toEqual([]);
  });

  it('is noted as closed no more: the browser has nothing to bring back', () => {
    const { sync, id, passes, reopened } = setup();
    close(sync, id);
    expect(reopened.hasClosing(1)).toBe(true);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(reopened.hasClosing(1)).toBe(false);
  });
});

describe('a window that stays open, its saved entry changed meanwhile', () => {
  it('keeps what the user did to the entry: a name, a note, a saved tab deleted', () => {
    const { sync, id, noted, passes } = setup();
    sync.saveWindow(id);
    sync.rename(id, 'Named since');
    sync.tree.update<TabNode>(noted, { note: 'changed since' });
    const other = sync.tree.childrenOf(id).find((n) => n.id !== noted)!.id;
    sync.deleteNode(other);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(sync.tree.get(id)).toMatchObject({ chromeWindowId: 1, name: 'Named since' });
    expect(sync.tree.get(noted)).toMatchObject({ chromeTabId: 10, note: 'changed since' });
    // The tab is open, so it has an entry, a new one.
    expect(sync.tree.get(other)).toBeUndefined();
    expect(sync.nodeOfTab(11)?.parentId).toBe(id);
  });

  it('opened again meanwhile: the old window comes in as a new one, the entry stays', () => {
    const { sync, id, passes } = setup();
    sync.saveWindow(id);
    sync.linkWindow(id, 7);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(sync.tree.get(id)).toMatchObject({ chromeWindowId: 7 });
    expect(windowOfId(sync, 1)?.id).not.toBe(id);
    expect(sync.takeStayedOpen([1])).toEqual([windowOfId(sync, 1)!.id]);
  });

  it('its saved entry deleted meanwhile: a new entry, the deleted one stays gone', () => {
    const { sync, id, passes } = setup({ name: 'Gone' });
    sync.saveWindow(id);
    sync.deleteNode(id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(sync.tree.get(id)).toBeUndefined();
    expect(windowOfId(sync, 1)).toMatchObject({ chromeWindowId: 1 });
    expect(windowOfId(sync, 1)?.name).toBeUndefined();
  });

  it('deleted, and the undo of that brought it back saved: linked to the window still open', () => {
    const { sync, id, noted, passes } = setup();
    const before = state(sync);
    sync.deleteNode(id);
    const order = [...sync.tree.root.children];
    sync.undo(
      new Map(before),
      new Map([...before.keys()].filter((one) => one !== ROOT_ID).map((one) => [one, MAIN_LIST])),
      { nodes: new Map([...before].map(([one]) => [one, sync.tree.get(one) ?? null])) },
    );
    expect(order).not.toContain(id);
    expect(sync.tree.get(id)).toMatchObject({ chromeWindowId: null });
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(sync.tree.get(id)).toMatchObject({ chromeWindowId: 1 });
    expect(sync.tree.get(noted)).toMatchObject({ chromeTabId: 10, note: 'keep me' });
    expect([...sync.tree.all()].filter((n) => n.type === 'window')).toHaveLength(3);
  });

  it('put into the archive meanwhile: open again it is not in there, closed it goes back', () => {
    const { sync, id, passes } = setup();
    sync.saveWindow(id);
    sync.moveToArchive([id]);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    const node = sync.tree.get(id) as WindowNode;
    expect(node).toMatchObject({ chromeWindowId: 1 });
    expect(node.archivedAt).toBeUndefined();
    expect(node.fromArchive).toBeDefined();
  });

  it('a saved tab moved into another window meanwhile stays there', () => {
    const { sync, id, noted, passes } = setup();
    sync.saveWindow(id);
    const other = windowOfId(sync, 2)!.id;
    sync.tree.move(noted, other);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(sync.tree.get(noted)).toMatchObject({ parentId: other, chromeTabId: null });
    expect(sync.nodeOfTab(10)?.parentId).toBe(id);
  });

  it('a deleted window comes back at its place, with its tab groups', () => {
    const { sync, id, passes } = setup();
    const groups = [{ id: 5, title: 'Group', color: 'red' as const, collapsed: false }];
    const read = win(1, [10, 11], { groups });
    read.tabs[1]!.groupId = 5;
    sync.syncWindow(read);
    const before = state(sync);
    sync.deleteNode(id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(read);
    expect(state(sync)).toEqual(before);
    expect([...sync.tree.all()].filter((n) => n.type === 'group')).toHaveLength(1);
    expect(([...sync.tree.all()].find((n) => n.type === 'group') as GroupNode).chromeGroupId).toBe(
      5,
    );
  });

  it('a window opened from the archive goes back there when it closes, as before', () => {
    const { sync, id, passes } = setup();
    sync.moveToArchive([id]);
    sync.windowRemoved(1);
    sync.linkWindow(id, 1, { fromArchive: true });
    sync.syncWindow(win(1, [10, 11]));
    const print = (sync.tree.get(id) as WindowNode).fromArchive;
    expect(print).toBeDefined();
    sync.saveWindow(id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect((sync.tree.get(id) as WindowNode).fromArchive).toEqual(print);
  });
});

describe('a window of a private list or of the private windows that stays open', () => {
  /** Window 1 in a list, with its entries. */
  function inList(list: ListId) {
    const t = setup();
    t.sync.tree.update(t.id, { listId: list } as Partial<TreeNode>);
    return t;
  }

  it.each([VAULT, PRIVATE_LIST])('deleted: back in its own list (%s)', (list) => {
    const { sync, id, passes } = inList(list);
    sync.deleteNode(id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11], list === PRIVATE_LIST ? { incognito: true } : {}));
    expect(listOf(sync.tree.map, windowOfId(sync, 1)!.id)).toBe(list);
    expect(windowOfId(sync, 1)?.id).toBe(id);
  });

  it.each([
    ['its list is gone', (t: ReturnType<typeof setup>) => (t.lists.now = [t.lists.now[0]!])],
    [
      'its entry is open elsewhere',
      ({ sync, id }: ReturnType<typeof setup>) => sync.linkWindow(id, 7),
    ],
    ['its entry is deleted', ({ sync, id }: ReturnType<typeof setup>) => void sync.deleteNode(id)],
    [
      'its entry is in a normal list now',
      ({ sync, id }: ReturnType<typeof setup>) => sync.tree.update(id, { listId: MAIN_LIST }),
    ],
  ])('%s: its pages get into no other list', (_, change) => {
    const t = inList(VAULT);
    const { sync, id, passes } = t;
    sync.saveWindow(id);
    change(t);
    const before = state(sync);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(state(sync)).toEqual(before);
    expect(windowOfId(sync, 1)).toBeUndefined();
  });

  it('a normal window whose entry went into a private list: not back into a normal one', () => {
    const { sync, id, passes } = setup();
    sync.saveWindow(id);
    sync.tree.update(id, { listId: VAULT } as Partial<TreeNode>);
    const before = state(sync);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(state(sync)).toEqual(before);
  });
});

describe('a close taken back while the window is still open', () => {
  it.each([
    ['a private window', PRIVATE_LIST, true, MAIN_LIST],
    ['a normal window', MAIN_LIST, false, PRIVATE_LIST],
  ] as const)('%s: not for an entry that goes to the other kind', (_, from, incognito, to) => {
    for (const way of ['window', 'tab']) {
      const { sync, id } = setup();
      sync.tree.update(id, { listId: from } as Partial<TreeNode>);
      const tab = sync.nodeOfTab(11)!.id;
      if (way === 'window') sync.saveWindow(id);
      else sync.saveTab(tab);
      const read = win(1, [10, 11], { incognito });
      const before = state(sync);
      sync.takeCloseBack(read, to);
      expect(state(sync)).toEqual(before);
      // In its own list it is as before.
      sync.takeCloseBack(read, from);
      expect(windowOfId(sync, 1)?.id).toBe(id);
      expect(sync.nodeOfTab(11)?.id).toBe(tab);
    }
  });
});

it('a private window that stays open, its entry in a normal list meanwhile: among the private windows', () => {
  const { sync, id, passes } = setup();
  sync.tree.update(id, { listId: PRIVATE_LIST } as Partial<TreeNode>);
  sync.saveWindow(id);
  sync.tree.update(id, { listId: MAIN_LIST } as Partial<TreeNode>);
  const entry = sync.tree.get(id);
  passes(CLOSE_LOOK_MS);
  sync.syncWindow(win(1, [10, 11], { incognito: true }));
  expect(sync.tree.get(id)).toEqual(entry);
  expect(listOf(sync.tree.map, windowOfId(sync, 1)!.id)).toBe(PRIVATE_LIST);
});

describe('what is remembered of a private window that stayed open', () => {
  it('goes with it at once', () => {
    const t = setup();
    const { sync, id, passes } = t;
    sync.tree.update(id, { listId: PRIVATE_LIST } as Partial<TreeNode>);
    const priv = { incognito: true };
    sync.deleteNode(id);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11], priv));
    sync.saveTab(sync.nodeOfTab(11)!.id);
    sync.syncWindow(win(1, [10, 11], priv));
    expect(sync.privateWindowClosed(1)).toBe(id);
    const held = Object.entries(sync).filter(
      ([name, value]) => name !== 'tree' && value instanceof Map && dump(value).includes('.com/1'),
    );
    expect(held.map(([name]) => name)).toEqual([]);
    expect(sync.isClosing(1)).toBe(false);
  });
});

describe('whether an open window or tab is one Tab-Bat closes', () => {
  const asks = (sync: TreeSync) => sync.mayBeAsked([1, 2, 3], [10, 11, 20, 30]);

  it('a window closed and kept: until its time for an answer is over, also when it is back', () => {
    const { sync, id, passes } = setup();
    expect(asks(sync)).toBe(false);
    sync.saveWindow(id);
    expect(asks(sync)).toBe(true);
    // The others are not asked about, and one the browser has no more is no reason to wait.
    expect(sync.mayBeAsked([2, 3], [20, 30])).toBe(false);
    passes(CLOSE_LOOK_MS);
    sync.syncWindow(win(1, [10, 11]));
    expect(sync.nodeOfTab(10)).toBeDefined();
    expect(asks(sync)).toBe(true);
    passes(CLOSE_ANSWER_MS);
    expect(asks(sync)).toBe(false);
  });

  it('a window still closing, however long that takes: its entries are saved ones by then', () => {
    const { sync, id, passes } = setup();
    sync.saveWindow(id);
    passes(CLOSE_ANSWER_MS * 2);
    expect(asks(sync)).toBe(true);
    sync.windowRemoved(1);
    expect(asks(sync)).toBe(false);
  });

  it('a tab closed and kept that is still there, read again or not', () => {
    const { sync, passes } = setup();
    sync.saveTab(sync.nodeOfTab(11)!.id);
    expect(asks(sync)).toBe(true);
    expect(sync.mayBeAsked([1], [10])).toBe(false);
    sync.syncWindow(win(1, [10, 11]));
    expect(asks(sync)).toBe(true);
    passes(CLOSE_ANSWER_MS + 1);
    expect(asks(sync)).toBe(false);
  });
});

describe('a tab closed and kept whose page asks before leaving', () => {
  /** Tab 11 saved, then linked again by a read of its window while the question is open. */
  function askedTab() {
    const t = setup();
    const id = t.sync.nodeOfTab(11)!.id;
    t.sync.saveTab(id);
    t.sync.syncWindow(win(1, [10, 11]));
    expect(t.sync.nodeOfTab(11)?.id).toBe(id);
    return { ...t, tabId: id };
  }

  it('answered "Leave": it stays saved', () => {
    const { sync, tabId, passes } = askedTab();
    passes(5000);
    sync.tabRemoved(11);
    expect(sync.tree.get(tabId)).toMatchObject({ chromeTabId: null });
  });

  it('its window goes with it, "Leave" on its last tab: saved in its place, not in the archive', () => {
    const { sync, id, tabId, passes } = askedTab();
    sync.tabRemoved(10);
    passes(5000);
    sync.tabRemoved(11, { isWindowClosing: true });
    sync.windowRemoved(1);
    expect(sync.tree.get(tabId)).toMatchObject({ chromeTabId: 11 });
    sync.finishPendingClosings();
    expect(sync.tree.get(tabId)).toMatchObject({ chromeTabId: null, parentId: id });
    expect((sync.tree.get(id) as WindowNode).archivedAt).toBeUndefined();
  });

  it('gone to another page, or closed long after: it goes as any tab', () => {
    const one = askedTab();
    one.sync.tabUpdated(tab(11, 1, { url: 'https://example.com/on' }));
    one.sync.tabRemoved(11);
    expect(one.sync.tree.get(one.tabId)).toBeUndefined();

    const late = askedTab();
    late.passes(CLOSE_ANSWER_MS + 1);
    late.sync.tabRemoved(11);
    expect(late.sync.tree.get(late.tabId)).toBeUndefined();
  });

  it('a group closed and kept: its tabs stay saved as well', () => {
    const { sync, id } = setup();
    const groups = [{ id: 5, title: 'G', color: 'red' as const, collapsed: false }];
    const read = win(1, [10, 11], { groups });
    read.tabs[1]!.groupId = 5;
    sync.syncWindow(read);
    const entry = sync.nodeOfTab(11)!.id;
    sync.saveGroup([...sync.tree.descendantsOf(id)].find((n) => n.type === 'group')!.id);
    sync.syncWindow(read);
    const linked = sync.nodeOfTab(11)?.id;
    sync.tabRemoved(11);
    if (linked === entry) expect(sync.tree.get(entry)).toMatchObject({ chromeTabId: null });
    expect(sync.tree.get(entry)).toBeDefined();
  });
});
