import { describe, expect, it, vi } from 'vitest';
import { createBackup } from '../backup';
import type { ToViewMessage } from '../messages';
import type { TreeStore } from '../storage/db';
import type { ListInfo } from '../tree/lists';
import { TreeSync } from '../tree/sync';
import { listId, TestTree } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { MAIN_LIST, type NodeId, type TabNode } from '../tree/types';
import { Commit } from './commit';
import { newState } from './context';
import type { ListsController } from './lists-controller';
import { createLinkMenu, type MenuItem } from './link-menu';

const SECRET = listId('secret');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: SECRET, name: 'Vault', private: true, archiveSize: 50 },
];
const LINK = 'https://news.example/story';

/**
 * Open "Office" (o, browser window 1, tab 10) with an open group (og) and a saved one (sg);
 * saved "Later" (l); locked "Queue" (q, open); "Vault" (v, open, tab 30) in a private list.
 */
function sampleSync(): TreeSync {
  const t = new TestTree();
  t.window('o', { chromeWindowId: 1, name: 'Office' });
  t.tab('o1', 'o', { chromeTabId: 10 });
  t.group('og', 'o', { chromeGroupId: 7, title: 'Work' });
  t.group('sg', 'o', { chromeGroupId: null, title: 'Read' });
  t.window('l', { name: 'Later' });
  t.window('q', { chromeWindowId: 2, name: 'Queue', locked: true });
  t.window('v', { chromeWindowId: 3, name: 'Vault window', listId: SECRET });
  t.tab('v1', 'v', { chromeTabId: 30 });
  return new TreeSync(Tree.fromNodes(t.nodes.values()));
}

/** What fails, or is missing, in the browser and the storage; switchable during a test. */
interface Faults {
  on?: boolean;
  /** No menus for extensions in this browser. */
  noMenus?: boolean;
  /** Without the tree: the start has not loaded it yet. */
  unloaded?: boolean;
  settingFails?: boolean;
  createFails?: boolean;
  windowFails?: boolean;
  usedFails?: boolean;
}

function setup(start: Faults = {}) {
  const faults: Faults = { on: true, ...start };
  const state = newState({ moveIntoSaved: 'open-moved', openWarning: 0 });
  if (!faults.unloaded) state.sync = sampleSync();
  const commit = new Commit({
    store: () => ({ save: async () => {} }) as unknown as TreeStore,
    sync: () => state.sync,
    broadcast: () => {},
    now: () => 0,
    log: () => {},
    backupData: async () => createBackup([]),
    backupsKept: () => 20,
    backupIntervalMs: () => 60 * 60 * 1000,
  });
  const lists = {
    lists: LISTS,
    keptPrivate: (id: string) => id === SECRET || id === 'private',
  } as unknown as ListsController;
  const notices: string[] = [];
  const logged: string[] = [];
  const opened: NodeId[][] = [];
  const actions = {
    openAddedTabs: vi.fn(async (ids: Iterable<NodeId>) => {
      const list = [...ids];
      opened.push(list);
      return list;
    }),
  };
  const items = new Map<string, MenuItem>();
  const refreshed = vi.fn();
  const windows: string[] = [];
  let used: unknown = [];
  const links = createLinkMenu(
    {
      state,
      commit,
      lists,
      log: (kind) => logged.push(kind),
      notify: (text) => notices.push(text),
    },
    actions,
    {
      menus: faults.noMenus
        ? undefined
        : {
            create: async (item) => {
              if (faults.createFails) throw new Error('menu refused');
              items.set(item.id, item);
            },
            remove: async (id) => {
              for (const [other, item] of items) {
                if (other === id || item.parentId === id || other.startsWith(`${id}:`))
                  items.delete(other);
              }
            },
            refresh: refreshed,
          },
      ampersands: false,
      on: async () => {
        if (faults.settingFails) throw new Error('storage refused');
        return faults.on!;
      },
      recentCount: async () => 3,
      used: {
        getValue: async () => used,
        setValue: async (value) => {
          if (faults.usedFails) throw new Error('storage full');
          used = value;
        },
      },
      openWindow: async (token) => {
        if (faults.windowFails) throw new Error('no window');
        windows.push(token);
      },
      delayMs: 0,
    },
  );
  const views: ToViewMessage[] = [];
  const port = { postMessage: (message: ToViewMessage) => views.push(message) };
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      await commit.settled();
    }
  };
  const tree = () => state.sync.tree;
  /** The tabs a link added to a node, at its end. */
  const linksIn = (id: NodeId) =>
    tree()
      .childrenOf(id)
      .filter((node): node is TabNode => node.type === 'tab' && node.url === LINK);
  const click = async (
    menuItemId: string,
    tab: { id?: number; incognito: boolean } = { id: 10, incognito: false },
  ) => {
    links.clicked({ menuItemId, linkUrl: LINK, linkText: 'A story' }, tab);
    await settle();
  };
  return {
    state,
    commit,
    links,
    items,
    windows,
    notices,
    logged,
    opened,
    views,
    port,
    settle,
    linksIn,
    click,
    used: () => used,
    faults,
    refreshed,
  };
}

describe('the link menu', () => {
  it('is built from the tree, and taken away when it is turned off', async () => {
    const s = setup();
    expect(await s.links.build()).toBe(true);
    const titles = [...s.items.values()].map((item) => item.title).filter(Boolean);
    expect(titles).toContain('Office');
    expect(titles).toContain('Queue');
    expect(titles.join(' ')).not.toContain('Vault');
    // Nothing changed: the browser's menu is left alone.
    expect(await s.links.build()).toBe(false);

    const off = setup({ on: false });
    await off.links.build();
    expect(off.items.size).toBe(0);
  });

  it('marks every target when shown on a private page', async () => {
    const s = setup();
    s.links.shown({ id: 99, incognito: true });
    await s.settle();
    const titles = [...s.items.values()].flatMap((item) =>
      item.title && item.id.includes(':t:') ? [item.title] : [],
    );
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((title) => title.startsWith('⚠'))).toBe(true);
  });
});

describe('a click on the link menu', () => {
  it('opens the link in the background in an open window, as one step to undo', async () => {
    const s = setup();
    await s.click('tb-link:open:t:o');
    const [added] = s.linksIn('o');
    expect(added).toMatchObject({ title: 'A story', chromeTabId: null });
    expect(s.opened).toEqual([[added!.id]]);
    expect(s.commit.latest('undo')).toMatchObject({ label: 'Add link', close: [added!.id] });
    expect(s.notices.at(-1)).toContain('Office');
    expect(s.used()).toEqual(['o']);
  });

  it('opens it in an open group, saves it in a saved group', async () => {
    const s = setup();
    await s.click('tb-link:fav:t:og');
    expect(s.linksIn('og')).toHaveLength(1);
    expect(s.opened).toHaveLength(1);
    await s.click('tb-link:fav:t:sg');
    expect(s.linksIn('sg')).toHaveLength(1);
    expect(s.opened).toHaveLength(1);
  });

  it('saves it in a saved window and in one opening tabs one by one only', async () => {
    const s = setup();
    await s.click('tb-link:fav:t:l');
    await s.click('tb-link:locked:t:q');
    expect(s.linksIn('l')).toHaveLength(1);
    expect(s.linksIn('q')).toHaveLength(1);
    expect(s.opened).toEqual([]);
    expect(s.commit.latest('undo')).toMatchObject({ label: 'Add link' });
    expect(s.commit.latest('undo')?.close).toBeUndefined();
    expect(s.used()).toEqual(['q', 'l']);
  });

  it('takes only links to web pages and files', async () => {
    const s = setup();
    s.links.clicked(
      { menuItemId: 'tb-link:fav:t:l', linkUrl: 'javascript:void 0' },
      { id: 10, incognito: false },
    );
    await s.settle();
    expect(s.state.sync.tree.childrenOf('l')).toEqual([]);
    expect(s.notices).toHaveLength(1);
  });

  it('ignores entries of other menus', async () => {
    const s = setup();
    s.links.clicked({ menuItemId: 'new-tab-below', linkUrl: LINK }, { id: 10, incognito: false });
    await s.settle();
    expect(s.windows).toEqual([]);
    expect(s.notices).toEqual([]);
  });

  it('opens the small window for "Find a target …" and for a target gone', async () => {
    const s = setup();
    await s.click('tb-link:find');
    await s.click('tb-link:fav:t:gone');
    expect(s.windows).toHaveLength(2);
    expect(s.links.view(s.windows[1]!)).toMatchObject({
      type: 'link',
      link: { url: LINK, title: 'A story' },
    });
  });
});

describe('a link from a private page', () => {
  it('goes into a normal list only after the yes in the small window', async () => {
    const s = setup();
    await s.click('tb-link:open:t:o', { id: 77, incognito: true });
    expect(s.linksIn('o')).toEqual([]);
    expect(s.windows).toHaveLength(1);
    const token = s.windows[0]!;
    expect(s.links.view(token)).toMatchObject({
      link: { fromPrivate: {}, ask: { targetId: 'o', label: 'Office' } },
    });

    // The window's pick alone is not the yes: the background asks.
    await s.links.answer(token, 'l', false, s.port);
    expect(s.linksIn('l')).toEqual([]);
    expect(s.views.at(-1)).toMatchObject({ link: { ask: { targetId: 'l' } } });

    await s.links.answer(token, 'l', true, s.port);
    expect(s.linksIn('l')).toHaveLength(1);
    expect(s.views.at(-1)).toEqual({ type: 'link', token, added: true });
    // Asked once only.
    await s.links.answer(token, 'l', true, s.port);
    expect(s.linksIn('l')).toHaveLength(1);
    expect(s.views.at(-1)).toEqual({ type: 'link', token });
  });

  it('counts a tab the browser does not name as private', async () => {
    const s = setup();
    s.links.clicked({ menuItemId: 'tb-link:open:t:o', linkUrl: LINK }, undefined);
    await s.settle();
    expect(s.linksIn('o')).toEqual([]);
    expect(s.windows).toHaveLength(1);
  });

  it('names the private list it comes from, and goes within it without a question', async () => {
    const s = setup();
    await s.click('tb-link:find', { id: 30, incognito: false });
    const token = s.windows[0]!;
    expect(s.links.view(token)).toMatchObject({ link: { fromPrivate: { list: 'Vault' } } });
    await s.links.answer(token, 'v', false, s.port);
    expect(s.linksIn('v')).toHaveLength(1);
    // Neither named in the notice nor kept among the targets used last.
    expect(s.notices.at(-1)).not.toContain('Vault');
    expect(s.used()).toEqual([]);
  });

  it('a link that no longer waits is gone; a cancelled one too', async () => {
    const s = setup();
    await s.click('tb-link:find');
    const token = s.windows[0]!;
    s.links.cancel(token);
    expect(s.links.view(token)).toEqual({ type: 'link', token });
    await s.links.answer(token, 'o', true, s.port);
    expect(s.linksIn('o')).toEqual([]);
  });
});

describe('the link menu when something fails', () => {
  it('does nothing without menus for extensions', async () => {
    const s = setup({ noMenus: true });
    s.links.changed();
    expect(await s.links.build()).toBe(false);
    s.links.shown({ id: 10, incognito: false });
    await s.settle();
    expect(s.refreshed).not.toHaveBeenCalled();
    expect(s.logged).toEqual([]);
  });

  it('waits for the tree: built once it is loaded, a click waits too', async () => {
    const s = setup({ unloaded: true });
    expect(await s.links.build()).toBe(false);
    expect(s.items.size).toBe(0);
    s.links.clicked({ menuItemId: 'tb-link:fav:t:l', linkUrl: LINK }, { id: 10, incognito: false });
    await s.settle();
    expect(s.notices).toEqual([]);
    s.state.sync = sampleSync();
    expect(await s.links.build()).toBe(true);
    expect(s.items.has('tb-link')).toBe(true);
  });

  it('keeps the menu when a setting cannot be read, and builds it at the next change', async () => {
    const s = setup({ settingFails: true });
    expect(await s.links.build()).toBe(false);
    expect(s.logged).toEqual(['link-menu-error']);
    s.faults.settingFails = false;
    s.links.changed();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await s.links.build();
    expect(s.items.has('tb-link')).toBe(true);
  });

  it('builds again after the browser refused an entry, though the tree is the same', async () => {
    const s = setup({ createFails: true });
    expect(await s.links.build()).toBe(false);
    expect(s.logged).toEqual(['link-menu-error']);
    s.faults.createFails = false;
    expect(await s.links.build()).toBe(true);
    expect(s.items.has('tb-link:find')).toBe(true);
  });

  it('Firefox: the menu shown changed is refreshed; unchanged it is not', async () => {
    const s = setup();
    await s.links.build();
    s.links.shown({ id: 10, incognito: false });
    await s.settle();
    expect(s.refreshed).not.toHaveBeenCalled();
    s.links.shown({ id: 10, incognito: true });
    await s.settle();
    expect(s.refreshed).toHaveBeenCalledTimes(1);
  });

  it('says so when the small window does not open, and keeps nothing waiting', async () => {
    const s = setup({ windowFails: true });
    await s.click('tb-link:find');
    expect(s.logged).toEqual(['link-window-error']);
    expect(s.notices).toEqual(['Tab-Bat could not open its window to choose a target. Try again.']);
  });

  it('keeps 20 links waiting at most; the oldest is gone first', async () => {
    const s = setup();
    for (let i = 0; i < 21; i++) await s.click('tb-link:find');
    expect(s.links.view(s.windows[0]!)).toEqual({ type: 'link', token: s.windows[0] });
    expect(s.links.view(s.windows[1]!)).toMatchObject({ link: { url: LINK } });
    expect(s.links.view(s.windows[20]!)).toMatchObject({ link: { url: LINK } });
  });

  it('adds the link even when the targets used last cannot be kept', async () => {
    const s = setup({ usedFails: true });
    await s.click('tb-link:fav:t:l');
    await s.settle();
    expect(s.linksIn('l')).toHaveLength(1);
    expect(s.logged).toEqual(['link-used-error']);
    expect(s.used()).toEqual([]);
  });
});

describe('where a link comes from', () => {
  it('a normal tab the tree does not know goes without a question', async () => {
    const s = setup();
    await s.click('tb-link:fav:t:l', { id: 4242, incognito: false });
    await s.click('tb-link:fav:t:l', { incognito: false });
    expect(s.linksIn('l')).toHaveLength(2);
    expect(s.windows).toEqual([]);
  });

  it('within its own private list: opened there, the list not named', async () => {
    const s = setup();
    await s.click('tb-link:open:t:v', { id: 30, incognito: false });
    expect(s.linksIn('v')).toHaveLength(1);
    expect(s.opened).toHaveLength(1);
    expect(s.notices.at(-1)).toBe('Link opened in the background.');
    expect(s.used()).toEqual([]);
  });

  it('a target gone while the small window asked: asked for another, nothing added', async () => {
    const s = setup();
    await s.click('tb-link:fav:t:l', { id: 77, incognito: true });
    const token = s.windows[0]!;
    s.commit.enqueue(() => void s.state.sync.tree.remove('l'));
    await s.settle();
    await s.links.answer(token, 'l', true, s.port);
    expect(s.notices.at(-1)).toBe(
      'That target is no longer there. Right-click the link again to pick another.',
    );
    const told = s.views.at(-1) as { link?: { ask?: unknown; url: string } };
    expect(told.link?.url).toBe(LINK);
    expect(told.link?.ask).toBeUndefined();
    // Still waiting, for another target (with the question again).
    await s.links.answer(token, 'o', false, s.port);
    expect(s.views.at(-1)).toMatchObject({ link: { ask: { targetId: 'o' } } });
  });
});
