import { describe, expect, it, vi } from 'vitest';
import { TreeSync, type BrowserTab, type BrowserWindow } from './sync';
import { Tree } from './tree';
import { ROOT_ID, type TabNode, type WindowNode } from './types';

/** A browser tab showing example.com/<page>. */
function tab(
  id: number,
  windowId: number,
  page: string,
  extra: Partial<BrowserTab> = {},
): BrowserTab {
  return {
    id,
    windowId,
    url: `https://example.com/${page}`,
    title: page,
    pinned: false,
    active: false,
    ...extra,
  };
}

function setup() {
  const clock = { now: 0 };
  let counter = 0;
  const sync = new TreeSync(Tree.empty(), { newId: () => `n${++counter}`, now: () => clock.now });
  // A saved window "Vacation" with a, b, c, d, made from a window that was open.
  sync.reconcile([{ id: 1, tabs: ['a', 'b', 'c', 'd'].map((p, i) => tab(10 + i, 1, p)) }]);
  const saved = sync.tree.root.children[0]!;
  sync.rename(saved, 'Vacation');
  sync.saveWindow(saved);
  sync.windowRemoved(1);
  sync.finishPendingClosings();
  sync.tree.takeChanges();
  return { sync, clock, saved };
}

function shape(sync: TreeSync): string[] {
  return sync.tree.childrenOf(ROOT_ID).map((node) => {
    const w = node as WindowNode;
    const tabs = sync.tree
      .descendantsOf(w.id)
      .filter((n): n is TabNode => n.type === 'tab')
      .map((t) => `${t.title}${t.chromeTabId === null ? '°' : ''}`);
    return `${w.name ?? '-'}${w.chromeWindowId === null ? '°' : ''}[${tabs.join(',')}]`;
  });
}

/** Another program opens window 7 with these pages, one tab after the other. */
function openOneByOne(sync: TreeSync, pages: string[]) {
  const tabs: BrowserTab[] = [];
  for (const [i, page] of pages.entries()) {
    tabs.push(tab(70 + i, 7, page));
    const window: BrowserWindow = { id: 7, tabs: [...tabs] };
    sync.syncWindow(window);
  }
}

describe('windows and tabs opened by another program', () => {
  it('a new window takes on the saved window with the same tabs', () => {
    const { sync, saved } = setup();

    openOneByOne(sync, ['a', 'b', 'c', 'd']);

    expect(shape(sync)).toEqual(['Vacation[a,b,c,d]']);
    expect(sync.tree.root.children).toEqual([saved]);
    expect(sync.takeAdopted()).toEqual([saved]);
  });

  it('a new window that is only partly the saved one still takes it on', () => {
    const { sync } = setup();

    openOneByOne(sync, ['a', 'b', 'x']);

    expect(shape(sync)).toEqual(['Vacation[a,b,c°,d°,x]']);
  });

  describe('a saved window that was only partly open', () => {
    /** "Reading" (r0 to r5) beside "Vacation", with only the pages `open` open when it closed. */
    function partly(open: string[]) {
      const { sync } = setup();
      const pages = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5'];
      sync.reconcile([{ id: 2, tabs: pages.map((p, i) => tab(20 + i, 2, p)) }]);
      const reading = sync.tree.root.children.at(-1)!;
      sync.rename(reading, 'Reading');
      for (const [i, p] of pages.entries()) {
        if (!open.includes(p)) sync.saveTab(sync.nodeOfTab(20 + i)!.id);
      }
      sync.saveWindow(reading);
      sync.windowRemoved(2);
      sync.finishPendingClosings();
      return sync;
    }
    const saved = 'Reading°[r0°,r1°,r2°,r3°,r4°,r5°]';

    it('is taken on by a window of just its open tabs, two or more', () => {
      const sync = partly(['r0', 'r1']);

      // The browser brings that window back from its history.
      openOneByOne(sync, ['r0', 'r1']);

      expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]', 'Reading[r0,r1,r2°,r3°,r4°,r5°]']);
    });

    it('not by a new window that goes to its one open page', () => {
      const sync = partly(['r0']);
      const newTab = tab(70, 7, 'x', { url: 'chrome://newtab/' });
      sync.syncWindow({ id: 7, tabs: [newTab] });
      sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'r0')] });

      expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]', saved, '-[r0]']);
    });

    it('not by a window of one of its two open pages', () => {
      const sync = partly(['r0', 'r1']);

      openOneByOne(sync, ['r0']);

      expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]', saved, '-[r0]']);
    });

    it('reopened as a whole by another program, its saved tabs link as they come', () => {
      const sync = partly(['r0', 'r1']);

      // r2 was not open at close: the program brings more than the browser's history would.
      openOneByOne(sync, ['r2', 'r3', 'r0', 'r1', 'r4', 'r5']);

      expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]', 'Reading[r2,r3,r0,r1,r4,r5]']);
    });

    it('not by a window of its open pages and another one', () => {
      const sync = partly(['r0']);

      openOneByOne(sync, ['x', 'r0']);

      expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]', saved, '-[x,r0]']);
    });
  });

  it('a new window showing only blank pages is not compared with the saved windows', () => {
    const { sync } = setup();
    const adopt = vi.spyOn(sync, 'adoptOpenWindows');

    sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'x', { url: 'chrome://newtab/' })] });
    expect(adopt).not.toHaveBeenCalled();
    sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'q')] });
    expect(adopt).toHaveBeenCalledTimes(1);
  });

  it('later tabs of that window link to the saved ones', () => {
    const { sync } = setup();
    openOneByOne(sync, ['a', 'b']);

    sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'a'), tab(71, 7, 'b'), tab(72, 7, 'c')] });

    expect(shape(sync)).toEqual(['Vacation[a,b,c,d°]']);
  });

  it('a tab that gets its address only after opening still links to the saved one', () => {
    const { sync } = setup();
    openOneByOne(sync, ['a', 'b']);

    sync.syncWindow({
      id: 7,
      tabs: [tab(70, 7, 'a'), tab(71, 7, 'b'), tab(72, 7, 'blank', { url: 'about:blank' })],
    });
    expect(shape(sync)).toEqual(['Vacation[a,b,c°,d°,blank]']);
    sync.tabUpdated(tab(72, 7, 'd'));

    expect(shape(sync)).toEqual(['Vacation[a,b,c°,d]']);
  });

  it('leaves windows alone once they are older than a few seconds', () => {
    const { sync, clock } = setup();
    sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'x')] });

    clock.now = 60_000;
    sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'x'), tab(71, 7, 'a'), tab(72, 7, 'b')] });

    expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]', '-[x,a,b]']);
  });

  it('does not touch windows that were open at the start', () => {
    const { sync } = setup();

    sync.reconcile([{ id: 7, tabs: [tab(70, 7, 'a'), tab(71, 7, 'b')] }]);
    sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'a'), tab(71, 7, 'b'), tab(72, 7, 'c')] });

    expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]', '-[a,b,c]']);
  });

  it('the other saved tabs of a taken-on window stop catching tabs once the window is not new', () => {
    const { sync, clock } = setup();
    openOneByOne(sync, ['a', 'b']);
    clock.now = 60_000;
    sync.syncWindow({ id: 7, tabs: [tab(70, 7, 'a'), tab(71, 7, 'b'), tab(72, 7, 'c')] });
    expect(shape(sync)).toEqual(['Vacation[a,b,c°,d°,c]']);
  });

  it('a new window with only a new tab leaves a saved window with only a new tab saved', () => {
    const clock = { now: 0 };
    let counter = 0;
    const sync = new TreeSync(Tree.empty(), { newId: () => `n${++counter}`, now: () => clock.now });
    const newTab = (id: number, windowId: number) =>
      tab(id, windowId, 'New tab', { url: 'chrome://newtab/' });
    sync.reconcile([{ id: 1, tabs: [newTab(10, 1)] }]);
    const scratch = sync.tree.root.children[0]!;
    sync.rename(scratch, 'Scratch');
    sync.saveWindow(scratch);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    clock.now = 60_000;

    sync.syncWindow({ id: 2, tabs: [newTab(20, 2)] });

    expect(shape(sync)).toEqual(['Scratch°[New tab°]', '-[New tab]']);
    expect(sync.takeAdopted()).toEqual([]);
  });

  it('can be undone', () => {
    const { sync } = setup();
    openOneByOne(sync, ['a', 'b', 'c', 'd']);

    sync.undo(sync.tree.takeChanges().previous);

    expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]']);
  });
});

describe('a tab opened by hand never takes a saved entry', () => {
  /** An open window 1 with tab a and a saved entry "later" kept in it. */
  function withSavedEntry() {
    const clock = { now: 0 };
    let counter = 0;
    const sync = new TreeSync(Tree.empty(), { newId: () => `n${++counter}`, now: () => clock.now });
    sync.reconcile([{ id: 1, tabs: [tab(10, 1, 'a'), tab(11, 1, 'later')] }]);
    const later = sync.nodeOfTab(11)!.id;
    sync.saveTab(later);
    clock.now = 60_000;
    return { sync, clock, later };
  }

  it('the same address opened by hand is a tab of its own; closing it keeps the entry', () => {
    const { sync, later } = withSavedEntry();
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, 'a'), tab(12, 1, 'later')] });
    expect(sync.nodeOfTab(12)?.id).not.toBe(later);
    sync.tabRemoved(12);
    expect(sync.tree.get(later)).toMatchObject({
      chromeTabId: null,
      url: 'https://example.com/later',
    });
  });

  it('also when the browser reports its address only later', () => {
    const { sync, later } = withSavedEntry();
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, 'a'), tab(12, 1, 'new', { url: 'about:blank' })] });
    sync.tabUpdated(tab(12, 1, 'later'));
    expect(sync.nodeOfTab(12)?.id).not.toBe(later);
    sync.tabRemoved(12);
    expect(sync.tree.get(later)).toMatchObject({ chromeTabId: null });
  });

  it('a tab Tab-Bat opens for the entry takes it, also with its address late', () => {
    const { sync, later } = withSavedEntry();
    sync.expectTab(later);
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, 'a'), tab(12, 1, 'new', { url: 'about:blank' })] });
    sync.tabUpdated(tab(12, 1, 'later'));
    expect(sync.nodeOfTab(12)?.id).toBe(later);
  });

  /** "Project" of a to h, saved and closed: the first `open` pages were open at close. */
  function closedProject(open: number) {
    const clock = { now: 0 };
    let counter = 0;
    const sync = new TreeSync(Tree.empty(), { newId: () => `n${++counter}`, now: () => clock.now });
    const pages = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    sync.reconcile([{ id: 1, tabs: pages.map((p, i) => tab(10 + i, 1, p)) }]);
    const project = sync.tree.root.children[0]!;
    sync.rename(project, 'Project');
    for (let i = open; i < pages.length; i++) sync.saveTab(sync.nodeOfTab(10 + i)!.id);
    const entry = (page: string) =>
      sync.tree.descendantsOf(project).find((n) => n.type === 'tab' && n.title === page)!.id;
    sync.saveWindow(project);
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    clock.now = 60_000;
    return { sync, clock, project, entry };
  }

  /** Window 5 shows `shown`; 5 s later the user opens a tab at `page`, and closes it. */
  function openByHandAfter(sync: TreeSync, clock: { now: number }, shown: string[], page: string) {
    const tabs = shown.map((p, i) => tab(50 + i, 5, p));
    sync.syncWindow({ id: 5, tabs });
    clock.now += 5_000;
    const byHand = tab(59, 5, page);
    sync.syncWindow({ id: 5, tabs: [...tabs, byHand] });
    const took = sync.nodeOfTab(59)?.id;
    sync.tabRemoved(59);
    return took;
  }

  it('nor in a window found again by just the tabs open when it closed', () => {
    // a and b were open when it closed, c to h are saved (read later).
    const { sync, clock, project, entry } = closedProject(2);
    const took = openByHandAfter(sync, clock, ['a', 'b'], 'c');
    expect(sync.tree.get(project)).toMatchObject({ chromeWindowId: 5 });
    expect(took).not.toBe(entry('c'));
    expect(sync.tree.get(entry('c'))).toMatchObject({
      chromeTabId: null,
      url: 'https://example.com/c',
    });
  });

  it('nor in one found again by all its tabs, with half of them open at close', () => {
    // a to d were open when it closed: four of eight, enough to be found by all its tabs.
    const { sync, clock, project, entry } = closedProject(4);
    const took = openByHandAfter(sync, clock, ['a', 'b', 'c', 'd'], 'e');
    expect(sync.tree.get(project)).toMatchObject({ chromeWindowId: 5 });
    expect(took).not.toBe(entry('e'));
    expect(sync.tree.get(entry('e'))).toMatchObject({
      chromeTabId: null,
      url: 'https://example.com/e',
    });
  });

  it('while the browser still brings the tabs open at close, only those are on the way', () => {
    // a to e were open when it closed; the browser has shown a to d so far.
    const { sync, clock, project, entry } = closedProject(5);
    expect(openByHandAfter(sync, clock, ['a', 'b', 'c', 'd'], 'f')).not.toBe(entry('f'));
    expect(sync.tree.get(entry('f'))).toMatchObject({ chromeTabId: null });
    // e, the last one open at close, comes and takes its entry.
    const shown = ['a', 'b', 'c', 'd'].map((p, i) => tab(50 + i, 5, p));
    sync.syncWindow({ id: 5, tabs: [...shown, tab(55, 5, 'e')] });
    expect(sync.nodeOfTab(55)?.id).toBe(entry('e'));
    expect(sync.tree.get(project)).toMatchObject({ chromeWindowId: 5 });
  });

  it('only for a short while after Tab-Bat began to open it', () => {
    const { sync, clock, later } = withSavedEntry();
    sync.expectTab(later);
    clock.now += 60_000;
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, 'a'), tab(12, 1, 'later')] });
    expect(sync.nodeOfTab(12)?.id).not.toBe(later);
  });
});
