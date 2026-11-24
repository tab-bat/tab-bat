import { describe, expect, it } from 'vitest';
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

  it('can be undone', () => {
    const { sync } = setup();
    openOneByOne(sync, ['a', 'b', 'c', 'd']);

    sync.undo(sync.tree.takeChanges().previous);

    expect(shape(sync)).toEqual(['Vacation°[a°,b°,c°,d°]']);
  });
});
