import { describe, expect, it } from 'vitest';
import { listPrivacy } from './private-list';
import {
  REOPEN_MS,
  pairReopened,
  Reopened,
  samePlace,
  type ClosedWindow,
  type Closing,
} from './reopened';
import { HOLD_SETTLE_MS, TreeSync, type BrowserTab, type BrowserWindow } from './sync';
import { listId } from './test-tree';
import { Tree } from './tree';
import { MAIN_LIST, ROOT_ID, type TabNode, type WindowNode } from './types';

const url = (page: string) => `https://example.com/${page}`;
const PLACE = { left: 100, top: 80, width: 900, height: 700 };
const VAULT = listId('vault');

describe('what a tab showed before its page loaded', () => {
  const page = { url: url('a'), title: 'Page a' };
  const told = (...tabs: Parameters<Reopened['tabUpdated']>[0][]) => {
    const reopened = new Reopened(() => 0);
    reopened.tabCreated({ id: 1, ...tabs[0] });
    for (const tab of tabs.slice(1)) reopened.tabUpdated({ id: 1, ...tab });
    return reopened.broughtBack(1, page);
  };

  it('Chrome: its address at once is proof; one going there has none yet', () => {
    expect(told({ url: url('a'), title: 'Page a', status: 'loading' })).toBe(true);
    expect(told({ url: '', title: '', status: 'loading' })).toBe(false);
    expect(told({ url: '', status: 'loading' }, { url: url('a'), status: 'loading' })).toBe(false);
    expect(told({ url: 'chrome://newtab/', status: 'loading' })).toBe(false);
    expect(told({ url: url('a'), discarded: true })).toBe(false);
  });

  it('Firefox: the title of the page without an address is proof', () => {
    const created = { url: 'about:blank', title: 'New Tab', status: 'complete' };
    const titled = { url: 'about:blank', title: 'Page a', status: 'complete' };
    expect(told(created, titled)).toBe(true);
    expect(told(created, titled, { url: url('a'), title: 'example.com/a' })).toBe(true);
    // The pinned one, told of twice.
    const reopened = new Reopened(() => 0);
    reopened.tabCreated({ id: 1, ...created });
    reopened.tabCreated({ id: 1, ...titled });
    expect(reopened.broughtBack(1, page)).toBe(true);
    // By hand: the title comes with the page.
    expect(told(created, { ...created, status: 'loading' }, { ...titled, url: url('a') })).toBe(
      false,
    );
    expect(told(created, { ...titled, title: 'Page b' })).toBe(false);
  });

  it('Firefox: a title that is only the address is none', () => {
    const bare = { url: url('a'), title: 'example.com/a' };
    const reopened = new Reopened(() => 0);
    reopened.tabCreated({ id: 1, url: 'about:blank', title: bare.title, status: 'complete' });
    expect(reopened.broughtBack(1, bare)).toBe(false);
  });

  it('only of a tab that came a moment ago', () => {
    let now = 0;
    const reopened = new Reopened(() => now);
    reopened.tabUpdated({ id: 2, url: 'about:blank', title: 'Page a', status: 'complete' });
    expect(reopened.broughtBack(2, page)).toBe(false);
    reopened.tabCreated({ id: 1, url: url('a') });
    now = 15_001;
    expect(reopened.broughtBack(1, page)).toBe(false);
  });
});

describe('the windows closed lately', () => {
  const closing = (nodeId: string, at: number): Closing => ({ nodeId, at, count: 1 });
  const nodes = (reopened: Reopened) => reopened.closings().map((c) => c.nodeId);

  it('are forgotten after a while, also when read again', () => {
    let now = 0;
    const reopened = new Reopened(() => now);
    reopened.windowClosed(1, closing('a', 0));
    now = REOPEN_MS;
    expect(nodes(reopened)).toEqual(['a']);
    const woken = new Reopened(() => now);
    woken.windowClosed(2, closing('b', now));
    woken.restore(reopened.closedLately());
    expect(nodes(woken)).toEqual(['a', 'b']);
    now++;
    expect(nodes(woken)).toEqual(['b']);
    woken.windowClosed(3, closing('c', now));
    expect(woken.closedLately().map(([id]) => id)).toEqual([2, 3]);
  });

  it('a damaged memory is none', () => {
    const reopened = new Reopened(() => 0);
    const damaged = [1, [1], ['a', closing('a', 0)], [2, { nodeId: 'a', at: 'x', count: 1 }]];
    for (const kept of [
      undefined,
      'x',
      damaged,
      [
        [3, { nodeId: 'a', at: 0 }],
        [4, null],
      ],
    ]) {
      reopened.restore(kept);
    }
    expect(reopened.closedLately()).toEqual([]);
  });
});

describe('samePlace', () => {
  it('the same bounds, or the same state and screen when maximized; unknown is not', () => {
    const normal = { state: 'normal' as const, bounds: PLACE };
    expect(samePlace(normal, normal)).toBe(true);
    expect(samePlace(normal, { ...normal, bounds: { ...PLACE, left: 102 } })).toBe(true);
    expect(samePlace(normal, { ...normal, bounds: { ...PLACE, left: 110 } })).toBe(false);
    expect(samePlace(normal, { state: 'normal' })).toBe(false);
    const large = { state: 'maximized' as const, maximizedBounds: PLACE };
    expect(samePlace(large, { ...large, bounds: { ...PLACE, top: 0 } })).toBe(true);
    expect(samePlace(large, normal)).toBe(false);
    const second = { ...large, maximizedBounds: { ...PLACE, left: 2000 } };
    expect(samePlace(large, second)).toBe(false);
    expect(samePlace({ bounds: PLACE }, { bounds: PLACE })).toBe(false);
  });
});

describe('pairReopened', () => {
  const open = { url: url('a'), pinned: false, state: 'normal' as const, bounds: PLACE };
  const closed = (key: string, extra: Partial<ClosedWindow<string>> = {}) => ({
    key,
    count: extra.tabs?.length ?? 1,
    tabs: [{ url: url('a'), title: 'Page a', pinned: false }],
    state: 'normal' as const,
    bounds: PLACE,
    lately: true,
    takes: true,
    ...extra,
  });
  const saved = (...windows: ClosedWindow<string>[]) =>
    pairReopened(open, windows, () => true).saved;

  it('takes the one that fits in everything', () => {
    expect(saved(closed('w'))).toBe('w');
    expect(pairReopened(open, [closed('w')], () => false).saved).toBeUndefined();
    expect(saved(closed('w', { lately: false }))).toBeUndefined();
    expect(saved(closed('w', { bounds: { ...PLACE, top: 90 } }))).toBeUndefined();
    const pinned = [{ url: url('a'), title: 'Page a', pinned: true }];
    expect(saved(closed('w', { tabs: pinned }))).toBeUndefined();
    expect(
      pairReopened({ ...open, url: 'about:blank' }, [closed('w')], () => true).saved,
    ).toBeUndefined();
  });

  it('none when two fit, also when the other one could not take it', () => {
    expect(saved(closed('w'), closed('x'))).toBeUndefined();
    expect(saved(closed('w'), closed('x', { takes: false }))).toBeUndefined();
    expect(saved(closed('w'), closed('x', { takes: false, lately: 'unknown' }))).toBeUndefined();
    expect(saved(closed('w'), closed('x', { lately: false }))).toBe('w');
  });

  it('says when a window with more tabs may be coming', () => {
    const tabs = ['a', 'b'].map((p) => ({ url: url(p), title: p, pinned: false }));
    expect(
      pairReopened(open, [closed('w'), closed('x', { tabs, lately: false })], () => true),
    ).toEqual({ saved: 'w', maybeMore: true });
  });
});

/** A saved window "Trip" of b, a, c, of which only a was open when it closed a moment ago. */
function setup() {
  const clock = { now: 1000 };
  const reopened = new Reopened(() => clock.now);
  const lookAgain: number[] = [];
  const closingFirst: string[] = [];
  let counter = 0;
  const sync = new TreeSync(Tree.empty(), {
    newId: () => `new${++counter}`,
    now: () => clock.now,
    reopened,
    onHeldBack: (id) => lookAgain.push(id),
    onReopenedClosing: (nodeId) => closingFirst.push(nodeId),
    privacy: listPrivacy(() => [
      { id: MAIN_LIST, name: 'Main' },
      { id: VAULT, name: 'Vault', private: true },
    ]),
  });
  /** A saved window whose tabs `open` are open in a browser window, then closed. */
  const closes = (
    id: string,
    pages: string[],
    open: string[],
    {
      list = MAIN_LIST,
      name = id,
      at = PLACE,
    }: { list?: string; name?: string; at?: typeof PLACE } = {},
  ) => {
    const windowId = 100 + ++counter;
    const tabs = open.map((page, i) => browserTab(windowId * 10 + i, windowId, page));
    opensSaved(id, pages, list, name);
    sync.linkWindow(id, windowId);
    open.forEach((page, i) => sync.linkTab(`${id}-${page}`, tabs[i]!));
    sync.syncWindow({ id: windowId, tabs, state: 'normal', bounds: at });
    for (const tab of tabs) sync.tabRemoved(tab.id, { isWindowClosing: true });
    sync.windowRemoved(windowId);
  };
  const opensSaved = (id: string, pages: string[], list: string, name: string) => {
    sync.tree.insert(
      {
        id: id,
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: listId(list),
        ...(name ? { name } : {}),
      },
      ROOT_ID,
    );
    for (const page of pages) {
      sync.tree.insert(
        {
          id: `${id}-${page}`,
          type: 'tab',
          chromeTabId: null,
          url: url(page),
          title: `Page ${page}`,
          pinned: false,
          active: false,
        },
        id,
      );
    }
  };
  const finish = () => {
    clock.now += 3000;
    sync.finishPendingClosings(2000);
  };
  /** The browser brings a window back, as Chrome tells of it, or opens it by hand. */
  const comes = (
    pages: string[],
    {
      byHand = false,
      old = false,
      at = PLACE,
      more = {},
    }: { byHand?: boolean; old?: boolean; at?: typeof PLACE; more?: Partial<BrowserWindow> } = {},
  ) => {
    const tabs: BrowserTab[] = [];
    if (!old) reopened.windowCreated(7);
    pages.forEach((page, i) => {
      tabs.push(browserTab(70 + i, 7, page));
      reopened.tabCreated({ id: 70 + i, url: byHand ? '' : url(page), status: 'loading' });
      sync.syncWindow({ id: 7, tabs: [...tabs], state: 'normal', bounds: at, ...more });
    });
    return () => sync.syncWindow({ id: 7, tabs, state: 'normal', bounds: at, ...more });
  };
  const openAs = () => sync.nodeOfTab(70)?.id;
  return {
    sync,
    clock,
    reopened,
    lookAgain,
    closingFirst,
    closes,
    finish,
    comes,
    openAs,
    opensSaved,
  };
}

function browserTab(id: number, windowId: number, page: string): BrowserTab {
  return { id, windowId, url: url(page), title: `Page ${page}`, pinned: false, active: true };
}

const windows = (sync: TreeSync) => sync.tree.childrenOf(ROOT_ID) as WindowNode[];
const links = (sync: TreeSync) => windows(sync).map((w) => [w.id, w.chromeWindowId]);

describe('a saved window with one tab open comes back', () => {
  it('is taken over, its tab into the entry that was open; undo is offered', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.finish();
    t.comes(['a']);
    expect(links(t.sync)).toEqual([['trip', 7]]);
    expect(t.openAs()).toBe('trip-a');
    expect(t.sync.tree.require('trip').children).toEqual(['trip-b', 'trip-a', 'trip-c']);
    expect(t.sync.takeAdopted()).toEqual(['trip']);
  });

  it('also before its close is finished', () => {
    const t = setup();
    t.closes('trip', ['b', 'a'], ['a']);
    const again = t.comes(['a']);
    // The close is finished first, as a step of its own.
    expect(t.closingFirst).toEqual(['trip']);
    expect(t.sync.takeAdopted()).toEqual([]);
    t.sync.finishClosingOf('trip');
    again();
    expect(links(t.sync)).toEqual([['trip', 7]]);
    t.finish();
    expect(links(t.sync)).toEqual([['trip', 7]]);
  });

  it('of two entries with the address, the one that was open', () => {
    const t = setup();
    t.closes('trip', ['b', 'c', 'a'], ['a']);
    t.finish();
    t.sync.tree.update<TabNode>('trip-b', { url: url('a') });
    t.comes(['a']);
    expect(t.openAs()).toBe('trip-a');
  });

  it('keeps the reading mark, the queue and the start tab', () => {
    const t = setup();
    t.opensSaved('x', [], MAIN_LIST, 'x');
    t.closes('trip', ['b', 'a', 'c', 'd'], ['a']);
    t.finish();
    const { tree } = t.sync;
    tree.update<WindowNode>('trip', { nextOnClose: 'order' });
    tree.update<TabNode>('trip-a', { readingMark: true });
    tree.update<TabNode>('trip-b', { startTab: true });
    tree.update<TabNode>('trip-d', { queueOrder: 1 });
    t.comes(['a']);
    const tab = (id: string) => tree.require(id) as TabNode;
    expect(tab('trip-a')).toMatchObject({ readingMark: true, chromeTabId: 70 });
    expect(tab('trip-b')).toMatchObject({ startTab: true, chromeTabId: null });
    expect(tab('trip-c').readingMark).toBeUndefined();
    expect(tab('trip-d')).toMatchObject({ queueOrder: 1, chromeTabId: null });
  });

  it('not a window opened by hand at the same place, nor one that comes too late', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.finish();
    t.comes(['a'], { byHand: true });
    expect(links(t.sync)).toContainEqual(['trip', null]);

    const late = setup();
    late.closes('trip', ['b', 'a', 'c'], ['a']);
    late.finish();
    late.clock.now += REOPEN_MS + 1;
    late.comes(['a']);
    expect(links(late.sync)).toContainEqual(['trip', null]);
  });

  it('not a window that is not new, one Tab-Bat opened, or one with a note', () => {
    const closed = () => {
      const t = setup();
      t.closes('trip', ['b', 'a', 'c'], ['a']);
      t.finish();
      return t;
    };
    const old = closed();
    old.comes(['a'], { old: true });
    expect(links(old.sync)).toContainEqual(['trip', null]);

    const ours = closed();
    ours.sync.openedByUs(7);
    ours.comes(['a']);
    expect(links(ours.sync)).toContainEqual(['trip', null]);

    const named = closed();
    const again = named.comes(['d']);
    const own = windows(named.sync).find((w) => w.chromeWindowId === 7)!;
    named.sync.tree.update<WindowNode>(own.id, { name: 'Mine' });
    named.sync.tree.update<TabNode>('trip-a', { url: url('d') });
    again();
    expect(links(named.sync)).toContainEqual(['trip', null]);
  });

  it('before a saved window that has just the page, also when the address comes last', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.finish();
    t.opensSaved('only', ['a'], MAIN_LIST, 'only');
    const blank = { ...browserTab(70, 7, 'a'), url: 'about:blank', title: 'Page a' };
    t.reopened.windowCreated(7);
    t.reopened.tabCreated({ id: 70, url: 'about:blank', title: 'Page a', status: 'complete' });
    t.sync.syncWindow({ id: 7, tabs: [blank], state: 'normal', bounds: PLACE });
    t.sync.tabUpdated(browserTab(70, 7, 'a'));
    expect(links(t.sync)).toEqual([
      ['trip', 7],
      ['only', null],
    ]);
  });

  it('every way a window closes is noted, its last tab or a delete too', () => {
    const open = () => {
      const t = setup();
      t.sync.syncWindow({
        ...{ id: 5, state: 'normal' as const, bounds: PLACE },
        tabs: [browserTab(50, 5, 'a')],
      });
      return t;
    };
    const noted = (t: ReturnType<typeof setup>) => t.reopened.closings().map((c) => c.count);
    const last = open();
    last.sync.tabRemoved(50);
    last.sync.windowRemoved(5);
    expect(noted(last)).toEqual([1]);
    const deleted = open();
    deleted.sync.deleteNode(windows(deleted.sync)[0]!.id);
    expect(noted(deleted)).toEqual([1]);
    const kept = open();
    kept.sync.saveWindow(windows(kept.sync)[0]!.id);
    expect(noted(kept)).toEqual([1]);
    const started = open();
    started.sync.unlinkAll();
    expect(noted(started)).toEqual([]);
  });

  it('not one archived by now, nor one that goes to the archive when its close is finished', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.finish();
    t.sync.tree.update<WindowNode>('trip', { archivedAt: t.clock.now });
    t.comes(['a']);
    expect(links(t.sync)).toContainEqual(['trip', null]);

    const plain = setup();
    plain.closes('plain', ['a'], ['a'], { name: '' });
    plain.comes(['a']);
    expect(plain.closingFirst).toEqual([]);
    expect(plain.sync.takeAdopted()).toEqual([]);
  });

  it('not one closed before the browser ended', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c', 'd'], ['a']);
    t.sync.reconcile([], { newSession: true });
    expect(t.reopened.closedLately()).toEqual([]);
  });

  it('none of two that fit, and not when an archived one does', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.closes('other', ['d', 'a', 'e'], ['a']);
    t.finish();
    t.comes(['a']);
    expect(links(t.sync).filter(([, id]) => id === 7)).toEqual([
      [expect.stringMatching(/^new/), 7],
    ]);

    const archived = setup();
    archived.closes('trip', ['b', 'a', 'c'], ['a']);
    archived.closes('plain', ['a'], ['a'], { name: '' });
    archived.finish();
    expect((archived.sync.tree.get('plain') as WindowNode).archivedAt).toBeDefined();
    archived.comes(['a']);
    expect(links(archived.sync)).toContainEqual(['trip', null]);
  });

  it('waits while another window that had the page open with others may be coming', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.closes('pair', ['a', 'd'], ['a', 'd']);
    t.finish();
    t.comes(['a', 'd']);
    expect(t.lookAgain).toEqual([7]);
    expect(links(t.sync)).toEqual(
      expect.arrayContaining([
        ['trip', null],
        ['pair', 7],
      ]),
    );

    const alone = setup();
    alone.closes('trip', ['b', 'a', 'c'], ['a']);
    alone.closes('three', ['a', 'd', 'e'], ['a', 'd', 'e']);
    alone.finish();
    const again = alone.comes(['a']);
    expect(links(alone.sync)).toContainEqual(['trip', null]);
    alone.clock.now += HOLD_SETTLE_MS;
    again();
    expect(links(alone.sync)).toEqual(
      expect.arrayContaining([
        ['trip', 7],
        ['three', null],
      ]),
    );
  });

  it('its page stays known as open when the window closes right after the background woke', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.sync.dropStaleLinks([]);
    t.comes(['a']);
    expect(links(t.sync)).toEqual([['trip', 7]]);
  });
});

describe('private lists', () => {
  it('a window of a private list does not take it, leaves doubt, and nothing is noted of it', () => {
    const t = setup();
    t.closes('secret', ['b', 'a', 'c'], ['a'], { list: VAULT });
    t.finish();
    expect(t.reopened.closedLately()).toEqual([]);
    t.comes(['a']);
    t.clock.now += HOLD_SETTLE_MS;
    t.sync.syncWindow({ id: 7, tabs: [browserTab(70, 7, 'a')], state: 'normal', bounds: PLACE });
    expect(links(t.sync)).toContainEqual(['secret', null]);
    expect(windows(t.sync).find((w) => w.chromeWindowId === 7)?.listId).toBe(MAIN_LIST);

    const both = setup();
    both.closes('secret', ['b', 'a', 'c'], ['a'], { list: VAULT });
    both.closes('trip', ['b', 'a', 'c'], ['a']);
    both.finish();
    const again = both.comes(['a']);
    both.clock.now += HOLD_SETTLE_MS;
    again();
    expect(links(both.sync)).toEqual(
      expect.arrayContaining([
        ['secret', null],
        ['trip', null],
      ]),
    );
  });

  it('a private window takes no saved window', () => {
    const t = setup();
    t.closes('trip', ['b', 'a', 'c'], ['a']);
    t.finish();
    t.comes(['a'], { more: { incognito: true } });
    expect(links(t.sync)).toContainEqual(['trip', null]);
  });
});
