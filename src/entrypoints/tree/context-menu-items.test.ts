import { describe, expect, it } from 'vitest';
import { t } from '@/lib/i18n';
import { canArchive } from '@/lib/tree/archive';
import { ghostPrint, isGhost } from '@/lib/tree/ghost';
import { tabsOf } from '@/lib/tree/labels';
import { listOf, type ListInfo } from '@/lib/tree/lists';
import { sectionMembers } from '@/lib/tree/sections';
import { TestTree } from '@/lib/tree/test-tree';
import { countsAsOpen, othersClosedKept, worksThrough } from '@/lib/tree/tree-actions';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from '@/lib/tree/types';
import { menuFor, type Choosing, type MenuClient, type MenuOptions } from './context-menu-items';
import { listId } from '../../lib/tree/test-tree';

/** A tree view with the queries the menu asks; its actions do nothing. */
function stubClient(
  nodes: Map<NodeId, TreeNode>,
  selected: NodeId[] = [],
  activeLists: ListInfo[] = [],
): MenuClient {
  const queries: Partial<MenuClient> = {
    nodes,
    activeLists,
    listLabel: (list) => list.name,
    windowLabel: 'domains',
    collapsedLists: [],
    sortFavoritesFirst: false,
    isOpen: countsAsOpen,
    selectedFor: (id) => (selected.includes(id) && selected.length > 1 ? selected : [id]),
    targetsFor: (id) => (selected.includes(id) && selected.length > 1 ? selected : [id]),
    splitPartners: () => [],
    sectionWindows: (id) =>
      sectionMembers(nodes, id).filter((m) => nodes.get(m)?.type === 'window'),
    lastOpenTabs: () => [],
    canFlatten: () => false,
    worksThrough: (id) => worksThrough(nodes, id),
    groupOf: () => undefined,
    tabsIn: (ids) => ids.flatMap((id) => tabsOf(nodes, id)),
    closesOthers: (ids) => othersClosedKept(nodes, ids).close.length > 0,
    archivable: (ids) =>
      ids.filter((id) =>
        canArchive(
          (n) => nodes.get(n),
          id,
          () => 20,
        ),
      ),
  };
  return new Proxy(queries, {
    get: (target, key: string) => (key in target ? target[key as never] : () => undefined),
  }) as MenuClient;
}

const options = (choosing?: Choosing): MenuOptions => ({
  choosing,
  choose: () => undefined,
  privateAllowed: true,
  canSplit: false,
});

const labels = (client: MenuClient, nodeId: NodeId, choosing?: Choosing) =>
  menuFor(client, { nodeId }, options(choosing))
    .flat()
    .map((item) => item.label);

const text = t.contextMenu;

describe('the mark "Open at start" in the menu', () => {
  const items = (client: MenuClient, nodeId: NodeId) =>
    menuFor(client, { nodeId }, options()).flat();

  it('is offered for windows and sections, with no setting to switch on first', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('a', 'w');
    tree.separator('s');
    tree.window('l', { locked: true });
    const client = stubClient(tree.nodes);
    expect(items(client, 'w').map((i) => i.label)).toContain(text.openAtStart);
    expect(items(client, 's').map((i) => i.label)).toContain(text.openAtStart);
    expect(items(client, 'a').map((i) => i.label)).not.toContain(text.openAtStart);
    // A one-by-one window opens at start as opening it does.
    expect(items(client, 'l').map((i) => i.label)).toContain(text.openAtStart);
  });

  it('follows the mark: takes it off when all carry it, and acts on the selection', () => {
    const tree = new TestTree();
    tree.window('w', { openAtStart: true });
    tree.window('v');
    const sent: unknown[] = [];
    const client = stubClient(tree.nodes, ['w', 'v']);
    (client as { send: (m: unknown) => void }).send = (m) => sent.push(m);
    const single = stubClient(tree.nodes);
    (single as { send: (m: unknown) => void }).send = (m) => sent.push(m);
    expect(items(single, 'w').map((i) => i.label)).toContain(text.notOpenAtStart);
    expect(items(single, 'w').map((i) => i.label)).not.toContain(text.openAtStart);
    expect(items(single, 'v').map((i) => i.label)).toContain(text.openAtStart);
    items(client, 'w')
      .find((i) => i.label === text.openAtStart)!
      .run();
    items(single, 'w')
      .find((i) => i.label === text.notOpenAtStart)!
      .run();
    expect(sent).toEqual([
      { type: 'set-open-at-start', nodeIds: ['w', 'v'], on: true },
      { type: 'set-open-at-start', nodeIds: ['w'], on: false },
    ]);
  });
});

describe('getting titles in the menu', () => {
  const PRIVATE = listId('private');
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: PRIVATE, name: 'Private', archiveSize: 50, private: true },
  ];
  /** Two windows, one of them in a private list; "bare" shows only its address. */
  function tree() {
    const made = new TestTree();
    made.window('w', { listId: MAIN_LIST });
    made.tab('bare', 'w', { title: 'https://example.com/bare' });
    made.tab('named', 'w');
    made.tab('open', 'w', { title: 'https://example.com/open', chromeTabId: 1 });
    made.window('full', { listId: MAIN_LIST });
    made.tab('other', 'full');
    made.group('g', 'full');
    made.tab('grouped', 'g', { title: '' });
    made.window('p', { listId: PRIVATE });
    made.tab('hidden', 'p', { title: 'https://example.com/hidden' });
    return made.nodes;
  }

  it('a saved tab: always; an open one and one of a private list: never', () => {
    const client = stubClient(tree(), [], lists);
    expect(labels(client, 'bare')).toContain(text.getTitle);
    expect(labels(client, 'named')).toContain(text.getTitle);
    expect(labels(client, 'open')).not.toContain(text.getTitle);
    expect(labels(client, 'hidden')).not.toContain(text.getTitle);
  });

  it('a window, a group and a selection: only where a title is missing', () => {
    const nodes = tree();
    const client = stubClient(nodes, [], lists);
    for (const id of ['w', 'full', 'g'])
      expect(labels(client, id)).toContain(text.getMissingTitles);
    expect(labels(client, 'p')).not.toContain(text.getMissingTitles);
    const picked = (ids: NodeId[]) => labels(stubClient(nodes, ids, lists), ids[0]!);
    expect(picked(['named', 'bare'])).toContain(text.getMissingTitles);
    expect(picked(['named', 'other'])).not.toContain(text.getMissingTitles);
  });

  it('a selection with saved tabs: their titles again, whatever titles they have', () => {
    const nodes = tree();
    const sent: unknown[] = [];
    const picked = (ids: NodeId[]) => {
      const client = stubClient(nodes, ids, lists);
      (client as { send: (m: unknown) => void }).send = (message) => sent.push(message);
      return menuFor(client, { nodeId: ids[0]! }, options()).flat();
    };
    const again = (ids: NodeId[]) => picked(ids).find((item) => item.label === text.getTitles);
    // Only the saved tabs among them, not those in a window chosen with them.
    again(['named', 'other', 'full'])!.run();
    expect(sent).toEqual([{ type: 'get-titles', nodeIds: ['named', 'other'] }]);
    expect(again(['open', 'hidden'])).toBeUndefined();
    expect(again(['w', 'full'])).toBeUndefined();
  });

  it('asks the background for these entries', () => {
    const sent: unknown[] = [];
    const client = stubClient(tree(), [], lists);
    (client as { send: (m: unknown) => void }).send = (message) => sent.push(message);
    const run = (nodeId: NodeId, label: string) =>
      menuFor(client, { nodeId }, options())
        .flat()
        .find((item) => item.label === label)!
        .run();
    run('named', text.getTitle);
    run('w', text.getMissingTitles);
    expect(sent).toEqual([
      { type: 'get-titles', nodeIds: ['named'] },
      { type: 'get-titles', nodeIds: ['w'], missing: true },
    ]);
  });
});

describe('menuFor', () => {
  it('a locked window offers no "open all tabs", only bringing it to the front', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, locked: true });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    const items = labels(stubClient(tree.nodes), 'w');
    expect(items).not.toContain(text.openAllTabs);
    expect(items).toContain(text.bringToFront);
    expect(items).toContain(text.unlock);
  });

  it('a closed one-by-one window offers to open it as it opens, named; with Enter', () => {
    const entry = (window: Partial<WindowNode>, pinned: boolean) => {
      const tree = new TestTree();
      tree.window('w', { locked: true, ...window });
      tree.tab('p', 'w', { pinned });
      tree.tab('a', 'w');
      const sent: unknown[] = [];
      const client = stubClient(tree.nodes);
      (client as { send: (m: unknown) => void }).send = (m) => sent.push(m);
      const items = menuFor(client, { nodeId: 'w' }, options()).flat();
      const open = items.find((i) =>
        [text.openWithNext, text.openWithRandom, text.openPinned, text.open].includes(i.label),
      );
      open?.run();
      return { label: open?.label, key: open?.key, sent };
    };
    expect(entry({ nextOnClose: 'order' }, true)).toMatchObject({
      label: text.openWithNext,
      key: 'Enter',
      sent: [{ type: 'restore', nodeId: 'w' }],
    });
    expect(entry({ nextOnClose: 'random' }, false).label).toBe(text.openWithRandom);
    expect(entry({}, true).label).toBe(text.openPinned);
    // Nothing to open with it: no entry, as before.
    expect(entry({}, false).label).toBeUndefined();
  });

  it('a window opened from the archive offers “Keep in the list”, also when named', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Trip' });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    const kept: unknown[] = [];
    const client = stubClient(tree.nodes);
    const withGhost = new Proxy(client, {
      get: (target, key: string) =>
        key === 'isGhost'
          ? (id: NodeId) => isGhost((n) => tree.nodes.get(n), id)
          : key === 'setKeptInList'
            ? (ids: NodeId[], on: boolean) => kept.push([ids, on])
            : target[key as never],
    }) as MenuClient;
    // Named: it stays anyway.
    expect(labels(withGhost, 'w')).not.toContain(text.keepFromArchive);

    tree.nodes.set('w', {
      ...tree.nodes.get('w')!,
      fromArchive: ghostPrint((n) => tree.nodes.get(n), 'w'),
    } as TreeNode);
    const keep = menuFor(withGhost, { nodeId: 'w' }, options())
      .flat()
      .find((item) => item.label === text.keepFromArchive);
    expect(keep).toBeDefined();
    keep!.run();
    expect(kept).toEqual([[['w'], true]]);
  });

  describe('the switch “Keep in the list”', () => {
    const tree = new TestTree();
    tree.window('open', { chromeWindowId: 1 });
    tree.window('saved');
    tree.window('kept', { keepInList: true });
    tree.window('named', { name: 'Trip' });
    tree.window('namedKept', { name: 'Trip', keepInList: true });
    tree.window('there', { archivedAt: 1 });
    tree.window('private', { chromeWindowId: 2, listId: PRIVATE_LIST });
    for (const id of ['open', 'saved', 'kept', 'named', 'namedKept', 'there', 'private']) {
      tree.tab(`${id}-1`, id);
    }
    const sent: unknown[] = [];
    const client = (selected: NodeId[] = []) =>
      new Proxy(stubClient(tree.nodes, selected), {
        get: (target, key: string) =>
          key === 'setKeptInList'
            ? (ids: NodeId[], on: boolean) => sent.push([ids, on])
            : target[key as never],
      }) as MenuClient;
    const run = (selected: NodeId[], nodeId: NodeId, label: string) =>
      menuFor(client(selected), { nodeId }, options())
        .flat()
        .find((item) => item.label === label)!
        .run();

    it('is offered for unnamed windows, open or saved, right after Rename', () => {
      for (const id of ['open', 'saved']) {
        const all = labels(client(), id);
        expect(all).toContain(text.keepFromArchive);
        expect(all.indexOf(text.keepFromArchive)).toBe(all.indexOf(text.rename) + 1);
        expect(all).not.toContain(text.notKeepInList);
      }
      expect(labels(client(), 'kept')).toContain(text.notKeepInList);
      expect(labels(client(), 'kept')).not.toContain(text.keepFromArchive);
    });

    it('is not offered for named windows, the archive or the private windows', () => {
      for (const id of ['named', 'namedKept', 'there', 'private']) {
        expect(labels(client(), id)).not.toContain(text.keepFromArchive);
        expect(labels(client(), id)).not.toContain(text.notKeepInList);
      }
    });

    it('acts on the unnamed windows of a selection, off only when all are kept', () => {
      sent.length = 0;
      run(['open', 'kept', 'named', 'there'], 'named', text.keepFromArchive);
      expect(labels(client(['kept', 'named']), 'kept')).toContain(text.notKeepInList);
      run(['kept', 'named'], 'kept', text.notKeepInList);
      expect(sent).toEqual([
        [['open', 'kept'], true],
        [['kept'], false],
      ]);
    });
  });

  it('“Move to the archive” stands before Delete, for the windows that are not there yet', () => {
    const tree = new TestTree();
    tree.window('open', { chromeWindowId: 1, name: 'Trip' });
    tree.window('saved');
    tree.window('there', { archivedAt: 1 });
    tree.window('private', { chromeWindowId: 2, listId: PRIVATE_LIST });
    for (const id of ['open', 'saved', 'there', 'private']) tree.tab(`${id}-1`, id);
    const moved: NodeId[][] = [];
    const client = (selected: NodeId[] = []) =>
      new Proxy(stubClient(tree.nodes, selected), {
        get: (target, key: string) =>
          key === 'moveToArchive' ? (ids: NodeId[]) => moved.push(ids) : target[key as never],
      }) as MenuClient;
    for (const id of ['open', 'saved']) {
      const close = menuFor(client(), { nodeId: id }, options()).at(-1)!;
      expect(close.at(-2)?.label).toBe(text.moveToArchive);
      expect(close.at(-1)?.danger).toBe(true);
    }
    for (const id of ['there', 'private', 'saved-1']) {
      expect(labels(client(), id)).not.toContain(text.moveToArchive);
    }
    // A mixed selection: only the windows that can go.
    const all: NodeId[] = ['open', 'saved', 'there', 'private'];
    menuFor(client(all), { nodeId: 'there' }, options())
      .flat()
      .find((item) => item.label === text.moveToArchive)!
      .run();
    expect(moved).toEqual([['open', 'saved']]);
    expect(labels(client(['there', 'private']), 'there')).not.toContain(text.moveToArchive);
  });

  it('“Move back to the list” for the windows in the archive, also among several; no edge to go to', () => {
    const tree = new TestTree();
    tree.window('saved');
    tree.window('there', { archivedAt: 1 });
    tree.window('too', { archivedAt: 2 });
    for (const id of ['saved', 'there', 'too']) tree.tab(`${id}-1`, id);
    const taken: NodeId[][] = [];
    const client = (selected: NodeId[] = []) =>
      new Proxy(stubClient(tree.nodes, selected), {
        get: (target, key: string) =>
          key === 'takeFromArchive' ? (ids: NodeId[]) => taken.push(ids) : target[key as never],
      }) as MenuClient;
    const run = (menu: MenuClient, id: NodeId) =>
      menuFor(menu, { nodeId: id }, options())
        .flat()
        .find((item) => item.label === text.takeFromArchive)!
        .run();
    run(client(), 'there');
    run(client(['saved', 'there', 'too']), 'saved');
    expect(taken).toEqual([['there'], ['there', 'too']]);
    for (const id of ['saved', 'there-1']) {
      expect(labels(client(), id)).not.toContain(text.takeFromArchive);
    }
    expect(labels(client(), 'saved', 'move')).toContain(text.moveToEnd);
    expect(labels(client(), 'there', 'move')).not.toContain(text.moveToEnd);
  });

  it('a partly open window offers opening all its tabs', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    const items = labels(stubClient(tree.nodes), 'w');
    expect(items).toContain(text.openAllTabs);
    expect(items).toContain(text.bringToFrontOnly);
    expect(items).toContain(text.lock);
  });

  it('a private entry can only be closed, not closed and kept', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, listId: PRIVATE_LIST });
    tree.tab('a', 'w', { chromeTabId: 1 });
    const client = stubClient(tree.nodes);
    expect(listOf(tree.nodes, 'a')).toBe(PRIVATE_LIST);
    const close = menuFor(client, { nodeId: 'a' }, options()).at(-1)!;
    expect(close.map((item) => item.label)).toEqual([text.close]);
  });

  it('an open entry in a saved list closes and stays, or closes and goes', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    const close = menuFor(stubClient(tree.nodes), { nodeId: 'a' }, options()).at(-1)!;
    expect(close.map((item) => item.label)).toEqual([text.closeKeepSaved, text.closeAndDelete]);
    expect(close[1]!.danger).toBe(true);
  });

  it('a tab with other open tabs in its window closes them and keeps them', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w', { chromeTabId: 2, pinned: true });
    tree.tab('c', 'w');
    const asked: NodeId[][] = [];
    const client = stubClient(tree.nodes);
    Object.assign(client, { closeOthers: (ids: NodeId[]) => asked.push(ids) });
    const close = menuFor(client, { nodeId: 'a' }, options()).at(-1)!;
    expect(close.map((item) => item.label)).toEqual([
      text.closeKeepSaved,
      text.closeOthersKept,
      text.closeAndDelete,
    ]);
    close[1]!.run();
    const selected = stubClient(tree.nodes, ['a', 'c']);
    Object.assign(selected, { closeOthers: (ids: NodeId[]) => asked.push(ids) });
    menuFor(selected, { nodeId: 'a' }, options())
      .flat()
      .find((item) => item.label === text.closeOthersKept)!
      .run();
    expect(asked).toEqual([['a'], ['a', 'c']]);
    // Selected together: both stay open, nothing else is open, so it is not offered.
    expect(labels(stubClient(tree.nodes, ['a', 'b']), 'a')).not.toContain(text.closeOthersKept);
    // Selected with a saved tab: the open one stays, the other open one closes.
    expect(labels(stubClient(tree.nodes, ['a', 'c']), 'a')).toContain(text.closeOthersKept);
    // The window and the saved tab: not offered.
    expect(labels(stubClient(tree.nodes), 'w')).not.toContain(text.closeOthersKept);
    expect(labels(stubClient(tree.nodes), 'c')).not.toContain(text.closeOthersKept);
  });

  it('a private tab is not offered closing the others: there is nothing to keep', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, listId: PRIVATE_LIST });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w', { chromeTabId: 2 });
    expect(labels(stubClient(tree.nodes), 'a')).not.toContain(text.closeOthersKept);
    expect(labels(stubClient(tree.nodes, ['a', 'b']), 'a')).not.toContain(text.closeOthersKept);
  });

  it('a tab group is marked as a favorite and unmarked', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.group('g', 'w');
    tree.group('f', 'w', { favoriteAt: 1 });
    expect(labels(stubClient(tree.nodes), 'g')).toContain(text.markFavorite);
    expect(labels(stubClient(tree.nodes), 'f')).toContain(text.unmarkFavorite);
  });

  it('a saved tab opens and is deleted', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('a', 'w');
    const groups = menuFor(stubClient(tree.nodes), { nodeId: 'a' }, options());
    expect(groups[0]!.map((item) => item.label)).toEqual([text.open, text.openPrivate]);
    expect(groups.at(-1)!.map((item) => item.label)).toEqual([text.delete]);
  });

  it('a tab is pinned or let go, open or saved; sound only while it plays', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w');
    tree.tab('b', 'w', { pinned: true, chromeTabId: 2, muted: true });
    expect(labels(stubClient(tree.nodes), 'a')).toContain(text.pin);
    expect(labels(stubClient(tree.nodes), 'a')).not.toContain(text.mute);
    expect(labels(stubClient(tree.nodes), 'b')).toEqual(
      expect.arrayContaining([text.unpin, text.unmute]),
    );
  });

  describe('unloading', () => {
    /** Window w: a (active), b, c (unloaded); a saved window s. */
    function unloadTree() {
      const tree = new TestTree();
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('a', 'w', { chromeTabId: 1, active: true });
      tree.tab('b', 'w', { chromeTabId: 2 });
      tree.tab('c', 'w', { chromeTabId: 3, discarded: true });
      tree.window('s');
      tree.tab('t', 's');
      return tree.nodes;
    }
    const item = (client: MenuClient, nodeId: NodeId, label: string) =>
      menuFor(client, { nodeId }, options())
        .flat()
        .find((i) => i.label === label);
    /** What the items send, through a client that records it. */
    function recording(nodes: Map<NodeId, TreeNode>, selected: NodeId[] = []) {
      const sent: unknown[] = [];
      const client = stubClient(nodes, selected);
      const recorder = new Proxy(client, {
        get: (target, key: string) =>
          key === 'send' ? (m: unknown) => sent.push(m) : target[key as never],
      });
      return { client: recorder, sent };
    }

    it('a loaded tab unloads, and so do the others of its window', () => {
      const { client, sent } = recording(unloadTree());
      item(client, 'b', text.unloadTab)!.run();
      expect(item(client, 'b', text.unloadOthers)).toBeUndefined();
      expect(sent).toEqual([{ type: 'unload', nodeIds: ['b'] }]);
    });

    it('the active tab: shown, not usable, with the reason; its others unload', () => {
      const { client, sent } = recording(unloadTree());
      expect(item(client, 'a', text.unloadTab)).toMatchObject({
        disabled: true,
        hint: text.unloadActiveHint,
      });
      item(client, 'a', text.unloadOthers)!.run();
      expect(sent).toEqual([{ type: 'unload', nodeIds: ['a'], others: true }]);
    });

    it('an active tab that is unloaded already: no greyed "Unload tab"', () => {
      const nodes = unloadTree();
      nodes.set('a', { ...nodes.get('a')!, discarded: true } as TreeNode);
      expect(labels(stubClient(nodes), 'a')).not.toContain(text.unloadTab);
    });

    it('an unloaded or saved tab and a saved window: none of it', () => {
      const nodes = unloadTree();
      for (const id of ['c', 't', 's']) {
        const items = labels(stubClient(nodes), id);
        expect(items).not.toContain(text.unloadTab);
        expect(items).not.toContain(text.unloadTabs);
      }
    });

    it('an open window and a selection unload their tabs', () => {
      const { client, sent } = recording(unloadTree(), ['a', 'b']);
      expect(labels(stubClient(unloadTree()), 'w')).toContain(text.unloadTabs);
      item(client, 'b', text.unloadTabs)!.run();
      expect(sent).toEqual([{ type: 'unload', nodeIds: ['a', 'b'] }]);
      // Nothing else is loaded in the window: no "the others".
      expect(item(client, 'b', text.unloadOthers)).toBeUndefined();
    });
  });

  describe('opening without loading', () => {
    function openTree() {
      const tree = new TestTree();
      tree.window('s');
      tree.tab('st', 's');
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('a', 'w', { chromeTabId: 1, active: true });
      tree.tab('b', 'w');
      tree.group('g', 'w');
      tree.tab('gt', 'g');
      tree.group('sg', 's');
      tree.tab('sgt', 'sg');
      return tree.nodes;
    }
    /** The menu's entry with this label, through a client with that setting. */
    function entry(id: NodeId, label: string, openLoad: 'load' | 'unloaded', selected?: NodeId[]) {
      const sent: unknown[] = [];
      const many: unknown[] = [];
      const client = stubClient(openTree(), selected);
      const recorder = new Proxy(client, {
        get: (target, key: string) =>
          key === 'send'
            ? (m: unknown) => sent.push(m)
            : key === 'openMany'
              ? (...args: unknown[]) => many.push(args)
              : key === 'openLoad'
                ? openLoad
                : target[key as never],
      });
      const item = menuFor(recorder, { nodeId: id }, options())
        .flat()
        .find((i) => i.label === label);
      item?.run();
      return { item, sent, many };
    }

    it('a saved window: the other way than the setting', () => {
      expect(entry('s', text.openUnloaded, 'load').sent).toEqual([
        { type: 'restore', nodeId: 's', unloaded: true },
      ]);
      expect(entry('s', text.openLoaded, 'load').item).toBeUndefined();
      expect(entry('s', text.openLoaded, 'unloaded').sent).toEqual([
        { type: 'restore', nodeId: 's', unloaded: false },
      ]);
      // "Open" leaves it to the setting.
      expect(entry('s', text.open, 'unloaded').sent).toEqual([{ type: 'restore', nodeId: 's' }]);
    });

    it('a partly open window: its saved tabs the other way', () => {
      expect(entry('w', text.openUnloaded, 'load').sent).toEqual([
        { type: 'open-all-tabs', nodeId: 'w', unloaded: true },
      ]);
    });

    it('a saved tab of an open window, not one of a saved window', () => {
      expect(entry('b', text.openUnloaded, 'load').sent).toEqual([
        { type: 'restore', nodeId: 'b', unloaded: true },
      ]);
      expect(entry('st', text.openUnloaded, 'load').item).toBeUndefined();
    });

    it('a saved group of an open window, not one of a saved window', () => {
      expect(entry('g', text.openUnloaded, 'load').sent).toEqual([
        { type: 'restore', nodeId: 'g', unloaded: true },
      ]);
      expect(entry('sg', text.openUnloaded, 'load').item).toBeUndefined();
    });

    it('a selection with saved entries: the other way than the setting', () => {
      expect(entry('s', text.openUnloaded, 'load', ['s', 'b']).many).toEqual([
        [['s', 'b'], { unloaded: true }],
      ]);
      expect(entry('s', text.openLoaded, 'unloaded', ['s', 'b']).many).toEqual([
        [['s', 'b'], { unloaded: false }],
      ]);
      // Saved windows only: "Open" already opens them unloaded.
      expect(entry('s', text.openUnloaded, 'unloaded', ['s', 'st']).item).toBeUndefined();
    });

    it('saved tabs of open windows in a selection can open unloaded whatever the setting', () => {
      expect(entry('b', text.openUnloaded, 'unloaded', ['s', 'b']).many).toEqual([
        [['s', 'b'], { unloaded: true }],
      ]);
      expect(entry('b', text.openUnloaded, 'load', ['b', 'gt']).many).toEqual([
        [['b', 'gt'], { unloaded: true }],
      ]);
    });

    it('a selection offers "Open without loading" once, whatever the setting', () => {
      for (const openLoad of ['load', 'unloaded'] as const) {
        const client = new Proxy(stubClient(openTree(), ['s', 'b']), {
          get: (target, key: string) => (key === 'openLoad' ? openLoad : target[key as never]),
        });
        const items = menuFor(client, { nodeId: 'b' }, options()).flat();
        expect(items.filter((i) => i.label === text.openUnloaded)).toHaveLength(1);
      }
    });
  });

  it('a section offers opening and closing all its windows', () => {
    const tree = new TestTree();
    tree.separator('s');
    tree.window('w1', { chromeWindowId: 1 });
    tree.window('w2');
    const items = labels(stubClient(tree.nodes), 's');
    expect(items).toContain(text.openAllWindows);
    expect(items).toContain(text.closeAllWindows);
    expect(items).toContain(text.dissolveSection);
  });

  it('greys out opening privately without the right to it', () => {
    const tree = new TestTree();
    tree.window('w');
    const item = menuFor(
      stubClient(tree.nodes),
      { nodeId: 'w' },
      {
        ...options(),
        privateAllowed: false,
      },
    )
      .flat()
      .find((i) => i.label === text.openPrivate);
    expect(item?.disabled).toBe(true);
    expect(item?.hint).toBe(text.openPrivateNotAllowed);
  });

  it('acts on the selection: closing kept only if not all are private', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    const items = labels(stubClient(tree.nodes, ['a', 'b']), 'a');
    expect(items).toContain(text.closeManyKeepSaved);
    expect(items).toContain(text.delete);
    expect(items).toContain(text.open);
    // Open entries of the private windows only: never kept, so only closing.
    tree.window('p', { chromeWindowId: 2, listId: PRIVATE_LIST });
    tree.tab('x', 'p', { chromeTabId: 3 });
    tree.tab('y', 'p', { chromeTabId: 4 });
    const secret = labels(stubClient(tree.nodes, ['x', 'y']), 'x');
    expect(secret).not.toContain(text.closeManyKeepSaved);
    expect(secret).toContain(text.close);
    expect(labels(stubClient(tree.nodes, ['a', 'x']), 'a')).toContain(text.closeManyKeepSaved);
  });

  // It sent its move directly, past the question before leaving a private list.
  it('"Merge with" merges through the view, which asks first where needed', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.window('other');
    const merged: NodeId[][] = [];
    const client = new Proxy(stubClient(tree.nodes), {
      get: (target, key: string) =>
        key === 'mergeWindows'
          ? (ids: NodeId[]) => merged.push(ids)
          : (target as Record<string, unknown>)[key],
    }) as MenuClient;
    const [item] = menuFor(client, { nodeId: 'w' }, options('merge')).flat();
    item!.run!();
    expect(merged).toEqual([['other', 'w']]);
  });

  it('shows the choices instead of the entries, with a way back', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.window('other');
    const merge = labels(stubClient(tree.nodes), 'w', 'merge');
    expect(merge.at(-1)).toBe(text.back);
    expect(merge).toHaveLength(2);
    expect(labels(stubClient(tree.nodes), 'w', 'move')).toEqual([
      text.moveByClick,
      text.moveToStart,
      text.moveToEnd,
      text.back,
    ]);
  });

  it("a list's head: new window, folding and the list's settings", () => {
    const tree = new TestTree();
    const groups = menuFor(
      stubClient(tree.nodes),
      { nodeId: 'x', listId: listId('L1') },
      options(),
    );
    expect(groups.flat().map((item) => item.label)).toEqual([
      text.newWindowInList,
      text.collapse,
      text.listSettings,
    ]);
    const privateHead = menuFor(
      stubClient(tree.nodes),
      { nodeId: 'x', listId: PRIVATE_LIST },
      options(),
    );
    expect(privateHead.at(-1)!.map((item) => item.label)).toEqual([t.privateWindows.closeAll]);
  });

  describe('into another list', () => {
    const WORK = listId('work');
    const READ = listId('read');
    const LISTS: ListInfo[] = [
      { id: MAIN_LIST, name: 'Main' },
      { id: WORK, name: 'Work' },
    ];
    /** Main: a section, an open and a saved window and an archived one; Work: one window. */
    function tree() {
      const tree = new TestTree();
      tree.separator('s');
      tree.window('open', { chromeWindowId: 1 });
      tree.tab('t', 'open', { chromeTabId: 1 });
      tree.window('old', { archivedAt: 1 });
      tree.tab('o', 'old');
      tree.window('saved');
      tree.tab('u', 'saved');
      tree.window('w', { listId: WORK });
      tree.tab('v', 'w');
      tree.window('r', { listId: READ });
      return tree;
    }
    /** A client whose moves into a list are written down. */
    function moving(nodes: Map<NodeId, TreeNode>, selected: NodeId[] = []) {
      const moved: [NodeId[], ListId, boolean | undefined][] = [];
      const client = stubClient(nodes, selected, LISTS);
      Object.assign(client, {
        moveToList: (ids: NodeId[], to: ListId, copy?: boolean) => moved.push([ids, to, copy]),
      });
      return { client, moved };
    }
    const head = (client: MenuClient, list: ListId, choosing?: Choosing) =>
      menuFor(client, { nodeId: '', listId: list }, options(choosing));

    it("a list's head moves or copies all its windows, the archive stays", () => {
      const { client, moved } = moving(tree().nodes);
      const items = head(client, MAIN_LIST).flat();
      expect(items.map((item) => item.label)).toEqual([
        text.newWindowInList,
        text.collapse,
        text.moveAllWindows,
        text.sortWindows,
        text.listSettings,
        text.copyAllWindows,
      ]);
      // The choices: the other active lists, by name.
      const move = head(client, MAIN_LIST, 'moveAll');
      expect(move.flat().map((item) => item.label)).toEqual(['Work', text.back]);
      move[0]![0]!.run();
      head(client, MAIN_LIST, 'copyAll')[0]![0]!.run();
      expect(moved).toEqual([
        [['s', 'open', 'saved'], WORK, false],
        [['s', 'open', 'saved'], WORK, true],
      ]);
      head(client, WORK, 'moveAll')[0]![0]!.run();
      expect(moved.at(-1)).toEqual([['w'], MAIN_LIST, false]);
    });

    it('a read-only list, the private windows, an empty list and one with only an archive offer nothing', () => {
      const nodes = tree().nodes;
      const lists: ListInfo[] = [...LISTS, { id: listId('empty'), name: 'Empty' }];
      const client = stubClient(nodes, [], lists);
      const offered = (list: ListId) =>
        head(client, list)
          .flat()
          .map((item) => item.label)
          .filter((label) => label === text.moveAllWindows || label === text.copyAllWindows);
      expect(offered(MAIN_LIST)).toHaveLength(2);
      // Read only here: not among the active lists.
      expect(offered(READ)).toEqual([]);
      expect(offered(PRIVATE_LIST)).toEqual([]);
      expect(offered(listId('empty'))).toEqual([]);
      // Its choices are not shown either when asked for.
      expect(
        head(client, READ, 'moveAll')
          .flat()
          .map((item) => item.label),
      ).not.toContain('Work');
      const archiveOnly = new TestTree();
      archiveOnly.window('old', { archivedAt: 1 });
      expect(head(stubClient(archiveOnly.nodes, [], LISTS), MAIN_LIST).flat()).toHaveLength(3);
      // A single list: nowhere to go (its windows can still be sorted).
      expect(
        head(stubClient(nodes, [], [LISTS[0]!]), MAIN_LIST)
          .flat()
          .map((item) => item.label),
      ).toEqual([text.newWindowInList, text.collapse, text.sortWindows, text.listSettings]);
    });

    it('"Move ›" of a window offers the other lists, "Copy into list ›" copies there', () => {
      const { client, moved } = moving(tree().nodes);
      const move = menuFor(client, { nodeId: 'saved' }, options('move'));
      expect(move[1]!.map((item) => item.label)).toEqual([text.moveToList('Work')]);
      move[1]![0]!.run();
      expect(labels(client, 'saved')).toContain(text.copyToList);
      const copy = menuFor(client, { nodeId: 'saved' }, options('copyTo'));
      expect(copy.flat().map((item) => item.label)).toEqual(['Work', text.back]);
      copy[0]![0]!.run();
      expect(moved).toEqual([
        [['saved'], WORK, false],
        [['saved'], WORK, true],
      ]);
    });

    it('several selected windows go together; a tab or an archived window has no list to go to', () => {
      const { client, moved } = moving(tree().nodes, ['open', 'saved']);
      menuFor(client, { nodeId: 'open' }, options('move'))[1]![0]!.run();
      expect(moved).toEqual([[['open', 'saved'], WORK, false]]);
      expect(labels(client, 'open')).toContain(text.copyToList);
      const plain = stubClient(tree().nodes, [], LISTS);
      expect(menuFor(plain, { nodeId: 't' }, options('move'))[1]).toEqual([]);
      expect(labels(plain, 't')).not.toContain(text.copyToList);
      expect(menuFor(plain, { nodeId: 'old' }, options('move'))[1]).toEqual([]);
      expect(labels(plain, 'old')).not.toContain(text.copyToList);
      // A section heading alone would go without its windows: none.
      expect(menuFor(plain, { nodeId: 's' }, options('move'))[1]).toEqual([]);
      const notesOnly = new TestTree();
      notesOnly.note('n', ROOT_ID);
      expect(head(stubClient(notesOnly.nodes, [], LISTS), MAIN_LIST).flat()).toHaveLength(3);
      // A tab among the selected: none either.
      const mixed = stubClient(tree().nodes, ['saved', 't'], LISTS);
      expect(menuFor(mixed, { nodeId: 'saved' }, options('move'))[1]).toEqual([]);
    });
  });
  describe('sorting the windows once', () => {
    const WORK = listId('work');
    const READ = listId('read');
    const LISTS: ListInfo[] = [
      { id: MAIN_LIST, name: 'Main' },
      { id: WORK, name: 'Work' },
    ];
    /**
     * Main: two windows, a section with two windows and one with one; Work: one window; a
     * read-only list with two; the private windows with a section and two windows.
     */
    function tree() {
      const tree = new TestTree();
      tree.window('a');
      tree.window('b');
      tree.separator('s');
      tree.window('c');
      tree.window('d');
      tree.separator('one');
      tree.window('e');
      tree.window('old1', { archivedAt: 1 });
      tree.window('old2', { archivedAt: 1 });
      tree.window('w', { listId: WORK });
      tree.window('r1', { listId: READ });
      tree.window('r2', { listId: READ });
      tree.separator('ps', ROOT_ID, { listId: PRIVATE_LIST });
      tree.window('p1', { listId: PRIVATE_LIST, chromeWindowId: 1 });
      tree.window('p2', { listId: PRIVATE_LIST, chromeWindowId: 2 });
      return tree;
    }
    function sorting() {
      const sent: unknown[] = [];
      const client = stubClient(tree().nodes, [], LISTS);
      Object.assign(client, { send: (message: unknown) => sent.push(message) });
      return { client, sent };
    }
    const head = (client: MenuClient, list: ListId, choosing?: Choosing) =>
      menuFor(client, { nodeId: '', listId: list }, options(choosing))
        .flat()
        .map((item) => item.label);

    it("a list's head sorts the list, by name, tab count or last used, each both ways", () => {
      const { client, sent } = sorting();
      expect(head(client, MAIN_LIST)).toContain(text.sortWindows);
      const choices = menuFor(client, { nodeId: '', listId: MAIN_LIST }, options('sort'));
      // One group per order: its two directions next to each other.
      expect(choices.map((group) => group.map((item) => item.label))).toEqual([
        [text.sortByName, text.sortByNameReversed],
        [text.sortByTabs, text.sortByTabsReversed],
        [text.sortByUsed, text.sortByUsedReversed],
        [text.sortFavoritesFirst, text.sortKeepOrder],
        [text.back],
      ]);
      for (const item of choices.slice(0, 3).flat()) item.run();
      expect(sent).toEqual([
        { type: 'sort-windows', listId: MAIN_LIST, by: 'name' },
        { type: 'sort-windows', listId: MAIN_LIST, by: 'name', reversed: true },
        { type: 'sort-windows', listId: MAIN_LIST, by: 'tabs' },
        { type: 'sort-windows', listId: MAIN_LIST, by: 'tabs', reversed: true },
        { type: 'sort-windows', listId: MAIN_LIST, by: 'used' },
        { type: 'sort-windows', listId: MAIN_LIST, by: 'used', reversed: true },
      ]);
    });

    it('"Favorites first" goes along with every order, and offers the groups alone', () => {
      const { client, sent } = sorting();
      const turned: boolean[] = [];
      const set = { setSortFavoritesFirst: (on: boolean) => turned.push(on) };
      const choices = () => menuFor(client, { nodeId: '', listId: MAIN_LIST }, options('sort'));
      Object.assign(client, set, { sortFavoritesFirst: false });
      // The groups alone need the switch: greyed without it, at the same place and size.
      const hint = text.sortKeepOrderHint;
      expect(choices()[3]).toMatchObject([
        { checked: false, stay: true },
        { label: text.sortKeepOrder, disabled: true, hint },
      ]);
      choices()[3]![0]!.run();
      Object.assign(client, { sortFavoritesFirst: true });
      expect(choices()[3]!.map((item) => [item.label, item.checked])).toEqual([
        [text.sortFavoritesFirst, true],
        [text.sortKeepOrder, undefined],
      ]);
      expect(choices()[3]![1]).toMatchObject({ disabled: false, hint });
      choices()[3]![0]!.run();
      expect(turned).toEqual([true, false]);
      choices()[2]![1]!.run();
      choices()[3]![1]!.run();
      expect(sent).toEqual([
        {
          type: 'sort-windows',
          listId: MAIN_LIST,
          by: 'used',
          reversed: true,
          favoritesFirst: true,
        },
        { type: 'sort-windows', listId: MAIN_LIST, by: 'kept', favoritesFirst: true },
      ]);
    });

    it('a section heading sorts only its section', () => {
      const { client, sent } = sorting();
      expect(labels(client, 's')).toContain(text.sortWindows);
      const choices = menuFor(client, { nodeId: 's' }, options('sort'));
      choices[0]![0]!.run();
      choices[0]![1]!.run();
      expect(sent).toEqual([
        { type: 'sort-windows', listId: MAIN_LIST, by: 'name', sectionId: 's' },
        { type: 'sort-windows', listId: MAIN_LIST, by: 'name', reversed: true, sectionId: 's' },
      ]);
    });

    it('not where moving all windows is not offered, nor with fewer than two windows', () => {
      const { client } = sorting();
      // Read only here, the private windows (also their sections), one window only.
      expect(head(client, READ)).not.toContain(text.sortWindows);
      expect(head(client, PRIVATE_LIST)).not.toContain(text.sortWindows);
      expect(labels(client, 'ps')).not.toContain(text.sortWindows);
      expect(head(client, WORK)).not.toContain(text.sortWindows);
      // A section with one window: the archived ones do not count.
      expect(labels(client, 'one')).not.toContain(text.sortWindows);
      // Its choices are not shown either when asked for.
      expect(head(client, READ, 'sort')).not.toContain(text.sortByName);
      expect(labels(client, 'ps', 'sort')).not.toContain(text.sortByName);
    });
  });
});

describe('"Move ›" of tabs and tab groups offers the targets of "Add link to"', () => {
  /**
   * Open "Office" (o, a tab o1 with o1x below it, the group og), favourite "Later" (l, saved),
   * locked "Queue" (q), open "Read" (r) with the group rg, private window "P" (p).
   */
  function sample() {
    const tree = new TestTree();
    tree.window('o', { chromeWindowId: 1, name: 'Office' });
    tree.tab('o1', 'o', { chromeTabId: 1 });
    tree.tab('o1x', 'o1', { chromeTabId: 2 });
    tree.group('og', 'o', { chromeGroupId: 5, title: 'Work' });
    tree.window('l', { name: 'Later', favoriteAt: 1 });
    tree.window('q', { name: 'Queue', locked: true });
    tree.window('r', { chromeWindowId: 2, name: 'Read' });
    tree.group('rg', 'r', { chromeGroupId: 6, title: 'News' });
    tree.window('p', { chromeWindowId: 3, name: 'P', listId: PRIVATE_LIST });
    return tree;
  }
  /** A client that records the moves and the lists of choices it is asked for. */
  function moveClient(tree: TestTree, selected: NodeId[] = [], used: NodeId[] = []) {
    const moves: [NodeId[], NodeId][] = [];
    const found: NodeId[][] = [];
    const client = stubClient(tree.nodes, selected);
    Object.assign(client, {
      usedTargets: used,
      recentTargets: 3,
      moveToTarget: (ids: NodeId[], targetId: NodeId) => moves.push([ids, targetId]),
      findMoveTarget: (ids: NodeId[]) => found.push(ids),
    });
    return { client, moves, found };
  }
  const groupsOf = (client: MenuClient, nodeId: NodeId, choosing: Choosing) =>
    menuFor(client, { nodeId }, options(choosing)).map((group) => group.map((i) => i.label));

  it('below the other entries, in the sections of "Add link to"; not the own window', () => {
    const { client } = moveClient(sample(), [], ['r']);
    expect(groupsOf(client, 'o1', 'move')).toEqual([
      [text.moveByClick, text.moveToStart, text.moveToEnd],
      [],
      ['↻ Read (0)'],
      ['★ Later (0)'],
      ['Queue (0)'],
      [`${t.linkMenu.openWindows} ›`],
      [t.linkMenu.find],
      [text.back],
    ]);
    // The private window is a target as dropping there is (with the question).
    expect(groupsOf(client, 'o1', 'moveOpen')).toEqual([['Read (0) ›', 'P (0)'], [text.back]]);
  });

  it('a window with groups is a list of its own: "(whole window)", then its groups', () => {
    const { client, moves } = moveClient(sample());
    expect(groupsOf(client, 'o1', 'moveIn:moveOpen:r')).toEqual([
      [t.linkMenu.wholeWindow, 'News (0)'],
      [text.back],
    ]);
    const [targets] = menuFor(client, { nodeId: 'o1' }, options('moveIn:moveOpen:r'));
    targets![1]!.run();
    targets![0]!.run();
    expect(moves).toEqual([
      [['o1'], 'rg'],
      [['o1'], 'r'],
    ]);
  });

  it('back goes to the list it came from', () => {
    const chosen: Choosing[] = [];
    const { client } = moveClient(sample());
    const choose = (choosing: Choosing) =>
      menuFor(client, { nodeId: 'o1' }, { ...options(choosing), choose: (c) => chosen.push(c) })
        .flat()
        .find((i) => i.label === text.back)!
        .run();
    choose('moveIn:moveOpen:r');
    choose('moveIn:move:r');
    choose('moveOpen');
    choose('move');
    expect(chosen).toEqual(['moveOpen', 'move', 'move', undefined]);
  });

  it('a selection moves as a whole; "Find a target …" opens the search for it', () => {
    const { client, moves, found } = moveClient(sample(), ['o1', 'og']);
    const items = menuFor(client, { nodeId: 'o1' }, options('move')).flat();
    items.find((i) => i.label === 'Queue (0)')!.run();
    items.find((i) => i.label === t.linkMenu.find)!.run();
    expect(moves).toEqual([[['o1', 'og'], 'q']]);
    expect(found).toEqual([['o1', 'og']]);
    // A group goes into windows only: Read is a leaf then.
    expect(groupsOf(client, 'o1', 'moveOpen')[0]).toEqual(['Read (0)', 'P (0)']);
  });

  it('none for a window, a note, or a selection with one', () => {
    const tree = sample();
    tree.note('n', 'o');
    const { client } = moveClient(tree, ['o1', 'l']);
    expect(groupsOf(client, 'o1', 'move').flat()).not.toContain(t.linkMenu.find);
    expect(groupsOf(moveClient(tree).client, 'n', 'move').flat()).not.toContain(t.linkMenu.find);
  });
});

describe('"Queue ›" of a window worked tab by tab', () => {
  /** a is being read, b to e are saved, p is pinned; b opens next by the order. */
  function sample(fields: Record<string, number> = {}) {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('a', 'w', { chromeTabId: 1, readingMark: true });
    for (const id of ['b', 'c', 'd', 'e']) tree.tab(id, 'w', { queueOrder: fields[id] });
    tree.tab('p', 'w', { pinned: true });
    tree.window('off');
    tree.tab('x', 'off');
    tree.tab('y', 'off');
    return tree;
  }
  function client(tree: TestTree, selected: NodeId[] = []) {
    const sent: unknown[] = [];
    const stub = stubClient(tree.nodes, selected);
    (stub as { send: (m: unknown) => void }).send = (m) => sent.push(m);
    return { stub, sent };
  }
  const queueOf = (tree: TestTree, id: NodeId, selected: NodeId[] = []) =>
    labels(client(tree, selected).stub, id, 'queue');

  it('on the saved tabs that can wait, not on open or start tabs or while it is off', () => {
    const { stub } = client(sample());
    for (const id of ['b', 'c']) expect(labels(stub, id)).toContain(text.queue);
    for (const id of ['a', 'p', 'x', 'w']) expect(labels(stub, id)).not.toContain(text.queue);
    const archived = sample({ c: 1 });
    archived.nodes.set('w', { ...archived.nodes.get('w')!, archivedAt: 1 } as TreeNode);
    expect(labels(client(archived).stub, 'c')).not.toContain(text.queue);
    expect(labels(client(archived).stub, 'w')).not.toContain(text.clearQueue);
  });

  it('not in the queue: next (not for the one next anyway) or at its end', () => {
    expect(queueOf(sample(), 'c')).toEqual([text.openNext, text.addToQueue, text.back]);
    expect(queueOf(sample(), 'b')).toEqual([text.addToQueue, text.back]);
  });

  it('in the queue: only the moves that change something, and out of it', () => {
    const tree = sample({ c: 1, d: 2, e: 3 });
    expect(queueOf(tree, 'c')).toEqual([
      text.queueDown,
      text.queueToPlace,
      text.queueLast,
      text.leaveQueue,
      text.back,
    ]);
    expect(queueOf(tree, 'd')).toEqual([
      text.queueFirst,
      text.queueUp,
      text.queueDown,
      text.queueToPlace,
      text.queueLast,
      text.leaveQueue,
      text.back,
    ]);
    expect(queueOf(tree, 'e')).toEqual([
      text.queueFirst,
      text.queueUp,
      text.queueToPlace,
      text.leaveQueue,
      text.back,
    ]);
    expect(queueOf(sample({ c: 1 }), 'c')).toEqual([text.leaveQueue, text.back]);
  });

  it('each entry sends its move', () => {
    const { stub, sent } = client(sample({ c: 1, d: 2, e: 3 }));
    const asked: NodeId[] = [];
    stub.askQueuePlace = (id) => Promise.resolve(void asked.push(id));
    for (const item of menuFor(stub, { nodeId: 'd' }, options('queue')).flat().slice(0, -1)) {
      item.run();
    }
    expect(sent).toEqual(
      ['next', 'up', 'down', 'end', 'remove'].map((move) => ({
        type: 'queue',
        nodeIds: ['d'],
        move,
      })),
    );
    expect(asked).toEqual(['d']);
  });

  it('several selected tabs go together; those that cannot wait are left out', () => {
    const tree = sample({ c: 1 });
    const selected = ['a', 'b', 'd', 'x'];
    expect(labels(client(tree, selected).stub, 'b')).toContain(text.queue);
    expect(queueOf(tree, 'b', selected)).toEqual([text.openTheseNext, text.addToQueue, text.back]);
    expect(queueOf(tree, 'b', ['b', 'c'])).toEqual([
      text.openTheseNext,
      text.addToQueue,
      text.leaveQueue,
      text.back,
    ]);
    const { stub, sent } = client(tree, selected);
    menuFor(stub, { nodeId: 'b' }, options('queue'))[0]![0]!.run();
    expect(sent).toEqual([{ type: 'queue', nodeIds: ['b', 'd'], move: 'next' }]);
    expect(labels(client(tree, ['x', 'y']).stub, 'x')).not.toContain(text.queue);
  });

  it('"Clear queue" on the window, only while tabs wait in it', () => {
    expect(labels(client(sample()).stub, 'w')).not.toContain(text.clearQueue);
    const { stub, sent } = client(sample({ c: 1 }));
    menuFor(stub, { nodeId: 'w' }, options())
      .flat()
      .find((item) => item.label === text.clearQueue)
      ?.run();
    expect(sent).toEqual([{ type: 'clear-queue', nodeId: 'w' }]);
  });
});

describe('"Open with the window"', () => {
  function windows() {
    const tree = new TestTree();
    tree.window('w', { locked: true });
    tree.tab('a', 'w');
    tree.tab('b', 'w', { chromeTabId: 1, startTab: true });
    tree.tab('p', 'w', { pinned: true });
    tree.tab('pm', 'w', { pinned: true, startTab: true });
    tree.window('plain');
    tree.tab('x', 'plain', { startTab: true });
    tree.window('old', { nextOnClose: 'order', archivedAt: 1 });
    tree.tab('y', 'old');
    const sent: unknown[] = [];
    const client = stubClient(tree.nodes);
    (client as { send: (m: unknown) => void }).send = (m) => sent.push(m);
    return { tree, client, sent };
  }
  const run = (client: MenuClient, nodeId: string, label: string) =>
    menuFor(client, { nodeId }, options())
      .flat()
      .find((item) => item.label === label)
      ?.run();

  it('on tabs of a window whose tabs open one by one, to set and to take off', () => {
    const { client, sent } = windows();
    run(client, 'a', text.openWithWindow);
    run(client, 'b', text.notOpenWithWindow);
    expect(sent).toEqual([
      { type: 'set-start-tab', nodeIds: ['a'], on: true },
      { type: 'set-start-tab', nodeIds: ['b'], on: false },
    ]);
  });

  it('on a pinned tab too, for when it is unpinned', () => {
    const { client, sent } = windows();
    run(client, 'p', text.openWithWindow);
    run(client, 'pm', text.notOpenWithWindow);
    expect(sent).toEqual([
      { type: 'set-start-tab', nodeIds: ['p'], on: true },
      { type: 'set-start-tab', nodeIds: ['pm'], on: false },
    ]);
  });

  it('not in a window with neither mode, nor in the archive', () => {
    const { client } = windows();
    for (const id of ['x', 'y']) {
      expect(labels(client, id)).not.toContain(text.openWithWindow);
      expect(labels(client, id)).not.toContain(text.notOpenWithWindow);
    }
  });

  it('for several selected: sets it on all it can, or takes it off when all carry it', () => {
    const { tree, sent } = windows();
    const several = (...ids: string[]) => {
      const client = stubClient(tree.nodes, ids);
      (client as { send: (m: unknown) => void }).send = (m) => sent.push(m);
      return client;
    };
    run(several('a', 'b', 'p', 'x'), 'a', text.openWithWindow);
    run(several('b', 'pm'), 'b', text.notOpenWithWindow);
    expect(sent).toEqual([
      { type: 'set-start-tab', nodeIds: ['a', 'b', 'p'], on: true },
      { type: 'set-start-tab', nodeIds: ['b', 'pm'], on: false },
    ]);
  });

  it('the window says which tabs it opens with', () => {
    const { tree, client } = windows();
    tree.tab('m', 'w', { startTab: true });
    expect(labels(client, 'w')).toContain(text.openStartTabs);
    for (const id of ['p', 'pm']) Object.assign(tree.nodes.get(id)!, { pinned: false });
    expect(labels(client, 'w')).toContain(text.openStartTabs);
  });
});

describe('finding the duplicate tabs of windows', () => {
  function asked(nodeId: NodeId, selected: NodeId[] = []) {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('a', 'w');
    tree.window('v');
    tree.window('old', { archivedAt: 1 });
    tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 3 });
    const found: (readonly NodeId[])[] = [];
    const client = stubClient(tree.nodes, selected);
    Object.assign(client, { findDuplicates: (ids: readonly NodeId[]) => found.push(ids) });
    menuFor(client, { nodeId }, options())
      .flat()
      .find((item) => item.label === text.findDuplicates)
      ?.run();
    return found;
  }

  it('is offered for a window, not for a tab, an archived or a private window', () => {
    expect(asked('w')).toEqual([['w']]);
    for (const id of ['a', 'old', 'p']) expect(asked(id)).toEqual([]);
  });

  it('takes the selected windows together, without the archived and the private ones', () => {
    expect(asked('w', ['w', 'v', 'a', 'old', 'p'])).toEqual([['w', 'v']]);
  });
});
