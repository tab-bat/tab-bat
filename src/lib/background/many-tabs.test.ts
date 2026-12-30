/**
 * "Ask before opening many tabs at once", for every message a view sends: with the limit at one
 * tab, a request that would open two asks first and does nothing, or the table says why not.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import { MAIN_LIST, ROOT_ID, type NodeId } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

afterEach(() => vi.restoreAllMocks());

const OPEN_WINDOW = 1;
const OPEN_TAB = 10;

/** An open window (`open`: an open tab, `s1` and `s2` saved) and a closed one (`a`, `b`). */
async function world(): Promise<{ t: Background; tab: NodeId; open: NodeId }> {
  const t = await testBackground();
  t.browserModel.open(OPEN_WINDOW, false);
  t.events.windowCreated({ id: OPEN_WINDOW, incognito: false });
  t.events.tabCreated(t.browserModel.addTab(OPEN_WINDOW, OPEN_TAB, 'https://example.com/open'));
  await t.settle();
  const tab = t.state.sync.nodeOfTab(OPEN_TAB)!;
  const open = tab.parentId!;
  await t.commit.inQueue((tree) => {
    tree.insert(
      { id: 'closed', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
      ROOT_ID,
    );
    const saved = { type: 'tab', chromeTabId: null, pinned: false, active: false } as const;
    for (const [id, parent] of [
      ['a', 'closed'],
      ['b', 'closed'],
      ['s1', open],
      ['s2', open],
    ] as const) {
      tree.insert({ ...saved, id, url: `https://example.com/${id}`, title: id }, parent);
    }
  });
  t.state.moveIntoSaved = 'open-all';
  t.state.openWarning = 1;
  return { t, tab: tab.id, open };
}

type World = Awaited<ReturnType<typeof world>>;
/** The request that opens two tabs, or why a request of this kind is not asked about. */
type Row = ((w: World) => FromViewMessage) | { why: string };

const none: Row = { why: 'opens no saved tab' };
const one: Row = { why: 'opens one tab' };

const REMOTE_TABS = ['x', 'y'].map((name) => ({ url: `https://example.com/${name}`, title: name }));

const rows: Record<FromViewMessage['type'], Row> = {
  restore: () => ({ type: 'restore', nodeId: 'closed' }),
  'open-all-tabs': (w) => ({ type: 'open-all-tabs', nodeId: w.open }),
  'open-private': () => ({ type: 'open-private', nodeIds: ['closed'] }),
  'remote-open': () => ({
    type: 'remote-open',
    machineId: 'other',
    tabs: REMOTE_TABS,
    asWindow: true,
  }),
  move: (w) => ({ type: 'move', nodeId: w.tab, targetId: 'closed', position: 'inside' }),
  'move-to-target': (w) => ({ type: 'move-to-target', nodeIds: [w.tab], targetId: 'closed' }),
  'tab-to-target': () => ({
    type: 'tab-to-target',
    token: 'popup',
    tabId: OPEN_TAB,
    targetId: 'closed',
  }),
  'move-to-list': (w) => ({
    type: 'move-to-list',
    nodeIds: [w.tab, 's1', 's2'],
    listId: MAIN_LIST,
  }),
  batch: () => ({
    type: 'batch',
    label: 'Open',
    messages: [
      { type: 'restore', nodeId: 'a' },
      { type: 'restore', nodeId: 'b' },
    ],
  }),
  'get-titles': { why: 'has a limit and a question of its own (`TITLES_ASK`)' },
  undo: { why: 'opens again what was open before the step' },
  redo: { why: 'opens again what was open before the undo' },
  paste: { why: 'opens at most as many as the limit; the others stay saved' },
  split: { why: 'the two tabs the user picked' },
  delete: { why: 'opens the next tab of a window worked tab by tab, one for each window' },
  'open-random-tab': one,
  'new-tab': one,
  'new-tab-below': one,
  'new-window-after': one,
  'new-window-in-list': one,
  'new-window': { why: 'takes open tabs along as they are; saved ones stay saved' },
  'link-add': {
    why: 'adds one link or page; a tab moved with it is asked about last (`already-there.test.ts`)',
  },
  'step-on': { why: 'opens the next tab of a window worked tab by tab' },
  'keep-older': none,
  'remove-duplicates': none,
  'private-update': none,
  'private-adopt': none,
  'private-close': none,
  'link-open-windows': none,
  'remote-copy': none,
  copy: none,
  import: none,
  'restore-backup': none,
  'clear-all': none,
  'save-close': none,
  'save-close-others': none,
  'save-close-all': none,
  'save-close-quit': none,
  'move-to-archive': none,
  'take-from-archive': none,
  'keep-from-archive': none,
  'set-keep-in-list': none,
  'set-open-at-start': none,
  'set-start-tab': none,
  'set-next-on-close': none,
  'set-locked': none,
  'set-muted': none,
  'set-pinned': none,
  'set-favorite': none,
  'set-collapsed': none,
  'set-color': none,
  'collapse-all': none,
  'sort-windows': none,
  'keep-tabs': none,
  'group-tabs': none,
  queue: none,
  'clear-queue': none,
  'clear-history': none,
  unsplit: none,
  unload: none,
  'stop-titles': none,
  rename: none,
  insert: none,
  activate: none,
  'reveal-active': none,
  'show-in-tree': none,
  'show-in-panel': none,
  'link-ask': none,
  'link-cancel': none,
  'list-backups': none,
  'backup-now': none,
  'get-diagnostics': none,
  'sync-now': none,
  ping: none,
  'panel-window': none,
};

/** The browser's calls that open something. */
function opening() {
  const refused = () => Promise.reject(new Error('Nothing opens here'));
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  return {
    windows: vi.spyOn(browser.windows, 'create').mockImplementation(refused as never),
    tabs: vi.spyOn(browser.tabs, 'create').mockImplementation(refused as never),
  };
}

describe('more tabs at once than the limit', () => {
  it('every message a view sends is in the table', async () => {
    const t = await testBackground();
    expect(Object.keys(rows).sort()).toEqual([...t.viewMessages.messageTypes].sort());
  });

  for (const [type, row] of Object.entries(rows)) {
    // The reason is in the table.
    if (typeof row !== 'function') continue;
    it(`${type}: asks first, and nothing opens or changes until the yes`, async () => {
      const w = await world();
      const calls = opening();
      const before = JSON.stringify([...w.t.state.sync.tree.all()]);
      const request = row(w);
      await w.t.fromView(request);
      expect(w.t.views).toContainEqual({ type: 'confirm-open', count: 2, request });
      expect(calls.windows).not.toHaveBeenCalled();
      expect(calls.tabs).not.toHaveBeenCalled();
      expect(JSON.stringify([...w.t.state.sync.tree.all()])).toBe(before);

      // Two are as many as may open: not asked.
      w.t.views.length = 0;
      w.t.state.openWarning = 2;
      expect(w.t.viewMessages.tabsOpenedBy(request)).toBe(2);
      w.t.state.openWarning = 1;
      await w.t.fromView({ ...request, confirmed: true } as FromViewMessage);
      expect(w.t.views.some((view) => view.type === 'confirm-open')).toBe(false);
      expect(calls.windows.mock.calls.length + calls.tabs.mock.calls.length).toBeGreaterThan(0);
    });
  }
});

describe('tabs moved into a closed window', () => {
  it('count only where that window opens with all its tabs', async () => {
    const { t, tab } = await world();
    const count = t.viewMessages.tabsOpenedBy;
    const move = { type: 'move', nodeId: tab, targetId: 'a', position: 'before' } as const;
    expect(count(move)).toBe(2);
    expect(count({ ...move, nodeId: 's1' })).toBe(0);
    for (const mode of ['open-moved', 'close'] as const) {
      t.state.moveIntoSaved = mode;
      expect(count(move)).toBe(0);
    }
  });

  it('the popup counts as the tree does: with the saved tabs below the tab, none for a copy', async () => {
    const { t, tab } = await world();
    await t.commit.inQueue((tree) => void tree.move('s1', tab));
    const count = t.viewMessages.tabsOpenedBy;
    const popup = {
      type: 'tab-to-target',
      token: 'popup',
      tabId: OPEN_TAB,
      targetId: 'closed',
    } as const;
    expect(count(popup)).toBe(3);
    expect(count({ type: 'move-to-target', nodeIds: [tab], targetId: 'closed' })).toBe(3);
    expect(count({ ...popup, copy: true })).toBe(0);
  });

  it('several moved together count the tabs of the window once', async () => {
    const { t, tab } = await world();
    const moves = [tab, 's1', 's2'].map(
      (nodeId) => ({ type: 'move', nodeId, targetId: 'closed', position: 'inside' }) as const,
    );
    expect(t.viewMessages.tabsOpenedBy({ type: 'batch', label: '', messages: moves })).toBe(4);
  });
});
