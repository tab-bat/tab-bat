import { describe, expect, it, vi } from 'vitest';
import { createBackup } from '../backup';
import type { ToViewMessage } from '../messages';
import type { TreeStore } from '../storage/db';
import type { ListInfo } from '../tree/lists';
import { TreeSync } from '../tree/sync';
import { listId, TestTree } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { MAIN_LIST, ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { Commit } from './commit';
import { newState } from './context';
import type { ListsController } from './lists-controller';
import {
  createLinkMenu,
  linkMenusOf,
  PAGE_MENU_PATTERNS,
  questionView,
  type LinkSourceTab,
  type MenuItem,
} from './link-menu';

const SECRET = listId('secret');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: SECRET, name: 'Vault', private: true, archiveSize: 50 },
];
const LINK = 'https://news.example/story';
const PAGE = 'https://shop.example/item';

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
  /** The menu on pages switched on (on unless given). */
  pageOn?: boolean;
  /** The menu that moves a page's tab switched on (off unless given; its tests are elsewhere). */
  moveOn?: boolean;
  /** No menus for extensions in this browser. */
  noMenus?: boolean;
  /** Without the tree: the start has not loaded it yet. */
  unloaded?: boolean;
  settingFails?: boolean;
  createFails?: boolean;
  windowFails?: boolean;
  usedFails?: boolean;
  /** The browser's answer about a window waits until `answers` lets it go. */
  slowWindows?: boolean;
  /** How long the menu waits after a change (0 unless given). */
  delayMs?: number;
  /** Chrome: the label the page gives for a link (`linkLabel`); without it, no such read. */
  label?: () => Promise<string | undefined>;
  /** An open view of Tab-Bat asks the questions instead of the small window (`askInView`). */
  view?: boolean;
  /** Handing the question to the view fails. */
  viewFails?: boolean;
  /** Each entry the browser is given waits for this first (a build that takes its time). */
  createGate?: Promise<void>;
  /** Called when the browser is given an entry, before `createGate` holds it. */
  creating?: () => void;
  /** The session's memory and the browser's menu, as a background before this one left them. */
  before?: { session: Map<string, unknown>; items: Map<string, MenuItem> };
  sessionFails?: boolean;
}

/** The open view that asks in these tests, as `askInView` gives it. */
const VIEW = { name: 'the Tab-Bat window' };

/** Browser windows by id: whether each is private; any other is gone. */
const WINDOWS = new Map([
  [1, false],
  [2, false],
  [3, false],
  [50, true],
]);
const NO_WINDOW = -1;

function setup(start: Faults = {}) {
  const faults: Faults = { on: true, pageOn: true, ...start };
  const labelAsked: [number, string][] = [];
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
  /** What each notice says of the work it comes from (`NoticeOptions.outcome`). */
  const outcomes: (string | undefined)[] = [];
  const logged: string[] = [];
  const opened: NodeId[][] = [];
  const actions = {
    moveEntry: vi.fn(async () => undefined),
    settleHeldBack: () => Promise.resolve(),
    naming: (_ids: readonly NodeId[], _text: unknown, plain: string) => ({ label: plain }),
    namingBut: (_ids: readonly NodeId[], _text: unknown, plain: string) => () => ({
      label: plain,
    }),
    openAddedTabs: vi.fn(async (ids: Iterable<NodeId>) => {
      const list = [...ids];
      opened.push(list);
      return list;
    }),
  };
  const items = start.before?.items ?? new Map<string, MenuItem>();
  /** How often the menu was built again in the browser, and its setting read. */
  const counts = { rebuilt: 0, read: 0, asked: 0 };
  /** Answers about windows held back (`slowWindows`), to let go in any order. */
  const answers: (() => void)[] = [];
  const refreshed = vi.fn();
  const windows: string[] = [];
  /** The small windows closed with an answer, and how many links were in by then. */
  const closed: { token: string; nodes: number }[] = [];
  /** The menu each small window was opened for, by its token. */
  const windowMenus = new Map<string, string>();
  /** The questions handed to the open Tab-Bat window. */
  const inView: { token: string; menu: string }[] = [];
  /** The windows brought to the front after a question in the view. */
  const toFront: number[] = [];
  let used: unknown = [];
  const links = createLinkMenu(
    {
      state,
      commit,
      lists,
      log: (kind) => logged.push(kind),
      notify: (text, options) => {
        notices.push(text);
        outcomes.push(options?.outcome);
      },
    },
    actions,
    {
      menus: faults.noMenus
        ? undefined
        : {
            create: async (item) => {
              faults.creating?.();
              if (faults.createGate) await faults.createGate;
              if (faults.createFails) throw new Error('menu refused');
              items.set(item.id, item);
            },
            remove: async (id) => {
              if (id === 'tb-link') counts.rebuilt++;
              for (const [other, item] of items) {
                if (other === id || item.parentId === id || other.startsWith(`${id}:`))
                  items.delete(other);
              }
            },
            refresh: refreshed,
          },
      ampersands: false,
      on: async () => {
        counts.read++;
        if (faults.settingFails) throw new Error('storage refused');
        return faults.on!;
      },
      pageOn: async () => faults.pageOn!,
      moveOn: async () => faults.moveOn === true,
      recentCount: async () => 3,
      used: {
        getValue: async () => used,
        setValue: async (value) => {
          if (faults.usedFails) throw new Error('storage full');
          used = value;
        },
      },
      openWindow: async (token, menu) => {
        if (faults.windowFails) throw new Error('no window');
        windows.push(token);
        windowMenus.set(token, menu);
      },
      closeSmallWindow: (_port, token) => closed.push({ token, nodes: state.sync.tree.map.size }),
      showingNotices: (work) => work(),
      toFront: (windowId) => toFront.push(windowId),
      askInView: async (token, menu) => {
        if (faults.viewFails) throw new Error('view gone');
        if (!faults.view) return undefined;
        inView.push({ token, menu });
        return VIEW;
      },
      windowIncognito: (windowId) => {
        counts.asked++;
        const answer = () => {
          const incognito = WINDOWS.get(windowId);
          return incognito === undefined
            ? Promise.reject(new Error('no window'))
            : Promise.resolve(incognito);
        };
        if (!faults.slowWindows) return answer();
        return new Promise<boolean>((resolve, reject) =>
          answers.push(() => void answer().then(resolve, reject)),
        );
      },
      noWindow: NO_WINDOW,
      ...(start.before
        ? {
            session: {
              get: async (key: string) => {
                if (faults.sessionFails) throw new Error('session unreadable');
                return { [key]: start.before!.session.get(key) };
              },
              set: async (values: Record<string, unknown>) => {
                if (faults.sessionFails) throw new Error('session full');
                for (const [key, value] of Object.entries(values)) {
                  start.before!.session.set(key, value);
                }
              },
            },
          }
        : {}),
      delayMs: start.delayMs ?? 0,
      ...(faults.label
        ? {
            linkLabel: (tabId: number, url: string) => {
              labelAsked.push([tabId, url]);
              return faults.label!();
            },
          }
        : {}),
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
  const click = async (menuItemId: string, tab: LinkSourceTab = { id: 10, incognito: false }) => {
    links.clicked({ menuItemId, linkUrl: LINK, linkText: 'A story' }, tab);
    await settle();
  };
  /** A click on the menu on pages, on the page of a tab (by default a normal one). */
  const pageClick = async (
    menuItemId: string,
    tab: LinkSourceTab | undefined = { id: 10, incognito: false, url: PAGE, title: 'A page' },
    pageUrl?: string,
  ) => {
    links.clicked({ menuItemId, ...(pageUrl !== undefined ? { pageUrl } : {}) }, tab);
    await settle();
  };
  /** The tabs a page added to a node, at its end. */
  const pagesIn = (id: NodeId) =>
    tree()
      .childrenOf(id)
      .filter((node): node is TabNode => node.type === 'tab' && node.url === PAGE);
  return {
    state,
    commit,
    links,
    items,
    windows,
    closed,
    notices,
    outcomes,
    openAddedTabs: actions.openAddedTabs,
    logged,
    opened,
    views,
    port,
    settle,
    linksIn,
    click,
    pageClick,
    pagesIn,
    windowMenus,
    inView,
    toFront,
    used: () => used,
    labelAsked,
    faults,
    refreshed,
    counts,
    answers,
  };
}

describe('the link menu after the background slept (Chrome keeps it)', () => {
  const slept = () => ({
    session: new Map<string, unknown>(),
    items: new Map<string, MenuItem>(),
  });

  it('a woken background leaves the menu alone while it is still right', async () => {
    const before = slept();
    expect(await setup({ before }).links.build()).toBe(true);
    const entries = [...before.items.keys()];
    const woken = setup({ before });
    expect(await woken.links.build()).toBe(false);
    expect(woken.counts.rebuilt).toBe(0);
    expect([...before.items.keys()]).toEqual(entries);
    // A change is built as ever, and is what the next one compares with.
    woken.state.sync.rename('o', 'Bureau');
    expect(await woken.links.build()).toBe(true);
    expect(await setup({ before }).links.build()).toBe(true);
  });

  it('keeps no title of the menu, only a digest', async () => {
    const before = slept();
    await setup({ before }).links.build();
    expect([...before.session.values()]).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
  });

  it('stopped halfway through a build, the next background builds it anew', async () => {
    const before = slept();
    await setup({ before }).links.build();
    // Halfway: the first entry is being created. Its digest is real work outside the event
    // loop, so no number of turns of it says the build got that far.
    let halfway = () => {};
    const atCreate = new Promise<void>((resolve) => (halfway = resolve));
    const stopped = setup({ before, createGate: new Promise(() => undefined), creating: halfway });
    stopped.state.sync.rename('o', 'Bureau');
    void stopped.links.build();
    await atCreate;
    expect(before.items.size).toBe(0);
    // The tree is as the menu was before that build.
    expect(await setup({ before }).links.build()).toBe(true);
    expect(before.items.size).toBeGreaterThan(0);
  });

  it('a build that fails, or a session that cannot be read or written: built anew', async () => {
    const before = slept();
    await setup({ before, createFails: true }).links.build();
    expect(await setup({ before }).links.build()).toBe(true);
    const full = setup({ before, sessionFails: true });
    expect(await full.links.build()).toBe(true);
    expect(full.items.size).toBeGreaterThan(0);
  });
});

describe('the link menu', () => {
  it('is built from the tree, and taken away when it is turned off', async () => {
    const s = setup();
    expect(await s.links.build()).toBe(true);
    const titles = [...s.items.values()].map((item) => item.title).filter(Boolean);
    expect(titles).toContain('Office (1)');
    expect(titles).toContain('Queue (0)');
    expect(titles.join(' ')).not.toContain('Vault');
    // Nothing changed: the browser's menu is left alone.
    expect(await s.links.build()).toBe(false);

    const off = setup({ on: false, pageOn: false });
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

  // Chrome gives no link text with the click: the page's label for the link, read at once.
  it('takes the label the page gives for the link where the browser gives no text', async () => {
    const s = setup({ label: async () => 'Episode 1' });
    s.links.clicked({ menuItemId: 'tb-link:fav:t:l', linkUrl: LINK }, { id: 10, incognito: false });
    await s.settle();
    expect(s.labelAsked).toEqual([[10, LINK]]);
    expect(s.linksIn('l').map((tab) => tab.title)).toEqual(['Episode 1']);
  });

  it('keeps the address without a label, and asks no page with a text or in a private tab', async () => {
    const none = setup({ label: async () => undefined });
    none.links.clicked(
      { menuItemId: 'tb-link:fav:t:l', linkUrl: LINK },
      { id: 10, incognito: false },
    );
    await none.settle();
    expect(none.linksIn('l').map((tab) => tab.title)).toEqual([LINK]);
    const fails = setup({ label: () => Promise.reject(new Error('refused')) });
    fails.links.clicked(
      { menuItemId: 'tb-link:fav:t:l', linkUrl: LINK },
      { id: 10, incognito: false },
    );
    await fails.settle();
    expect(fails.linksIn('l').map((tab) => tab.title)).toEqual([LINK]);
    const s = setup({ label: async () => 'Never' });
    await s.click('tb-link:fav:t:l');
    s.links.clicked({ menuItemId: 'tb-link:find', linkUrl: LINK }, { id: 3, incognito: true });
    s.links.clicked({ menuItemId: 'tb-link:find', linkUrl: LINK }, undefined);
    await s.settle();
    expect(s.labelAsked).toEqual([]);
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
    await s.links.answer(token, 'l', { leave: false }, s.port);
    expect(s.linksIn('l')).toEqual([]);
    expect(s.views.at(-1)).toMatchObject({ link: { ask: { targetId: 'l' } } });
    expect(s.closed).toEqual([]);

    const nodes = s.state.sync.tree.map.size;
    await s.links.answer(token, 'l', { leave: true }, s.port);
    expect(s.linksIn('l')).toHaveLength(1);
    // The small window closes first, then the link goes in.
    expect(s.closed).toEqual([{ token, nodes }]);
    expect(s.views.at(-1)).toEqual({ type: 'link', token, added: true });
    // Asked once only.
    await s.links.answer(token, 'l', { leave: true }, s.port);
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
    await s.links.answer(token, 'v', { leave: false }, s.port);
    expect(s.linksIn('v')).toHaveLength(1);
    // Neither named in the notice nor kept among the targets used last.
    expect(s.notices.at(-1)).not.toContain('Vault');
    expect(s.used()).toEqual([]);
  });

  it('from a private window of a private list: within it no question, out of it the list named', async () => {
    const s = setup();
    // Tab 30 of "Vault window", open as a private window (a list that opens privately).
    await s.click('tb-link:find', { id: 30, incognito: true });
    const token = s.windows[0]!;
    expect(s.links.view(token)).toMatchObject({ link: { fromPrivate: { list: 'Vault' } } });
    await s.links.answer(token, 'v', { leave: false }, s.port);
    expect(s.linksIn('v')).toHaveLength(1);
    expect(s.views.at(-1)).toEqual({ type: 'link', token, added: true });
    expect(s.notices.at(-1)).not.toContain('Vault');

    await s.click('tb-link:find', { id: 30, incognito: true });
    const again = s.windows[1]!;
    await s.links.answer(again, 'l', { leave: false }, s.port);
    expect(s.linksIn('l')).toEqual([]);
    expect(s.views.at(-1)).toMatchObject({
      link: { fromPrivate: { list: 'Vault' }, ask: { targetId: 'l' } },
    });
  });

  it('a private tab the tree has in a normal list still counts as private', async () => {
    const s = setup();
    await s.click('tb-link:open:t:o', { id: 10, incognito: true });
    expect(s.linksIn('o')).toEqual([]);
    expect(s.links.view(s.windows[0]!)).toMatchObject({ link: { fromPrivate: {} } });
  });

  it('a link that no longer waits is gone; a cancelled one too', async () => {
    const s = setup();
    await s.click('tb-link:find');
    const token = s.windows[0]!;
    s.links.cancel(token);
    expect(s.links.view(token)).toEqual({ type: 'link', token });
    await s.links.answer(token, 'o', { leave: true }, s.port);
    expect(s.linksIn('o')).toEqual([]);
  });
});

describe("the browser's menus for the link menu", () => {
  /** A fake of Chrome's callback API: an id given twice is refused through `lastError`. */
  function chromeMenus() {
    const ids = new Set<string>();
    let lastError: { message: string } | undefined;
    const api = {
      create: (item: MenuItem, done: () => void) => {
        lastError = ids.has(item.id)
          ? { message: `Cannot create item with duplicate id ${item.id}` }
          : undefined;
        ids.add(item.id);
        done();
        lastError = undefined;
      },
      remove: (id: string, done?: () => void) => {
        lastError = ids.delete(id) ? undefined : { message: `Cannot find menu item with id ${id}` };
        done?.();
        lastError = undefined;
      },
    };
    return linkMenusOf(api, { firefox: false, lastError: () => lastError });
  }
  const item = (id: string): MenuItem => ({ id, title: id, contexts: ['link'] });

  it('Firefox: a refresh the browser refuses is no unhandled error', async () => {
    const refused = vi.fn(() => Promise.reject(new Error('menu closed')));
    const menus = linkMenusOf(
      { create: (_item, done) => done(), remove: async () => {}, refresh: refused },
      { firefox: true, lastError: () => undefined },
    );
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      menus.refresh?.();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(refused).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a create the browser refuses fails; a remove of what is not there does not', async () => {
    const menus = chromeMenus();
    await menus.create(item('tb-link'));
    await expect(menus.create(item('tb-link'))).rejects.toThrow(/duplicate/);
    await menus.remove('tb-link');
    await expect(menus.remove('tb-link')).resolves.toBeUndefined();
  });

  it('Firefox: a remove of what is not there is no error', async () => {
    const menus = linkMenusOf(
      {
        create: (_item, done) => done(),
        remove: () => Promise.reject(new Error('not there')),
      },
      { firefox: true, lastError: () => undefined },
    );
    await expect(menus.remove('tb-link')).resolves.toBeUndefined();
    await expect(menus.create(item('tb-link'))).resolves.toBeUndefined();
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
    s.refreshed.mockClear();
    s.links.shown({ id: 10, incognito: false });
    await s.settle();
    expect(s.refreshed).not.toHaveBeenCalled();
    s.links.shown({ id: 10, incognito: true });
    await s.settle();
    expect(s.refreshed).toHaveBeenCalledTimes(1);
  });

  it('Firefox: a menu shown while a build is under way is refreshed once that build ends', async () => {
    const s = setup();
    await s.links.build();
    s.refreshed.mockClear();
    let letGo = () => {};
    s.faults.createGate = new Promise<void>((resolve) => (letGo = resolve));
    s.state.sync.tree.insert(
      {
        id: 'new',
        type: 'tab',
        chromeTabId: null,
        url: 'https://new.example/',
        title: 'new',
        pinned: false,
        active: false,
      },
      'o',
    );
    // The build for the change has removed the menu and created its first entry when the
    // menu opens: the browser shows only that much.
    const building = s.links.build();
    await s.settle();
    s.links.shown({ id: 10, incognito: false });
    await s.settle();
    expect(s.refreshed).not.toHaveBeenCalled();
    letGo();
    expect(await building).toBe(true);
    await s.settle();
    expect([...s.items.values()].map((item) => item.title)).toContain('Office (2)');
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

  it('the small window closed meanwhile: the link is added, with its undo step', async () => {
    const s = setup();
    await s.click('tb-link:open:t:o', { id: 77, incognito: true });
    const gone = {
      postMessage: () => {
        throw new Error('Attempting to use a disconnected port object');
      },
    };
    const step = await s.links.answer(s.windows[0]!, 'l', { leave: true }, gone);
    expect(s.linksIn('l')).toHaveLength(1);
    expect(step).toMatchObject({ label: 'Add link' });
  });

  it('a link in the tree that then cannot be opened is added, saved, with its undo step', async () => {
    const s = setup();
    await s.click('tb-link:open:t:o', { id: 77, incognito: true });
    s.openAddedTabs.mockRejectedValueOnce(new Error('broken'));
    const step = await s.links.answer(s.windows[0]!, 'o', { leave: true }, s.port);
    expect(s.linksIn('o')).toHaveLength(1);
    expect(step).toMatchObject({ label: 'Add link' });
    expect(step).not.toHaveProperty('close');
    expect(s.notices.at(-1)).toBe('Link saved in “Office”.');
  });

  it('a link that cannot be added is said, as the small window is closed', async () => {
    const s = setup();
    await s.click('tb-link:open:t:o', { id: 77, incognito: true });
    vi.spyOn(s.state.sync, 'addLink').mockImplementationOnce(() => {
      throw new Error('broken');
    });
    await expect(s.links.answer(s.windows[0]!, 'o', { leave: true }, s.port)).rejects.toThrow(
      'broken',
    );
    expect(s.linksIn('o')).toEqual([]);
    expect(s.notices.at(-1)).toBe('It could not be added to Tab-Bat. Try again in a moment.');
    expect(s.outcomes.at(-1)).toBe('failed');
  });

  it('a target gone while the small window asked: asked for another, nothing added', async () => {
    const s = setup();
    await s.click('tb-link:fav:t:l', { id: 77, incognito: true });
    const token = s.windows[0]!;
    s.commit.enqueue(() => void s.state.sync.tree.remove('l'));
    await s.settle();
    await s.links.answer(token, 'l', { leave: true }, s.port);
    expect(s.notices.at(-1)).toBe(
      'That target is no longer there. Right-click the link again to pick another.',
    );
    const told = s.views.at(-1) as { link?: { ask?: unknown; url: string } };
    expect(told.link?.url).toBe(LINK);
    expect(told.link?.ask).toBeUndefined();
    // The target it was asked about is forgotten: back again (an undo), it is not asked for.
    s.commit.enqueue(
      () =>
        void s.state.sync.tree.insert(
          { id: 'l', type: 'window', chromeWindowId: null, createdAt: 0, name: 'Later' },
          ROOT_ID,
        ),
    );
    await s.settle();
    expect(s.state.sync.tree.get('l')).toBeDefined();
    expect((s.links.view(token) as { link?: { ask?: unknown } }).link?.ask).toBeUndefined();
    // Still waiting, for another target (with the question again).
    await s.links.answer(token, 'o', { leave: false }, s.port);
    expect(s.views.at(-1)).toMatchObject({ link: { ask: { targetId: 'o' } } });
  });
});

/** The titles of the menu's targets (not its submenus of windows, nor the search). */
const targetTitles = (items: Map<string, MenuItem>) =>
  [...items.values()].flatMap((item) =>
    item.title && item.id.includes(':t:') ? [item.title] : [],
  );
const allMarked = (items: Map<string, MenuItem>) => {
  const titles = targetTitles(items);
  return titles.length > 0 && titles.every((title) => title.startsWith('⚠'));
};
const noneMarked = (items: Map<string, MenuItem>) => {
  const titles = targetTitles(items);
  return titles.length > 0 && titles.every((title) => !title.includes('⚠'));
};
/** Waits out a delay for changes of the tree (a few ms in these tests). */
const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('the link menu follows the window in front', () => {
  it('marks every target while a private window is in front, none for a normal one', async () => {
    const s = setup();
    await s.links.build();
    expect(noneMarked(s.items)).toBe(true);
    s.links.focused(50);
    await s.settle();
    expect(allMarked(s.items)).toBe(true);
    s.links.focused(1);
    await s.settle();
    expect(noneMarked(s.items)).toBe(true);
    expect(s.counts.rebuilt).toBe(3);
  });

  it('marks them for a window of a list kept private too', async () => {
    const s = setup();
    await s.links.build();
    s.links.focused(3);
    await s.settle();
    expect(allMarked(s.items)).toBe(true);
    // The private list's window itself is still no target.
    expect(targetTitles(s.items).join(' ')).not.toContain('Vault');
  });

  it('builds nothing when the variant stays, nor when the focus leaves the browser', async () => {
    const s = setup();
    await s.links.build();
    const read = s.counts.read;
    s.links.focused(2);
    s.links.focused(NO_WINDOW);
    await s.settle();
    // The browser was asked about window 2 only; the menu neither read nor built again.
    expect(s.counts).toEqual({ rebuilt: 1, read, asked: 1 });
    s.links.focused(50);
    await s.settle();
    s.links.focused(NO_WINDOW);
    await s.settle();
    expect(s.counts.rebuilt).toBe(2);
    expect(allMarked(s.items)).toBe(true);
  });

  it('switches at once, not after the delay for changes of the tree', async () => {
    const s = setup({ delayMs: 60000 });
    await s.links.build();
    s.links.focused(50);
    await s.settle();
    expect(allMarked(s.items)).toBe(true);
  });

  it('a switch takes along a change of the tree waiting for its delay', async () => {
    const s = setup({ delayMs: 20 });
    await s.links.build();
    s.links.changed();
    s.links.focused(50);
    await s.settle();
    const read = s.counts.read;
    // Waits out the delay: nothing is left to build.
    await waitMs(40);
    expect(s.counts.read).toBe(read);
  });

  it('builds once for any number of calls before the build starts', async () => {
    const s = setup();
    await s.links.build();
    const read = s.counts.read;
    await Promise.all([s.links.build(), s.links.build(), s.links.build()]);
    expect(s.counts.read).toBe(read + 1);
  });

  it('keeps the variant when the tree changes', async () => {
    const s = setup();
    await s.links.build();
    s.links.focused(50);
    await s.settle();
    s.commit.enqueue(() => void s.state.sync.tree.update<WindowNode>('q', { name: 'Queue on' }));
    await s.settle();
    s.links.changed();
    await waitMs(5);
    await s.links.build();
    expect(targetTitles(s.items)).toContain('⚠ Queue on (0)');
    expect(allMarked(s.items)).toBe(true);
  });

  it('a burst of focus changes: the last one decides, in one build', async () => {
    const s = setup({ slowWindows: true });
    await s.links.build();
    s.links.focused(50);
    s.links.focused(1);
    s.links.focused(50);
    // The answers come back in another order than asked.
    for (const i of [2, 0, 1]) s.answers[i]!();
    await s.settle();
    expect(allMarked(s.items)).toBe(true);
    expect(s.counts.rebuilt).toBe(2);
  });

  it('an older answer coming last does not undo a newer focus', async () => {
    const s = setup({ slowWindows: true });
    await s.links.build();
    s.links.focused(50);
    s.links.focused(1);
    s.answers[1]!();
    await s.settle();
    s.answers[0]!();
    await s.settle();
    expect(noneMarked(s.items)).toBe(true);
    expect(s.counts.rebuilt).toBe(1);
  });

  it('ignores a window that is gone', async () => {
    const s = setup();
    await s.links.build();
    s.links.focused(77);
    await s.settle();
    expect(s.counts.rebuilt).toBe(1);
    expect(s.logged).toEqual([]);
  });

  it('before the tree is loaded: remembered, and the first build uses it', async () => {
    const s = setup({ unloaded: true });
    s.links.focused(50);
    await s.settle();
    expect(s.items.size).toBe(0);
    s.state.sync = sampleSync();
    await s.links.build();
    expect(allMarked(s.items)).toBe(true);
  });

  it('the window in front at the start counts only if no focus came first', async () => {
    const s = setup();
    await s.links.build();
    s.links.focused(1);
    s.links.focused(50, true);
    await s.settle();
    expect(noneMarked(s.items)).toBe(true);

    const fresh = setup();
    await fresh.links.build();
    fresh.links.focused(50, true);
    await fresh.settle();
    expect(allMarked(fresh.items)).toBe(true);
  });

  it('Firefox: the page shown on decides until the focus moves', async () => {
    const s = setup();
    await s.links.build();
    s.links.shown({ id: 99, incognito: true });
    await s.settle();
    expect(allMarked(s.items)).toBe(true);
    // A change of the tree keeps the marks of the page shown on.
    s.links.changed();
    await waitMs(5);
    await s.links.build();
    expect(allMarked(s.items)).toBe(true);
    s.links.focused(1);
    await s.settle();
    expect(noneMarked(s.items)).toBe(true);
  });

  it('does nothing without menus for extensions', async () => {
    const s = setup({ noMenus: true });
    s.links.focused(50);
    await s.settle();
    expect(s.counts.read).toBe(0);
  });
});

describe('the link menu counts tabs', () => {
  it("shows each window's and group's tabs after its name, not after (whole window)", async () => {
    const s = setup();
    await s.links.build();
    const titles = [...s.items.values()].map((item) => item.title);
    expect(titles).toContain('Office (1)');
    expect(titles).toContain('Work (0)');
    expect(titles).toContain('(whole window)');
  });

  it('a burst of tab changes builds the menu once, with the counts after it', async () => {
    const s = setup({ delayMs: 20 });
    await s.links.build();
    expect(s.counts.rebuilt).toBe(1);
    for (let i = 0; i < 30; i++) {
      s.commit.enqueue(() => {
        s.state.sync.tree.insert(
          {
            id: `n${i}`,
            type: 'tab',
            chromeTabId: null,
            url: `https://n${i}.example/`,
            title: `n${i}`,
            pinned: false,
            active: false,
          },
          'o',
        );
      });
      // As every save of the tree does.
      s.links.changed();
    }
    await s.settle();
    await waitMs(80);
    await s.links.build();
    expect(s.counts.rebuilt).toBe(2);
    expect([...s.items.values()].map((item) => item.title)).toContain('Office (31)');
  });
});

describe('the page menu', () => {
  it('has the targets of the link menu under its own ids, on pages only', async () => {
    const s = setup();
    await s.links.build();
    const page = [...s.items.values()].filter((item) => item.id.startsWith('tb-page'));
    const link = [...s.items.values()].filter((item) => item.id.startsWith('tb-link'));
    expect(page.map((item) => item.id.replace('tb-page', 'tb-link'))).toEqual(
      link.map((item) => item.id),
    );
    expect(page.map((item) => item.title).slice(1)).toEqual(
      link.map((item) => item.title).slice(1),
    );
    expect(s.items.get('tb-page')).toMatchObject({
      title: 'Tab-Bat: Add this page to',
      contexts: ['page'],
      documentUrlPatterns: PAGE_MENU_PATTERNS,
    });
    expect(page.every((item) => item.contexts.join() === 'page')).toBe(true);
    // Only the top entry carries the pages; the menu on links shows on every page.
    expect(page.filter((item) => item.documentUrlPatterns)).toHaveLength(1);
    expect(link.every((item) => item.contexts.join() === 'link' && !item.documentUrlPatterns)).toBe(
      true,
    );
  });

  it('with "Move this tab to" on too: both under one entry "Tab-Bat", with short titles', async () => {
    const s = setup({ moveOn: true });
    await s.links.build();
    expect(s.items.get('tb-pages')).toMatchObject({
      title: 'Tab-Bat',
      contexts: ['page'],
      documentUrlPatterns: PAGE_MENU_PATTERNS,
    });
    expect(s.items.get('tb-page')).toMatchObject({
      parentId: 'tb-pages',
      title: 'Add this page to',
    });
    expect(s.items.get('tb-move')).toMatchObject({
      parentId: 'tb-pages',
      title: 'Move this tab to',
    });
    expect(s.items.get('tb-page')?.documentUrlPatterns).toBeUndefined();
    // One switched off again: the other back on its own, with its full title.
    s.faults.moveOn = false;
    expect(await s.links.build()).toBe(true);
    expect(s.items.has('tb-pages')).toBe(false);
    expect(s.items.has('tb-move')).toBe(false);
    expect(s.items.get('tb-page')).toMatchObject({ title: 'Tab-Bat: Add this page to' });
    expect(s.items.get('tb-page')?.parentId).toBeUndefined();
  });

  it('is switched on and off on its own', async () => {
    const pageOnly = setup({ on: false });
    await pageOnly.links.build();
    expect(pageOnly.items.has('tb-page:find')).toBe(true);
    expect([...pageOnly.items.keys()].some((id) => id.startsWith('tb-link'))).toBe(false);
    const linkOnly = setup({ pageOn: false });
    await linkOnly.links.build();
    expect(linkOnly.items.has('tb-link:find')).toBe(true);
    expect([...linkOnly.items.keys()].some((id) => id.startsWith('tb-page'))).toBe(false);
    // Switched on later: built at the next change.
    linkOnly.faults.pageOn = true;
    expect(await linkOnly.links.build()).toBe(true);
    expect(linkOnly.items.has('tb-page:find')).toBe(true);
  });

  it('marks its targets on a private page too', async () => {
    const s = setup();
    s.links.shown({ id: 99, incognito: true });
    await s.settle();
    const titles = targetTitles(s.items).filter((title) => title.includes('Queue'));
    expect(titles.length).toBeGreaterThan(1);
    expect(allMarked(s.items)).toBe(true);
  });

  it("adds a copy of the tab's page, opened in the background, as one step to undo", async () => {
    const s = setup({ label: async () => 'Never' });
    await s.pageClick('tb-page:open:t:o');
    const [added] = s.pagesIn('o');
    expect(added).toMatchObject({ title: 'A page', chromeTabId: null });
    expect(s.opened).toEqual([[added!.id]]);
    expect(s.commit.latest('undo')).toMatchObject({ label: 'Add page', close: [added!.id] });
    expect(s.notices.at(-1)).toBe('Page opened in the background in “Office”.');
    // The page itself is left as it is: no label read, its own tab untouched.
    expect(s.labelAsked).toEqual([]);
    expect(s.state.sync.tree.get('o1')).toMatchObject({ chromeTabId: 10 });
  });

  it("Firefox: goes into the container most of the target's tabs are in", async () => {
    const s = setup();
    s.commit.enqueue(() => void s.state.sync.tree.update<TabNode>('o1', { container: 'work' }));
    await s.settle();
    await s.pageClick('tb-page:open:t:o');
    expect(s.pagesIn('o')).toMatchObject([{ container: 'work' }]);
  });

  it('saves it in a saved target; the targets used last are those of the link menu', async () => {
    const s = setup();
    await s.pageClick('tb-page:fav:t:l');
    expect(s.pagesIn('l')).toHaveLength(1);
    expect(s.opened).toEqual([]);
    expect(s.notices.at(-1)).toBe('Page saved in “Later”.');
    await s.click('tb-link:open:t:o');
    expect(s.used()).toEqual(['o', 'l']);
    await s.links.build();
    expect(s.items.get('tb-page:recent:t:o')?.title).toBe('↻ Office (2)');
    expect(s.items.get('tb-link:recent:t:l')?.title).toBe('↻ Later (1)');
  });

  it("takes the tab's address and title, else the click's; only web pages and files", async () => {
    const s = setup();
    // The tab's own address, whatever page the click names.
    await s.pageClick(
      'tb-page:fav:t:l',
      { id: 10, incognito: false, url: PAGE, title: '  A \n page ' },
      'https://other.example/',
    );
    expect(s.pagesIn('l').map((tab) => tab.title)).toEqual(['A page']);
    await s.pageClick('tb-page:fav:t:l', { id: 10, incognito: false }, PAGE);
    expect(s.pagesIn('l').map((tab) => tab.title)).toEqual(['A page', PAGE]);
    await s.pageClick('tb-page:fav:t:l', {
      id: 10,
      incognito: false,
      url: 'chrome://settings/',
      title: 'Settings',
    });
    expect(s.state.sync.tree.childrenOf('l')).toHaveLength(2);
    expect(s.notices.at(-1)).toBe('Only web pages and files can be added to Tab-Bat.');
  });

  it('opens the small window for "Find a target …", as one for a page', async () => {
    const s = setup();
    await s.pageClick('tb-page:find');
    await s.click('tb-link:find');
    expect(s.windows.map((token) => s.windowMenus.get(token))).toEqual(['page', 'link']);
    expect(s.links.view(s.windows[0]!)).toMatchObject({
      link: { url: PAGE, title: 'A page' },
    });
    await s.links.answer(s.windows[0]!, 'l', { leave: false }, s.port);
    expect(s.pagesIn('l')).toHaveLength(1);
    expect(s.notices.at(-1)).toBe('Page saved in “Later”.');
  });

  it('a target gone while the small window asked: said for a page', async () => {
    const s = setup();
    await s.pageClick('tb-page:fav:t:l', { id: 77, incognito: true, url: PAGE, title: 'Secret' });
    s.commit.enqueue(() => void s.state.sync.tree.remove('l'));
    await s.settle();
    await s.links.answer(s.windows[0]!, 'l', { leave: true }, s.port);
    expect(s.notices.at(-1)).toBe(
      'That target is no longer there. Right-click the page again to pick another.',
    );
  });
});

describe('a page in a private window', () => {
  const secret = { id: 77, incognito: true, url: 'https://secret.example/', title: 'Secret' };
  /** The private page's address or title in the tree, the targets used last, the log or a notice. */
  const leaked = (s: ReturnType<typeof setup>) =>
    [...s.state.sync.tree.map.values()].some(
      (node) => node.type === 'tab' && (node.url === secret.url || node.title === secret.title),
    ) || /secret/i.test(JSON.stringify([s.used(), s.logged, s.notices]));

  it('goes into a normal list only after the yes; nothing of it is kept before', async () => {
    const s = setup();
    await s.pageClick('tb-page:open:t:o', secret);
    await s.pageClick('tb-page:fav:t:l', secret);
    expect(s.windows).toHaveLength(2);
    expect(s.windowMenus.get(s.windows[0]!)).toBe('page');
    expect(s.links.view(s.windows[0]!)).toMatchObject({
      link: { url: secret.url, title: 'Secret', fromPrivate: {}, ask: { targetId: 'o' } },
    });
    // The window's pick alone is not the yes; cancelled, it is gone.
    await s.links.answer(s.windows[0]!, 'l', { leave: false }, s.port);
    s.links.cancel(s.windows[1]!);
    expect(leaked(s)).toBe(false);
    expect(s.used()).toEqual([]);
    expect(s.opened).toEqual([]);

    await s.links.answer(s.windows[0]!, 'o', { leave: true }, s.port);
    expect(s.state.sync.tree.childrenOf('o')).toContainEqual(
      expect.objectContaining({ url: secret.url, title: 'Secret' }),
    );
    expect(s.views.at(-1)).toEqual({ type: 'link', token: s.windows[0], added: true });
  });

  it('a tab the browser does not name counts as private', async () => {
    const s = setup();
    s.links.clicked(
      { menuItemId: 'tb-page:fav:t:l', pageUrl: 'https://secret.example/' },
      undefined,
    );
    await s.settle();
    expect(s.state.sync.tree.childrenOf('l')).toEqual([]);
    expect(s.links.view(s.windows[0]!)).toMatchObject({ link: { fromPrivate: {} } });
  });

  it('a page of a private list goes within it without a question, unnamed', async () => {
    const s = setup();
    await s.pageClick('tb-page:find', { ...secret, id: 30, incognito: false });
    const token = s.windows[0]!;
    expect(s.links.view(token)).toMatchObject({ link: { fromPrivate: { list: 'Vault' } } });
    await s.links.answer(token, 'v', { leave: false }, s.port);
    expect(s.state.sync.tree.childrenOf('v')).toHaveLength(2);
    expect(s.notices.at(-1)).toBe('Page opened in the background.');
    expect(s.used()).toEqual([]);
  });
});

describe('the question in an open view of Tab-Bat', () => {
  it('is the Tab-Bat window only: not a side panel, not the tree page in a tab', () => {
    const tabBat = { port: 'Tab-Bat window', treePage: true, windowId: 9 };
    const panel = { port: 'side panel', treePage: false };
    const inTab = { port: 'tree page in a tab', treePage: true, windowId: 1 };
    const quickList = { port: 'small window', treePage: false, windowId: 9 };
    expect(questionView([panel, tabBat, inTab, quickList], 9)).toBe('Tab-Bat window');
    // A side panel alone does not get the keyboard: the small window asks.
    expect(questionView([panel], 9)).toBeUndefined();
    expect(questionView([inTab, quickList], 9)).toBeUndefined();
    expect(questionView([tabBat], null)).toBeUndefined();
    // Of several, the one that connected last.
    const again = { port: 'Tab-Bat window, again', treePage: true, windowId: 9 };
    expect(questionView([tabBat, again], 9)).toBe('Tab-Bat window, again');
  });

  it('is asked there instead of in the small window; nothing goes over before the yes', async () => {
    const s = setup({ view: true });
    await s.click('tb-link:open:t:o', { id: 77, incognito: true });
    expect(s.windows).toEqual([]);
    expect(s.inView).toEqual([{ token: expect.any(String), menu: 'link' }]);
    const { token } = s.inView[0]!;
    expect(s.linksIn('o')).toEqual([]);
    expect(s.links.view(token)).toMatchObject({
      link: { title: 'A story', fromPrivate: {}, ask: { targetId: 'o', label: 'Office' } },
    });
    // The view's answer without the yes is asked again, as the small window's.
    await s.links.answer(token, 'o', { leave: false }, s.port);
    expect(s.linksIn('o')).toEqual([]);
    await s.links.answer(token, 'o', { leave: true }, s.port);
    expect(s.linksIn('o')).toHaveLength(1);
    expect(s.views.at(-1)).toEqual({ type: 'link', token, added: true });
  });

  it('only the question: "Find a target …" and a target gone pick in the small window', async () => {
    const s = setup({ view: true });
    await s.click('tb-link:find', { id: 77, incognito: true });
    await s.click('tb-link:open:t:gone', { id: 77, incognito: true });
    expect(s.windows).toHaveLength(2);
    expect(s.inView).toEqual([]);
    // A link that asks nothing goes in at once, as before.
    await s.click('tb-link:open:t:o');
    expect(s.linksIn('o')).toHaveLength(1);
    expect(s.inView).toEqual([]);
  });

  it('closing the view counts as no, also for a question it had not shown yet', async () => {
    const s = setup({ view: true });
    await s.click('tb-link:open:t:o', { id: 77, incognito: true });
    await s.click('tb-link:fav:t:l', { id: 77, incognito: true });
    const [first, second] = s.inView.map((q) => q.token);
    // Another view closing changes nothing.
    s.links.viewClosed({ name: 'another view' });
    expect(s.links.view(first!)).toMatchObject({ link: { ask: { targetId: 'o' } } });
    s.links.viewClosed(VIEW);
    for (const token of [first!, second!]) {
      expect(s.links.view(token)).toEqual({ type: 'link', token });
      await s.links.answer(token, 'o', { leave: true }, s.port);
      expect(s.views.at(-1)).toEqual({ type: 'link', token });
    }
    expect(s.linksIn('o')).toEqual([]);
    expect(s.linksIn('l')).toEqual([]);
  });

  it('a view that cannot take it: the small window asks', async () => {
    const s = setup({ viewFails: true });
    await s.click('tb-link:open:t:o', { id: 77, incognito: true });
    expect(s.windows).toHaveLength(1);
    expect(s.logged).toEqual(['link-view-error']);
    await s.links.answer(s.windows[0]!, 'o', { leave: true }, s.port);
    expect(s.linksIn('o')).toHaveLength(1);
  });

  it('a target gone while the view asked: the small window picks another', async () => {
    const s = setup({ view: true });
    await s.click('tb-link:fav:t:l', { id: 77, incognito: true });
    const { token } = s.inView[0]!;
    s.commit.enqueue(() => void s.state.sync.tree.remove('l'));
    await s.settle();
    await s.links.answer(token, 'l', { leave: true }, s.port);
    expect(s.notices.at(-1)).toBe(
      'That target is no longer there. Right-click the link again to pick another.',
    );
    // Told the view without a question: it is done there.
    const told = s.views.at(-1) as { link?: { ask?: unknown } };
    expect(told.link).toBeDefined();
    expect(told.link?.ask).toBeUndefined();
    expect(s.windows).toEqual([token]);
    // The view closing now leaves it to the small window.
    s.links.viewClosed(VIEW);
    await s.links.answer(token, 'o', { leave: true }, s.port);
    expect(s.linksIn('o')).toHaveLength(1);
  });

  it('a target gone before the view asks for it: the same', async () => {
    const s = setup({ view: true });
    await s.click('tb-link:fav:t:l', { id: 77, incognito: true });
    const { token } = s.inView[0]!;
    s.commit.enqueue(() => void s.state.sync.tree.remove('l'));
    await s.settle();
    const told = s.links.view(token) as { link?: { ask?: unknown } };
    expect(told.link?.ask).toBeUndefined();
    expect(s.windows).toEqual([token]);
    expect(s.notices).toHaveLength(1);
  });

  it('after the answer, a yes or a no, the window the menu was used in is in front again', async () => {
    const s = setup({ view: true });
    const tab = { id: 77, windowId: 50, incognito: true };
    await s.click('tb-link:open:t:o', tab);
    // Not answered yet: the background asks again.
    await s.links.answer(s.inView[0]!.token, 'o', { leave: false }, s.port);
    expect(s.toFront).toEqual([]);
    await s.links.answer(s.inView[0]!.token, 'o', { leave: true }, s.port);
    expect(s.toFront).toEqual([50]);
    await s.click('tb-link:open:t:o', tab);
    s.links.cancel(s.inView[1]!.token);
    expect(s.toFront).toEqual([50, 50]);
  });

  it('only after the last question of the view; never for the small window or a view that closed', async () => {
    const s = setup({ view: true });
    const tab = { id: 77, windowId: 50, incognito: true };
    await s.click('tb-link:open:t:o', tab);
    await s.click('tb-link:fav:t:l', tab);
    s.links.cancel(s.inView[0]!.token);
    expect(s.toFront).toEqual([]);
    s.links.cancel(s.inView[1]!.token);
    expect(s.toFront).toEqual([50]);
    await s.click('tb-link:open:t:o', tab);
    s.links.viewClosed(VIEW);
    await s.click('tb-link:find', tab);
    s.links.cancel(s.windows[0]!);
    expect(s.toFront).toEqual([50]);
  });

  it('"Move this tab to" asks there too', async () => {
    const s = setup({ view: true, moveOn: true });
    // The tab of the private list "Vault" to "Office": out of a private list.
    s.links.clicked({ menuItemId: 'tb-move:open:t:o' }, { id: 30, incognito: false });
    await s.settle();
    expect(s.windows).toEqual([]);
    expect(s.inView).toEqual([{ token: expect.any(String), menu: 'move' }]);
    expect(s.links.view(s.inView[0]!.token)).toMatchObject({
      link: { nodeId: 'v1', ask: { targetId: 'o' } },
    });
  });
});
