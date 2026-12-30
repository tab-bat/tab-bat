import { describe, expect, it } from 'vitest';
import {
  childrenUndone,
  fieldsUndone,
  showsEntry,
  HOLD_SETTLE_MS,
  lookWhileOpening,
  tabLook,
  TreeSync,
  UNLIMITED_ARCHIVE,
  type BrowserTab,
  type BrowserWindow,
} from './sync';
import { isAddressTitle } from './address-title';
import { openedPrivately } from './opened-privately';
import { Tree } from './tree';
import { listPrivacy } from './private-list';
import {
  MAIN_LIST,
  ROOT_ID,
  type GroupNode,
  type TabNode,
  type WindowNode,
  type ListId,
} from './types';
import { listId } from './test-tree';
import { listOf } from './lists';

const listOfNode = (sync: TreeSync, id: string) => listOf(sync.tree.map, id);

function tab(id: number, windowId: number, extra: Partial<BrowserTab> = {}): BrowserTab {
  return {
    id,
    windowId,
    url: `https://example.com/${id}`,
    title: `Tab ${id}`,
    pinned: false,
    active: false,
    ...extra,
  };
}

function win(id: number, tabIds: number[]): BrowserWindow {
  return { id, tabs: tabIds.map((tabId) => tab(tabId, id)) };
}

let idCounter = 0;

function newSync(tree = Tree.empty()): TreeSync {
  return new TreeSync(tree, { newId: () => `n${++idCounter}`, now: () => 0 });
}

/** Shape of the tree as nested arrays of browser ids, `null` for saved nodes. Without the archive. */
function shape(sync: TreeSync): [number | null, (number | null)[]][] {
  return archivedOrNot(sync, false).map((w) => [
    (w as WindowNode).chromeWindowId,
    sync.tree.childrenOf(w.id).map((t) => (t as TabNode).chromeTabId),
  ]);
}

function archivedOrNot(sync: TreeSync, archived: boolean) {
  return sync.tree
    .childrenOf(ROOT_ID)
    .filter((w) => ((w as WindowNode).archivedAt !== undefined) === archived);
}

describe('TreeSync', () => {
  it('builds the tree from the open windows', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11]), win(2, [20])]);

    expect(shape(sync)).toEqual([
      [1, [10, 11]],
      [2, [20]],
    ]);
  });

  it('ignores windows without tabs', () => {
    const sync = newSync();
    sync.syncWindow(win(1, []));

    expect(shape(sync)).toEqual([]);
  });

  it('forgets a window that turns out to be untracked', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow(win(2, [20]));
    sync.forgetWindow(1);
    sync.forgetWindow(99);

    expect(shape(sync)).toEqual([[2, [20]]]);
    // A later sync of the window would add it again; the tracker skips it then.
    sync.syncWindow(win(2, [20]));
    expect(shape(sync)).toEqual([[2, [20]]]);
  });

  it('a forgotten window with an open tab that has a note or a star stays saved, as on closing', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow(win(2, [20]));
    const [w1, w2] = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);
    sync.tree.update<TabNode>(sync.tree.childrenOf(w1!)[0]!.id, { note: 'Keep this' });
    sync.tree.update<TabNode>(sync.tree.childrenOf(w2!)[0]!.id, { favoriteAt: 3 });
    sync.forgetWindow(1);
    sync.forgetWindow(2);
    expect(shape(sync)).toEqual([
      [null, [null]],
      [null, [null]],
    ]);
  });

  it('a forgotten window of open tabs only stays saved in a section marked "Open at start"', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow(win(2, [20]));
    sync.tree.insert({ id: 'section', type: 'separator', openAtStart: true }, ROOT_ID, 0);
    sync.tree.insert({ id: 'other', type: 'separator' }, ROOT_ID, 2);
    sync.forgetWindow(1);
    sync.forgetWindow(2);
    // The one in the marked section is to open at the next start; the other one goes.
    expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual([
      'section',
      expect.any(String),
      'other',
    ]);
    expect(shape(sync)[1]).toEqual([null, [null]]);
  });

  it('adds new tabs and follows reordering', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10, 11]));

    sync.syncWindow(win(1, [12, 10, 11]));
    expect(shape(sync)).toEqual([[1, [12, 10, 11]]]);

    sync.syncWindow(win(1, [10, 11, 12]));
    expect(shape(sync)).toEqual([[1, [10, 11, 12]]]);
  });

  it('moves tabs between windows', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11]), win(2, [20])]);

    sync.syncWindow(win(2, [20, 11]));

    expect(shape(sync)).toEqual([
      [1, [10]],
      [2, [20, 11]],
    ]);
  });

  it('updates titles of known tabs and reports unknown ones', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));

    expect(sync.tabUpdated(tab(10, 1, { title: 'New' }))).toBe(true);
    expect(sync.nodeOfTab(10)?.title).toBe('New');
    expect(sync.tabUpdated(tab(99, 1))).toBe(false);
  });

  it('marks only the activated tab as active', () => {
    const sync = newSync();
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, { active: true }), tab(11, 1)] });

    sync.tabActivated(1, 11);

    expect(sync.nodeOfTab(10)?.active).toBe(false);
    expect(sync.nodeOfTab(11)?.active).toBe(true);
  });

  it('follows replaced tabs', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    const nodeId = sync.nodeOfTab(10)!.id;

    sync.tabReplaced(tab(50, 1), 10);

    expect(sync.nodeOfTab(50)?.id).toBe(nodeId);
    expect(sync.nodeOfTab(10)).toBeUndefined();
  });

  it('puts new tabs below the tab they were opened from', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10, 11]));
    sync.syncWindow({
      id: 1,
      tabs: [
        tab(10, 1),
        tab(12, 1, { openerTabId: 10 }),
        tab(13, 1, { openerTabId: 12 }),
        tab(11, 1),
      ],
    });

    const opener = sync.nodeOfTab(10)!;
    expect(sync.tree.childrenOf(opener.id).map((n) => (n as TabNode).chromeTabId)).toEqual([12]);
    expect(
      sync.tree.childrenOf(sync.nodeOfTab(12)!.id).map((n) => (n as TabNode).chromeTabId),
    ).toEqual([13]);
    expect(shape(sync)).toEqual([[1, [10, 11]]]);
  });

  it('does not nest a tab that the browser put behind another one (0.30.1)', () => {
    // Twitch (10) with a stream (11) opened from it, YouTube (12) on its own; then a tab
    // opened from the stream lands at the end, after YouTube.
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1, { openerTabId: 10 })] });
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1), tab(12, 1)] });
    sync.syncWindow({
      id: 1,
      tabs: [tab(10, 1), tab(11, 1), tab(12, 1), tab(13, 1, { openerTabId: 11 })],
    });
    // And one opened from that new tab, right after it, does nest.
    sync.syncWindow({
      id: 1,
      tabs: [tab(10, 1), tab(11, 1), tab(12, 1), tab(13, 1), tab(14, 1, { openerTabId: 13 })],
    });
    const children = (id: number) =>
      sync.tree.childrenOf(sync.nodeOfTab(id)!.id).map((n) => (n as TabNode).chromeTabId);
    expect(children(10)).toEqual([11]);
    expect(children(11)).toEqual([]);
    expect(children(13)).toEqual([14]);
    expect(shape(sync)).toEqual([[1, [10, 12, 13]]]);
  });

  it('puts a new tab next to its opener when the browser puts it further behind (0.30.2)', () => {
    // Stream (11) below Twitch (10); below the stream YouTube (12) and a note-holder tab (13)
    // with a tab below it (14). A tab opened from YouTube lands at the very end.
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1, { openerTabId: 10 })] });
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1), tab(12, 1, { openerTabId: 11 })] });
    sync.syncWindow({
      id: 1,
      tabs: [tab(10, 1), tab(11, 1), tab(12, 1), tab(13, 1, { openerTabId: 11 })],
    });
    sync.syncWindow({
      id: 1,
      tabs: [tab(10, 1), tab(11, 1), tab(12, 1), tab(13, 1), tab(14, 1, { openerTabId: 13 })],
    });
    expect(
      sync.tree.childrenOf(sync.nodeOfTab(11)!.id).map((n) => (n as TabNode).chromeTabId),
    ).toEqual([12, 13]);
    sync.syncWindow({
      id: 1,
      tabs: [
        tab(10, 1),
        tab(11, 1),
        tab(12, 1),
        tab(13, 1),
        tab(14, 1),
        tab(15, 1, { openerTabId: 12 }),
      ],
    });
    const children = (id: number) =>
      sync.tree.childrenOf(sync.nodeOfTab(id)!.id).map((n) => (n as TabNode).chromeTabId);
    expect(children(11)).toEqual([12, 13, 15]);
    expect(children(12)).toEqual([]);
    expect(shape(sync)).toEqual([[1, [10]]]);
  });

  it('ignores openers in other windows', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10]), win(2, [20])]);
    sync.syncWindow({ id: 2, tabs: [tab(20, 2), tab(21, 2, { openerTabId: 10 })] });

    expect(shape(sync)).toEqual([
      [1, [10]],
      [2, [20, 21]],
    ]);
  });

  it('leaves nested tabs behind when their parent moves to another window', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10]), win(2, [20])]);
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1, { openerTabId: 10 })] });

    sync.syncWindow({ id: 2, tabs: [tab(20, 2), tab(10, 2)] });
    sync.syncWindow({ id: 1, tabs: [tab(11, 1)] });

    expect(shape(sync)).toEqual([
      [1, [11]],
      [2, [20, 10]],
    ]);
  });

  it('moves the children of a closed tab up into its place', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10, 11, 12, 13]));
    const parent = sync.nodeOfTab(11)!;
    sync.tree.move(sync.nodeOfTab(12)!.id, parent.id);
    sync.tree.move(sync.nodeOfTab(13)!.id, parent.id);

    sync.tabRemoved(11);

    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    expect(sync.tree.childrenOf(windowNode.id).map((n) => (n as TabNode).chromeTabId)).toEqual([
      10, 12, 13,
    ]);
  });

  it('remembers window position and state', () => {
    const sync = newSync();
    const bounds = { left: 10, top: 20, width: 800, height: 600 };
    sync.syncWindow({ ...win(1, [10]), state: 'normal', bounds });
    sync.syncWindow({
      ...win(1, [10]),
      state: 'maximized',
      bounds: { left: 0, top: 0, width: 1920, height: 1040 },
    });
    sync.syncWindow({
      ...win(1, [10]),
      state: 'minimized',
      bounds: { left: 0, top: 0, width: 1, height: 1 },
    });

    const node = sync.tree.childrenOf(ROOT_ID)[0] as WindowNode;
    expect(node.state).toBe('maximized');
    expect(node.bounds).toEqual(bounds);
  });

  it('keeps the Firefox container of a tab, also when the browser no longer says it', () => {
    const sync = newSync();
    sync.syncWindow({ ...win(1, []), tabs: [tab(10, 1, { container: 'firefox-container-4' })] });
    expect(sync.nodeOfTab(10)).toMatchObject({ container: 'firefox-container-4' });
    sync.tabUpdated(tab(10, 1, { title: 'Again' }));
    expect(sync.nodeOfTab(10)).toMatchObject({ container: 'firefox-container-4' });
  });

  it('follows sound and muting of an open tab, and forgets both when it is saved', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.tabUpdated(tab(10, 1, { audible: true }));
    expect(sync.nodeOfTab(10)).toMatchObject({ audible: true });
    sync.tabUpdated(tab(10, 1, { muted: true }));
    const node = sync.nodeOfTab(10)!;
    expect(node.audible).toBeUndefined();
    expect(node.muted).toBe(true);

    const windowId = sync.tree.require(node.parentId!).id;
    sync.tree.update<WindowNode>(windowId, { name: 'Music' });
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const saved = sync.tree.require(node.id) as TabNode;
    expect(saved.chromeTabId).toBeNull();
    expect(saved.muted).toBeUndefined();
  });

  it('follows an unloaded tab, keeps its title and icon while it has none, and forgets it when saved', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.tabUpdated(tab(10, 1, { favIconUrl: 'https://example.com/icon.png' }));
    // Unloaded right after it opened: the browser has no title (the address) and no icon.
    sync.tabUpdated(tab(10, 1, { title: 'https://example.com/10', discarded: true }));
    expect(sync.nodeOfTab(10)).toMatchObject({
      discarded: true,
      title: 'Tab 10',
      favIconUrl: 'https://example.com/icon.png',
    });
    // Loaded again: what the browser says counts.
    sync.tabUpdated(tab(10, 1, { title: 'Loaded' }));
    const node = sync.nodeOfTab(10)!;
    expect(node.discarded).toBeUndefined();
    expect(node.title).toBe('Loaded');
    expect(node.favIconUrl).toBeUndefined();

    sync.tabUpdated(tab(10, 1, { discarded: true }));
    sync.tree.update<WindowNode>(node.parentId!, { name: 'Kept' });
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    expect((sync.tree.require(node.id) as TabNode).discarded).toBeUndefined();
  });

  it('lookWhileOpening: a tab opened for an entry without an address yet leaves the entry as it is', () => {
    const node = { url: 'https://a.example/', title: 'A', favIconUrl: 'https://a.example/i' };
    for (const url of ['about:blank', '']) {
      expect(lookWhileOpening(node, { url, title: 'New Tab' }, true)).toEqual(node);
      // Not opened by Tab-Bat for it: the browser's blank page, as always.
      expect(lookWhileOpening(node, { url, title: 'New Tab' }, false)).toEqual(
        tabLook(node, { url, title: 'New Tab' }),
      );
    }
    // An address of its own: as the browser has it.
    expect(lookWhileOpening(node, { url: 'https://b.example/', title: 'B' }, true)).toEqual({
      url: 'https://b.example/',
      title: 'B',
    });
  });

  it('a saved entry opened in a tab Firefox reports as about:blank keeps its address until the page comes', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    sync.rename(windowNode.id, 'Kept');
    sync.saveWindow(windowNode.id);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const [first, second] = sync.tree.childrenOf(windowNode.id) as TabNode[];
    sync.linkWindow(windowNode.id, 2);
    const blank = (id: number) => tab(id, 2, { url: 'about:blank', title: 'New Tab' });
    sync.linkOpened(first!.id, blank(20));
    sync.linkOpened(second!.id, blank(21));
    // An update and a read of the window while both are blank: the entries keep their pages.
    sync.tabUpdated(blank(20));
    sync.syncWindow({ id: 2, tabs: [blank(20), blank(21)] });
    expect(sync.tree.childrenOf(windowNode.id).map((n) => (n as TabNode).url)).toEqual([
      'https://example.com/10',
      'https://example.com/11',
    ]);
    // Closed in that moment: saved with their pages, not as blank pages.
    sync.windowRemoved(2);
    sync.finishPendingClosings();
    expect(sync.tree.require(windowNode.id)).toMatchObject({ chromeWindowId: null });
    expect(sync.tree.childrenOf(windowNode.id).map((n) => (n as TabNode).url)).toEqual([
      'https://example.com/10',
      'https://example.com/11',
    ]);
  });

  /** A background woken with what the one before it had stored: its tree, nothing else. */
  const woken = (asleep: TreeSync, clock: { now: number }) =>
    new TreeSync(Tree.fromNodes([...asleep.tree.all()].map((node) => ({ ...node }))), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });

  it('after the background slept, a tab still blank for a saved page keeps waiting for it', () => {
    const clock = { now: 0 };
    const asleep = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    asleep.reconcile([win(1, [10, 11])]);
    const windowNode = asleep.tree.childrenOf(ROOT_ID)[0]!;
    asleep.rename(windowNode.id, 'Kept');
    asleep.saveWindow(windowNode.id);
    asleep.windowRemoved(1);
    asleep.finishPendingClosings();
    const [first, second] = asleep.tree.childrenOf(windowNode.id) as TabNode[];
    asleep.linkWindow(windowNode.id, 2);
    const blank = tab(20, 2, { url: 'about:blank', title: '' });
    const shown = tab(21, 2, { url: 'https://example.com/11' });
    asleep.linkOpened(first!.id, blank);
    asleep.linkOpened(second!.id, shown);
    const sync = woken(asleep, clock);
    sync.reconcile([{ id: 2, tabs: [blank, shown] }], { waking: true });
    sync.syncWindow({ id: 2, tabs: [blank, shown] });
    expect(sync.tree.require(first!.id)).toMatchObject({ url: 'https://example.com/10' });
    // Its page comes: from then on its address is the tab's; a blank page after the wait counts.
    sync.tabUpdated(tab(20, 2, { url: 'https://example.com/12' }));
    expect(sync.tree.require(first!.id)).toMatchObject({ url: 'https://example.com/12' });
    clock.now += 16_000;
    sync.tabUpdated(tab(20, 2, { url: 'about:blank', title: '' }));
    expect(sync.tree.require(first!.id)).toMatchObject({ url: 'about:blank' });
  });

  it('a tab that went blank while the background slept: its entry follows it', () => {
    const clock = { now: 0 };
    const asleep = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    asleep.reconcile([win(1, [10, 11, 12])]);
    const [byHand, opened, never] = asleep.tree.childrenOf(
      asleep.tree.childrenOf(ROOT_ID)[0]!.id,
    ) as TabNode[];
    // One Tab-Bat opened, which has shown its page since, and one that has not yet.
    asleep.saveTab(opened!.id);
    asleep.saveTab(never!.id);
    asleep.linkOpened(opened!.id, tab(21, 1, { url: 'about:blank', title: '' }));
    asleep.tabUpdated(tab(21, 1, { url: 'https://example.com/11' }));
    asleep.linkOpened(never!.id, tab(22, 1, { url: 'about:blank', title: '' }));
    const sync = woken(asleep, clock);
    const blank = [10, 21, 22].map((id) => tab(id, 1, { url: 'about:blank', title: '' }));
    sync.reconcile([{ id: 1, tabs: blank }], { waking: true });
    expect(sync.tree.require(byHand!.id)).toMatchObject({ url: 'about:blank' });
    expect(sync.tree.require(opened!.id)).toMatchObject({ url: 'about:blank' });
    expect(sync.tree.require(never!.id)).toMatchObject({ url: 'https://example.com/12' });
    // Once that one showed its page too, it waits no more, also not after the next sleep.
    sync.tabUpdated(tab(22, 1, { url: 'https://example.com/12' }));
    const again = woken(sync, clock);
    again.reconcile([{ id: 1, tabs: blank }], { waking: true });
    expect(again.tree.require(never!.id)).toMatchObject({ url: 'about:blank' });
  });

  it('a page that came while the background slept ends the wait', () => {
    const clock = { now: 0 };
    const asleep = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    asleep.reconcile([win(1, [10])]);
    const entry = asleep.tree.childrenOf(asleep.tree.childrenOf(ROOT_ID)[0]!.id)[0] as TabNode;
    asleep.saveTab(entry.id);
    asleep.linkOpened(entry.id, tab(20, 1, { url: 'about:blank', title: '' }));
    const sync = woken(asleep, clock);
    sync.reconcile([win(1, [20])], { waking: true });
    clock.now += 16_000;
    sync.tabUpdated(tab(20, 1, { url: 'about:blank', title: '' }));
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'about:blank' });
  });

  it('a step undone after the page came does not bring the wait back', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    const entry = sync.tree.childrenOf(windowNode.id)[0] as TabNode;
    sync.saveTab(entry.id);
    sync.linkOpened(entry.id, tab(20, 1, { url: 'about:blank', title: '' }));
    sync.tree.takeChanges();
    sync.move(entry.id, sync.nodeOfTab(11)!.id, 'after');
    const { previous } = sync.tree.takeChanges();
    expect(previous.get(entry.id)).toMatchObject({ awaitsPage: true });
    sync.tabUpdated(tab(20, 1, { url: 'https://example.com/10' }));
    sync.undo(previous);
    expect((sync.tree.require(entry.id) as TabNode).awaitsPage).toBeUndefined();
  });

  it('a change taken back: a tab still blank waits for its page again', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11])]);
    const entry = sync.tree.childrenOf(sync.tree.childrenOf(ROOT_ID)[0]!.id)[0] as TabNode;
    sync.saveTab(entry.id);
    const blank = tab(20, 1, { url: 'about:blank', title: '' });
    sync.linkOpened(entry.id, blank);
    const before = new Map(sync.tree.map);
    sync.saveTab(entry.id);
    sync.takeChangeBack(before, { saved: false });
    sync.tabUpdated(blank);
    expect(sync.tree.require(entry.id)).toMatchObject({
      url: 'https://example.com/10',
      awaitsPage: true,
    });
  });

  it('a tab closed before its page came waits no more: its entry is saved without the mark', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11])]);
    const entry = sync.tree.childrenOf(sync.tree.childrenOf(ROOT_ID)[0]!.id)[0] as TabNode;
    sync.saveTab(entry.id);
    sync.linkOpened(entry.id, tab(20, 1, { url: 'about:blank', title: '' }));
    expect(sync.tree.require(entry.id)).toMatchObject({ awaitsPage: true });
    sync.saveTab(entry.id);
    expect((sync.tree.require(entry.id) as TabNode).awaitsPage).toBeUndefined();
  });

  it('an entry removed while its tab was blank does not wait when it comes back', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    sync.rename(windowNode.id, 'Kept');
    sync.saveWindow(windowNode.id);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const entry = sync.tree.childrenOf(windowNode.id)[0] as TabNode;
    sync.linkWindow(windowNode.id, 2);
    sync.linkOpened(entry.id, tab(20, 2, { url: 'about:blank' }));
    const kept = { ...(sync.tree.require(entry.id) as TabNode), chromeTabId: null };
    sync.deleteNode(entry.id);
    // Back with the same id (as undo brings it), linked to a blank tab: the blank page counts.
    sync.tree.insert(kept, windowNode.id, 0);
    sync.linkTab(entry.id, tab(21, 2, { url: 'about:blank', title: '' }));
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'about:blank' });
  });

  it('a blank report handled after the tab showed its page is an old one: the page stays', () => {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    sync.reconcile([win(1, [10])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    sync.rename(windowNode.id, 'Kept');
    sync.saveWindow(windowNode.id);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const entry = sync.tree.childrenOf(windowNode.id)[0] as TabNode;
    const title = entry.title;
    sync.linkWindow(windowNode.id, 2);
    // Firefox's answer: blank, its title the address.
    const address = 'example.com/10';
    sync.linkOpened(entry.id, tab(20, 2, { url: 'about:blank', title: address }));
    // A read of the window sees the page, then an event fired before it is handled.
    sync.tabUpdated(tab(20, 2, { url: 'https://example.com/10', title: address }));
    sync.tabUpdated(tab(20, 2, { url: 'about:blank', title: address }));
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'https://example.com/10', title });
    sync.tabUpdated(tab(20, 2, { url: 'https://example.com/10', title: 'Ten' }));
    expect(sync.tree.require(entry.id)).toMatchObject({
      url: 'https://example.com/10',
      title: 'Ten',
    });
  });

  it('once the tab showed its page and the wait is over, a blank page it goes to counts', () => {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    sync.reconcile([win(1, [10])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    sync.rename(windowNode.id, 'Kept');
    sync.saveWindow(windowNode.id);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const entry = sync.tree.childrenOf(windowNode.id)[0] as TabNode;
    sync.linkWindow(windowNode.id, 2);
    sync.linkOpened(entry.id, tab(20, 2, { url: 'about:blank' }));
    sync.tabUpdated(tab(20, 2, { url: 'https://example.com/10' }));
    clock.now += 16_000;
    sync.tabUpdated(tab(20, 2, { url: 'about:blank', title: '' }));
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'about:blank' });
  });

  it('a page slower than the wait: the entries keep their pages until the tabs show one', () => {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    // An unnamed window of open tabs, closed: in the archive, then opened again.
    sync.reconcile([win(1, [10, 11])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    const icon = 'https://example.com/icon';
    sync.tabUpdated(tab(10, 1, { favIconUrl: icon }));
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    sync.tree.update<WindowNode>(windowNode.id, { archivedAt: undefined });
    const [first, second] = sync.tree.childrenOf(windowNode.id) as TabNode[];
    const before = sync.tree.childrenOf(windowNode.id).map((n) => {
      const { url, title, favIconUrl } = n as TabNode;
      return { url, title, favIconUrl };
    });
    sync.linkWindow(windowNode.id, 2);
    const blank = (id: number, title = 'New Tab') =>
      tab(id, 2, { url: 'about:blank', title, favIconUrl: undefined });
    sync.linkOpened(first!.id, blank(20));
    sync.linkOpened(second!.id, blank(21, 'example.com/11'));
    // A minute later, the pages still not there: a read of the window (the focus went to
    // another one, a tab opened in it) and an update keep address, title and icon.
    clock.now += 60_000;
    sync.syncWindow({ id: 2, tabs: [blank(20), blank(21, 'example.com/11')] });
    sync.tabUpdated(blank(20));
    const looks = () =>
      sync.tree.childrenOf(windowNode.id).map((n) => {
        const { url, title, favIconUrl } = n as TabNode;
        return { url, title, favIconUrl };
      });
    expect(looks()).toEqual(before);
    // Closed before the pages came: a window of pages, to the archive, not a blank one gone.
    sync.windowRemoved(2);
    sync.finishPendingClosings();
    expect(sync.tree.get(windowNode.id)).toMatchObject({ chromeWindowId: null });
    expect((sync.tree.require(windowNode.id) as WindowNode).archivedAt).toBeDefined();
    expect(looks()).toEqual(before);
  });

  it('a read of all windows (after an undo, an import) keeps a tab still blank for its entry', () => {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    sync.reconcile([win(1, [10, 11])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    sync.rename(windowNode.id, 'Kept');
    sync.saveWindow(windowNode.id);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const [first, second] = sync.tree.childrenOf(windowNode.id) as TabNode[];
    sync.linkWindow(windowNode.id, 2);
    const blank = (id: number) => tab(id, 2, { url: 'about:blank', title: 'New Tab' });
    sync.linkOpened(first!.id, blank(20));
    sync.linkOpened(second!.id, blank(21));
    clock.now += 60_000;
    sync.reconcile([{ id: 2, tabs: [blank(20), blank(21)] }]);
    // Still the named window with its entries, linked: no unnamed window of blank tabs.
    expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual([windowNode.id]);
    expect(sync.tree.require(windowNode.id)).toMatchObject({ chromeWindowId: 2, name: 'Kept' });
    expect(sync.tree.childrenOf(windowNode.id).map((n) => (n as TabNode).chromeTabId)).toEqual([
      20, 21,
    ]);
    expect(sync.tree.childrenOf(windowNode.id).map((n) => (n as TabNode).url)).toEqual([
      'https://example.com/10',
      'https://example.com/11',
    ]);
  });

  it('the timed rest of the wait starts when the tab first shows an address of its own', () => {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    sync.reconcile([win(1, [10])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    sync.rename(windowNode.id, 'Kept');
    sync.saveWindow(windowNode.id);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const entry = sync.tree.childrenOf(windowNode.id)[0] as TabNode;
    sync.linkWindow(windowNode.id, 2);
    sync.linkOpened(entry.id, tab(20, 2, { url: 'about:blank' }));
    clock.now += 30_000;
    sync.tabUpdated(tab(20, 2, { url: '' }));
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'https://example.com/10' });
    // The page shows; an old blank report within the wait after it is ignored.
    sync.tabUpdated(tab(20, 2, { url: 'https://example.com/10', title: 'Ten' }));
    clock.now += 10_000;
    sync.tabUpdated(tab(20, 2, { url: 'about:blank', title: '' }));
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'https://example.com/10' });
    // After it, a blank page the tab goes to counts.
    clock.now += 6_000;
    sync.tabUpdated(tab(20, 2, { url: 'about:blank', title: '' }));
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'about:blank' });
  });

  it('after the background slept, a tab still blank keeps waiting however long its page takes', () => {
    const clock = { now: 0 };
    const asleep = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    asleep.reconcile([win(1, [10])]);
    const windowNode = asleep.tree.childrenOf(ROOT_ID)[0]!;
    asleep.windowRemoved(1);
    asleep.finishPendingClosings();
    asleep.tree.update<WindowNode>(windowNode.id, { archivedAt: undefined });
    const entry = asleep.tree.childrenOf(windowNode.id)[0] as TabNode;
    asleep.linkWindow(windowNode.id, 2);
    const blank = tab(20, 2, { url: 'about:blank', title: 'New Tab' });
    asleep.linkOpened(entry.id, blank);
    const sync = woken(asleep, clock);
    sync.reconcile([{ id: 2, tabs: [blank] }], { waking: true });
    clock.now += 60_000;
    sync.syncWindow({ id: 2, tabs: [blank] });
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'https://example.com/10' });
    sync.windowRemoved(2);
    sync.finishPendingClosings();
    expect((sync.tree.require(windowNode.id) as WindowNode).archivedAt).toBeDefined();
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'https://example.com/10' });
  });

  it("tabLook: the browser's title and icon, unless an unloaded tab has none", () => {
    const node = { url: 'https://a.example/', title: 'A', favIconUrl: 'https://a.example/i' };
    const tabOf = (extra: Partial<BrowserTab>) => ({ ...node, title: 'B', ...extra });
    expect(tabLook(node, tabOf({ favIconUrl: undefined }))).toEqual({ url: node.url, title: 'B' });
    expect(tabLook(node, tabOf({ discarded: true, favIconUrl: 'x' }))).toEqual({
      url: node.url,
      title: 'B',
      favIconUrl: 'x',
    });
    expect(tabLook(node, tabOf({ discarded: true, title: '', favIconUrl: undefined }))).toEqual({
      url: node.url,
      title: 'A',
      favIconUrl: 'https://a.example/i',
    });
    expect(tabLook(node, tabOf({ discarded: true, title: node.url }))).toMatchObject({
      title: 'A',
    });
    // Another address (a redirect, or written another way) without a title of its own: the
    // entry keeps its title, not its icon; with a title of its own, nothing old is kept.
    expect(
      tabLook(node, { url: 'https://b.example/', title: 'https://b.example/', discarded: true }),
    ).toEqual({ url: 'https://b.example/', title: 'A' });
    expect(tabLook(node, { url: 'https://b.example/', title: '', discarded: true })).toEqual({
      url: 'https://b.example/',
      title: 'A',
    });
    expect(tabLook(node, { url: 'https://b.example/', title: 'B', discarded: true })).toEqual({
      url: 'https://b.example/',
      title: 'B',
    });
    // Loaded at another address, the tab's own title, even the bare address.
    expect(
      tabLook(node, { url: 'https://b.example/', title: 'https://b.example/', favIconUrl: 'y' }),
    ).toEqual({ url: 'https://b.example/', title: 'https://b.example/', favIconUrl: 'y' });
    // Chrome at times reports no address for a tab it unloaded right after opening it.
    expect(tabLook(node, { url: '', title: '', discarded: true })).toEqual({
      url: node.url,
      title: 'A',
      favIconUrl: 'https://a.example/i',
    });
    // A loaded tab without an address (still loading) is taken as it is.
    expect(tabLook(node, { url: '', title: '' })).toEqual({ url: '', title: '' });
    // An entry without a title takes the browser's.
    expect(
      tabLook({ ...node, title: '' }, tabOf({ discarded: true, title: node.url })),
    ).toMatchObject({ title: node.url });
  });

  it("tabLook: Chrome's placeholder title (the address) never replaces the entry's own", () => {
    const node = { url: 'http://127.0.0.1:8080/asleep-c', title: 'Saved c' };
    const placeholder = '127.0.0.1:8080/asleep-c';
    // Unloaded before its page brought a title, or still loading, or a page without a title.
    expect(tabLook(node, { url: node.url, title: placeholder, discarded: true })).toMatchObject({
      title: 'Saved c',
    });
    expect(tabLook(node, { url: node.url, title: placeholder })).toMatchObject({
      title: 'Saved c',
    });
    expect(tabLook(node, { url: node.url, title: node.url })).toMatchObject({ title: 'Saved c' });
    expect(tabLook(node, { url: node.url, title: '' })).toMatchObject({ title: 'Saved c' });
    // The page's own title counts, loaded or not.
    expect(tabLook(node, { url: node.url, title: 'asleep-c' })).toMatchObject({
      title: 'asleep-c',
    });
    expect(tabLook(node, { url: node.url, title: 'asleep-c', discarded: true })).toMatchObject({
      title: 'asleep-c',
    });
    // An entry without a title of its own takes the placeholder.
    expect(tabLook({ ...node, title: '' }, { url: node.url, title: placeholder })).toMatchObject({
      title: placeholder,
    });
    // Loaded at another address: another page, whose placeholder counts.
    expect(
      tabLook(node, { url: 'http://127.0.0.1:8080/other', title: '127.0.0.1:8080/other' }),
    ).toMatchObject({ title: '127.0.0.1:8080/other' });
  });

  it('isAddressTitle: the forms in which browsers show an address as a title', () => {
    expect(isAddressTitle('127.0.0.1:8080/a', 'http://127.0.0.1:8080/a')).toBe(true);
    expect(isAddressTitle('http://127.0.0.1:8080/a', 'http://127.0.0.1:8080/a')).toBe(true);
    expect(isAddressTitle('example.com', 'http://example.com/')).toBe(true);
    expect(isAddressTitle('example.com/a b', 'https://example.com/a%20b')).toBe(true);
    expect(isAddressTitle('example.com/a', 'https://example.com/a')).toBe(true);
    expect(isAddressTitle('notes.txt', 'file:///C:/docs/notes.txt')).toBe(true);
    expect(isAddressTitle('about:blank', 'about:blank')).toBe(true);
    // A title of its own, or nothing to compare.
    expect(isAddressTitle('Example', 'https://example.com/')).toBe(false);
    expect(isAddressTitle('example.com/b', 'https://example.com/a')).toBe(false);
    expect(isAddressTitle('', 'https://example.com/')).toBe(false);
    expect(isAddressTitle('x', '')).toBe(false);
    // A broken escape is compared as it is.
    expect(isAddressTitle('example.com/%E0', 'https://example.com/%E0')).toBe(true);
  });

  it('removes closed tabs and windows', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11]), win(2, [20])]);

    sync.tabRemoved(11);
    sync.windowRemoved(2);
    sync.finishPendingClosings();

    expect(shape(sync)).toEqual([[1, [10]]]);
    expect(sync.nodeOfTab(20)).toBeUndefined();
  });

  describe('reconcile after a restart', () => {
    it('keeps nodes whose browser ids still show the same page', () => {
      const first = newSync();
      first.reconcile([win(1, [10, 11])]);

      const second = newSync(first.tree);
      second.reconcile([win(1, [10, 11])]);

      expect(shape(second)).toEqual([[1, [10, 11]]]);
    });

    it('turns nodes into saved nodes when their ids now show other pages', () => {
      const first = newSync();
      first.reconcile([win(1, [10])]);

      // Same ids after a browser restart, but a different page.
      const second = newSync(first.tree);
      second.reconcile([{ id: 1, tabs: [tab(10, 1, { url: 'https://other.example' })] }]);

      expect(shape(second)).toEqual([
        [null, [null]],
        [1, [10]],
      ]);
    });

    it('linked in this session, an open tab stays its entry whatever address it shows', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11])]);
      const entry = sync.nodeOfTab(10)!.id;
      const loading = [{ id: 1, tabs: [tab(10, 1, { url: 'https://other.example' })] }];
      sync.reconcile(loading, { linkedHere: true });
      expect(sync.nodeOfTab(10)).toMatchObject({ id: entry, url: 'https://other.example' });
      // One the browser has nowhere is saved all the same.
      expect(sync.nodeOfTab(11)).toBeUndefined();

      // After a browser start the same id proves nothing, whatever is said.
      const next = newSync(sync.tree);
      const others = [{ id: 1, tabs: [tab(10, 1, { url: 'https://new.example' })] }];
      next.reconcile(others, { newSession: true, linkedHere: true });
      expect(next.nodeOfTab(10)?.id).not.toBe(entry);
    });

    it('saves windows that are gone instead of deleting them', () => {
      const first = newSync();
      first.reconcile([win(1, [10]), win(2, [20])]);

      const second = newSync(first.tree);
      second.reconcile([win(1, [10])]);

      expect(shape(second)).toEqual([
        [1, [10]],
        [null, [null]],
      ]);
    });

    it('keeps saved tabs in their slots when reordering open ones', () => {
      const first = newSync();
      first.reconcile([win(1, [10, 11, 12])]);

      // Tab 11 is gone, the other two swapped places.
      const second = newSync(first.tree);
      second.reconcile([win(1, [12, 10])]);

      expect(shape(second)).toEqual([[1, [12, null, 10]]]);
    });
  });

  describe('saving and restoring', () => {
    const windowNodeOf = (sync: TreeSync, windowId: number) =>
      sync.tree.childrenOf(ROOT_ID).find((w) => (w as WindowNode).chromeWindowId === windowId)!;

    it('keeps a saved tab when the browser reports it closed', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));

      sync.saveTab(sync.nodeOfTab(11)!.id);
      sync.tabRemoved(11);

      expect(shape(sync)).toEqual([[1, [10, null]]]);
    });

    it('keeps a window with saved tabs when it is closed', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));

      sync.saveTab(sync.nodeOfTab(11)!.id);
      sync.tabRemoved(10);
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect(shape(sync)).toEqual([[null, [null]]]);
    });

    it('removes a closed window without saved tabs', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10]));

      sync.windowRemoved(1);

      sync.finishPendingClosings();

      expect(shape(sync)).toEqual([]);
    });

    it('saves a whole window', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));

      sync.saveWindow(windowNodeOf(sync, 1).id);
      sync.tabRemoved(10);
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect(shape(sync)).toEqual([[null, [null, null]]]);
    });

    it('does not bring back a window it is closing on a late event', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      sync.saveWindow(windowNodeOf(sync, 1).id);

      // The browser still reports a tab of the closing window, then the window is gone.
      sync.syncWindow(win(1, [10, 11]));
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect(shape(sync)).toEqual([[null, [null, null]]]);
      expect(sync.takeAdopted()).toEqual([]);
    });

    it('places saved copies of private tabs next to a tab or as a new window', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      const windowNode = windowNodeOf(sync, 1);
      const tabs = [
        { url: 'https://p.example/1', title: 'P1' },
        { url: 'https://p.example/2', title: 'P2' },
      ];

      sync.placeSavedTabs(tabs, sync.nodeOfTab(10)!.id, 'after');
      sync.placeSavedTabs(tabs.slice(0, 1), windowNode.id, 'after', { asWindow: true });

      expect(shape(sync)).toEqual([
        [1, [10, null, null, 11]],
        [null, [null]],
      ]);
    });

    it('keeps tabs with a note when they or their window close', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12]));
      sync.rename(sync.nodeOfTab(10)!.id, 'important');
      sync.rename(sync.nodeOfTab(11)!.id, 'too');
      sync.tabRemoved(11);
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect(shape(sync)).toEqual([[null, [null, null]]]);
    });

    it('remembers which tabs were open when the window was closed', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12]));
      sync.saveTab(sync.nodeOfTab(11)!.id);
      const windowNode = windowNodeOf(sync, 1);
      sync.saveWindow(windowNode.id);

      const flags = sync.tree.childrenOf(windowNode.id).map((t) => (t as TabNode).openAtClose);
      expect(flags).toEqual([true, undefined, true]);
    });

    it('turns a note of only dashes into a separator', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10]));
      const windowNode = windowNodeOf(sync, 1);
      sync.insertNode({ id: 'note', type: 'note', text: '' }, windowNode.id, 0);

      sync.rename('note', ' ----- ');

      expect(sync.tree.get('note')).toMatchObject({ type: 'separator', parentId: windowNode.id });
      expect(sync.tree.childrenOf(windowNode.id)[0]?.id).toBe('note');
    });

    it('plans to restore a saved window with all its saved tabs', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      const windowNode = windowNodeOf(sync, 1);
      sync.saveWindow(windowNode.id);

      const plan = sync.restorePlan(windowNode.id);

      expect(plan?.kind).toBe('window');
      expect(plan?.kind === 'window' && plan.tabs.map((t) => t.url)).toEqual([
        'https://example.com/10',
        'https://example.com/11',
      ]);
    });

    it('plans to restore a saved tab at its place in an open window', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12]));
      const saved = sync.nodeOfTab(11)!;
      sync.saveTab(saved.id);
      sync.tabRemoved(11);

      expect(sync.restorePlan(saved.id)).toMatchObject({
        kind: 'tab',
        chromeWindowId: 1,
        previousTabId: 10,
        nextTabId: 12,
      });
    });

    it('plans to restore a saved tab of a saved window in that window alone', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      const windowNode = windowNodeOf(sync, 1);
      const tabNode = sync.nodeOfTab(11)!;
      sync.saveWindow(windowNode.id);

      const plan = sync.restorePlan(tabNode.id);

      expect(plan).toMatchObject({ kind: 'window', windowNodeId: windowNode.id });
      expect(plan?.kind === 'window' && plan.tabs.map((t) => t.id)).toEqual([tabNode.id]);
    });

    it('links restored nodes to the new browser ids without duplicates', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      const windowNode = windowNodeOf(sync, 1);
      const [first, second] = sync.tree.childrenOf(windowNode.id);
      sync.saveWindow(windowNode.id);
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      sync.linkWindow(windowNode.id, 5);
      sync.linkTab(first!.id, tab(50, 5, { url: 'https://example.com/10' }));
      sync.linkTab(second!.id, tab(51, 5, { url: 'https://example.com/11' }));
      sync.syncWindow(win(5, [50, 51]));

      expect(shape(sync)).toEqual([[5, [50, 51]]]);
    });

    it('deletes saved and open nodes and says what to close', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11]), win(2, [20])]);
      const saved = sync.nodeOfTab(11)!;
      sync.saveTab(saved.id);

      expect(sync.deleteNode(saved.id)).toEqual({ windowIds: [], tabIds: [], reopen: [] });
      const open = sync.nodeOfTab(10)!;
      expect(sync.deleteNode(open.id)).toEqual({ windowIds: [], tabIds: [10], reopen: [open.id] });
      const window = windowNodeOf(sync, 2);
      expect(sync.deleteNode(window.id)).toEqual({
        windowIds: [2],
        tabIds: [],
        reopen: [window.id],
      });
      // The browser's close events that follow find nothing to change.
      sync.tabRemoved(10);
      sync.windowRemoved(2);
      expect(shape(sync)).toEqual([[1, []]]);
    });

    it('lifts nested tabs when deleting a tab, unless asked to take them along', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12, 13]));
      const [a, b, c, d] = [10, 11, 12, 13].map((id) => sync.nodeOfTab(id)!.id);
      sync.move(b!, a!, 'inside');
      sync.move(c!, a!, 'inside');
      sync.saveTab(c!);

      // A has the open B and the saved C below it: both move up into A's place.
      expect(sync.deleteNode(a!)).toMatchObject({ tabIds: [10] });
      expect(sync.tree.childrenOf(windowNodeOf(sync, 1).id).map((n) => n.id)).toEqual([b, c, d]);

      // With its nested tabs, the open ones among them close as well.
      sync.move(d!, c!, 'inside');
      sync.move(c!, b!, 'inside');
      expect(sync.deleteNode(b!, { withChildren: true })).toEqual({
        windowIds: [],
        tabIds: [11, 13],
        reopen: [b, d],
      });
      expect(sync.tree.get(c!)).toBeUndefined();
    });
  });

  describe('closing and restarting', () => {
    const windowNodeOf = (sync: TreeSync, windowId: number) =>
      sync.tree.childrenOf(ROOT_ID).find((w) => (w as WindowNode).chromeWindowId === windowId)!;

    function clockedSync(tree = Tree.empty()) {
      const clock = { now: 0 };
      const sync = new TreeSync(tree, { newId: () => `n${++idCounter}`, now: () => clock.now });
      return { sync, clock };
    }

    it('removes a closed window only after the grace period', () => {
      const { sync, clock } = clockedSync();
      sync.syncWindow(win(1, [10]));

      sync.tabRemoved(10, { isWindowClosing: true });
      sync.windowRemoved(1);
      clock.now = 1000;
      sync.finishPendingClosings(2000);
      expect(shape(sync)).toEqual([[1, [10]]]);

      clock.now = 2500;
      sync.finishPendingClosings(2000);
      expect(shape(sync)).toEqual([]);
    });

    it('keeps a named window with all its tabs when it is closed', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      sync.rename(windowNodeOf(sync, 1).id, '  manga ');
      expect((windowNodeOf(sync, 1) as WindowNode).name).toBe('manga');

      sync.tabRemoved(10, { isWindowClosing: true });
      sync.tabRemoved(11, { isWindowClosing: true });
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect(shape(sync)).toEqual([[null, [null, null]]]);
    });

    it('removes the name when it is cleared', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10]));
      const id = windowNodeOf(sync, 1).id;
      sync.rename(id, 'manga');
      sync.rename(id, '   ');

      expect((sync.tree.require(id) as WindowNode).name).toBeUndefined();
    });

    it('keeps a favourite without a name with all its tabs when it is closed', () => {
      const clock = { now: 5000 };
      const sync = new TreeSync(Tree.empty(), { now: () => clock.now });
      sync.syncWindow(win(1, [10, 11]));
      const id = windowNodeOf(sync, 1).id;
      expect(sync.setFavorite([id], true)).toBe(1);
      clock.now = 6000;
      // Marking it again keeps the first time.
      expect(sync.setFavorite([id], true)).toBe(0);
      expect((sync.tree.require(id) as WindowNode).favoriteAt).toBe(5000);

      sync.tabRemoved(10, { isWindowClosing: true });
      sync.tabRemoved(11, { isWindowClosing: true });
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect(shape(sync)).toEqual([[null, [null, null]]]);
      expect((sync.tree.require(id) as WindowNode).archivedAt).toBeUndefined();
    });

    it('archives a window again once it is no favourite any more', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10]));
      const id = windowNodeOf(sync, 1).id;
      sync.setFavorite([id], true);
      sync.setFavorite([id], false);
      expect((sync.tree.require(id) as WindowNode).favoriteAt).toBeUndefined();

      sync.tabRemoved(10, { isWindowClosing: true });
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect((sync.tree.require(id) as WindowNode).archivedAt).toBeDefined();
    });

    it('locks a window: it no longer opens as a whole, its tabs still do', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12]));
      const id = windowNodeOf(sync, 1).id;
      expect(sync.setLocked([id], true)).toBe(1);
      expect(sync.setLocked([id], true)).toBe(0);
      sync.saveWindow(id);
      sync.windowRemoved(1);
      const [tabId] = sync.tree.childrenOf(id).map((n) => n.id);

      expect(sync.blockedByLock(id)).toBe(true);
      expect(sync.blockedByLock(tabId!)).toBe(false);
      // Nothing to open with it: no pinned tab, not tab by tab.
      expect(sync.tabsToOpen(id)).toBe(0);
      expect(sync.tabsToOpen(tabId!)).toBe(1);
      sync.tree.update<WindowNode>(id, { nextOnClose: 'order' });
      expect(sync.tabsToOpen(id)).toBe(1);

      sync.setLocked([id], false);
      expect(sync.blockedByLock(id)).toBe(false);
      expect((sync.tree.require(id) as WindowNode).locked).toBeUndefined();
    });

    it('counts and blocks the saved tabs of a partly open locked window', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12]));
      const id = windowNodeOf(sync, 1).id;
      sync.saveTab(sync.nodeOfTab(11)!.id);
      sync.tabRemoved(11);
      sync.saveTab(sync.nodeOfTab(12)!.id);
      sync.tabRemoved(12);
      sync.setLocked([id], true);

      expect(sync.tabsToOpen(id, { all: true })).toBe(2);
      expect(sync.blockedByLock(id)).toBe(true);
    });

    it('still removes single tabs closed in a named window', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      sync.rename(windowNodeOf(sync, 1).id, 'manga');

      sync.tabRemoved(11);

      expect(shape(sync)).toEqual([[1, [10]]]);
    });

    it('matches restored windows by their URLs after a browser restart', () => {
      const first = newSync();
      first.reconcile([win(1, [10, 11]), win(2, [20, 21, 22])]);
      first.rename(windowNodeOf(first, 2).id, 'music');
      const savedTab = first.nodeOfTab(21)!;
      first.saveTab(savedTab.id);
      first.tabRemoved(21);
      // The browser shuts down: windows are reported closed, but the grace period never ends.
      first.windowRemoved(1);
      first.windowRemoved(2);

      // New session: the browser restores both windows with new ids and in another order.
      const second = newSync(first.tree);
      second.reconcile(
        [
          {
            id: 7,
            tabs: [
              tab(70, 7, { url: 'https://example.com/20' }),
              tab(71, 7, { url: 'https://example.com/22' }),
            ],
          },
          {
            id: 8,
            tabs: [
              tab(80, 8, { url: 'https://example.com/10' }),
              tab(81, 8, { url: 'https://example.com/11' }),
            ],
          },
        ],
        { newSession: true },
      );

      expect(shape(second)).toEqual([
        [8, [80, 81]],
        [7, [70, null, 71]],
      ]);
      expect((windowNodeOf(second, 7) as WindowNode).name).toBe('music');
      expect((windowNodeOf(second, 7) as WindowNode).closingSince).toBeUndefined();
    });

    // Was a bug (#284): blank windows never paired, also not at a start, so a window of only
    // a new tab open when the browser ended stayed behind as a saved one, one more each time.
    it('a window of only a new tab comes back as itself at every start, none left behind', () => {
      const newTab = (id: number, windowId: number) =>
        tab(id, windowId, { url: 'chrome://newtab/', title: 'New Tab' });
      let sync = newSync();
      sync.reconcile([win(1, [10, 11]), { id: 2, tabs: [newTab(20, 2)] }]);
      const blank = windowNodeOf(sync, 2).id;
      for (const base of [3, 5, 7]) {
        const next = newSync(sync.tree);
        next.reconcile(
          [
            {
              id: base,
              tabs: [
                tab(base * 10, base, { url: 'https://example.com/10' }),
                tab(base * 10 + 1, base, { url: 'https://example.com/11' }),
              ],
            },
            { id: base + 1, tabs: [newTab((base + 1) * 10, base + 1)] },
          ],
          { newSession: true },
        );
        sync = next;
        expect(shape(sync)).toEqual([
          [base, [base * 10, base * 10 + 1]],
          [base + 1, [(base + 1) * 10]],
        ]);
        expect(windowNodeOf(sync, base + 1).id).toBe(blank);
      }
      // A new window of only a new tab still never takes on a saved one that showed one.
      sync.tree.update<WindowNode>(blank, { name: 'Scratch' });
      sync.windowRemoved(8);
      sync.syncWindow({ id: 9, tabs: [newTab(90, 9)] });
      expect(windowNodeOf(sync, 9).id).not.toBe(blank);
    });

    it('an unloaded tab without an address stays the entry it was, after an undo or a restart', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11, 12])]);
      const asleep = sync.nodeOfTab(11)!;
      // Chrome unloaded it right after it opened: no address at all.
      const unloaded = tab(11, 1, { url: '', title: '', discarded: true });
      sync.tabUpdated(unloaded);
      // A reconcile as after an undo or an import: no new entry, the old one stays linked.
      sync.reconcile([{ id: 1, tabs: [tab(10, 1), unloaded, tab(12, 1)] }]);
      expect(shape(sync)).toEqual([[1, [10, 11, 12]]]);
      expect(sync.nodeOfTab(11)).toMatchObject({ id: asleep.id, url: asleep.url });

      // After a restart the browser restores it with a new id and still no address: it takes
      // the entry left over, rather than becoming one without an address.
      sync.tree.update<WindowNode>(windowNodeOf(sync, 1).id, { name: 'kept' });
      sync.windowRemoved(1);
      const second = newSync(sync.tree);
      second.reconcile(
        [
          {
            id: 5,
            tabs: [
              tab(50, 5, { url: 'https://example.com/10' }),
              tab(51, 5, { url: '', title: '', discarded: true }),
              tab(52, 5, { url: 'https://example.com/12' }),
            ],
          },
        ],
        { newSession: true },
      );
      expect(shape(second)).toEqual([[5, [50, 51, 52]]]);
      expect(second.nodeOfTab(51)).toMatchObject({ id: asleep.id, url: asleep.url });
    });

    it('after a restart, tabs without an address take the entries left over only when as many', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11, 12, 13])]);
      const left = [12, 13].map((id) => sync.nodeOfTab(id)!.id);
      sync.tree.update<WindowNode>(windowNodeOf(sync, 1).id, { name: 'kept' });
      sync.windowRemoved(1);
      const second = newSync(sync.tree);
      const none = (id: number) => tab(id, 5, { url: '', title: '', discarded: true });
      second.reconcile(
        [
          {
            id: 5,
            tabs: [
              tab(50, 5, { url: 'https://example.com/10' }),
              tab(51, 5, { url: 'https://example.com/11' }),
              none(52),
              none(53),
              none(54),
            ],
          },
        ],
        { newSession: true },
      );
      // Three without an address, two entries left: none of them is taken.
      expect(second.nodeOfTab(50)).toBeDefined();
      for (const id of left) {
        expect((second.tree.require(id) as TabNode).chromeTabId).toBeNull();
      }
      for (const tabId of [52, 53, 54]) expect(left).not.toContain(second.nodeOfTab(tabId)?.id);
    });

    it('after a restart, a saved tab that was not open never takes a tab without an address', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11, 12])]);
      const kept = sync.nodeOfTab(12)!;
      // Tab 12 is closed and kept, then the window closes and is kept, before the browser ends.
      sync.saveTab(kept.id);
      sync.rename(windowNodeOf(sync, 1).id, 'Project');
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      for (const discarded of [true, false]) {
        const second = newSync(Tree.fromNodes([...sync.tree.all()]));
        second.reconcile(
          [
            {
              id: 7,
              tabs: [
                tab(70, 7, { url: 'https://example.com/10' }),
                tab(71, 7, { url: 'https://example.com/11' }),
                tab(72, 7, { url: '', title: '', discarded }),
              ],
            },
          ],
          { newSession: true },
        );
        // The window matched, but the saved entry stays saved, with its address and title.
        expect(second.nodeOfTab(70)).toBeDefined();
        expect(second.nodeOfTab(72)?.id).not.toBe(kept.id);
        expect(second.tree.require(kept.id)).toMatchObject({
          chromeTabId: null,
          url: kept.url,
          title: kept.title,
        });
        // The tab loads another page: the saved entry is not touched.
        second.tabUpdated(tab(72, 7, { url: 'https://other.example/', title: 'Other' }));
        expect(second.tree.require(kept.id)).toMatchObject({ url: kept.url, title: kept.title });
      }
    });

    it('after a restart, a loaded tab without an address never takes an entry', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11, 12])]);
      const left = sync.nodeOfTab(12)!;
      sync.tree.update<WindowNode>(windowNodeOf(sync, 1).id, { name: 'kept' });
      sync.windowRemoved(1);
      const second = newSync(sync.tree);
      second.reconcile(
        [
          {
            id: 5,
            tabs: [
              tab(50, 5, { url: 'https://example.com/10' }),
              tab(51, 5, { url: 'https://example.com/11' }),
              // Loaded, still without an address: a new tab, not the entry left over.
              tab(52, 5, { url: '', title: '' }),
            ],
          },
        ],
        { newSession: true },
      );
      expect(second.nodeOfTab(50)).toBeDefined();
      expect(second.nodeOfTab(52)?.id).not.toBe(left.id);
      expect(second.tree.require(left.id)).toMatchObject({
        chromeTabId: null,
        url: left.url,
        title: left.title,
      });
    });

    it('showsEntry: the same address, or none known of an unloaded tab', () => {
      expect(showsEntry('https://a/', { url: 'https://a/' })).toBe(true);
      expect(showsEntry('https://a/', { url: '', discarded: true })).toBe(true);
      expect(showsEntry('https://a/', { url: '' })).toBe(false);
      expect(showsEntry('https://a/', { url: 'https://b/', discarded: true })).toBe(false);
    });

    it('matches a restored window that already counted as closed', () => {
      const first = newSync();
      first.reconcile([win(1, [10, 11]), win(2, [20]), win(3, [30, 31])]);
      first.rename(windowNodeOf(first, 1).id, 'test');
      // A slow shutdown: the grace period ends before the browser does. The named window
      // becomes a saved one, the unnamed one goes to the archive.
      first.windowRemoved(1);
      first.windowRemoved(3);
      first.finishPendingClosings();
      first.windowRemoved(2);

      const second = newSync(first.tree);
      second.reconcile(
        [
          {
            id: 7,
            tabs: [
              tab(70, 7, { url: 'https://example.com/10' }),
              tab(71, 7, { url: 'https://example.com/11' }),
            ],
          },
          { id: 8, tabs: [tab(80, 8, { url: 'https://example.com/20' })] },
          {
            id: 9,
            tabs: [
              tab(90, 9, { url: 'https://example.com/30' }),
              tab(91, 9, { url: 'https://example.com/31' }),
            ],
          },
        ],
        { newSession: true },
      );

      // No duplicates: each restored window found its node, the archived one is back.
      expect(shape(second)).toEqual([
        [7, [70, 71]],
        [8, [80]],
        [9, [90, 91]],
      ]);
      expect((windowNodeOf(second, 7) as WindowNode).name).toBe('test');
      expect((windowNodeOf(second, 9) as WindowNode).archivedAt).toBeUndefined();
    });

    it('matches a restored window that already counted as closed by the tabs open then', () => {
      const ids = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
      const first = newSync();
      first.reconcile([win(1, ids)]);
      first.rename(windowNodeOf(first, 1).id, 'Reading');
      // Seven tabs closed and kept; a slow shutdown makes the window a saved one.
      for (const id of ids.slice(3)) first.saveTab(first.nodeOfTab(id)!.id);
      first.windowRemoved(1);
      first.finishPendingClosings();

      const url = (id: number) => ({ url: `https://example.com/${id}` });
      const second = newSync(first.tree);
      second.reconcile(
        [
          { id: 7, tabs: [10, 11, 12].map((id, i) => tab(70 + i, 7, url(id))) },
          // Two of its tabs that were not open: a window of its own.
          { id: 8, tabs: [14, 18].map((id, i) => tab(80 + i, 8, url(id))) },
        ],
        { newSession: true },
      );

      expect(shape(second)).toEqual([
        [7, [70, 71, 72, null, null, null, null, null, null, null]],
        [8, [80, 81]],
      ]);
      expect((windowNodeOf(second, 7) as WindowNode).name).toBe('Reading');
    });

    it('a start page that was the one open tab of a window counted as closed takes nothing', () => {
      const ids = [10, 11, 12, 13, 14, 15];
      const first = newSync();
      // A named window and an unnamed one (it goes to the archive), each with one tab open.
      first.reconcile([win(1, ids), win(2, [20, 21, 22])]);
      const reading = windowNodeOf(first, 1);
      const other = windowNodeOf(first, 2);
      first.rename(reading.id, 'Reading');
      for (const id of [...ids.slice(1), 21, 22]) first.saveTab(first.nodeOfTab(id)!.id);
      first.windowRemoved(1);
      first.windowRemoved(2);
      first.finishPendingClosings();

      // A start without the last session: the start pages are those two pages.
      const url = (id: number) => ({ url: `https://example.com/${id}` });
      const second = newSync(first.tree);
      second.reconcile(
        [
          { id: 7, tabs: [tab(70, 7, url(10))] },
          { id: 8, tabs: [tab(80, 8, url(20))] },
        ],
        { newSession: true },
      );

      // Both open windows are windows of their own; the old ones stay as they were.
      expect((second.tree.get(reading.id) as WindowNode).chromeWindowId).toBeNull();
      expect(second.tree.childrenOf(reading.id)).toHaveLength(6);
      expect((second.tree.get(other.id) as WindowNode).chromeWindowId).toBeNull();
      for (const id of [7, 8]) {
        expect([reading.id, other.id]).not.toContain(windowNodeOf(second, id).id);
      }
    });

    describe('a window brought back with only its pinned tabs', () => {
      const pinnedPage = 'https://example.com/10';
      const NEW_TAB = 'about:newtab';
      /** Firefox's start window: the pinned tab of the last window that closed, a new tab. */
      const restored = (id: number, urls: string[] = [pinnedPage]) => ({
        id,
        tabs: [
          ...urls.map((url, i) => tab(id * 10 + i, id, { url, pinned: true })),
          tab(id * 10 + 9, id, { url: NEW_TAB, title: 'New Tab' }),
        ],
      });
      /** A named window: pinned tab 10, tabs 11 and 12 saved; closed, so it stays saved. */
      function closedWindow(sync: TreeSync, windowId = 1, base = 10): WindowNode {
        sync.syncWindow({
          id: windowId,
          tabs: [
            tab(base, windowId, { url: pinnedPage, pinned: true }),
            tab(base + 1, windowId),
            tab(base + 2, windowId),
          ],
        });
        const node = windowNodeOf(sync, windowId);
        sync.rename(node.id, `Reading ${windowId}`);
        for (const id of [base + 1, base + 2]) sync.saveTab(sync.nodeOfTab(id)!.id);
        sync.windowRemoved(windowId);
        sync.finishPendingClosings();
        return sync.tree.get(node.id) as WindowNode;
      }

      it('takes over the saved window whose pinned tabs it shows, the pinned entry the tab', () => {
        const first = newSync();
        const saved = closedWindow(first);
        const pinnedEntry = first.tree.childrenOf(saved.id)[0]!.id;

        const second = newSync(first.tree);
        second.reconcile([restored(7)], { newSession: true });

        expect((second.tree.get(saved.id) as WindowNode).chromeWindowId).toBe(7);
        // The pinned entry took the tab and keeps its pin and place; the saved tabs stay
        // saved, the new tab is an open tab of the window.
        expect(second.tree.childrenOf(saved.id).map((n) => (n as TabNode).chromeTabId)).toEqual([
          70,
          null,
          null,
          79,
        ]);
        expect(second.tree.get(pinnedEntry)).toMatchObject({ chromeTabId: 70, pinned: true });
        expect(second.tree.childrenOf(ROOT_ID)).toHaveLength(1);
        expect(second.takeTakenByPinned()).toEqual([{ windowNodeId: saved.id, blankTabIds: [79] }]);
        expect(second.takeTakenByPinned()).toEqual([]);
      });

      it('also a window that was open when the browser ended and comes back with its pinned tabs', () => {
        const first = newSync();
        first.reconcile([
          { id: 1, tabs: [tab(10, 1, { url: pinnedPage, pinned: true }), tab(11, 1), tab(12, 1)] },
        ]);
        const node = windowNodeOf(first, 1);

        const second = newSync(first.tree);
        second.reconcile([restored(7)], { newSession: true });

        expect((second.tree.get(node.id) as WindowNode).chromeWindowId).toBe(7);
        expect(second.tree.childrenOf(ROOT_ID)).toHaveLength(1);
      });

      it('late, as the start adopts a window the browser brought back after its matching', () => {
        const first = newSync();
        const saved = closedWindow(first);
        // Another closed window with a pinned tab of another page.
        const other = closedWindow(first, 2, 20);
        first.tree.update<TabNode>(first.tree.childrenOf(other.id)[0]!.id, {
          url: 'https://example.com/other-start',
        });
        const pinnedEntry = first.tree.childrenOf(saved.id)[0]!.id;
        const second = newSync(first.tree);
        second.reconcile([], { newSession: true });
        // It comes as a plain window of its own.
        second.syncWindow(restored(7));
        expect(windowNodeOf(second, 7).id).not.toBe(saved.id);

        expect(second.adoptByPinned([saved.id])).toBe(1);

        expect((second.tree.get(saved.id) as WindowNode).chromeWindowId).toBe(7);
        expect(second.tree.get(pinnedEntry)).toMatchObject({ chromeTabId: 70, pinned: true });
        expect((second.tree.get(other.id) as WindowNode).chromeWindowId).toBeNull();
        expect(second.takeAdopted()).toEqual([saved.id]);
        expect(second.takeTakenByPinned()).toEqual([{ windowNodeId: saved.id, blankTabIds: [79] }]);
        expect(second.adoptByPinned([other.id])).toBe(0);
      });

      it('late: not when a window not asked for fits as well', () => {
        const first = newSync();
        const marked = closedWindow(first, 1, 10);
        const unmarked = closedWindow(first, 2, 20);
        const second = newSync(first.tree);
        second.reconcile([], { newSession: true });
        second.syncWindow(restored(7));

        expect(second.adoptByPinned([marked.id])).toBe(0);

        for (const saved of [marked, unmarked]) {
          expect((second.tree.get(saved.id) as WindowNode).chromeWindowId).toBeNull();
        }
        expect(second.takeTakenByPinned()).toEqual([]);
      });

      it('late: the pinned entry takes the pinned tab, also behind an entry with its address', () => {
        const sync = newSync();
        sync.tree.insert(
          { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, name: 'Reading' },
          ROOT_ID,
        );
        const entry = (id: string, pinned: boolean) =>
          sync.tree.insert(
            {
              id,
              type: 'tab',
              chromeTabId: null,
              url: pinnedPage,
              title: id,
              pinned,
              active: false,
              // Both were open: that alone does not choose the pinned one.
              openAtClose: true,
            },
            'w',
          );
        entry('plain', false);
        entry('pin', true);
        // One more page: the window is not taken by half of its pages as it comes.
        sync.tree.insert(
          {
            id: 'more',
            type: 'tab',
            chromeTabId: null,
            url: 'https://example.com/more',
            title: 'more',
            pinned: false,
            active: false,
          },
          'w',
        );
        sync.reconcile([], { newSession: true });
        sync.syncWindow(restored(7));

        expect(sync.adoptByPinned(['w'])).toBe(1);

        expect(sync.tree.get('pin')).toMatchObject({ chromeTabId: 70, pinned: true });
        expect(sync.tree.get('plain')).toMatchObject({ chromeTabId: null, pinned: false });
      });

      it('two saved windows with that pinned tab: nothing is linked', () => {
        const first = newSync();
        const one = closedWindow(first, 1, 10);
        const two = closedWindow(first, 2, 20);

        const second = newSync(first.tree);
        second.reconcile([restored(7)], { newSession: true });

        for (const saved of [one, two]) {
          expect((second.tree.get(saved.id) as WindowNode).chromeWindowId).toBeNull();
        }
        expect(windowNodeOf(second, 7).id).not.toBe(one.id);
        expect(second.takeTakenByPinned()).toEqual([]);
      });

      it('not with a telling tab that is not pinned', () => {
        const first = newSync();
        const saved = closedWindow(first);

        const second = newSync(first.tree);
        const withPage = restored(7);
        withPage.tabs.push(tab(78, 7, { url: 'https://else.example' }));
        second.reconcile([withPage], { newSession: true });

        expect((second.tree.get(saved.id) as WindowNode).chromeWindowId).toBeNull();
      });

      it('not when its pinned tab was not open when it closed', () => {
        const first = newSync();
        const saved = closedWindow(first);
        const pinnedEntry = first.tree.childrenOf(saved.id)[0]!.id;
        first.tree.update<TabNode>(pinnedEntry, { openAtClose: undefined });

        const second = newSync(first.tree);
        second.reconcile([restored(7)], { newSession: true });

        expect((second.tree.get(saved.id) as WindowNode).chromeWindowId).toBeNull();
      });

      it('not a private window', () => {
        const first = newSync();
        const saved = closedWindow(first);

        const second = newSync(first.tree);
        second.reconcile([{ ...restored(7), incognito: true }], { newSession: true });

        expect((second.tree.get(saved.id) as WindowNode).chromeWindowId).toBeNull();
        // Never paired, not only let go of again: such a window would close.
        expect(second.takeLetGo()).toEqual([]);
      });
    });

    it('prefers the window that was open over a saved one with the same tabs', () => {
      const first = newSync();
      first.reconcile([win(1, [10]), win(2, [20])]);
      first.rename(windowNodeOf(first, 1).id, 'saved');
      first.saveWindow(windowNodeOf(first, 1).id);
      first.windowRemoved(1);
      // Same URL as the saved window, and the one that was open at the end.
      first.syncWindow({ id: 2, tabs: [tab(20, 2, { url: 'https://example.com/10' })] });
      first.windowRemoved(2);

      const second = newSync(first.tree);
      second.reconcile([{ id: 5, tabs: [tab(50, 5, { url: 'https://example.com/10' })] }], {
        newSession: true,
      });

      expect((windowNodeOf(second, 5) as WindowNode).name).toBeUndefined();
      expect(shape(second)).toEqual([
        [null, [null]],
        [5, [50]],
      ]);
    });

    it('keeps windows that were not restored as saved windows', () => {
      const first = newSync();
      first.reconcile([win(1, [10]), win(2, [20])]);

      const second = newSync(first.tree);
      second.reconcile([{ id: 5, tabs: [tab(50, 5, { url: 'https://example.com/10' })] }], {
        newSession: true,
      });

      expect(shape(second)).toEqual([
        [5, [50]],
        [null, [null]],
      ]);
    });

    it('does not match a window that shares too few URLs', () => {
      const first = newSync();
      first.reconcile([win(1, [10, 11, 12, 13])]);

      const second = newSync(first.tree);
      second.reconcile([{ id: 5, tabs: [tab(50, 5, { url: 'https://example.com/10' })] }], {
        newSession: true,
      });

      expect(shape(second)).toEqual([
        [null, [null, null, null, null]],
        [5, [50]],
      ]);
    });

    it('after a restart, a small window sharing a page with a larger one keeps to its own', () => {
      const first = newSync();
      // "small": a new tab and page 1; "large": page 1 and page 2.
      first.reconcile([
        { id: 1, tabs: [tab(10, 1, { url: 'chrome://newtab/' }), tab(11, 1)] },
        { id: 2, tabs: [tab(20, 2, { url: 'https://example.com/11' }), tab(21, 2)] },
      ]);
      first.rename(windowNodeOf(first, 1).id, 'small');
      first.rename(windowNodeOf(first, 2).id, 'large');
      first.windowRemoved(1);
      first.windowRemoved(2);

      // The browser restores them in the other order, the new tab as another new tab page.
      const second = newSync(first.tree);
      second.reconcile(
        [
          {
            id: 7,
            tabs: [
              tab(70, 7, { url: 'https://example.com/11' }),
              tab(71, 7, { url: 'https://example.com/21' }),
            ],
          },
          {
            id: 8,
            tabs: [
              tab(80, 8, { url: 'chrome://new-tab-page/' }),
              tab(81, 8, { url: 'https://example.com/11' }),
            ],
          },
        ],
        { newSession: true },
      );

      expect((windowNodeOf(second, 7) as WindowNode).name).toBe('large');
      expect((windowNodeOf(second, 8) as WindowNode).name).toBe('small');
      // Tabs are linked by their address: the new tab of before stays a saved entry.
      expect(shape(second)).toEqual([
        [8, [null, 80, 81]],
        [7, [70, 71]],
      ]);

      // Only the small one comes back, where the large one was on the screen: it is still
      // the small one.
      const bounds = (left: number) => ({ left, top: 0, width: 800, height: 600 });
      const before = newSync();
      before.reconcile([
        {
          id: 1,
          state: 'normal',
          bounds: bounds(0),
          tabs: [tab(10, 1, { url: 'chrome://newtab/' }), tab(11, 1)],
        },
        {
          id: 2,
          state: 'normal',
          bounds: bounds(900),
          tabs: [tab(20, 2, { url: 'https://example.com/11' }), tab(21, 2)],
        },
      ]);
      before.rename(windowNodeOf(before, 1).id, 'small');
      before.rename(windowNodeOf(before, 2).id, 'large');
      before.windowRemoved(1);
      before.windowRemoved(2);
      const after = newSync(before.tree);
      after.reconcile(
        [
          {
            id: 8,
            state: 'normal',
            bounds: bounds(900),
            tabs: [
              tab(80, 8, { url: 'chrome://new-tab-page/' }),
              tab(81, 8, { url: 'https://example.com/11' }),
            ],
          },
        ],
        { newSession: true },
      );
      expect((windowNodeOf(after, 8) as WindowNode).name).toBe('small');
    });

    it('after a restart, two saved windows that match as well: neither is linked', () => {
      const first = newSync();
      first.reconcile([win(1, [10, 11, 12]), win(2, [20])]);
      first.rename(windowNodeOf(first, 1).id, 'one');
      // The second window has pages 10 and 11 as well, and one of its own.
      first.syncWindow({
        id: 2,
        tabs: [
          tab(20, 2, { url: 'https://example.com/10' }),
          tab(21, 2, { url: 'https://example.com/11' }),
          tab(22, 2),
        ],
      });
      first.rename(windowNodeOf(first, 2).id, 'two');
      first.windowRemoved(1);
      first.windowRemoved(2);

      const second = newSync(first.tree);
      second.reconcile(
        [
          {
            id: 5,
            tabs: [
              tab(50, 5, { url: 'https://example.com/10' }),
              tab(51, 5, { url: 'https://example.com/11' }),
            ],
          },
        ],
        { newSession: true },
      );

      // Both stay saved with all their tabs; the open window is added. Nothing is lost.
      const names = second.tree
        .childrenOf(ROOT_ID)
        .map((n) => [(n as WindowNode).name, (n as WindowNode).chromeWindowId]);
      expect(names).toEqual([
        ['one', null],
        ['two', null],
        [undefined, 5],
      ]);
      expect([...second.tree.all()].filter((n) => n.type === 'tab')).toHaveLength(8);
    });

    it('after a restart, an entry linked before never takes a tab by its reused id', () => {
      const first = newSync();
      first.reconcile([win(31, [4, 5])]);
      const kept = windowNodeOf(first, 31);
      first.rename(kept.id, 'Daily');
      const entries = first.tree.descendantsOf(kept.id).map((n) => ({ ...n }));
      first.windowRemoved(31);

      // The new session hands out the same small ids for other pages.
      const second = newSync(first.tree);
      second.reconcile(
        [
          {
            id: 31,
            tabs: [
              tab(4, 31, { url: 'moz-extension://test/options.html' }),
              tab(5, 31, { url: 'about:blank' }),
            ],
          },
        ],
        { newSession: true },
      );
      // And the pages change on.
      second.tabUpdated(tab(4, 31, { url: 'https://other.example/', title: 'Other' }));

      // "Daily" is saved with its pages as they were; the new tabs are entries of their own.
      expect(second.tree.require(kept.id)).toMatchObject({ chromeWindowId: null });
      for (const entry of entries) {
        expect(second.tree.require(entry.id)).toMatchObject({
          chromeTabId: null,
          url: (entry as TabNode).url,
          title: (entry as TabNode).title,
        });
      }
      expect(second.nodeOfTab(4)?.id).not.toBe(entries[0]!.id);
      expect(second.nodeOfTab(4)).toMatchObject({ url: 'https://other.example/' });
    });

    it('finishes pending closings when the service worker restarts in the same session', () => {
      const first = newSync();
      first.reconcile([win(1, [10]), win(2, [20])]);
      first.windowRemoved(2);

      const second = newSync(first.tree);
      second.reconcile([win(1, [10])]);

      expect(shape(second)).toEqual([[1, [10]]]);
    });

    it('stores collapsed state', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10]));
      const id = windowNodeOf(sync, 1).id;

      sync.setCollapsed(id, true);
      expect(sync.tree.require(id).collapsed).toBe(true);
      sync.setCollapsed(id, false);
      expect(sync.tree.require(id).collapsed).toBeUndefined();
    });
  });

  describe('tabs in groups', () => {
    /** Tabs 10, then 11 and 12 in the green group 7, then 13. */
    function grouped(): { sync: TreeSync; windowId: string; groupId: string } {
      const sync = newSync();
      sync.syncWindow({
        id: 1,
        tabs: [tab(10, 1), tab(11, 1, { groupId: 7 }), tab(12, 1, { groupId: 7 }), tab(13, 1)],
        groups: [{ id: 7, title: 'Group', color: 'green', collapsed: false }],
      });
      const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
      const groupId = sync.tree.childrenOf(windowId)[1]!.id;
      return { sync, windowId, groupId };
    }

    it('plans a saved tab of an open group to open in that group', () => {
      const { sync, windowId, groupId } = grouped();
      const saved = sync.nodeOfTab(11)!;
      sync.saveTab(saved.id);
      sync.tabRemoved(11);

      const plan = sync.restorePlan(saved.id);
      expect(plan).toMatchObject({
        kind: 'tab',
        windowNodeId: windowId,
        groupNodeId: groupId,
        previousTabId: 10,
        nextTabId: 12,
      });
      // Opened (the browser puts it outside the group): the group takes it.
      sync.linkTab(saved.id, tab(50, 1, { url: saved.url }));
      const actual = new Map([
        [10, -1],
        [50, -1],
        [12, 7],
        [13, -1],
      ]);
      expect(sync.groupPlan(windowId, actual)).toEqual({
        ungroup: [],
        join: [{ groupId: 7, tabIds: [50] }],
        create: [],
      });
    });

    it('keeps the links to groups when the groups could not be read', () => {
      const { sync, groupId } = grouped();
      const tabs = [tab(10, 1), tab(11, 1, { groupId: 7 }), tab(12, 1, { groupId: 7 }), tab(13, 1)];
      // Read without the groups (the browser refused): unknown, so the group stays open.
      sync.reconcile([{ id: 1, tabs }]);
      expect(sync.tree.require(groupId)).toMatchObject({ type: 'group', chromeGroupId: 7 });
      // Read with them, and the group is not there: no longer linked.
      sync.reconcile([{ id: 1, tabs, groups: [] }]);
      const after = sync.tree.get(groupId);
      expect(after?.type === 'group' ? after.chromeGroupId : null).toBeNull();
    });

    it('plans a saved tab outside groups without a group', () => {
      const { sync } = grouped();
      const saved = sync.nodeOfTab(13)!;
      sync.saveTab(saved.id);
      sync.tabRemoved(13);

      const plan = sync.restorePlan(saved.id);
      expect(plan).toMatchObject({ kind: 'tab', previousTabId: 12 });
      expect(plan?.kind === 'tab' && plan.groupNodeId).toBeUndefined();
    });

    it('brings back a deleted open group with its tabs on undo', () => {
      const { sync, windowId, groupId } = grouped();
      sync.tree.takeChanges();

      const result = sync.deleteNode(groupId, { withChildren: true })!;
      expect(result.tabIds).toEqual([11, 12]);
      // The browser closes the tabs; the group goes with them.
      sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(13, 1)], groups: [] });
      const { previous } = sync.tree.takeChanges();
      sync.undo(previous);

      expect(sync.tree.require(groupId)).toMatchObject({
        type: 'group',
        parentId: windowId,
        chromeGroupId: null,
        title: 'Group',
        color: 'green',
      });
      expect(sync.tree.childrenOf(windowId).map((n) => n.id)[1]).toBe(groupId);
      expect(sync.tree.childrenOf(groupId).map((n) => n.id)).toEqual(result.reopen);

      // Reopened one after the other: the first makes a new browser group, the second joins.
      const [first, second] = result.reopen as [string, string];
      expect(sync.restorePlan(first)).toMatchObject({ kind: 'tab', groupNodeId: groupId });
      sync.linkTab(first, tab(50, 1, { url: 'https://example.com/11' }));
      expect(
        sync.groupPlan(
          windowId,
          new Map([
            [10, -1],
            [50, -1],
            [13, -1],
          ]),
        ),
      ).toMatchObject({
        join: [],
        create: [{ groupNodeId: groupId, tabIds: [50], title: 'Group' }],
      });
      sync.linkGroup(groupId, 8);
      expect(sync.restorePlan(second)).toMatchObject({
        kind: 'tab',
        groupNodeId: groupId,
        previousTabId: 50,
        nextTabId: 13,
      });
      sync.linkTab(second, tab(51, 1, { url: 'https://example.com/12' }));
      expect(
        sync.groupPlan(
          windowId,
          new Map([
            [10, -1],
            [50, 8],
            [51, -1],
            [13, -1],
          ]),
        ),
      ).toMatchObject({ join: [{ groupId: 8, tabIds: [51] }], create: [] });
    });
  });

  describe('a window half opened when the background stopped', () => {
    const blank = (id: number, windowId: number) =>
      tab(id, windowId, { url: 'chrome://newtab/', title: 'New Tab' });
    const at = (id: number, windowId: number, savedId: number) =>
      tab(id, windowId, { url: `https://example.com/${savedId}` });

    /** A saved window with the tabs 10 to 13, named. */
    function savedWindow() {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12, 13]));
      const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
      sync.rename(windowNode.id, 'Middle');
      sync.saveWindow(windowNode.id);
      sync.windowRemoved(1);
      sync.finishPendingClosings();
      return { sync, savedId: windowNode.id };
    }
    const tabUrls = (sync: TreeSync) =>
      [...sync.tree.all()].flatMap((n) => (n.type === 'tab' ? [n.url] : []));

    it('links the saved window to it, with the tabs opened so far, nothing twice', () => {
      const { sync, savedId } = savedWindow();
      const ids = sync.tree.childrenOf(savedId).map((n) => n.id);
      // Woken: the browser has the window with its empty tab and two of the four tabs.
      sync.reconcile([{ id: 9, tabs: [blank(90, 9), at(91, 9, 10), at(92, 9, 11)] }], {
        waking: true,
      });
      expect(sync.tree.childrenOf(ROOT_ID)).toHaveLength(2);

      expect(
        sync.resumeOpening(savedId, { windowId: 9, emptyTabId: 90, newWindowIds: [9] }),
      ).toEqual({ windowId: 9, emptyTabId: 90 });
      expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual([savedId]);
      expect(sync.tree.require(savedId)).toMatchObject({ chromeWindowId: 9, name: 'Middle' });
      expect(sync.tree.childrenOf(savedId).map((n) => n.id)).toEqual(ids);
      expect(shape(sync)).toEqual([[9, [91, 92, null, null]]]);
      expect(tabUrls(sync)).toHaveLength(4);
      expect(sync.nodeOfTab(90)).toBeUndefined();
      // The empty tab's events after it closed change nothing.
      sync.tabRemoved(90);
      sync.syncWindow({ id: 9, tabs: [at(91, 9, 10), at(92, 9, 11)] });
      expect(shape(sync)).toEqual([[9, [91, 92, null, null]]]);
    });

    it('an unloaded tab stays marked when the saved window takes it over', () => {
      const { sync, savedId } = savedWindow();
      sync.reconcile(
        [{ id: 9, tabs: [blank(90, 9), at(91, 9, 10), { ...at(92, 9, 11), discarded: true }] }],
        { waking: true },
      );
      // A tab the browser reports unloaded is a new entry with the mark at once.
      expect(sync.nodeOfTab(92)).toMatchObject({ discarded: true });
      sync.resumeOpening(savedId, { windowId: 9, emptyTabId: 90, newWindowIds: [9] });
      expect(shape(sync)).toEqual([[9, [91, 92, null, null]]]);
      expect(sync.nodeOfTab(92)).toMatchObject({ discarded: true });
      expect(sync.nodeOfTab(91)?.discarded).toBeUndefined();
    });

    it('finds the window without its id when it is the only one that fits', () => {
      const { sync, savedId } = savedWindow();
      sync.reconcile([win(5, [50]), { id: 9, tabs: [blank(90, 9), at(91, 9, 10)] }], {
        waking: true,
      });

      expect(sync.resumeOpening(savedId, { newWindowIds: [5, 9] })).toEqual({
        windowId: 9,
        emptyTabId: 90,
      });
      // The saved window keeps its place.
      expect(shape(sync)).toEqual([
        [9, [91, null, null, null]],
        [5, [50]],
      ]);
    });

    it('created with its first saved tab, a new tab page: that one is no empty tab to close', () => {
      const sync = newSync();
      sync.syncWindow({ id: 1, tabs: [blank(10, 1), at(11, 1, 11), at(12, 1, 12)] });
      const savedId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
      sync.rename(savedId, 'Start');
      sync.saveWindow(savedId);
      sync.windowRemoved(1);
      sync.finishPendingClosings();
      // Woken: the window was created with the new tab page, and one more tab opened.
      sync.reconcile([{ id: 9, tabs: [blank(90, 9), at(91, 9, 11)] }], { waking: true });

      expect(
        sync.resumeOpening(savedId, { windowId: 9, emptyTabId: null, newWindowIds: [9] }),
      ).toEqual({ windowId: 9, emptyTabId: undefined });
      expect(shape(sync)).toEqual([[9, [90, 91, null]]]);
    });

    it('created with a saved tab that still showed about:blank (Firefox): it goes, nothing twice', () => {
      const { sync, savedId } = savedWindow();
      // Woken: the window's own tab (90) without its address yet, and one more tab opened.
      sync.reconcile(
        [
          {
            id: 9,
            tabs: [tab(90, 9, { url: 'about:blank', title: '' }), at(91, 9, 11)],
          },
        ],
        { waking: true },
      );
      expect(
        sync.resumeOpening(savedId, {
          windowId: 9,
          emptyTabId: null,
          firstTabId: 90,
          newWindowIds: [9],
        }),
      ).toEqual({ windowId: 9, emptyTabId: 90 });
      // Its entry stays saved, to open again; no entry for the blank tab.
      expect(shape(sync)).toEqual([[9, [null, 91, null, null]]]);
      expect(sync.nodeOfTab(90)).toBeUndefined();
    });

    it('takes a window with only its empty tab', () => {
      const { sync, savedId } = savedWindow();
      sync.reconcile([{ id: 9, tabs: [blank(90, 9)] }], { waking: true });

      expect(sync.resumeOpening(savedId, { newWindowIds: [9] })).toEqual({
        windowId: 9,
        emptyTabId: 90,
      });
      expect(shape(sync)).toEqual([[9, [null, null, null, null]]]);
    });

    it('leaves everything as it is when it is unclear which window it was', () => {
      const { sync, savedId } = savedWindow();
      sync.reconcile(
        [
          { id: 8, tabs: [blank(80, 8)] },
          { id: 9, tabs: [blank(90, 9)] },
        ],
        {
          waking: true,
        },
      );
      const before = shape(sync);

      expect(sync.resumeOpening(savedId, { newWindowIds: [8, 9] })).toBeUndefined();
      expect(shape(sync)).toEqual(before);
    });

    it('does not take a window with other pages, a named one, or a known saved node twice', () => {
      const { sync, savedId } = savedWindow();
      sync.reconcile([{ id: 9, tabs: [at(91, 9, 10), tab(95, 9)] }], { waking: true });
      expect(sync.resumeOpening(savedId, { newWindowIds: [9] })).toBeUndefined();
      const other = sync.tree.childrenOf(ROOT_ID)[1]!.id;
      sync.rename(other, 'Own');
      expect(sync.resumeOpening(savedId, { windowId: 9, newWindowIds: [] })).toBeUndefined();
      expect(sync.resumeOpening('missing', { windowId: 9, newWindowIds: [] })).toBeUndefined();
      expect(tabUrls(sync)).toHaveLength(6);
    });
  });

  describe('undo', () => {
    it('brings back a closed tab as a saved tab at its place', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12]));
      sync.tree.takeChanges();

      sync.tabRemoved(11);
      const { previous } = sync.tree.takeChanges();
      sync.undo(previous);

      expect(shape(sync)).toEqual([[1, [10, null, 12]]]);
    });

    it('brings back a closed window as a saved window', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10]), win(2, [20, 21])]);
      sync.tree.takeChanges();

      sync.windowRemoved(2);
      sync.finishPendingClosings();
      const { previous } = sync.tree.takeChanges();
      sync.undo(previous);

      expect(shape(sync)).toEqual([
        [1, [10]],
        [null, [null, null]],
      ]);
    });

    it('leaves a tab the step added that is open in the browser now', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10]));
      sync.tree.takeChanges();

      // The step: a tab comes in; undone later, the tab is still open in the browser.
      sync.syncWindow(win(1, [10, 11]));
      const { previous } = sync.tree.takeChanges();
      sync.undo(previous);

      expect(shape(sync)).toEqual([[1, [10, 11]]]);
      expect(sync.nodeOfTab(11)).toBeDefined();
    });

    it('keeps open nodes linked when undoing a rename', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10]));
      const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
      sync.tree.takeChanges();

      sync.rename(windowNode.id, 'manga');
      const { previous } = sync.tree.takeChanges();
      sync.undo(previous);

      expect((sync.tree.require(windowNode.id) as WindowNode).name).toBeUndefined();
      expect(shape(sync)).toEqual([[1, [10]]]);
      expect(sync.nodeOfTab(10)).toBeDefined();
    });

    it('takes back a note of a tab that went to another page since, without splitting it', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11]));
      sync.tree.takeChanges();
      const node = sync.nodeOfTab(10)!;
      sync.tree.update<TabNode>(node.id, { note: 'read later' });
      const { previous } = sync.tree.takeChanges();
      // The tab navigates.
      const moved = { ...win(1, [10, 11]) };
      moved.tabs[0] = tab(10, 1, { url: 'https://example.com/next', title: 'Next' });
      sync.syncWindow(moved);
      sync.tree.takeChanges();

      sync.undo(previous);
      sync.reconcile([moved]);
      expect(shape(sync)).toEqual([[1, [10, 11]]]);
      const back = sync.tree.require(node.id) as TabNode;
      expect([back.note, back.url, back.chromeTabId]).toEqual([
        undefined,
        'https://example.com/next',
        10,
      ]);
    });

    it('puts back only the fields the step changed', () => {
      const before = {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        parentId: ROOT_ID,
        children: [],
      } as WindowNode;
      const after = { ...before, name: 'Named' };
      const now = { ...after, note: 'from elsewhere', children: ['t'] };
      expect(fieldsUndone(before, after, now)).toEqual({
        ...before,
        note: 'from elsewhere',
        children: ['t'],
      });
      // Made or removed by the step, or gone since: the earlier version as it is.
      expect(fieldsUndone(null, after, now)).toBeNull();
      expect(fieldsUndone(before, null, now)).toBe(before);
      expect(fieldsUndone(before, after, undefined)).toBe(before);
    });

    describe('of a changed list of children, only the moves of the step', () => {
      it('a window that came since keeps its place, out of the section', () => {
        // Sorted by name in the section S; a new window opens before the section; undo.
        expect(
          childrenUndone(['a', '#S', 'z', 'm'], ['a', '#S', 'm', 'z'], ['a', 'w', '#S', 'm', 'z']),
        ).toEqual(['a', 'w', '#S', 'z', 'm']);
      });

      it('the order of another list, changed since on another device, stays', () => {
        expect(
          childrenUndone(['z', 'a', 'b1', 'b2'], ['a', 'z', 'b1', 'b2'], ['a', 'z', 'b2', 'b1']),
        ).toEqual(['z', 'a', 'b2', 'b1']);
      });

      it('a whole list turned around comes back, whichever entry the longest run keeps', () => {
        const before = ['1', '2', '3', '4', '5'];
        const after = [...before].reverse();
        expect(childrenUndone(before, after, after)).toEqual(before);
        // One that came since in the middle stays beside the entry the run kept.
        expect(childrenUndone(before, after, ['5', '4', 'new', '3', '2', '1'])).toEqual([
          'new',
          '1',
          '2',
          '3',
          '4',
          '5',
        ]);
      });

      it('a moved window goes back after the entry it followed', () => {
        // x moved to the end; since, y went to the start and n came.
        expect(
          childrenUndone(['w', 'x', 'y', 'z'], ['w', 'y', 'z', 'x'], ['y', 'w', 'z', 'n', 'x']),
        ).toEqual(['y', 'w', 'x', 'z', 'n']);
      });

      it('what the step put in goes, what it took out comes back unless it is here again', () => {
        // The step: b out, c in. Since: n came, b came back at the end.
        expect(childrenUndone(['a', 'b', 'd'], ['a', 'c', 'd'], ['a', 'c', 'd', 'n'])).toEqual([
          'a',
          'b',
          'd',
          'n',
        ]);
        expect(childrenUndone(['a', 'b', 'd'], ['a', 'c', 'd'], ['a', 'c', 'd', 'b'])).toEqual([
          'a',
          'd',
          'b',
        ]);
      });

      /** A saved window w with the tabs a, b, c, d; the step `step`; what changed since `since`. */
      function undoneWith(step: (sync: TreeSync) => void, since: (sync: TreeSync) => void) {
        const sync = newSync();
        sync.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
        for (const id of ['a', 'b', 'c', 'd']) {
          sync.tree.insert(
            {
              id,
              type: 'tab',
              chromeTabId: null,
              url: `https://${id}.example/`,
              title: id,
              pinned: false,
              active: false,
            },
            'w',
          );
        }
        sync.tree.takeChanges();
        step(sync);
        const { previous, lists } = sync.tree.takeChanges();
        const nodes = new Map([...previous.keys()].map((id) => [id, sync.tree.get(id) ?? null]));
        since(sync);
        sync.tree.takeChanges();
        sync.undo(previous, lists, { nodes });
        return sync.tree.require('w').children;
      }

      it('an entry the step moved, deleted since, comes back at its old place', () => {
        expect(
          undoneWith(
            (sync) => sync.tree.move('c', 'w', 0),
            (sync) => sync.tree.remove('c'),
          ),
        ).toEqual(['a', 'b', 'c', 'd']);
        // Nested below a, and a deleted with it since: both come back in their places.
        expect(
          undoneWith(
            (sync) => sync.tree.move('c', 'a', 0),
            (sync) => sync.tree.remove('a'),
          ),
        ).toEqual(['a', 'b', 'c', 'd']);
      });

      it('an entry gone since that the undo does not bring back stays gone', () => {
        expect(
          undoneWith(
            (sync) => sync.tree.move('c', 'w', 0),
            (sync) => sync.tree.remove('b'),
          ),
        ).toEqual(['a', 'c', 'd']);
      });

      it('fieldsUndone uses it for children, and the other fields as before', () => {
        const before = {
          id: ROOT_ID,
          type: 'root',
          parentId: null,
          children: ['z', 'a', 'b1', 'b2'],
        } as const;
        const after = { ...before, children: ['a', 'z', 'b1', 'b2'] };
        const now = { ...before, children: ['a', 'z', 'b2', 'b1', 'n'] };
        expect(fieldsUndone(before as never, after as never, now as never)?.children).toEqual([
          'z',
          'a',
          'b2',
          'b1',
          'n',
        ]);
      });
    });

    /** A step on a saved window of `main`, then its list changed by something else. */
    const movedSince = (to: ListId) => {
      const sync = newSync();
      const main = listId('main');
      sync.tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: main },
        ROOT_ID,
      );
      sync.tree.insert(
        {
          id: 't',
          type: 'tab',
          chromeTabId: null,
          url: 'https://a.example',
          title: 'a',
          pinned: false,
          active: false,
        },
        'w',
      );
      sync.tree.takeChanges();
      sync.rename('w', 'named');
      const step = sync.tree.takeChanges();
      const after = new Map([...step.previous.keys()].map((id) => [id, main] as const));
      sync.tree.update('w', { listId: to });
      sync.tree.takeChanges();
      return { sync, step, after, main };
    };

    it('keeps an entry in the list something else moved it to since the step', () => {
      for (const to of [listId('private'), listId('work')]) {
        const { sync, step, after } = movedSince(to);
        sync.undo(step.previous, step.lists, { lists: after });
        const w = sync.tree.require('w') as WindowNode;
        expect([w.name, w.listId]).toEqual([undefined, to]);
      }
    });

    it("takes back the step's own move to another list", () => {
      const sync = newSync();
      const main = listId('main');
      const work = listId('work');
      sync.tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: main },
        ROOT_ID,
      );
      sync.tree.takeChanges();
      sync.tree.update('w', { listId: work });
      const step = sync.tree.takeChanges();
      sync.undo(step.previous, step.lists, { lists: new Map([['w', work]]) });
      expect((sync.tree.require('w') as WindowNode).listId).toBe(main);
    });

    it('brings a deleted tab back in its own list when its window is in another one now', () => {
      const { sync, main } = movedSince(listId('work'));
      sync.tree.update('w', { listId: main });
      sync.tree.takeChanges();
      sync.tree.remove('t');
      const step = sync.tree.takeChanges();
      const after = new Map([['w', main] as const]);
      sync.tree.update('w', { listId: listId('work') });
      sync.tree.takeChanges();
      sync.undo(step.previous, step.lists, { lists: after });
      expect(sync.tree.require('t').parentId).not.toBe('w');
      expect(listOfNode(sync, 't')).toBe(main);
      expect((sync.tree.require('w') as WindowNode).listId).toBe(listId('work'));
    });
  });

  describe('archive', () => {
    function clockedSync(archiveSize?: number) {
      const clock = { now: 0 };
      const sync = new TreeSync(Tree.empty(), {
        newId: () => `n${++idCounter}`,
        now: () => clock.now,
        archiveSize,
      });
      return { sync, clock };
    }

    function closeWindow(sync: TreeSync, windowId: number) {
      sync.windowRemoved(windowId);
      sync.finishPendingClosings();
    }

    it('keeps closed unnamed windows in the archive', () => {
      const { sync } = clockedSync();
      sync.reconcile([win(1, [10]), win(2, [20, 21])]);

      closeWindow(sync, 2);

      expect(shape(sync)).toEqual([[1, [10]]]);
      const [archived] = archivedOrNot(sync, true) as WindowNode[];
      expect(archived?.chromeWindowId).toBeNull();
      expect(sync.tree.childrenOf(archived!.id)).toHaveLength(2);
    });

    it('keeps only the newest archived windows', () => {
      const { sync, clock } = clockedSync(2);
      sync.reconcile([win(1, [10]), win(2, [20]), win(3, [30])]);

      for (const id of [1, 2, 3]) {
        clock.now += 10;
        closeWindow(sync, id);
      }

      const urls = archivedOrNot(sync, true).map(
        (w) => (sync.tree.childrenOf(w.id)[0] as TabNode).url,
      );
      expect(urls.sort()).toEqual(['https://example.com/20', 'https://example.com/30']);

      sync.setArchiveSize(1);
      expect(archivedOrNot(sync, true)).toHaveLength(1);
    });

    it('removes closed windows right away with an archive size of 0', () => {
      const { sync } = clockedSync(0);
      sync.reconcile([win(1, [10])]);

      closeWindow(sync, 1);

      expect(sync.tree.childrenOf(ROOT_ID)).toEqual([]);
    });

    it('takes a window out of the archive when it is opened again', () => {
      const { sync } = clockedSync();
      sync.reconcile([win(1, [10])]);
      closeWindow(sync, 1);
      const [archived] = archivedOrNot(sync, true);

      sync.linkWindow(archived!.id, 5);

      expect((sync.tree.require(archived!.id) as WindowNode).archivedAt).toBeUndefined();
    });
  });

  describe('move', () => {
    const windowNodeOf = (sync: TreeSync, windowId: number) =>
      sync.tree.childrenOf(ROOT_ID).find((w) => (w as WindowNode).chromeWindowId === windowId)!;

    it('reorders tabs and nests them', () => {
      const sync = newSync();
      sync.syncWindow(win(1, [10, 11, 12]));
      const [a, b, c] = [10, 11, 12].map((id) => sync.nodeOfTab(id)!.id);

      expect(sync.move(c!, a!, 'before')).toMatchObject({
        kind: 'move-tabs',
        tabIds: [12],
        sameWindow: true,
        nextTabId: 10,
      });
      expect(shape(sync)).toEqual([[1, [12, 10, 11]]]);

      expect(sync.move(b!, a!, 'inside')).toMatchObject({
        previousTabId: 10,
        nextTabId: undefined,
      });
      expect(sync.tree.childrenOf(a!).map((n) => n.id)).toEqual([b]);

      expect(sync.move(a!, c!, 'after')).toMatchObject({ tabIds: [10, 11] });
      expect(shape(sync)).toEqual([[1, [12, 10]]]);
    });

    it('moves open tabs with their nested tabs to another window', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11]), win(2, [20])]);
      sync.move(sync.nodeOfTab(11)!.id, sync.nodeOfTab(10)!.id, 'inside');

      const result = sync.move(sync.nodeOfTab(10)!.id, windowNodeOf(sync, 2).id, 'inside');

      expect(result).toEqual({
        kind: 'move-tabs',
        tabIds: [10, 11],
        windowId: 2,
        sameWindow: false,
        nextTabId: undefined,
        previousTabId: 20,
      });
    });

    it('closes open tabs that move into a saved window', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11]), win(2, [20])]);
      sync.saveWindow(windowNodeOf(sync, 2).id);
      sync.windowRemoved(2);
      const saved = sync.tree.childrenOf(ROOT_ID)[1]!;

      const result = sync.move(sync.nodeOfTab(11)!.id, saved.id, 'inside');

      expect(result).toEqual({ kind: 'close-tabs', tabIds: [11] });
      expect(sync.tree.childrenOf(saved.id).map((n) => (n as TabNode).url)).toEqual([
        'https://example.com/20',
        'https://example.com/11',
      ]);
    });

    it('keeps them open when the saved window opens with them', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11]), win(2, [20])]);
      sync.saveWindow(windowNodeOf(sync, 2).id);
      sync.windowRemoved(2);
      const saved = sync.tree.childrenOf(ROOT_ID)[1]!;

      const tab = sync.nodeOfTab(11)!.id;
      const result = sync.move(tab, saved.id, 'inside', { keepOpen: true });

      expect(result).toEqual({ kind: 'open-window', windowNodeId: saved.id, tabIds: [11] });
      expect((sync.tree.get(tab) as TabNode).chromeTabId).toBe(11);
      expect(sync.tree.get(tab)?.parentId).toBe(saved.id);
    });

    it('reorders windows but refuses nonsense', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10]), win(2, [20])]);
      const [w1, w2] = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);

      expect(sync.move(w2!, w1!, 'before')).toEqual({ kind: 'none' });
      expect(shape(sync)).toEqual([
        [2, [20]],
        [1, [10]],
      ]);
      expect(sync.move(w1!, sync.nodeOfTab(20)!.id, 'before')).toBeUndefined();
      expect(sync.move(sync.nodeOfTab(10)!.id, w2!, 'before')).toBeUndefined();
      expect(sync.move(w1!, w1!, 'after')).toBeUndefined();
    });
  });

  describe('merge', () => {
    const windows = (sync: TreeSync) => sync.tree.childrenOf(ROOT_ID) as WindowNode[];

    it('moves the tabs of an open window into another open window', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11]), win(2, [20, 21])]);
      sync.move(sync.nodeOfTab(21)!.id, sync.nodeOfTab(20)!.id, 'inside');
      const [w1, w2] = windows(sync);
      sync.rename(w2!.id, 'Source');

      const result = sync.merge(w2!.id, w1!.id);

      expect(result).toEqual({
        kind: 'move-tabs',
        tabIds: [20, 21],
        windowId: 1,
        sameWindow: false,
        previousTabId: 11,
      });
      expect(sync.tree.descendantsOf(w1!.id).map((n) => (n as TabNode).chromeTabId)).toEqual([
        10, 11, 20, 21,
      ]);
      expect(sync.nodeOfTab(21)!.parentId).toBe(sync.nodeOfTab(20)!.id);
      expect(windows(sync)[0]!.name).toBe('Source');
      // The emptied source window is dropped once the browser closes it.
      expect(sync.tree.get(w2!.id)?.children).toEqual([]);
      sync.windowRemoved(2);
      sync.finishPendingClosings();
      expect(windows(sync).map((w) => w.id)).toEqual([w1!.id]);
    });

    it('closes open tabs that are merged into a saved window', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10]), win(2, [20])]);
      const [w1, w2] = windows(sync);
      sync.rename(w1!.id, 'Target');
      sync.rename(w2!.id, 'Source');
      sync.saveWindow(w1!.id);
      sync.windowRemoved(1);

      expect(sync.merge(w2!.id, w1!.id)).toEqual({ kind: 'close-tabs', tabIds: [20] });
      expect(sync.tree.require(w1!.id)).toMatchObject({ name: 'Target' });
      expect(sync.tree.childrenOf(w1!.id)).toHaveLength(2);
      expect(sync.tree.require(w2!.id)).toMatchObject({ name: undefined });
    });

    it('removes a saved source window right away', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10]), win(2, [20])]);
      const [w1, w2] = windows(sync);
      sync.saveWindow(w2!.id);
      sync.windowRemoved(2);
      sync.rename(w2!.id, 'Saved');
      sync.finishPendingClosings();

      expect(sync.move(w2!.id, w1!.id, 'inside')).toEqual({ kind: 'none' });
      expect(windows(sync).map((w) => w.id)).toEqual([w1!.id]);
      expect(sync.tree.childrenOf(w1!.id)).toHaveLength(2);
    });

    it('refuses to merge a window into itself or into a tab', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10])]);
      const [w1] = windows(sync);
      expect(sync.merge(w1!.id, w1!.id)).toBeUndefined();
      expect(sync.merge(w1!.id, sync.nodeOfTab(10)!.id)).toBeUndefined();
    });
  });

  it('keeps every archived window with an unlimited archive', () => {
    const sync = newSync();
    sync.setArchiveSize(UNLIMITED_ARCHIVE);
    for (let i = 1; i <= 25; i++) {
      sync.syncWindow(win(i, [i * 100]));
      sync.windowRemoved(i);
      sync.finishPendingClosings();
    }
    const archived = sync.tree
      .childrenOf(ROOT_ID)
      .filter((n) => (n as WindowNode).archivedAt !== undefined);
    expect(archived).toHaveLength(25);
  });

  describe('newWindowWith', () => {
    it('moves tabs into a new saved window after the first one’s window', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10, 11, 12]), win(2, [20])]);
      const [a, , c] = [10, 11, 12].map((id) => sync.nodeOfTab(id)!.id);
      sync.saveTab(c!);

      const result = sync.newWindowWith([a!, c!]);

      expect(result?.openTabIds).toEqual([10]);
      expect(shape(sync)).toEqual([
        [1, [11]],
        [null, [10, null]],
        [2, [20]],
      ]);
      sync.linkWindow(result!.windowNodeId, 3);
      expect((sync.tree.require(result!.windowNodeId) as WindowNode).chromeWindowId).toBe(3);
    });

    it('ignores anything but tabs', () => {
      const sync = newSync();
      sync.reconcile([win(1, [10])]);
      expect(sync.newWindowWith([sync.tree.childrenOf(ROOT_ID)[0]!.id])).toBeUndefined();
    });
  });
});

describe('updateSavedWindow', () => {
  /** A saved window with the tabs 11 to 14; the first and the last have a note. */
  function saved() {
    const sync = newSync();
    sync.reconcile([win(1, [11, 12, 13, 14])]);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    const entries = sync.tree.childrenOf(windowId) as TabNode[];
    sync.tree.update<TabNode>(entries[0]!.id, { note: 'important' });
    sync.tree.update<TabNode>(entries[3]!.id, { note: 'later', favoriteAt: 5 });
    /** The entries at these places opened privately, as the tabs 100, 101 and so on. */
    const opened = (...places: number[]) =>
      openedPrivately(
        places.map((at) => entries[at]!),
        places.map((_, i) => ({ id: 100 + i })),
      );
    return { sync, windowId, entries, opened };
  }
  const tab = (id: number, url: string, extra: { title?: string; active?: boolean } = {}) => ({
    id,
    url,
    title: `Title of ${url}`,
    active: false,
    ...extra,
  });
  const page = (n: number) => `https://example.com/${n}`;
  const NEW = 'https://new.example/';
  const urls = (sync: TreeSync, id: string) =>
    sync.tree.descendantsOf(id).map((n) => (n as TabNode).url);

  it('opened whole: keeps tabs still there with their notes, adds new ones, drops the closed', () => {
    const { sync, windowId, opened } = saved();
    const done = sync.updateSavedWindow(
      windowId,
      [tab(100, page(11), { title: 'One' }), tab(7, NEW, { active: true }), tab(102, page(13))],
      opened(0, 1, 2, 3),
    );
    expect(done).toBe(true);
    // 12 was closed there; so was 14, which has a note and stays, as when it closes elsewhere.
    expect(urls(sync, windowId)).toEqual([page(11), NEW, page(13), page(14)]);
    const tabs = sync.tree.descendantsOf(windowId) as TabNode[];
    expect(tabs[0]!.note).toBe('important');
    expect(tabs[0]!.title).toBe('One');
    expect(tabs.map((t) => t.active)).toEqual([false, true, false, false]);
  });

  it('opened in part: what did not open stays, in its place, with note and star', () => {
    const { sync, windowId, entries, opened } = saved();
    // 12 and 13 opened; 13 was closed there.
    sync.updateSavedWindow(
      windowId,
      [tab(100, page(12), { active: true }), tab(7, NEW)],
      opened(1, 2),
    );
    expect(urls(sync, windowId)).toEqual([page(11), page(12), NEW, page(14)]);
    expect(sync.tree.get(entries[0]!.id)).toMatchObject({ note: 'important' });
    expect(sync.tree.get(entries[3]!.id)).toMatchObject({ note: 'later', favoriteAt: 5 });
    // One tab was in front last: the one of the private window.
    const active = (sync.tree.descendantsOf(windowId) as TabNode[]).filter((n) => n.active);
    expect(active.map((n) => n.url)).toEqual([page(12)]);
  });

  it('nothing known of what opened: nothing goes', () => {
    const { sync, windowId } = saved();
    sync.updateSavedWindow(windowId, [tab(100, page(12)), tab(101, NEW)], []);
    expect(urls(sync, windowId)).toEqual([page(11), page(12), NEW, page(13), page(14)]);
  });

  it('a tab that went on to another address keeps its entry with note and star', () => {
    const { sync, windowId, entries, opened } = saved();
    sync.tree.update<TabNode>(entries[3]!.id, { favIconUrl: 'https://example.com/old.png' });
    sync.updateSavedWindow(windowId, [tab(101, NEW)], opened(0, 3));
    expect(urls(sync, windowId)).toEqual([page(11), page(12), page(13), NEW]);
    const node = sync.tree.get(entries[3]!.id) as TabNode;
    expect(node).toMatchObject({
      url: NEW,
      title: `Title of ${NEW}`,
      note: 'later',
      favoriteAt: 5,
    });
    expect(node.favIconUrl).toBeUndefined();
  });

  it('a tab without a page of its own yet leaves its entry as it was', () => {
    const { sync, windowId, entries, opened } = saved();
    sync.updateSavedWindow(
      windowId,
      [tab(100, 'about:blank'), tab(101, page(12), { title: page(12) })],
      opened(0, 1),
    );
    expect(urls(sync, windowId)).toEqual([page(11), page(12), page(13), page(14)]);
    expect(entries.slice(0, 2).map(({ id }) => (sync.tree.get(id) as TabNode).title)).toEqual(
      entries.slice(0, 2).map((entry) => entry.title),
    );
  });

  it('an entry changed since it opened counts as not opened', () => {
    const { sync, windowId, entries, opened } = saved();
    const before = opened(0, 1);
    sync.tree.update<TabNode>(entries[1]!.id, { url: 'https://example.com/elsewhere' });
    sync.updateSavedWindow(windowId, [tab(100, page(11))], before);
    expect(urls(sync, windowId)).toEqual([
      page(11),
      'https://example.com/elsewhere',
      page(13),
      page(14),
    ]);
  });

  it('entries that left the window meanwhile are left alone, those that came stay', () => {
    const { sync, windowId, entries, opened } = saved();
    const before = opened(0, 1);
    const other = 'other';
    sync.tree.insert({ id: other, type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    sync.tree.move(entries[1]!.id, other);
    sync.tree.insert({ ...entries[1]!, id: 'came', url: NEW }, windowId);
    sync.updateSavedWindow(windowId, [tab(100, page(11))], before);
    expect(urls(sync, windowId)).toEqual([page(11), page(13), page(14), NEW]);
    expect(urls(sync, other)).toEqual([page(12)]);
  });

  it('entries below a closed one move up, whether they opened or not', () => {
    const { sync, windowId, entries, opened } = saved();
    sync.tree.move(entries[2]!.id, entries[1]!.id);
    sync.updateSavedWindow(windowId, [tab(100, page(11))], opened(0, 1));
    expect(urls(sync, windowId)).toEqual([page(11), page(13), page(14)]);
    expect(sync.tree.get(entries[2]!.id)!.parentId).toBe(windowId);
  });

  it('puts new tabs first when nothing before them matched, but behind pinned entries', () => {
    const { sync, windowId, entries, opened } = saved();
    const tabs = [tab(7, NEW), tab(100, page(12))];
    sync.tree.update<TabNode>(entries[0]!.id, { pinned: true });
    sync.updateSavedWindow(windowId, tabs, opened(1));
    expect(urls(sync, windowId)).toEqual([page(11), NEW, page(12), page(13), page(14)]);

    const loose = saved();
    loose.sync.updateSavedWindow(loose.windowId, tabs, loose.opened(1));
    expect(urls(loose.sync, loose.windowId)[0]).toBe(NEW);
  });

  it('leaves a window alone that is open again', () => {
    const sync = newSync();
    sync.reconcile([win(1, [11])]);
    const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    expect(sync.updateSavedWindow(windowId, [], [])).toBe(false);
    expect(urls(sync, windowId)).toEqual(['https://example.com/11']);
  });
});

describe('copy', () => {
  it('copies an open window with its tabs as a saved window next to the target', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11]), win(2, [20])]);
    const [w1, w2] = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);
    // Neither a favorite nor opened at the browser start a second time.
    sync.tree.update<WindowNode>(w1!, { favoriteAt: 5, openAtStart: true });
    const copyId = sync.copy(w1!, w2!, 'after');
    expect(copyId).toBeDefined();
    expect(shape(sync)).toEqual([
      [1, [10, 11]],
      [2, [20]],
      [null, [null, null]],
    ]);
    const copy = sync.tree.require(copyId!) as WindowNode;
    expect(copy.favoriteAt).toBeUndefined();
    expect(copy.openAtStart).toBeUndefined();
    const titles = sync.tree.childrenOf(copyId!).map((t) => (t as TabNode).title);
    expect(titles).toEqual(['Tab 10', 'Tab 11']);
  });

  it('copies a tab into another window as a saved tab; the original stays open', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11]), win(2, [20])]);
    const [w1, w2] = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);
    const tab10 = sync.tree.childrenOf(w1!)[0]!.id;
    sync.copy(tab10, w2!, 'inside');
    expect(shape(sync)).toEqual([
      [1, [10, 11]],
      [2, [20, null]],
    ]);
  });

  it('the reading mark goes with a copy of its whole window, not with a tab copied alone', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11]), win(2, [20])]);
    const [w1, w2] = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);
    const tab11 = sync.tree.childrenOf(w1!)[1]!.id;
    sync.tree.update<TabNode>(tab11, { readingMark: true, queueOrder: 3 });
    const marks = (id: string) =>
      sync.tree.childrenOf(id).map((t) => {
        // Its place in the queue goes the same way.
        expect((t as TabNode).queueOrder).toBe((t as TabNode).readingMark ? 3 : undefined);
        return (t as TabNode).readingMark === true;
      });
    // Ctrl+drag of the tab, into its own window and into another.
    sync.copy(tab11, sync.tree.childrenOf(w1!)[0]!.id, 'before');
    sync.copy(tab11, w2!, 'inside');
    expect(marks(w1!)).toEqual([false, false, true]);
    expect(marks(w2!)).toEqual([false, false]);
    // "Copy into list" of the tab: a new window without the mark.
    const loose = sync.copyIntoNewWindow([tab11], MAIN_LIST);
    expect(marks(loose!)).toEqual([false]);
    // The whole window: the copy keeps it.
    const copyId = sync.copy(w1!, w2!, 'after');
    expect(marks(copyId!)).toEqual([false, false, true]);
  });

  it('does not copy into itself', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11])]);
    const w1 = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    const tab10 = sync.tree.childrenOf(w1)[0]!.id;
    const before = sync.tree.map.size;
    expect(sync.copy(tab10, tab10, 'inside')).toBeUndefined();
    expect(sync.tree.map.size).toBe(before);
  });
});

describe('lists', () => {
  it('a new browser window goes into the list asked for, before its first section', () => {
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => 0,
      listForNewWindow: () => listId('work'),
      listOrder: () => [listId('main'), listId('work')],
    });
    sync.tree.insert(
      { id: 'm', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('main') },
      ROOT_ID,
    );
    sync.tree.insert({ id: 's', type: 'separator', text: 'X', listId: listId('work') }, ROOT_ID);
    sync.syncWindow(win(1, [10]));
    const top = sync.tree.root.children.map((id) => [id, sync.tree.require(id).listId]);
    expect(top[1]![1]).toBe('work');
    expect(top[2]![0]).toBe('s');
  });

  it('moving next to an entry of another list takes that list; into a window drops it', () => {
    const sync = newSync();
    sync.tree.insert(
      { id: 'a', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('main') },
      ROOT_ID,
    );
    sync.tree.insert(
      { id: 'b', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('home') },
      ROOT_ID,
    );
    sync.tree.insert({ id: 'n', type: 'note', text: 'x', listId: listId('main') }, ROOT_ID);
    sync.move('n', 'b', 'after');
    expect(sync.tree.require('n').listId).toBe('home');
    sync.move('n', 'a', 'inside');
    expect(sync.tree.require('n').listId).toBeUndefined();
  });

  it('pasted windows land in the list of the row', () => {
    const sync = newSync();
    sync.tree.insert(
      { id: 'h', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('home') },
      ROOT_ID,
    );
    sync.paste([{ kind: 'window', text: 'New', children: [] }], 'h');
    const added = sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.name === 'New');
    expect(added?.listId).toBe('home');
  });
});

describe('archive size per list', () => {
  it('each list keeps as many closed windows as it says', () => {
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => idCounter,
      archiveSize: 2,
      archiveSizeOf: (list) => (list === 'small' ? 1 : undefined),
    });
    for (const [i, list] of ['small', 'small', 'small', 'main', 'main', 'main']
      .map(listId)
      .entries()) {
      sync.tree.insert(
        {
          id: `w${i}`,
          type: 'window',
          chromeWindowId: null,
          createdAt: 0,
          listId: list,
          archivedAt: i + 1,
        },
        ROOT_ID,
      );
      sync.tree.insert(
        {
          id: `t${i}`,
          type: 'tab',
          chromeTabId: null,
          url: 'x',
          title: 'x',
          pinned: false,
          active: false,
        },
        `w${i}`,
      );
    }
    sync.pruneArchive();
    const left = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);
    expect(left).toEqual(['w2', 'w4', 'w5']);
  });
});

describe('private windows as a list in memory', () => {
  const incognito = (id: number, tabIds: number[]): BrowserWindow => ({
    ...win(id, tabIds),
    incognito: true,
  });

  it('go into the private list, and nothing of them stays when closed', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow(incognito(2, [20, 21]));
    const top = sync.tree.childrenOf(ROOT_ID);
    expect(top.map((n) => n.listId)).toEqual(['main', 'private']);
    sync.windowRemoved(2);
    sync.finishPendingClosings();
    expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.listId)).toEqual(['main']);
    expect(archivedOrNot(sync, true)).toEqual([]);
  });

  it('a private window never takes over a saved normal window with the same tabs', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10, 11]));
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const saved = sync.tree.childrenOf(ROOT_ID)[0]!;
    // The same pages, opened privately.
    sync.syncWindow({
      ...incognito(2, [20, 21]),
      tabs: [
        tab(20, 2, { url: 'https://example.com/10' }),
        tab(21, 2, { url: 'https://example.com/11' }),
      ],
    });
    expect((sync.tree.get(saved.id) as WindowNode).chromeWindowId).toBeNull();
    expect(sync.tree.childrenOf(ROOT_ID).filter((n) => n.listId === 'private')).toHaveLength(1);
  });

  it('a new window takes its list from an opener of its own kind only', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    // A private window whose first tab names a tab of a normal list as its opener.
    const listOfWindow = (id: number) =>
      sync.tree.childrenOf(ROOT_ID).find((n) => (n as WindowNode).chromeWindowId === id)?.listId;
    sync.syncWindow({ ...incognito(2, [20]), tabs: [tab(20, 2, { openerTabId: 10 })] });
    expect(listOfWindow(2)).toBe('private');
    // And the other way round: a normal window naming a tab of a private window.
    sync.syncWindow({ ...win(3, [30]), tabs: [tab(30, 3, { openerTabId: 20 })] });
    expect(listOfWindow(3)).toBe('main');
  });

  it('after a restart, a private window is not matched to a saved one', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    const tree = Tree.fromNodes([...sync.tree.all()]);
    const again = newSync(tree);
    again.reconcile(
      [{ ...incognito(5, [50]), tabs: [tab(50, 5, { url: 'https://example.com/10' })] }],
      { newSession: true },
    );
    const top = again.tree.childrenOf(ROOT_ID);
    expect(
      top.find((n) => n.listId === 'main')?.type === 'window' &&
        (top.find((n) => n.listId === 'main') as WindowNode).chromeWindowId,
    ).toBeNull();
    expect(top.filter((n) => n.listId === 'private')).toHaveLength(1);
  });
});

describe('a private list that opens privately', () => {
  const opts = {
    newId: () => `q${++idCounter}`,
    now: () => 0,
    privacy: listPrivacy(() => [
      { id: listId('diary'), name: 'Diary', private: true, openPrivately: true },
    ]),
    listForPrivateWindow: () => listId('diary'),
  };

  it('takes new private windows, keeps them when closed, and they open again privately', () => {
    const sync = new TreeSync(Tree.empty(), opts);
    sync.syncWindow({ ...win(1, [10]), incognito: true });
    const node = sync.tree.childrenOf(ROOT_ID)[0]!;
    expect(node.listId).toBe('diary');
    // A named window is kept as it is (not archived).
    sync.rename(node.id, 'Diary');
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    expect(sync.tree.get(node.id)).toBeDefined();
    // Opened again as a private window, with the same page: it takes the saved one.
    sync.syncWindow({
      ...win(2, [20]),
      incognito: true,
      tabs: [tab(20, 2, { url: 'https://example.com/10' })],
    });
    expect((sync.tree.get(node.id) as WindowNode).chromeWindowId).toBe(2);
  });

  it('after an extension update, a private window is not linked to a saved window of it', () => {
    const sync = new TreeSync(Tree.empty(), opts);
    sync.tree.insert(
      { id: 'saved', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('diary') },
      ROOT_ID,
    );
    for (const n of [1, 2]) {
      sync.tree.insert(
        {
          id: `s${n}`,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${n}`,
          title: `${n}`,
          pinned: false,
          active: false,
        },
        'saved',
      );
    }
    // The session's memory is empty: a new session, with a private window of the private
    // windows open that shares half of its tabs with the saved one.
    sync.reconcile(
      [
        {
          ...win(7, [70, 71]),
          incognito: true,
          tabs: [
            tab(70, 7, { url: 'https://example.com/1' }),
            tab(71, 7, { url: 'https://else.example' }),
          ],
        },
      ],
      { newSession: true },
    );
    expect((sync.tree.get('saved') as WindowNode).chromeWindowId).toBeNull();
    expect(sync.tree.childrenOf('saved').map((n) => n.id)).toEqual(['s1', 's2']);
  });

  it('a normal window of only the pinned tab of a saved window of it takes nothing', () => {
    const sync = new TreeSync(Tree.empty(), opts);
    sync.tree.insert(
      { id: 'saved', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('diary') },
      ROOT_ID,
    );
    sync.tree.insert(
      {
        id: 'p',
        type: 'tab',
        chromeTabId: null,
        url: 'https://example.com/1',
        title: '1',
        pinned: true,
        active: false,
        openAtClose: true,
      },
      'saved',
    );
    sync.reconcile(
      [
        {
          id: 7,
          tabs: [
            tab(70, 7, { url: 'https://example.com/1', pinned: true }),
            tab(71, 7, { url: 'about:newtab' }),
          ],
        },
      ],
      { newSession: true },
    );
    expect((sync.tree.get('saved') as WindowNode).chromeWindowId).toBeNull();
    expect(sync.adoptByPinned(['saved'])).toBe(0);
    expect((sync.tree.get('saved') as WindowNode).chromeWindowId).toBeNull();
  });
});

describe('a private list that does not open privately', () => {
  const url = (page: string) => `https://example.com/${page}`;
  const restored = (id: number, pages: string[], extra: Partial<BrowserTab> = {}) => ({
    id,
    tabs: pages.map((page, i) => tab(id * 10 + i, id, { url: url(page), ...extra })),
  });
  /** A window with some pages known and some tabs unloaded without an address yet. */
  const unloaded = (id: number, pages: string[], unknown: number) => ({
    id,
    tabs: [...pages, ...Array<undefined>(unknown).fill(undefined)].map((page, i) =>
      page === undefined
        ? tab(id * 100 + i, id, { url: '', title: '', discarded: true })
        : tab(id * 100 + i, id, { url: url(page) }),
    ),
  });
  const newTab = (id: number) => tab(id * 10 + 9, id, { url: 'about:newtab', title: 'New Tab' });
  let clock = 0;
  /** The windows held back, as the caller is told. */
  let heldBack: number[] = [];
  let decided: number[] = [];
  const withNotes = () => {
    clock = 0;
    heldBack = [];
    decided = [];
    return new TreeSync(Tree.empty(), {
      onHeldBack: (id) => heldBack.push(id),
      onDecided: (id) => decided.push(id),
      newId: () => `r${++idCounter}`,
      now: () => clock,
      privacy: listPrivacy(() => [
        { id: listId('notes'), name: 'Notes', private: true },
        { id: listId('diary'), name: 'Diary', private: true, openPrivately: true },
      ]),
    });
  };
  /** A closed window; the pages in `open` were open when it closed, `pinned` ones pinned. */
  function saved(
    sync: TreeSync,
    id: string,
    list: string,
    pages: string[],
    { open = pages, pinned = [] }: { open?: string[]; pinned?: string[] } = {},
  ) {
    sync.tree.insert(
      { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: listId(list) },
      ROOT_ID,
    );
    for (const page of pages) {
      sync.tree.insert(
        {
          id: `${id}-${page}`,
          type: 'tab',
          chromeTabId: null,
          url: url(page),
          title: page,
          pinned: pinned.includes(page),
          active: false,
          ...(open.includes(page) ? { openAtClose: true } : {}),
        },
        id,
      );
    }
  }
  const linked = (sync: TreeSync, id: string) =>
    (sync.tree.get(id) as WindowNode | undefined)?.chromeWindowId ?? null;
  const listOfWindow = (sync: TreeSync, id: number) =>
    sync.tree.childrenOf(ROOT_ID).find((n) => (n as WindowNode).chromeWindowId === id)?.listId;
  /** The pages of the windows of normal lists, saved and open. */
  const inNormalLists = (sync: TreeSync) =>
    sync.tree
      .childrenOf(ROOT_ID)
      .filter((n) => n.listId === 'main')
      .flatMap((n) => sync.tree.descendantsOf(n.id).map((t) => (t as TabNode).title));

  describe('at a start, its windows closed before ("Save all and quit")', () => {
    const start = (sync: TreeSync, ...windows: BrowserWindow[]) =>
      sync.reconcile(windows, { newSession: true, savedAtQuit: ['all', 'partly', 'one'] });

    it('come back by the pages open when they closed, also one page; said, none in a normal list', () => {
      const sync = withNotes();
      saved(sync, 'all', 'notes', ['a', 'b', 'c']);
      saved(sync, 'partly', 'notes', ['p', 'q', 'r', 's', 't', 'u'], { open: ['p', 'q'] });
      saved(sync, 'one', 'notes', ['x', 'y', 'z'], { open: ['x'] });
      const all = restored(7, ['a', 'b', 'c']);
      start(
        sync,
        { ...all, tabs: [...all.tabs, newTab(7)] },
        restored(8, ['p', 'q']),
        restored(9, ['x']),
      );
      expect([linked(sync, 'all'), linked(sync, 'partly'), linked(sync, 'one')]).toEqual([7, 8, 9]);
      expect(inNormalLists(sync)).toEqual([]);
      expect(sync.takeAdoptedPrivately().sort()).toEqual(['all', 'one', 'partly']);
      expect(heldBack).toEqual([]);
    });

    it('not by one page when closed before, or archived', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['x', 'y'], { open: ['x'] });
      start(sync, restored(9, ['x']));
      expect([linked(sync, 'w'), listOfWindow(sync, 9)]).toEqual([null, 'main']);

      const archived = withNotes();
      saved(archived, 'one', 'notes', ['x', 'y'], { open: ['x'] });
      archived.tree.update<WindowNode>('one', { archivedAt: 5 });
      start(archived, restored(9, ['x']));
      expect(linked(archived, 'one')).toBeNull();
    });

    it('take no window that only shares most of the pages', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b', 'c']);
      start(sync, restored(7, ['a', 'b']), restored(8, ['a', 'b', 'c', 'd']));
      expect(linked(sync, 'w')).toBeNull();
      expect([listOfWindow(sync, 7), listOfWindow(sync, 8)]).toEqual(['main', 'main']);
    });

    it('go before a window of a normal list that fits only by half', () => {
      const sync = withNotes();
      saved(sync, 'normal', 'main', ['a', 'b']);
      saved(sync, 'w', 'notes', ['a', 'b', 'c']);
      start(sync, restored(7, ['a', 'b', 'c']));
      expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([null, 7]);
    });

    it('go after one of a normal list that fits as well; with both back, each has one', () => {
      const one = withNotes();
      saved(one, 'w', 'notes', ['a', 'b']);
      saved(one, 'normal', 'main', ['a', 'b']);
      start(one, restored(7, ['a', 'b']));
      expect([linked(one, 'normal'), linked(one, 'w')]).toEqual([7, null]);

      const both = withNotes();
      saved(both, 'w', 'notes', ['a', 'b']);
      saved(both, 'normal', 'main', ['a', 'b']);
      start(both, restored(7, ['a', 'b']), restored(8, ['a', 'b']));
      expect([linked(both, 'normal'), linked(both, 'w')].sort()).toEqual([7, 8]);
    });

    it('a tab restored without its address counts as the page that is missing', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b', 'c']);
      start(sync, unloaded(7, ['a', 'b'], 1));
      expect(linked(sync, 'w')).toBe(7);
      expect((sync.tree.get('w-c') as TabNode).chromeTabId).toBe(702);
    });

    describe('tabs without an address yet that leave it open', () => {
      const both = () => {
        const sync = withNotes();
        saved(sync, 'w', 'notes', ['a', 'b', 'c']);
        saved(sync, 'normal', 'main', ['a', 'q', 'r']);
        start(sync, unloaded(7, ['a'], 2));
        expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([null, null]);
        // Not in the tree at all until then.
        expect(listOfWindow(sync, 7)).toBeUndefined();
        expect(heldBack).toEqual([7]);
        return sync;
      };
      const withPages = (...pages: string[]) => {
        const window = unloaded(7, ['a'], 2);
        return {
          ...window,
          tabs: window.tabs.map((t, i) => (i === 0 ? t : { ...t, url: url(pages[i - 1]!) })),
        };
      };

      it('the addresses decide: the window of the normal list, the private one untouched', () => {
        const sync = both();
        sync.syncWindow(withPages('q', 'r'));
        expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([7, null]);
        expect(sync.tree.childrenOf('w').map((n) => (n as TabNode).title)).toEqual(['a', 'b', 'c']);
      });

      it('not linked by half with the normal one either, before its last address is there', () => {
        const sync = withNotes();
        saved(sync, 'w', 'notes', ['a', 'b', 'c']);
        saved(sync, 'normal', 'main', ['a', 'b', 'q']);
        start(sync, unloaded(7, ['a', 'b'], 1));
        expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([null, null]);
        expect(heldBack).toEqual([7]);
      });

      it('or the one of the private list', () => {
        const sync = both();
        sync.syncWindow(withPages('b', 'c'));
        expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([null, 7]);
      });

      it('none comes for long: a new window in the main list, nothing linked', () => {
        const sync = both();
        clock = 5000;
        sync.syncWindow(unloaded(7, ['a'], 2));
        expect(heldBack).toEqual([7, 7]);
        clock = 15_000;
        sync.syncWindow(unloaded(7, ['a'], 2));
        expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([null, null]);
        expect(listOfWindow(sync, 7)).toBe('main');
      });
    });

    it('a private window is not taken', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      start(sync, { ...restored(7, ['a', 'b']), incognito: true });
      expect(linked(sync, 'w')).toBeNull();
    });

    it('a window that was open when the browser ended is matched as before, by half', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b', 'c']);
      sync.linkWindow('w', 1);
      ['a', 'b', 'c'].forEach((page, i) =>
        sync.linkTab(`w-${page}`, tab(10 + i, 1, { url: url(page) })),
      );
      start(sync, restored(7, ['a', 'b']));
      expect(linked(sync, 'w')).toBe(7);
    });
  });

  describe('brought back with only its pinned tab', () => {
    const back = (id: number) => {
      const window = restored(id, ['a'], { pinned: true });
      return { ...window, tabs: [...window.tabs, newTab(id)] };
    };

    it('at the start: it takes the window; nothing lands in a normal list', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b', 'c'], { pinned: ['a'] });
      sync.reconcile([back(7)], { newSession: true });
      expect(linked(sync, 'w')).toBe(7);
      expect(inNormalLists(sync)).toEqual([]);
    });

    it('late: the same, without moving an entry across the lists', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b', 'c'], { pinned: ['a'] });
      sync.reconcile([], { newSession: true });
      sync.syncWindow(back(7));
      sync.decideHeldBack();
      sync.tree.takeChanges();
      expect(sync.adoptByPinned(['w'])).toBe(1);
      expect(linked(sync, 'w')).toBe(7);
      expect(inNormalLists(sync)).toEqual([]);
      const { previous, lists } = sync.tree.pendingChanges();
      const moved = [...previous.keys()].filter(
        (id) => lists.has(id) && sync.tree.get(id) && listOf(sync.tree.map, id) !== lists.get(id),
      );
      expect(moved).toEqual([]);
    });

    it('not where a saved window of a normal list has the page, at the start or late', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b', 'c'], { pinned: ['a'] });
      saved(sync, 'normal', 'main', ['a', 'x', 'y']);
      sync.reconcile([back(7)], { newSession: true });
      expect(linked(sync, 'w')).toBeNull();
      sync.syncWindow(back(8));
      sync.decideHeldBack();
      expect(sync.adoptByPinned(['w'])).toBe(0);
    });

    it('late: not a window that was there at the start', () => {
      const sync = withNotes();
      sync.reconcile([back(7)], { newSession: true });
      saved(sync, 'w', 'notes', ['a', 'b', 'c'], { pinned: ['a'] });
      expect(sync.adoptByPinned(['w'])).toBe(0);
    });

    it('not one of a list that opens privately', () => {
      const sync = withNotes();
      saved(sync, 'w', 'diary', ['a', 'b', 'c'], { pinned: ['a'] });
      sync.reconcile([back(7)], { newSession: true });
      expect(linked(sync, 'w')).toBeNull();
    });
  });

  describe('a window that comes late or is reopened from the history', () => {
    /** Tab by tab, as the browser may report them. */
    const fills = (sync: TreeSync, id: number, pages: string[]) =>
      pages.forEach((_, i) => sync.syncWindow(restored(id, pages.slice(0, i + 1))));
    /** The same, and read again once its tabs had time to come. */
    const opens = (sync: TreeSync, id: number, pages: string[]) => {
      fills(sync, id, pages);
      clock += HOLD_SETTLE_MS;
      if (heldBack.includes(id)) sync.syncWindow(restored(id, pages));
    };

    it('is taken once it shows exactly the pages, archived too; said, but no step', () => {
      for (const archivedAt of [undefined, 5]) {
        const sync = withNotes();
        saved(sync, 'w', 'notes', ['a', 'b', 'c', 'd'], { open: ['a', 'b', 'c'] });
        sync.tree.update<WindowNode>('w', { archivedAt });
        opens(sync, 7, ['a', 'b', 'c']);
        expect(linked(sync, 'w')).toBe(7);
        expect((sync.tree.get('w') as WindowNode).archivedAt).toBeUndefined();
        expect(inNormalLists(sync)).toEqual([]);
        expect(sync.takeAdopted()).toEqual([]);
        expect(sync.takeAdoptedPrivately()).toEqual(['w']);
        expect(sync.takeAdoptedPrivately()).toEqual([]);
      }
    });

    it('is taken also while its close is not finished, with its tab group and a new tab', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      sync.linkWindow('w', 1);
      ['a', 'b'].forEach((page, i) =>
        sync.linkTab(`w-${page}`, tab(10 + i, 1, { url: url(page) })),
      );
      sync.windowRemoved(1);
      const window = restored(7, ['a', 'b']);
      sync.syncWindow({
        ...window,
        tabs: [newTab(7), { ...window.tabs[0]!, groupId: 4 }, window.tabs[1]!],
        groups: [{ id: 4, title: 'G', color: 'blue', collapsed: false }],
      });
      expect(linked(sync, 'w')).toBe(7);
      expect(inNormalLists(sync)).toEqual([]);
      const group = sync.tree.childrenOf('w').find((n) => n.type === 'group')!;
      expect(sync.tree.childrenOf(group.id).map((n) => n.id)).toEqual(['w-a']);
      expect(sync.tree.descendantsOf('w').filter((n) => n.type === 'tab')).toHaveLength(3);
      // The close is over: it does not end the window that came back.
      clock = 5000;
      expect(sync.finishPendingClosings()).toEqual([]);
      expect(linked(sync, 'w')).toBe(7);
    });

    it('not by one page, not by most of them, not where a normal list fits as well', () => {
      const one = withNotes();
      saved(one, 'w', 'notes', ['a']);
      opens(one, 7, ['a']);
      expect(linked(one, 'w')).toBeNull();

      const most = withNotes();
      saved(most, 'w', 'notes', ['a', 'b', 'c']);
      opens(most, 7, ['a', 'b']);
      expect(linked(most, 'w')).toBeNull();

      const both = withNotes();
      saved(both, 'w', 'notes', ['a', 'b']);
      saved(both, 'normal', 'main', ['a', 'b']);
      opens(both, 7, ['a', 'b']);
      expect([linked(both, 'normal'), linked(both, 'w')]).toEqual([7, null]);
    });

    it('not a window that is no longer new, or that the user put a note in', () => {
      const old = withNotes();
      saved(old, 'w', 'notes', ['a', 'b']);
      opens(old, 7, ['a']);
      clock = 60_000;
      old.syncWindow(restored(7, ['a', 'b']));
      expect(linked(old, 'w')).toBeNull();

      const noted = withNotes();
      saved(noted, 'w', 'notes', ['a', 'b']);
      opens(noted, 7, ['a']);
      noted.tree.update<TabNode>(noted.nodeOfTab(70)!.id, { note: 'mine' });
      noted.syncWindow(restored(7, ['a', 'b']));
      expect(linked(noted, 'w')).toBeNull();
    });

    it('the late adoption of the start takes it by one page; not a window from before', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b'], { open: ['a'] });
      sync.reconcile([], { newSession: true, savedAtQuit: ['w'] });
      sync.syncWindow(restored(7, ['a']));
      sync.decideHeldBack();
      expect(linked(sync, 'w')).toBeNull();
      expect(sync.adoptPrivate(['other'])).toBe(0);
      expect(sync.adoptPrivate(['w'])).toBe(1);
      expect(linked(sync, 'w')).toBe(7);
      expect(sync.takeAdoptedPrivately()).toEqual(['w']);

      const closedBefore = withNotes();
      saved(closedBefore, 'w', 'notes', ['a', 'b'], { open: ['a'] });
      closedBefore.syncWindow(restored(7, ['a']));
      closedBefore.decideHeldBack();
      expect(closedBefore.adoptPrivate(['w'])).toBe(0);

      const before = withNotes();
      before.reconcile([restored(7, ['a', 'b'])], { newSession: true });
      saved(before, 'w', 'notes', ['a', 'b']);
      expect(before.adoptPrivate(['w'])).toBe(0);
    });
  });

  describe('a new window that may be one of a private list', () => {
    const read = (sync: TreeSync, pages: string[]) => sync.syncWindow(restored(7, pages));

    it('is not in the tree while its tabs come; its tabs alone show which window it is', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      saved(sync, 'normal', 'main', ['a', 'b', 'c', 'd', 'e']);
      sync.tree.takeChanges();
      for (const pages of [['a'], ['a', 'b']]) {
        read(sync, pages);
        expect(listOfWindow(sync, 7)).toBeUndefined();
      }
      expect(sync.tree.takeChanges().upserts).toEqual([]);
      read(sync, ['a', 'b', 'c']);
      read(sync, ['a', 'b', 'c', 'd', 'e']);
      expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([7, null]);
    });

    it('a normal window of some of its pages does not take it on the way', () => {
      for (const normal of [['a'], ['a', 'x'], ['a', 'b', 'y']]) {
        const sync = withNotes();
        saved(sync, 'w', 'notes', ['a', 'b', 'c']);
        saved(sync, 'normal', 'main', normal);
        for (const pages of [['a'], ['a', 'b'], ['a', 'b', 'c']]) read(sync, pages);
        expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([null, 7]);
      }
    });

    it('is decided once nothing came for a while, counted from the last tab', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      saved(sync, 'normal', 'main', ['a', 'b', 'c']);
      read(sync, ['a']);
      clock = HOLD_SETTLE_MS - 1;
      read(sync, ['a', 'b']);
      clock = 2 * HOLD_SETTLE_MS - 2;
      read(sync, ['a', 'b']);
      expect(listOfWindow(sync, 7)).toBeUndefined();
      clock++;
      read(sync, ['a', 'b']);
      expect([linked(sync, 'normal'), linked(sync, 'w')]).toEqual([null, 7]);
    });

    it('a new tab in the tree already: what comes after it waits outside', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      const blank = tab(70, 7, { url: 'about:newtab', title: 'New Tab' });
      sync.syncWindow({ id: 7, tabs: [blank] });
      expect(listOfWindow(sync, 7)).toBe('main');
      // Gone to the first page: told by the tab alone, read as a whole window.
      expect(sync.tabUpdated({ ...blank, url: url('a') })).toBe(false);
      read(sync, ['a']);
      expect(inNormalLists(sync)).toEqual(['New Tab']);
      read(sync, ['a', 'b']);
      expect(linked(sync, 'w')).toBe(7);
      expect(inNormalLists(sync)).toEqual([]);
    });

    it('once decided it is not held again, by the time limit neither', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b', 'c', 'd']);
      for (clock = 0; clock < 15_000; clock += 900) {
        sync.syncWindow({ id: 7, tabs: [tab(7000 + clock, 7, { url: url('a') })] });
        expect(listOfWindow(sync, 7)).toBeUndefined();
      }
      clock = 15_000;
      read(sync, ['a']);
      expect([listOfWindow(sync, 7), decided]).toEqual(['main', [7]]);
      const before = heldBack.length;
      read(sync, ['a', 'b']);
      expect(sync.tabUpdated(tab(71, 7, { url: url('c') }))).toBe(true);
      expect(heldBack).toHaveLength(before);
      expect(inNormalLists(sync)).toHaveLength(2);
    });

    it('one Tab-Bat opened is in the tree at once, and no window of a private list takes it', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      sync.openedByUs(7);
      read(sync, ['a']);
      expect(listOfWindow(sync, 7)).toBe('main');
      read(sync, ['a', 'b']);
      expect([linked(sync, 'w'), heldBack]).toEqual([null, []]);
    });

    it('its time in front stays with it, also when its saved window takes it over', () => {
      for (const blankFirst of [false, true]) {
        const sync = withNotes();
        saved(sync, 'w', 'notes', ['a', 'b']);
        if (blankFirst) sync.syncWindow({ id: 7, tabs: [tab(70, 7, { url: 'about:newtab' })] });
        read(sync, ['a']);
        clock = 500;
        sync.windowFocused(7);
        clock = 600;
        read(sync, ['a', 'b']);
        expect((sync.tree.get('w') as WindowNode).lastFocusedAt).toBe(500);
        expect(decided).toEqual([7]);
      }
    });

    it('what happens to its tabs meanwhile holds when it is decided', () => {
      const held = () => {
        const sync = withNotes();
        saved(sync, 'w', 'notes', ['a', 'b', 'c', 'd']);
        sync.syncWindow({ id: 1, tabs: [tab(10, 1)] });
        read(sync, ['a', 'b', 'c']);
        return sync;
      };
      const titles = (sync: TreeSync, id: number) => {
        const node = sync.tree
          .childrenOf(ROOT_ID)
          .find((n) => (n as WindowNode).chromeWindowId === id)!;
        return sync.tree.descendantsOf(node.id).map((n) => (n as TabNode).chromeTabId);
      };
      const closed = held();
      closed.tabRemoved(71);
      closed.decideHeldBack();
      expect(titles(closed, 7)).toEqual([70, 72]);

      const moved = held();
      moved.syncWindow({ id: 1, tabs: [tab(10, 1), tab(71, 1, { url: url('b') })] });
      moved.decideHeldBack();
      expect([titles(moved, 1), titles(moved, 7)]).toEqual([
        [10, 71],
        [70, 72],
      ]);

      const replaced = held();
      replaced.tabReplaced(tab(99, 7, { url: url('b') }), 71);
      replaced.decideHeldBack();
      expect(titles(replaced, 7)).toEqual([70, 99, 72]);

      const nested = held();
      nested.nestUnder(72, 70);
      nested.decideHeldBack();
      expect(nested.tree.get(nested.nodeOfTab(72)!.id)!.parentId).toBe(nested.nodeOfTab(70)!.id);

      const emptied = held();
      for (const id of [70, 71, 72]) emptied.tabRemoved(id);
      expect(emptied.heldBackIds()).toEqual([]);
    });

    it('it goes into the list that was in front when it came', () => {
      let front = 'main';
      clock = 0;
      const sync = new TreeSync(Tree.empty(), {
        newId: () => `r${++idCounter}`,
        now: () => clock,
        listForNewWindow: () => listId(front),
        privacy: listPrivacy(() => [{ id: listId('notes'), name: 'Notes', private: true }]),
      });
      saved(sync, 'w', 'notes', ['a', 'b']);
      read(sync, ['a']);
      front = 'work';
      clock = HOLD_SETTLE_MS;
      read(sync, ['a']);
      expect(listOfWindow(sync, 7)).toBe('main');
    });

    it('closed meanwhile: nothing is left of it', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      read(sync, ['a']);
      sync.windowRemoved(7);
      sync.decideHeldBack();
      expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual(['w']);
    });

    it('not one with a tab the user moved there, a private one, or where no such window is closed', () => {
      const sync = withNotes();
      sync.syncWindow({ id: 1, tabs: [tab(70, 1, { url: url('a') }), tab(11, 1)] });
      saved(sync, 'w', 'notes', ['a', 'b']);
      read(sync, ['a']);
      expect(listOfWindow(sync, 7)).toBe('main');
      sync.syncWindow({ ...restored(8, ['a']), incognito: true });
      expect(listOfWindow(sync, 8)).toBe('private');

      const without = withNotes();
      saved(without, 'd', 'diary', ['a', 'b']);
      saved(without, 'n', 'main', ['a', 'b']);
      without.syncWindow(restored(7, ['a']));
      expect(heldBack).toEqual([]);
    });

    it('that woke the background: matched a moment later by the same rule', () => {
      const sync = withNotes();
      saved(sync, 'w', 'notes', ['a', 'b']);
      sync.reconcile([restored(7, ['a', 'b'])], { waking: true });
      expect(listOfWindow(sync, 7)).toBeUndefined();
      expect(heldBack).toEqual([7]);
      clock = HOLD_SETTLE_MS;
      read(sync, ['a', 'b']);
      expect(linked(sync, 'w')).toBe(7);
      expect(inNormalLists(sync)).toEqual([]);
    });

    it('in a list that opens privately: not taken, though it shows exactly the pages', () => {
      const sync = new TreeSync(Tree.empty(), {
        newId: () => `r${++idCounter}`,
        now: () => clock,
        listForNewWindow: () => listId('diary'),
        privacy: listPrivacy(() => [
          { id: listId('notes'), name: 'Notes', private: true },
          { id: listId('diary'), name: 'Diary', private: true, openPrivately: true },
        ]),
      });
      clock = 0;
      saved(sync, 'w', 'notes', ['a', 'b']);
      read(sync, ['a', 'b']);
      expect([linked(sync, 'w'), listOfWindow(sync, 7)]).toEqual([null, 'diary']);
    });
  });

  it('one whose opening was interrupted takes its window with all its tabs, none left behind', () => {
    const sync = withNotes();
    saved(sync, 'w', 'notes', ['a', 'b']);
    sync.reconcile([restored(7, ['a', 'x'])], { waking: true });
    expect(sync.resumeOpening('w', { windowId: 7, emptyTabId: null, newWindowIds: [7] })).toEqual({
      windowId: 7,
      emptyTabId: undefined,
    });
    expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual(['w']);
    expect(listOfNode(sync, sync.nodeOfTab(71)!.id)).toBe('notes');
  });

  it('the menu links none of its windows with a window in a normal list', () => {
    const sync = withNotes();
    sync.syncWindow(restored(7, ['a', 'b']));
    saved(sync, 'w', 'notes', ['a', 'b']);
    expect(sync.adoptOpenWindows(['w'], new Set(), { lastOpenRule: 'half' })).toEqual({
      linked: 0,
      unclear: 0,
    });
  });
});

describe('the archive keeps no empty windows', () => {
  it('an archived window goes when its last tab is taken out', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow(win(2, [20]));
    sync.windowRemoved(2);
    sync.finishPendingClosings();
    const archived = archivedOrNot(sync, true)[0]!;
    const tabId = sync.tree.childrenOf(archived.id)[0]!.id;
    const openWindow = sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => (n as WindowNode).chromeWindowId === 1)!;
    sync.tree.move(tabId, openWindow.id);
    sync.normalizeLists();
    sync.dropEmptiedArchived();
    expect(sync.tree.get(archived.id)).toBeUndefined();
  });
});

describe('closing a window with open and saved entries', () => {
  const windowNodeOf = (sync: TreeSync, windowId: number) =>
    sync.tree.childrenOf(ROOT_ID).find((w) => (w as WindowNode).chromeWindowId === windowId)!;

  it('its open tabs go to the archive, not away; the saved ones stay in the window', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11, 12])]);
    const window = windowNodeOf(sync, 1);
    sync.saveTab(sync.nodeOfTab(12)!.id);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const windows = sync.tree.childrenOf(ROOT_ID) as WindowNode[];
    const kept = windows.find((w) => w.id === window.id)!;
    const archived = windows.find((w) => w.archivedAt !== undefined)!;
    expect(kept.chromeWindowId).toBeNull();
    expect(sync.tree.childrenOf(kept.id).map((n) => (n as TabNode).url)).toEqual([
      'https://example.com/12',
    ]);
    expect(sync.tree.childrenOf(archived.id).map((n) => (n as TabNode).url)).toEqual([
      'https://example.com/10',
      'https://example.com/11',
    ]);
    expect(
      sync.tree.childrenOf(archived.id).every((n) => (n as TabNode).chromeTabId === null),
    ).toBe(true);
  });
});

describe('waking up in the same session', () => {
  it('a tab that went to another page keeps its node, its note and its window', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10])]);
    const node = sync.nodeOfTab(10)!;
    sync.tree.update<TabNode>(node.id, { note: 'important' });
    const window = sync.tree.get(node.parentId!) as WindowNode;
    sync.tree.update<WindowNode>(window.id, { name: 'Research' });
    // While the background slept, the tab went to another page.
    sync.reconcile([{ id: 1, tabs: [tab(10, 1, { url: 'https://example.com/new' })] }], {
      waking: true,
    });
    const after = sync.nodeOfTab(10)!;
    expect(after.id).toBe(node.id);
    expect(after.url).toBe('https://example.com/new');
    expect(after.note).toBe('important');
    expect(sync.tree.childrenOf(ROOT_ID).filter((n) => n.type === 'window').length).toBe(1);
  });

  it('a tab closed while asleep waits for its event; then it goes as usual', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11])]);
    sync.reconcile([win(1, [10])], { waking: true });
    expect(sync.nodeOfTab(11)).toBeDefined();
    sync.tabRemoved(11);
    expect(sync.nodeOfTab(11)).toBeUndefined();
    expect(sync.tree.descendantsOf(ROOT_ID).filter((n) => n.type === 'tab').length).toBe(1);
  });

  it('what no event settles is saved a moment later', () => {
    const sync = newSync();
    sync.reconcile([win(1, [10, 11])]);
    sync.reconcile([win(1, [10])], { waking: true });
    sync.dropStaleLinks([win(1, [10])]);
    const tabs = sync.tree.descendantsOf(ROOT_ID).filter((n): n is TabNode => n.type === 'tab');
    expect(tabs.map((t) => t.chromeTabId)).toEqual([10, null]);
  });
});

describe('the archive never deletes what the user chose to keep', () => {
  /** A tree whose clock moves on with every call, with the archive size given. */
  function clocked(archiveSizeOf: (list: ListId) => number | undefined = () => 1) {
    let now = 0;
    return new TreeSync(Tree.empty(), {
      newId: () => `k${++idCounter}`,
      now: () => ++now,
      archiveSize: 1,
      archiveSizeOf,
    });
  }

  function close(sync: TreeSync, windowId: number) {
    sync.windowRemoved(windowId);
    sync.finishPendingClosings();
  }

  const nodeOfWindow = (sync: TreeSync, windowId: number) =>
    sync.tree.childrenOf(ROOT_ID).find((w) => (w as WindowNode).chromeWindowId === windowId)!;

  it('pruning keeps archived windows that got a name, a star, a lock, a note or a kept tab', () => {
    const sync = clocked();
    const firstTab = (id: string) => sync.tree.childrenOf(id)[0]!.id;
    const marks: [number, (id: string) => void][] = [
      [1, (id) => sync.tree.update<WindowNode>(id, { name: 'Named' })],
      [2, (id) => sync.tree.update<WindowNode>(id, { favoriteAt: 1 })],
      [3, (id) => sync.tree.update<WindowNode>(id, { locked: true })],
      [4, (id) => sync.tree.insert({ id: 'note-in-archive', type: 'note', text: 'remember' }, id)],
      [5, (id) => sync.tree.update<TabNode>(firstTab(id), { note: 'n' })],
      [6, (id) => sync.tree.update<TabNode>(firstTab(id), { favoriteAt: 1 })],
    ];
    const ids: string[] = [];
    for (const [windowId, mark] of marks) {
      sync.syncWindow(win(windowId, [windowId * 10]));
      const id = nodeOfWindow(sync, windowId).id;
      close(sync, windowId);
      ids.push(id);
      // Marked while in the archive (straight in the tree, as a change from another device).
      mark(id);
    }
    // More windows close: the archive (size 1) turns over, the marked ones stay.
    for (const windowId of [7, 8, 9]) {
      sync.syncWindow(win(windowId, [windowId * 10]));
      close(sync, windowId);
    }
    for (const id of ids) expect(sync.tree.get(id)).toBeDefined();
    // The kept ones do not count: the newest plain window is there besides them.
    const plain = archivedOrNot(sync, true).filter((w) => !ids.includes(w.id));
    expect(plain.map((w) => (sync.tree.childrenOf(w.id)[0] as TabNode).url)).toEqual([
      'https://example.com/90',
    ]);
  });

  it('naming, starring or locking an archived window takes it out of the archive', () => {
    const sync = clocked(() => 5);
    for (const windowId of [1, 2, 3]) {
      sync.syncWindow(win(windowId, [windowId * 10]));
      close(sync, windowId);
    }
    const [a, b, c] = archivedOrNot(sync, true).map((w) => w.id);
    sync.rename(a!, 'Trip');
    sync.setFavorite([b!], true);
    sync.setLocked([c!], true);
    for (const id of [a, b, c]) {
      expect((sync.tree.require(id!) as WindowNode).archivedAt).toBeUndefined();
    }
  });

  it('a window set to open tabs one by one only stays saved when closed', () => {
    const sync = clocked();
    sync.syncWindow(win(1, [10, 11]));
    const id = nodeOfWindow(sync, 1).id;
    sync.setLocked([id], true);
    close(sync, 1);
    const node = sync.tree.require(id) as WindowNode;
    expect(node.archivedAt).toBeUndefined();
    expect(sync.tree.childrenOf(id)).toHaveLength(2);
  });

  it('a starred tab stays saved when its window or the tab itself is closed', () => {
    const sync = clocked();
    sync.syncWindow(win(1, [10, 11, 12]));
    const window = nodeOfWindow(sync, 1).id;
    const starred = sync.nodeOfTab(10)!.id;
    const alone = sync.nodeOfTab(12)!.id;
    sync.setFavorite([starred, alone], true);
    sync.tabRemoved(12);
    expect((sync.tree.require(alone) as TabNode).chromeTabId).toBeNull();
    close(sync, 1);
    // The starred tabs stay in the window; the plain one goes to the archive.
    expect(sync.tree.require(starred).parentId).toBe(window);
    expect((sync.tree.require(window) as WindowNode).archivedAt).toBeUndefined();
    const [archived] = archivedOrNot(sync, true);
    expect(sync.tree.childrenOf(archived!.id).map((n) => (n as TabNode).url)).toEqual([
      'https://example.com/11',
    ]);
  });

  it('a starred tab group keeps its window whole when it is closed', () => {
    const sync = clocked();
    sync.syncWindow(win(1, [10, 11]));
    const window = nodeOfWindow(sync, 1).id;
    sync.tree.insert({ id: 'g', type: 'group', chromeGroupId: null, color: 'blue' }, window);
    expect(sync.setFavorite(['g'], true)).toBe(1);
    close(sync, 1);
    expect((sync.tree.require(window) as WindowNode).archivedAt).toBeUndefined();
    expect(sync.tree.childrenOf(window).map((n) => n.id)).toContain('g');
    expect(sync.tree.childrenOf(window)).toHaveLength(3);
  });

  it('undo keeps a tab group open that opened since the step', () => {
    const sync = clocked();
    sync.syncWindow(win(1, [10, 11]));
    const window = nodeOfWindow(sync, 1).id;
    sync.tree.insert({ id: 'g', type: 'group', chromeGroupId: null, color: 'blue' }, window);
    sync.tree.takeChanges();
    sync.tree.update<GroupNode>('g', { title: 'Renamed' });
    const step = sync.tree.takeChanges();
    sync.linkGroup('g', 5);
    sync.undo(step.previous, step.lists);
    expect(sync.tree.get('g')).toMatchObject({ chromeGroupId: 5 });
    expect(sync.tree.get('g')).not.toMatchObject({ title: 'Renamed' });
  });

  it('adds a link at the end of a window or group, not to anything else', () => {
    const sync = clocked();
    sync.syncWindow(win(1, [10]));
    const window = nodeOfWindow(sync, 1).id;
    sync.tree.insert({ id: 'g', type: 'group', chromeGroupId: null, color: 'blue' }, window);
    const link = { url: 'https://example.com/link', title: 'Link', container: 'work' };
    const id = sync.addLink(window, link)!;
    expect(sync.tree.childrenOf(window).at(-1)).toMatchObject({
      id,
      type: 'tab',
      chromeTabId: null,
      url: link.url,
      title: 'Link',
      container: 'work',
    });
    const inGroup = sync.addLink('g', link);
    expect(sync.tree.childrenOf('g').map((n) => n.id)).toEqual([inGroup]);
    expect(sync.addLink(sync.nodeOfTab(10)!.id, link)).toBeUndefined();
    expect(sync.addLink('gone', link)).toBeUndefined();
  });

  it('a window closing in one list does not prune the archive of another', () => {
    const sync = clocked((list) => (list === 'other' ? 1 : 5));
    for (const i of [0, 1, 2]) {
      sync.tree.insert(
        {
          id: `o${i}`,
          type: 'window',
          chromeWindowId: null,
          createdAt: 0,
          listId: listId('other'),
          archivedAt: i,
        },
        ROOT_ID,
      );
      sync.tree.insert(
        {
          id: `o${i}-tab`,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/o${i}`,
          title: '',
          pinned: false,
          active: false,
        },
        `o${i}`,
      );
    }
    sync.syncWindow(win(1, [10]));
    close(sync, 1);
    expect(['o0', 'o1', 'o2'].every((id) => sync.tree.get(id))).toBe(true);
  });
});

describe('a tab the browser replaces with a new id (Chrome unloading it)', () => {
  /**
   * Window 1: tab 10, tab 11 opened from it (nested), tab 12. Chrome then unloads 10 and 11
   * by replacing them: 50 and 51, with the same addresses.
   */
  function opened() {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    sync.syncWindow(win(1, [10]));
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1, { openerTabId: 10 }), tab(12, 1)] });
    const ids = {
      a: sync.nodeOfTab(10)!.id,
      b: sync.nodeOfTab(11)!.id,
      c: sync.nodeOfTab(12)!.id,
    };
    return { sync, clock, ids };
  }
  /** The tab that replaces `id`: same address and title, unloaded. */
  const swap = (id: number, newId: number, windowId = 1) =>
    tab(newId, windowId, { url: `https://example.com/${id}`, title: `Tab ${id}`, discarded: true });
  const after: BrowserWindow = { id: 1, tabs: [swap(10, 50), swap(11, 51), tab(12, 1)] };
  const tabNodes = (sync: TreeSync) =>
    [...sync.tree.all()].filter((n): n is TabNode => n.type === 'tab');
  /** Every browser tab has at most one entry. */
  function oneEntryPerTab(sync: TreeSync) {
    const linked = tabNodes(sync).flatMap((n) => (n.chromeTabId === null ? [] : [n.chromeTabId]));
    expect(new Set(linked).size).toBe(linked.length);
  }
  /** The entries of before, with their nesting, now linked to the new tabs; nothing twice. */
  function keptAsBefore(sync: TreeSync, ids: { a: string; b: string; c: string }) {
    expect(sync.nodeOfTab(50)?.id).toBe(ids.a);
    expect(sync.nodeOfTab(51)?.id).toBe(ids.b);
    expect(sync.nodeOfTab(12)?.id).toBe(ids.c);
    expect(sync.tree.childrenOf(ids.a).map((n) => n.id)).toEqual([ids.b]);
    expect(shape(sync)).toEqual([[1, [50, 12]]]);
    expect(tabNodes(sync)).toHaveLength(3);
    oneEntryPerTab(sync);
  }

  it('an update of the new tab first: its window synced, then the replacement', () => {
    const { sync, ids } = opened();
    // The update of a tab not known yet syncs its window, which makes entries for 50 and 51.
    expect(sync.tabUpdated(swap(10, 50))).toBe(false);
    sync.syncWindow(after);
    expect(tabNodes(sync)).toHaveLength(5);
    const doubles = [sync.nodeOfTab(50)!.id, sync.nodeOfTab(51)!.id];
    sync.tabReplaced(swap(10, 50), 10);
    sync.tabReplaced(swap(11, 51), 11);
    sync.syncWindow(after);
    keptAsBefore(sync, ids);
    expect(doubles.map((id) => sync.tree.get(id))).toEqual([undefined, undefined]);
    expect(sync.nodeOfTab(50)).toMatchObject({ discarded: true, url: 'https://example.com/10' });
  });

  it('the replacement first, then the update', () => {
    const { sync, ids } = opened();
    sync.tabReplaced(swap(10, 50), 10);
    sync.tabReplaced(swap(11, 51), 11);
    expect(sync.tabUpdated(swap(10, 50))).toBe(true);
    sync.syncWindow(after);
    keptAsBefore(sync, ids);
  });

  it('the same replacement told twice changes nothing more', () => {
    const { sync, ids } = opened();
    sync.tabReplaced(swap(10, 50), 10);
    sync.tabReplaced(swap(11, 51), 11);
    sync.syncWindow(after);
    sync.tabReplaced(swap(10, 50), 10);
    sync.tabReplaced(swap(11, 51), 11);
    keptAsBefore(sync, ids);
  });

  it('a tab opened from the new entry meanwhile moves into the old one', () => {
    const { sync, ids } = opened();
    sync.syncWindow(after);
    sync.syncWindow({
      id: 1,
      tabs: [swap(10, 50), swap(11, 51), tab(60, 1, { openerTabId: 51 }), tab(12, 1)],
    });
    const fresh = sync.nodeOfTab(51)!.id;
    expect(sync.tree.childrenOf(fresh).map((n) => (n as TabNode).chromeTabId)).toEqual([60]);
    sync.tabReplaced(swap(11, 51), 11);
    expect(sync.tree.get(fresh)).toBeUndefined();
    expect(sync.tree.childrenOf(ids.b).map((n) => (n as TabNode).chromeTabId)).toEqual([60]);
    oneEntryPerTab(sync);
  });

  it('a note written on the new entry meanwhile stays, as a saved entry', () => {
    const { sync, ids } = opened();
    sync.syncWindow(after);
    const fresh = sync.nodeOfTab(50)!.id;
    sync.rename(fresh, 'Mine');
    sync.tabReplaced(swap(10, 50), 10);
    expect(sync.nodeOfTab(50)?.id).toBe(ids.a);
    expect(sync.tree.get(fresh)).toMatchObject({ chromeTabId: null, note: 'Mine' });
    oneEntryPerTab(sync);
  });

  it('46 tabs replaced at once, after their window was synced: each entry once, nesting kept', () => {
    const sync = newSync();
    const ids = Array.from({ length: 46 }, (_, i) => 100 + i);
    // Every second tab opened from the one before it.
    sync.syncWindow(win(1, [ids[0]!]));
    for (let i = 1; i < ids.length; i++) {
      sync.syncWindow({
        id: 1,
        tabs: ids
          .slice(0, i + 1)
          .map((id, j) => tab(id, 1, j === i && i % 2 === 1 ? { openerTabId: ids[i - 1] } : {})),
      });
    }
    const windowNodeId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    const places = () =>
      sync.tree.descendantsOf(windowNodeId).map((n) => ({ id: n.id, parentId: n.parentId }));
    const before = places();
    expect(before.filter((n) => n.parentId !== windowNodeId)).toHaveLength(23);
    const swapped: BrowserWindow = {
      id: 1,
      tabs: ids.map((id) => ({
        ...tab(id + 100, 1),
        url: `https://example.com/${id}`,
        discarded: true,
      })),
    };
    for (const t of swapped.tabs) sync.tabUpdated(t);
    sync.syncWindow(swapped);
    for (const t of swapped.tabs) sync.tabReplaced(t, t.id - 100);
    sync.syncWindow(swapped);
    expect(places()).toEqual(before);
    expect(tabNodes(sync).map((n) => n.chromeTabId)).toEqual(ids.map((id) => id + 100));
    expect(sync.tree.childrenOf(ROOT_ID)).toHaveLength(1);
    oneEntryPerTab(sync);
  });

  it('an entry let go meanwhile, its tab looking gone, takes the new tab back', () => {
    const { sync, ids } = opened();
    // A reconcile in the same session unlinks what is not there: 10 and 11 become saved.
    sync.reconcile([after]);
    expect(sync.tree.get(ids.a)).toMatchObject({ chromeTabId: null });
    sync.tabReplaced(swap(10, 50), 10);
    sync.tabReplaced(swap(11, 51), 11);
    sync.syncWindow(after);
    keptAsBefore(sync, ids);
  });

  it('an entry let go long ago is not taken back: both stay, nothing lost', () => {
    const { sync, clock, ids } = opened();
    sync.reconcile([after]);
    clock.now += 16_000;
    sync.tabReplaced(swap(10, 50), 10);
    expect(sync.tree.get(ids.a)).toMatchObject({ chromeTabId: null });
    expect(sync.nodeOfTab(50)?.id).not.toBe(ids.a);
    expect(tabNodes(sync)).toHaveLength(5);
    oneEntryPerTab(sync);
  });

  it('an entry let go in another window is not taken back', () => {
    const { sync, ids } = opened();
    sync.reconcile([after, { id: 2, tabs: [swap(10, 80, 2)] }]);
    sync.tabReplaced(swap(10, 80, 2), 10);
    expect(sync.tree.get(ids.a)).toMatchObject({ chromeTabId: null });
    expect(sync.nodeOfTab(80)?.id).not.toBe(ids.a);
  });

  it('a new tab with the address of another one stays an entry of its own', () => {
    const { sync, ids } = opened();
    const twin = tab(70, 1, { url: 'https://example.com/10' });
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1), tab(12, 1), twin] });
    // Another tab replaced: the new one is not swallowed.
    sync.tabReplaced(tab(52, 1, { url: 'https://example.com/12' }), 12);
    expect(sync.nodeOfTab(10)?.id).toBe(ids.a);
    expect(sync.nodeOfTab(52)?.id).toBe(ids.c);
    expect(sync.nodeOfTab(70)?.id).not.toBe(ids.a);
    expect(tabNodes(sync)).toHaveLength(4);
    // A replacement of a tab nobody knows changes nothing.
    sync.tabReplaced(tab(90, 1, { url: 'https://example.com/10' }), 99);
    expect(sync.nodeOfTab(90)).toBeUndefined();
    expect(tabNodes(sync)).toHaveLength(4);
  });

  it('a saved entry linked to a tab the browser reported first: the entry made for it goes', () => {
    const { sync } = opened();
    const kept = sync.nodeOfTab(12)!.id;
    sync.rename(kept, 'Keep');
    sync.tabRemoved(12);
    expect(sync.tree.get(kept)).toMatchObject({ chromeTabId: null });
    // The browser reported the tab opened for it before it was linked (no twin by address).
    sync.syncWindow({ id: 1, tabs: [tab(10, 1), tab(11, 1), tab(80, 1)] });
    const made = sync.nodeOfTab(80)!.id;
    sync.linkTab(kept, tab(80, 1));
    expect(sync.nodeOfTab(80)?.id).toBe(kept);
    expect(sync.tree.get(made)).toBeUndefined();
    oneEntryPerTab(sync);
  });

  it('a plain entry made for the tab long ago only lets go of it, and stays saved', () => {
    const { sync, clock } = opened();
    const kept = sync.nodeOfTab(12)!.id;
    sync.rename(kept, 'Keep');
    sync.tabRemoved(12);
    const holder = sync.nodeOfTab(11)!.id;
    clock.now += 16_000;
    sync.linkTab(kept, tab(11, 1));
    expect(sync.nodeOfTab(11)?.id).toBe(kept);
    expect(sync.tree.get(holder)).toMatchObject({ chromeTabId: null });
    oneEntryPerTab(sync);
  });

  it('a plain entry that came to the tab another way only lets go of it, and stays saved', () => {
    const { sync, ids } = opened();
    // Entry a was made for tab 10 and holds 50 by the replacement, not as a double of 50.
    sync.tabReplaced(swap(10, 50), 10);
    const kept = sync.nodeOfTab(12)!.id;
    sync.rename(kept, 'Keep');
    sync.tabRemoved(12);
    sync.linkTab(kept, swap(10, 50));
    expect(sync.nodeOfTab(50)?.id).toBe(kept);
    expect(sync.tree.get(ids.a)).toMatchObject({ chromeTabId: null });
    oneEntryPerTab(sync);
  });

  it('an entry made for the tab in a list it may not leave only lets go of it', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow({ ...win(2, [20]), incognito: true });
    const normal = sync.nodeOfTab(10)!.id;
    const inPrivate = sync.nodeOfTab(20)!.id;
    expect(listOfNode(sync, inPrivate)).not.toBe(listOfNode(sync, normal));
    sync.linkTab(normal, tab(20, 2));
    expect(sync.nodeOfTab(20)?.id).toBe(normal);
    expect(sync.tree.get(inPrivate)).toMatchObject({ chromeTabId: null });
    oneEntryPerTab(sync);
  });
  /** Window 1 named, with tab 10 only; window 2 with tab 20. */
  function onlyTab() {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    sync.syncWindow(win(2, [20]));
    const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    sync.rename(windowId, 'Named');
    return { sync, windowId, tabId: sync.nodeOfTab(10)!.id };
  }
  /** The window entries holding a tab of the page of tab 10, and how many such tabs. */
  const holdersOf10 = (sync: TreeSync) =>
    sync.tree
      .childrenOf(ROOT_ID)
      .map((w) => ({
        w: w as WindowNode,
        tabs: sync.tree
          .descendantsOf(w.id)
          .filter((n) => n.type === 'tab' && n.url === 'https://example.com/10'),
      }))
      .filter((h) => h.tabs.length > 0);

  for (const waking of [true, false]) {
    it(`the only tab of a window replaced before a reconcile${waking ? ' on waking' : ''}: the window stays one entry`, () => {
      const { sync, windowId, tabId } = onlyTab();
      const windows: BrowserWindow[] = [{ id: 1, tabs: [swap(10, 50)] }, win(2, [20])];
      sync.reconcile(windows, { waking });
      sync.tabReplaced(swap(10, 50), 10);
      sync.syncWindow(windows[0]!);
      const holders = holdersOf10(sync);
      expect(holders).toHaveLength(1);
      expect(holders[0]!.w).toMatchObject({ id: windowId, name: 'Named', chromeWindowId: 1 });
      expect(holders[0]!.tabs.map((n) => n.id)).toEqual([tabId]);
      expect(sync.nodeOfTab(50)?.id).toBe(tabId);
      expect(shape(sync)).toEqual([
        [1, [50]],
        [2, [20]],
      ]);
      oneEntryPerTab(sync);
    });
  }

  it('the only tab replaced on waking, its event never comes: one window entry, nothing lost', () => {
    const { sync, windowId, tabId } = onlyTab();
    const windows: BrowserWindow[] = [{ id: 1, tabs: [swap(10, 50)] }, win(2, [20])];
    sync.reconcile(windows, { waking: true });
    sync.dropStaleLinks(windows);
    const holders = holdersOf10(sync);
    expect(holders).toHaveLength(1);
    expect(holders[0]!.w).toMatchObject({ id: windowId, name: 'Named', chromeWindowId: 1 });
    // The old entry stays, saved, beside the entry of the new tab.
    expect(sync.tree.get(tabId)).toMatchObject({ chromeTabId: null });
    expect(sync.nodeOfTab(50)?.parentId).toBe(windowId);
    oneEntryPerTab(sync);
  });

  it('the only tab closed and another opened while asleep: the window keeps its entry', () => {
    const { sync, windowId, tabId } = onlyTab();
    const windows: BrowserWindow[] = [win(1, [30]), win(2, [20])];
    sync.reconcile(windows, { waking: true });
    sync.tabRemoved(10);
    expect(sync.tree.get(tabId)).toBeUndefined();
    expect(sync.tree.get(windowId)).toMatchObject({ name: 'Named', chromeWindowId: 1 });
    expect(shape(sync)).toEqual([
      [1, [30]],
      [2, [20]],
    ]);
    oneEntryPerTab(sync);
  });

  for (const waking of [true, false]) {
    it(`the only tab moved to another window before a reconcile${waking ? ' on waking' : ''}: it goes along, nothing twice`, () => {
      const { sync, windowId, tabId } = onlyTab();
      const windows: BrowserWindow[] = [win(1, [30]), { id: 2, tabs: [tab(20, 2), tab(10, 2)] }];
      sync.reconcile(windows, { waking });
      expect(sync.nodeOfTab(10)?.id).toBe(tabId);
      expect(sync.tree.get(windowId)).toMatchObject({ name: 'Named' });
      // Each browser window has one entry, and each tab one.
      expect(
        shape(sync)
          .map(([w, tabs]) => [w, [...tabs].sort()])
          .sort(),
      ).toEqual([
        [1, [30]],
        [2, [10, 20]],
      ]);
      oneEntryPerTab(sync);
    });
  }
});

describe("Tab-Bat's small window, a blank tab first (Firefox)", () => {
  function made() {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    sync.syncWindow({ id: 1, tabs: [tab(10, 1)] });
    return { sync, clock };
  }
  const blank: BrowserWindow = { id: 5, tabs: [tab(50, 5, { url: 'about:blank' })] };

  it('taken in before its id was known: it goes, and closing it is nothing to finish', () => {
    const { sync, clock } = made();
    sync.syncWindow(blank);
    expect(shape(sync)).toEqual([
      [1, [10]],
      [5, [50]],
    ]);
    sync.ownWindow(5);
    expect(shape(sync)).toEqual([[1, [10]]]);
    expect(sync.nodeOfTab(50)).toBeUndefined();
    // Later reads, still blank or with its page left out, and a reconcile make none.
    sync.syncWindow(blank);
    sync.syncWindow({ id: 5, tabs: [] });
    sync.reconcile([{ id: 1, tabs: [tab(10, 1)] }, blank]);
    expect(shape(sync)).toEqual([[1, [10]]]);
    sync.windowRemoved(5);
    clock.now += 10_000;
    expect(sync.finishPendingClosings(0)).toEqual([]);
  });

  it('a read of all windows while it is still blank links it to no window of the tree', () => {
    for (const options of [{ waking: true }, { newSession: true }, {}]) {
      const { sync } = made();
      // A window of a new tab only, open when the browser ended: a restored window that
      // still shows a blank tab may pair with it.
      sync.syncWindow({ id: 3, tabs: [tab(30, 3, { url: 'about:blank' })] });
      sync.ownWindow(5);
      sync.reconcile([{ id: 1, tabs: [tab(10, 1)] }, blank], options);
      expect(sync.nodeOfTab(50)).toBeUndefined();
      expect(
        sync.tree.childrenOf(ROOT_ID).some((n) => (n as WindowNode).chromeWindowId === 5),
      ).toBe(false);
    }
  });

  it('known before any read: never in the tree', () => {
    const { sync } = made();
    sync.ownWindow(5);
    sync.syncWindow(blank);
    expect(shape(sync)).toEqual([[1, [10]]]);
  });

  it('once closed, a window of the browser with its id is one of the tree again', () => {
    const { sync } = made();
    sync.ownWindow(5);
    sync.windowRemoved(5);
    sync.syncWindow({ id: 5, tabs: [tab(51, 5)] });
    expect(shape(sync)).toEqual([
      [1, [10]],
      [5, [51]],
    ]);
  });
});

describe('a read of the window that still lists a tab just closed (Firefox)', () => {
  /** Window 1: pinned tab 10, tab 11; tab 11 closes, tab 12 opens in its place. */
  function opened() {
    const clock = { now: 0 };
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => clock.now,
    });
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, { pinned: true }), tab(11, 1)] });
    return { sync, clock };
  }
  const lateRead: BrowserWindow = {
    id: 1,
    tabs: [tab(10, 1, { pinned: true }), tab(11, 1), tab(12, 1)],
  };
  const entriesOf11 = (sync: TreeSync) =>
    [...sync.tree.all()].filter((n) => n.type === 'tab' && n.url === 'https://example.com/11');

  it('does not bring the closed tab back as a new entry', () => {
    const { sync } = opened();
    sync.tabRemoved(11);
    sync.syncWindow(lateRead);
    expect(sync.nodeOfTab(11)).toBeUndefined();
    expect(entriesOf11(sync)).toHaveLength(0);
    expect(shape(sync)).toEqual([[1, [10, 12]]]);
  });

  it('a tab that showed the tree view is taken in again at once when it goes on', () => {
    const { sync } = opened();
    sync.tabUntracked(11);
    expect(sync.nodeOfTab(11)).toBeUndefined();
    // Back to a normal page right away: its read finds it, no 15 seconds' wait.
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, { pinned: true }), tab(11, 1)] });
    expect(sync.nodeOfTab(11)).toBeDefined();
    expect(entriesOf11(sync)).toHaveLength(1);
  });

  it('a kept entry of the closed tab stays saved, once, and does not take it again', () => {
    const { sync } = opened();
    const kept = sync.nodeOfTab(11)!.id;
    sync.rename(kept, 'Keep');
    sync.tabRemoved(11);
    sync.syncWindow(lateRead);
    expect(sync.tree.get(kept)).toMatchObject({ chromeTabId: null });
    expect(sync.nodeOfTab(11)).toBeUndefined();
    expect(entriesOf11(sync)).toHaveLength(1);
    expect(shape(sync)).toEqual([[1, [10, null, 12]]]);
  });

  it('the late read in a reconcile does not bring it back either', () => {
    const { sync } = opened();
    sync.tabRemoved(11);
    sync.reconcile([lateRead]);
    expect(entriesOf11(sync)).toHaveLength(0);
    expect(shape(sync)).toEqual([[1, [10, 12]]]);
  });

  it('a window read with nothing but the closed tab makes no window entry', () => {
    const { sync } = opened();
    sync.tabRemoved(11);
    sync.syncWindow(win(2, [11]));
    expect(shape(sync)).toEqual([[1, [10]]]);
  });

  it('a tab closed with its window is left out of a late read too', () => {
    const { sync } = opened();
    sync.tabRemoved(11, { isWindowClosing: true });
    sync.syncWindow(lateRead);
    expect(sync.nodeOfTab(11)).toBeDefined();
    expect(entriesOf11(sync)).toHaveLength(1);
  });

  it('the tabs of a closing window stay in a read before the window goes, with what it shows', () => {
    const { sync } = opened();
    const window = sync.tree.root.children[0]!;
    const entries = [10, 11].map((id) => sync.nodeOfTab(id)!.id);
    // The window closes: its tabs' closes come first, the window's after them. A read in
    // between still holds them, tab 11 with the page it went to last.
    sync.tabRemoved(10, { isWindowClosing: true });
    sync.tabRemoved(11, { isWindowClosing: true });
    const moved = { url: 'https://example.com/moved', title: 'Moved' };
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, { pinned: true }), tab(11, 1, moved)] });
    expect([10, 11].map((id) => sync.nodeOfTab(id)?.id)).toEqual(entries);
    expect(sync.tree.get(entries[1]!)).toMatchObject(moved);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    expect(sync.tree.childrenOf(window).map((n) => n.id)).toEqual(entries);
    expect(sync.tree.get(entries[1]!)).toMatchObject({ ...moved, chromeTabId: null });
  });

  it('in a new session the same id is a new tab and is taken in', () => {
    const { sync } = opened();
    sync.tabRemoved(11);
    sync.reconcile([lateRead], { newSession: true });
    expect(sync.nodeOfTab(11)).toBeDefined();
  });

  it('long after the close, the id is no longer held back', () => {
    const { sync, clock } = opened();
    sync.tabRemoved(11);
    clock.now += 16_000;
    sync.syncWindow(lateRead);
    expect(sync.nodeOfTab(11)).toBeDefined();
  });
});

describe('Labs: the reading mark follows the tab in front, also when the close went unseen', () => {
  /** Window 1 worked in order: 10 marked, then 11 brought to the front; no close came. */
  function switched(follows: boolean) {
    const sync = new TreeSync(Tree.empty(), {
      newId: () => `n${++idCounter}`,
      now: () => 0,
      marksFollowFront: () => follows,
    });
    sync.reconcile([win(1, [10, 11, 12])]);
    const windowNode = sync.tree.childrenOf(ROOT_ID)[0]!;
    sync.tree.update<WindowNode>(windowNode.id, { nextOnClose: 'order' });
    const [a, e] = [sync.nodeOfTab(10)!.id, sync.nodeOfTab(11)!.id];
    sync.tree.update<TabNode>(a, { readingMark: true });
    sync.tabActivated(1, 11);
    return { sync, a, e };
  }
  const marked = (sync: TreeSync) =>
    [...sync.tree.all()].filter((n) => n.type === 'tab' && n.readingMark).map((n) => n.id);

  it('a new session: the tab in front keeps the mark', () => {
    const { sync, e } = switched(true);
    sync.reconcile([], { newSession: true });
    expect(marked(sync)).toEqual([e]);
  });

  it('links dropped after the background slept: the tab in front keeps the mark', () => {
    const { sync, e } = switched(true);
    sync.dropStaleLinks([]);
    expect(marked(sync)).toEqual([e]);
  });

  it('off: the mark stays where it was', () => {
    for (const end of ['session', 'stale'] as const) {
      const { sync, a } = switched(false);
      if (end === 'session') sync.reconcile([], { newSession: true });
      else sync.dropStaleLinks([]);
      expect(marked(sync)).toEqual([a]);
    }
  });
});
