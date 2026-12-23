import { describe, expect, it } from 'vitest';
import { createBackup, importBackup } from '../backup';
import { TreeSync, type BrowserWindow } from './sync';
import { listPrivacy } from './private-list';
import { Tree } from './tree';
import { ROOT_ID, type TabNode, type WindowNode, type ListId } from './types';
import { listId } from './test-tree';

let counter = 0;
const newSync = () => new TreeSync(Tree.empty(), { newId: () => `n${++counter}`, now: () => 0 });

/** A browser window whose tabs show the given pages (example.com/<page>). */
function win(id: number, pages: string[]): BrowserWindow {
  return {
    id,
    tabs: pages.map((page, i) => ({
      id: id * 100 + i,
      windowId: id,
      url: `https://example.com/${page}`,
      title: page,
      pinned: false,
      active: i === 0,
    })),
  };
}

/** Windows as `name[tabs]`, tabs as page names, open ones with their browser id. */
function shape(sync: TreeSync): string[] {
  return sync.tree.childrenOf(ROOT_ID).map((node) => {
    const window = node as WindowNode;
    const tabs = sync.tree
      .descendantsOf(window.id)
      .filter((n): n is TabNode => n.type === 'tab')
      .map((t) => `${t.title}${t.chromeTabId === null ? '°' : `#${t.chromeTabId}`}`);
    const label = window.name ?? '-';
    return `${label}${window.chromeWindowId === null ? '°' : `@${window.chromeWindowId}`}[${tabs.join(',')}]`;
  });
}

/** An export of saved windows: "Vacation" with a, b, d and "Rest" with x, y. */
function exported() {
  const source = newSync();
  source.reconcile([win(1, ['a', 'b', 'd']), win(2, ['x', 'y'])]);
  const [w1, w2] = source.tree.root.children;
  source.rename(w1!, 'Vacation');
  source.rename(w2!, 'Rest');
  return createBackup(source.tree.all());
}

describe('saved windows taking over open ones', () => {
  it('links an imported window to the open window with the same tabs', () => {
    const sync = newSync();
    sync.reconcile([win(5, ['a', 'b', 'c']), win(6, ['q'])]);
    sync.tree.takeChanges();

    const added = importBackup(sync.tree, exported(), () => `i${++counter}`);
    const { linked } = sync.adoptOpenWindows(added.windowIds, added.wasOpen);

    expect(linked).toBe(1);
    // "Vacation" took over window 5: a and b linked, d stays saved, c moved in; the old node
    // for window 5 is gone. Window 6 and "Rest" have nothing in common.
    expect(shape(sync)).toEqual(['-@6[q#600]', 'Vacation@5[a#500,b#501,d°,c#502]', 'Rest°[x°,y°]']);
    expect(sync.nodeOfTab(500)?.title).toBe('a');
  });

  it('keeps the name of the open window if the saved one has none', () => {
    const sync = newSync();
    sync.reconcile([win(5, ['x', 'y'])]);
    sync.rename(sync.tree.root.children[0]!, 'My name');
    const backup = exported();
    for (const node of backup.nodes) if (node.type === 'window') delete node.name;

    const added = importBackup(sync.tree, backup, () => `i${++counter}`);
    sync.adoptOpenWindows(added.windowIds);

    // The same tabs: the import only fills in, the open window keeps its name and place.
    expect(shape(sync)).toEqual(['My name@5[x#500,y#501]', '-°[a°,b°,d°]']);
  });

  it('keeps notes and stars of the open tabs', () => {
    const sync = newSync();
    sync.reconcile([win(5, ['a', 'b', 'c'])]);
    sync.tree.update<TabNode>(sync.nodeOfTab(500)!.id, { note: 'typed here', favoriteAt: 3 });
    sync.tree.update<TabNode>(sync.nodeOfTab(501)!.id, { note: 'another note' });
    const backup = exported();
    // The saved twin of b has a note of its own.
    for (const node of backup.nodes)
      if (node.type === 'tab' && node.title === 'b') node.note = 'saved note';

    const added = importBackup(sync.tree, backup, () => `i${++counter}`);
    sync.adoptOpenWindows(added.windowIds, added.wasOpen);

    const a = sync.nodeOfTab(500)!;
    expect(a.type === 'tab' && [a.note, a.favoriteAt]).toEqual(['typed here', 3]);
    // Two notes: neither goes; b stays as it was, next to its saved twin.
    const notes = [...sync.tree.all()].flatMap((n) => (n.type === 'tab' && n.note ? [n.note] : []));
    expect(notes.sort()).toEqual(['another note', 'saved note', 'typed here']);
  });

  it('keeps "Open with the window" of the open tab and of the saved one', () => {
    const sync = newSync();
    sync.reconcile([win(5, ['a', 'b', 'c'])]);
    sync.tree.update<TabNode>(sync.nodeOfTab(500)!.id, { startTab: true });
    const backup = exported();
    for (const node of backup.nodes)
      if (node.type === 'tab' && node.title === 'b') node.startTab = true;

    const added = importBackup(sync.tree, backup, () => `i${++counter}`);
    sync.adoptOpenWindows(added.windowIds, added.wasOpen);

    expect([500, 501, 502].map((id) => sync.nodeOfTab(id)?.startTab)).toEqual([
      true,
      true,
      undefined,
    ]);
  });

  it('undoes the takeover: the open window gets its node back', () => {
    const sync = newSync();
    sync.reconcile([win(5, ['a', 'b', 'c'])]);
    sync.tree.takeChanges();
    const before = shape(sync);

    const added = importBackup(sync.tree, exported(), () => `i${++counter}`);
    sync.adoptOpenWindows(added.windowIds);
    sync.undo(sync.tree.takeChanges().previous);

    expect(shape(sync)).toEqual(before);
    expect(sync.nodeOfTab(502)?.title).toBe('c');
    // Still linked: the browser can keep talking to the tree.
    sync.syncWindow(win(5, ['a', 'b', 'c']));
    expect(shape(sync)).toEqual(before);
  });

  it('does not take over windows that share too few tabs', () => {
    const sync = newSync();
    sync.reconcile([win(5, ['a', 'p', 'q', 'r'])]);

    const added = importBackup(sync.tree, exported(), () => `i${++counter}`);

    expect(sync.adoptOpenWindows(added.windowIds).linked).toBe(0);
  });

  it('takes over nothing when two saved windows match as well', () => {
    const sync = newSync();
    sync.reconcile([win(1, ['a', 'b', 'p']), win(2, ['a', 'b', 'q'])]);
    const saved = [...sync.tree.root.children];
    for (const id of saved) sync.saveWindow(id);
    for (const id of [1, 2]) sync.windowRemoved(id);
    sync.finishPendingClosings();
    sync.syncWindow(win(5, ['a', 'b']));

    expect(sync.adoptOpenWindows(saved).linked).toBe(0);
    expect(shape(sync)).toEqual(['-°[a°,b°,p°]', '-°[a°,b°,q°]', '-@5[a#500,b#501]']);
  });

  it('leaves an open window of a section marked "Open at start" in its section', () => {
    const sync = newSync();
    sync.reconcile([win(5, ['a', 'b', 'c'])]);
    sync.tree.insert({ id: 'morning', type: 'separator', openAtStart: true }, ROOT_ID, 0);
    const open = sync.tree.root.children[1]!;

    const added = importBackup(sync.tree, exported(), () => `i${++counter}`);

    // Taken over, it would leave the section and no longer open at start with it.
    expect(sync.adoptOpenWindows(added.windowIds).linked).toBe(0);
    const top = sync.tree.root.children;
    expect(top[top.indexOf('morning') + 1]).toBe(open);
    expect((sync.tree.require(open) as WindowNode).chromeWindowId).toBe(5);
  });

  describe('as the menu action does, by the same rule as the start', () => {
    /**
     * Saved windows: "Vacation" (a, b, c, d), "Work" (a, x), "Empty" (new tab page, y), and
     * the `open` windows, open since the start (a window that opens later may take a saved
     * one by itself).
     */
    function saved(...open: BrowserWindow[]) {
      const sync = newSync();
      sync.reconcile([win(1, ['a', 'b', 'c', 'd']), win(2, ['a', 'x']), win(3, ['y']), ...open]);
      const [w1, w2, w3] = sync.tree.root.children;
      sync.rename(w1!, 'Vacation');
      sync.rename(w2!, 'Work');
      sync.rename(w3!, 'Empty');
      for (const id of [w1!, w2!, w3!]) sync.saveWindow(id);
      for (const id of [1, 2, 3]) sync.windowRemoved(id);
      sync.finishPendingClosings();
      // "Empty" also had a new tab page.
      sync.tree.insert(
        {
          id: 'newtab',
          type: 'tab',
          chromeTabId: null,
          url: 'chrome://newtab/',
          title: 'New Tab',
          pinned: false,
          active: false,
        },
        w3!,
      );
      return sync;
    }
    const savedIds = (sync: TreeSync) =>
      sync.tree
        .childrenOf(ROOT_ID)
        .flatMap((n) => (n.type === 'window' && n.chromeWindowId === null ? [n.id] : []));

    it('links an open window that has most pages of a saved window', () => {
      const sync = saved(win(7, ['a', 'b', 'c']));

      expect(sync.adoptOpenWindows(savedIds(sync))).toEqual({ linked: 1, unclear: 0 });
      expect(shape(sync)).toEqual([
        'Vacation@7[a#700,b#701,c#702,d°]',
        'Work°[a°,x°]',
        'Empty°[y°,New Tab°]',
      ]);
    });

    it('does not link a single open tab of a larger saved window, and counts it as unclear', () => {
      const sync = saved(win(7, ['c']));

      expect(sync.adoptOpenWindows(savedIds(sync))).toEqual({ linked: 0, unclear: 1 });
      expect(shape(sync).slice(0, 2)).toEqual(['Vacation°[a°,b°,c°,d°]', 'Work°[a°,x°]']);
      expect(shape(sync).at(-1)).toBe('-@7[c#700]');
    });

    it('a new window with two pages of a saved favorite window of nine is not linked to it', () => {
      const sync = newSync();
      const pages = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9'];
      sync.reconcile([win(1, pages), win(7, ['f2', 'f7'])]);
      const favorites = sync.tree.root.children[0]!;
      sync.setFavorite([favorites], true);
      sync.windowRemoved(1);
      sync.finishPendingClosings();

      expect(sync.adoptOpenWindows([favorites])).toEqual({ linked: 0, unclear: 1 });
      expect(shape(sync)).toEqual([
        `-°[${pages.map((p) => `${p}°`).join(',')}]`,
        '-@7[f2#700,f7#701]',
      ]);
    });

    describe('a saved window that was only partly open', () => {
      const pages = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9'];
      /** "Reading": ten tabs, seven closed and kept, then the window saved and closed. */
      function reading(...open: BrowserWindow[]) {
        const sync = newSync();
        sync.reconcile([win(1, pages), ...open]);
        const node = sync.tree.root.children[0]!;
        sync.rename(node, 'Reading');
        for (const i of [3, 4, 5, 6, 7, 8, 9]) sync.saveTab(sync.nodeOfTab(100 + i)!.id);
        sync.saveWindow(node);
        sync.windowRemoved(1);
        sync.finishPendingClosings();
        return { sync, node };
      }

      const half = { lastOpenRule: 'half' } as const;

      it('is linked to a window of the tabs that were open when it closed', () => {
        const { sync, node } = reading(win(7, ['r0', 'r1', 'r2']));

        expect(sync.adoptOpenWindows([node], new Set(), half)).toEqual({ linked: 1, unclear: 0 });
        expect(shape(sync)).toEqual([
          `Reading@7[r0#700,r1#701,r2#702,${pages
            .slice(3)
            .map((p) => `${p}°`)
            .join(',')}]`,
        ]);
      });

      it('not to a window of two of its tabs that were not open', () => {
        const { sync, node } = reading(win(7, ['r4', 'r8']));

        expect(sync.adoptOpenWindows([node], new Set(), half)).toEqual({ linked: 0, unclear: 1 });
        expect(shape(sync).at(-1)).toBe('-@7[r4#700,r8#701]');
      });

      it('by its one open page only when the user asks for the link', () => {
        const one = () => {
          const sync = newSync();
          sync.reconcile([win(1, pages), win(7, ['r0'])]);
          const node = sync.tree.root.children[0]!;
          sync.rename(node, 'Reading');
          for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9]) sync.saveTab(sync.nodeOfTab(100 + i)!.id);
          sync.saveWindow(node);
          sync.windowRemoved(1);
          sync.finishPendingClosings();
          return { sync, node };
        };
        const asked = one();
        expect(asked.sync.adoptOpenWindows([asked.node], new Set(), half).linked).toBe(1);
        // Not asked for (a start, a new window, and by default): one page proves nothing.
        for (const options of [{ lastOpenRule: 'two' }, { lastOpenRule: 'exact' }, {}] as const) {
          const notAsked = one();
          expect(notAsked.sync.adoptOpenWindows([notAsked.node], new Set(), options).linked).toBe(
            0,
          );
        }
      });
    });

    it('takes the window with the most tabs in common first, then the more specific one', () => {
      const sync = saved(win(7, ['a', 'b']), win(8, ['a']));

      expect(sync.adoptOpenWindows(savedIds(sync))).toEqual({ linked: 2, unclear: 0 });

      // Window 7 has two tabs in common with "Vacation"; window 8 only "a", and "Work" is
      // the more specific match for it (half of its tabs, not a quarter).
      expect(shape(sync)).toEqual([
        'Vacation@7[a#700,b#701,c°,d°]',
        'Work@8[a#800,x°]',
        'Empty°[y°,New Tab°]',
      ]);
    });

    it('leaves open windows alone that belong to the tree already', () => {
      const sync = saved();
      // "Webcomics" is open and named; it shares one page with the saved "Work" (a).
      sync.syncWindow(win(7, ['w1', 'w2', 'a']));
      sync.rename(sync.tree.childrenOf(ROOT_ID).at(-1)!.id, 'Webcomics');
      // An unnamed open window that holds a saved tab is a tree window, too.
      sync.syncWindow(win(8, ['c', 'q']));
      const eight = sync.tree.childrenOf(ROOT_ID).at(-1)!.id;
      sync.saveTab(sync.nodeOfTab(801)!.id);

      expect(sync.adoptOpenWindows(savedIds(sync))).toEqual({ linked: 0, unclear: 0 });
      expect(shape(sync).slice(-2)).toEqual(['Webcomics@7[w1#700,w2#701,a#702]', '-@8[c#800,q°]']);
      expect(sync.tree.get(eight)).toBeDefined();
    });

    it('ignores new tab pages and windows that match nothing', () => {
      const sync = saved();
      sync.syncWindow({
        ...win(7, ['z']),
        tabs: [{ ...win(7, ['z']).tabs[0]!, url: 'chrome://newtab/' }],
      });
      sync.syncWindow(win(8, ['q']));

      expect(sync.adoptOpenWindows(savedIds(sync))).toEqual({ linked: 0, unclear: 0 });
    });
  });

  describe('starting over', () => {
    it('deletes everything; open windows come back as new entries, undo restores all', () => {
      const sync = newSync();
      sync.reconcile([win(5, ['a', 'b']), win(6, ['c'])]);
      sync.rename(sync.tree.root.children[0]!, 'Named');
      sync.saveWindow(sync.tree.root.children[1]!);
      sync.windowRemoved(6);
      sync.finishPendingClosings();
      sync.tree.takeChanges();
      const before = shape(sync);

      sync.clearAll();
      sync.reconcile([win(5, ['a', 'b'])]);
      expect(shape(sync)).toEqual(['-@5[a#500,b#501]']);

      sync.undo(sync.tree.takeChanges().previous);
      sync.reconcile([win(5, ['a', 'b'])]);
      expect(shape(sync)).toEqual(before);
    });
  });

  describe('never across a private list', () => {
    /** Lists: "main" and "work" normal, "secret" a private list that opens normally. */
    const withLists = (newWindows: ListId) =>
      new TreeSync(Tree.empty(), {
        newId: () => `n${++counter}`,
        now: () => 0,
        listForNewWindow: () => newWindows,
        privacy: listPrivacy(() => [{ id: listId('secret'), name: 'Secret', private: true }]),
      });
    const importInto = (sync: TreeSync, list: ListId) =>
      importBackup(
        sync.tree,
        exported(),
        () => `i${++counter}`,
        () => list,
      );

    it("a saved window in a normal list does not take a private list's open window", () => {
      const sync = withLists(listId('secret'));
      sync.reconcile([win(5, ['a', 'b', 'c'])]);

      const added = importInto(sync, listId('main'));

      expect(sync.adoptOpenWindows(added.windowIds, added.wasOpen).linked).toBe(0);
      // The open tabs stay in the private list; nothing of them reaches "main".
      const open = sync.tree
        .childrenOf(ROOT_ID)
        .find((n) => n.type === 'window' && n.chromeWindowId === 5)!;
      expect(open.listId).toBe('secret');
      expect(sync.tree.descendantsOf(open.id).map((n) => (n as TabNode).title)).toEqual([
        'a',
        'b',
        'c',
      ]);
    });

    it("a private list's saved window does not take a normal list's open window", () => {
      const sync = withLists(listId('main'));
      sync.reconcile([win(5, ['a', 'b', 'c'])]);

      const added = importInto(sync, listId('secret'));

      expect(sync.adoptOpenWindows(added.windowIds, added.wasOpen).linked).toBe(0);
    });

    it('still links within the same private list, and between normal lists', () => {
      const own = withLists(listId('secret'));
      own.reconcile([win(5, ['a', 'b', 'c'])]);
      expect(own.adoptOpenWindows(importInto(own, listId('secret')).windowIds).linked).toBe(1);

      const normal = withLists(listId('main'));
      normal.reconcile([win(5, ['a', 'b', 'c'])]);
      expect(normal.adoptOpenWindows(importInto(normal, listId('work')).windowIds).linked).toBe(1);
    });
  });

  it('lets an imported window take over an identical open window at its own place', () => {
    const sync = newSync();
    // Open, unnamed, all tabs open: exactly "Rest" from the export.
    sync.reconcile([win(5, ['x', 'y'])]);

    const added = importBackup(sync.tree, exported(), () => `i${++counter}`);
    sync.adoptOpenWindows(added.windowIds, added.wasOpen);

    // "Rest" keeps its place from the export (after "Vacation"), not the open window's.
    expect(added.merged).toBe(0);
    expect(shape(sync)).toEqual(['Vacation°[a°,b°,d°]', 'Rest@5[x#500,y#501]']);
  });
});
