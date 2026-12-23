/**
 * Getting titles through the real handlers, queue and database (see `test-background.ts`),
 * with a browser whose pages show what the test says. The tabs opened for it must never
 * reach the tree, whatever comes in between.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'wxt/browser';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import type { PageTab } from '../tree/page-title';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type ListId, type TabNode } from '../tree/types';
import { persisted, testBackground, type Persisted } from './test-background';
import { TITLES_ASK, TITLES_AT_ONCE } from './title-run';
import { QUIT_MS, TITLE_TAB_CREATE_MS } from './title-tabs';

type Background = Awaited<ReturnType<typeof testBackground>>;
type Tab = Browser.tabs.Tab;

const url = (name: string) => `https://example.com/${name}`;

/** The browser: what its pages show, and the tabs opened for titles (from id 100). */
function pages(t: Background) {
  const model = t.browserModel;
  let next = 100;
  const world = {
    /** What an address shows; without an entry, a title of its own at once. */
    show: new Map<string, PageTab>(),
    opened: [] as number[],
    /** Holds back the answer to `tabs.create`. */
    answer: Promise.resolve() as Promise<void>,
    /** The same for tabs only, not for the private window. */
    tabAnswer: Promise.resolve() as Promise<void>,
    /** What the browser makes of the address of a new tab: writes it anew, or is sent on. */
    asOpened: (address: string) => address,
    eventBeforeAnswer: true,
    /** The tabs sent on to another page, with the address. */
    sent: [] as [number, string][],
    /**
     * A tab sent on shows the page before, done loading, for this long (as Firefox reports it),
     * and only then starts the next page.
     */
    navigateAfter: 0,
    /** The private windows opened for titles. */
    privateWindows: [] as number[],
    /** Refuses to open a private window. */
    refusePrivate: false,
    raw(id: number): Tab | undefined {
      const tab = model.tab(id);
      if (!tab) return undefined;
      const page = { title: `Title ${tab.url!.split('/').pop()}`, status: 'complete' };
      return { ...tab, ...(id >= 100 ? (world.show.get(tab.url!) ?? page) : {}) } as Tab;
    },
    close(id: number, isWindowClosing = false) {
      const tab = model.tab(id);
      if (!tab) return;
      model.removeTab(id);
      t.events.tabRemoved(id, { windowId: tab.windowId, isWindowClosing });
      // A private window goes with its last tab, as in the browser.
      const window = model.windows.get(tab.windowId);
      if (window?.incognito && window.tabs.length === 0) {
        model.windows.delete(tab.windowId);
        t.events.windowRemoved(tab.windowId);
      }
    },
    front(id: number) {
      const { windowId } = model.tab(id)!;
      for (const other of model.windows.get(windowId)!.tabs) other.active = other.id === id;
      t.events.tabActivated({ tabId: id, windowId });
    },
    /** The tabs opened for titles that are still there. */
    left: () => world.opened.filter((id) => model.tab(id)),
  };
  const create = async (properties: Browser.tabs.CreateProperties) => {
    expect(properties.active).toBe(false);
    const id = next++;
    const tab = model.addTab(properties.windowId!, id, world.asOpened(properties.url!));
    world.opened.push(id);
    if (world.eventBeforeAnswer) t.events.tabCreated(tab);
    await Promise.all([world.answer, world.tabAnswer]);
    if (!world.eventBeforeAnswer) t.events.tabCreated(tab);
    return tab;
  };
  const get = (id: number) => {
    const tab = world.raw(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab with id'));
  };
  const query = ({ windowId }: { windowId?: number }) =>
    Promise.resolve(
      [...model.windows.values()]
        .filter((window) => windowId === undefined || window.id === windowId)
        .flatMap((window) => window.tabs.map((tab) => world.raw(tab.id))),
    );
  const remove = (ids: number | number[]) => {
    for (const id of [ids].flat()) world.close(id);
    return Promise.resolve();
  };
  const update = (id: number, change: { active?: boolean; url?: string }) => {
    if (change.active) world.front(id);
    const { url } = change;
    if (url !== undefined) {
      if (!model.tab(id)) return Promise.reject(new Error('No tab with id'));
      world.sent.push([id, url]);
      const go = () => {
        const raw = [...model.windows.values()].flatMap((w) => w.tabs).find((x) => x.id === id);
        if (!raw) return;
        raw.url = url;
        t.events.tabUpdated(id, { status: 'loading', url }, world.raw(id)!);
      };
      if (world.navigateAfter > 0) setTimeout(go, world.navigateAfter);
      else go();
    }
    return get(id);
  };
  let nextWindow = 50;
  const createWindow = async (properties: Browser.windows.CreateData) => {
    if (world.refusePrivate) throw new Error('Private windows are not allowed');
    expect(properties).toMatchObject({ incognito: true, state: 'minimized' });
    const windowId = nextWindow++;
    model.open(windowId, true);
    const id = next++;
    const tab = model.addTab(windowId, id, properties.url as string);
    world.opened.push(id);
    world.privateWindows.push(windowId);
    t.events.windowCreated({ id: windowId, incognito: true });
    t.events.tabCreated(tab);
    await world.answer;
    return { id: windowId, incognito: true, type: 'normal', tabs: [tab] };
  };
  const removeWindow = (windowId: number) => {
    for (const tab of [...(model.windows.get(windowId)?.tabs ?? [])]) world.close(tab.id, true);
    if (model.windows.delete(windowId)) t.events.windowRemoved(windowId);
    return Promise.resolve();
  };
  const windows = () =>
    [...model.windows.values()].map(({ id, incognito }) => ({ id, incognito, type: 'normal' }));
  vi.spyOn(browser.tabs, 'create').mockImplementation(create as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(get as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(query as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(remove as never);
  vi.spyOn(browser.tabs, 'update').mockImplementation(update as never);
  vi.spyOn(browser.windows, 'getAll').mockImplementation((() =>
    Promise.resolve(windows())) as never);
  vi.spyOn(browser.windows, 'getLastFocused').mockImplementation((() =>
    Promise.resolve(windows().at(-1))) as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(createWindow as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(removeWindow as never);
  return world;
}

/** A saved window whose tabs show only their addresses. */
async function savedWindow(t: Background, id: string, names: string[], list: ListId = MAIN_LIST) {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert(
      { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list, name: id },
      ROOT_ID,
    );
    for (const name of names) {
      tree.insert(
        {
          id: name,
          type: 'tab',
          chromeTabId: null,
          url: url(name),
          title: url(name),
          pinned: false,
          active: false,
        },
        id,
      );
    }
  });
  await t.settle();
}

/** Saved tabs with these addresses, by id, in the saved window "w". */
async function savedTabs(t: Background, tabs: Record<string, string>) {
  t.commit.enqueue(() => {
    for (const [id, address] of Object.entries(tabs)) {
      t.state.sync.tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: address,
          title: address,
          pinned: false,
          active: false,
        },
        'w',
      );
    }
  });
  await t.settle();
}

/** A window open with one tab (1), and the saved window "w" with these tabs. */
async function setUp(names: string[], kept?: Persisted) {
  const t = await testBackground(kept ? { persisted: kept } : {});
  const world = pages(t);
  t.browserModel.open(1, false);
  t.events.tabCreated(t.browserModel.addTab(1, 1, url('mine')));
  await t.settle();
  await savedWindow(t, 'w', names);
  return { t, world };
}

const titleOf = (t: Background, id: string) =>
  (t.state.sync.tree.get(id) as TabNode | undefined)?.title;
const notices = (t: Background) =>
  t.views.flatMap((view) => (view.type === 'notice' ? [view.message] : []));
/** The addresses of all tabs in the tree. */
const entries = (t: Background) =>
  [...t.state.sync.tree.all()].flatMap((node) => (node.type === 'tab' ? [node.url] : [])).sort();

/** Lets time pass, in steps shorter than the pages are looked at. */
async function pass(t: Background, ms: number) {
  for (let left = ms; left > 0; left -= 50) await vi.advanceTimersByTimeAsync(50);
  await t.settle();
}

/** The one notice at the end. */
function expectSaid(
  t: Background,
  done: Partial<Parameters<typeof texts.background.titlesDone>[0]>,
) {
  const nothing = {
    ...{ titles: 0, elsewhere: 0, none: 0, left: 0 },
    ...{ stopped: false, noWindow: false, privateRefused: false, privateInUse: false, title: '' },
  };
  expect(notices(t)).toEqual([texts.background.titlesDone({ ...nothing, total: 1, ...done })]);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('getting titles', () => {
  it.each([true, false])(
    'writes the title and closes the tab (its event before the answer: %s)',
    async (eventBeforeAnswer) => {
      const { t, world } = await setUp(['a']);
      world.eventBeforeAnswer = eventBeforeAnswer;
      const before = entries(t);
      await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
      await pass(t, 500);
      expect(world.left()).toEqual([100]);
      expect(entries(t)).toEqual(before);
      expect(browser.tabs.update).toHaveBeenCalledWith(100, { muted: true });
      expect(t.views).toContainEqual({ type: 'title-progress', done: 0, total: 1 });
      await pass(t, 2000);
      expect(titleOf(t, 'a')).toBe('Title a');
      expect(t.state.sync.tree.get('a')).toMatchObject({ chromeTabId: null, parentId: 'w' });
      expect(world.left()).toEqual([]);
      expect(entries(t)).toEqual(before);
      expect(t.titleRecords.now).toEqual([]);
      expect(t.views.findLast((view) => view.type === 'title-progress')).toEqual({
        type: 'title-progress',
      });
      expectSaid(t, { titles: 1, title: 'Title a' });
    },
  );

  it('the notice on a single tab names the new title, shortened', async () => {
    const { t, world } = await setUp(['a']);
    world.show.set(url('a'), { url: url('a'), title: 'Word '.repeat(60), status: 'complete' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 2500);
    expect(notices(t)[0]).toMatch(/“Word Word .*…”$/);
    expect(notices(t)[0]!.length).toBeLessThan(120);
  });

  it('a warning of the browser, an interim or error title never replaces a good one', async () => {
    const { t, world } = await setUp(['a', 'b', 'c', 'd']);
    const names = ['a', 'b', 'c', 'd'];
    t.commit.enqueue(() => {
      for (const id of names) t.state.sync.tree.update<TabNode>(id, { title: `Good ${id}` });
    });
    const shows = ['Datenschutzfehler', 'Just a moment...', '404 Not Found', 'Good d'];
    names.forEach((id, n) =>
      world.show.set(url(id), { url: url(id), title: shows[n]!, status: 'complete' }),
    );
    await t.fromView({ type: 'get-titles', nodeIds: names });
    await pass(t, 25_000);
    expect(names.map((id) => titleOf(t, id))).toEqual(names.map((id) => `Good ${id}`));
    expectSaid(t, { titles: 1, none: 3, total: 4 });
    // The title was right already: nothing to undo.
    expect(t.commit.latest('undo')).toBeUndefined();
  });

  it('several, with "parallel": a few at a time, all of them one step to undo', async () => {
    const names = ['a', 'b', 'c', 'd', 'e'];
    const { t, world } = await setUp(names);
    t.titleWay.parallel = true;
    const titles = () => names.map((name) => titleOf(t, name));
    const fetched = names.map((name) => `Title ${name}`);
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 500);
    expect(world.opened).toHaveLength(TITLES_AT_ONCE);
    await pass(t, 4000);
    expect(titles()).toEqual(fetched);
    expectSaid(t, { titles: 5, total: 5 });
    expect(t.commit.latest('undo')?.label).toMatch(/and 4 more$/);
    await t.fromView({ type: 'undo' });
    expect(titles()).toEqual(names.map(url));
    await t.fromView({ type: 'redo' });
    expect(titles()).toEqual(fetched);
  });

  it('what the user does meanwhile stays a step of its own', async () => {
    const { t, world } = await setUp(['a', 'b']);
    world.show.set(url('b'), { title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 2500);
    await t.fromView({ type: 'rename', nodeId: 'w', name: 'Mine' });
    world.show.delete(url('b'));
    await pass(t, 2500);
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual(['Title a', 'Title b']);
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get('w')).toMatchObject({ name: 'w' });
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual(['Title a', 'Title b']);
    await t.fromView({ type: 'undo' });
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual([url('a'), url('b')]);
  });

  it('another address or no answer: the entry keeps its title, and the notice says so', async () => {
    const { t, world } = await setUp(['a', 'b', 'c']);
    world.show.set(url('a'), { url: url('login'), title: 'Sign in', status: 'complete' });
    world.show.set(url('b'), { url: '', title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 14_000);
    expect(notices(t)).toEqual([]);
    await pass(t, 6000);
    expect(['a', 'b', 'c'].map((id) => titleOf(t, id))).toEqual([url('a'), url('b'), 'Title c']);
    expectSaid(t, { titles: 1, elsewhere: 1, none: 1, total: 3 });
    expect(world.left()).toEqual([]);
  });

  it('stopped, with "parallel": the titles there stay, the tabs close, the rest is not opened', async () => {
    const { t, world } = await setUp(['a', 'b', 'c', 'd', 'e']);
    t.titleWay.parallel = true;
    for (const name of ['b', 'c', 'd']) {
      world.show.set(url(name), { title: '', status: 'loading' });
    }
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 2500);
    await t.fromView({ type: 'stop-titles' });
    await pass(t, 500);
    expect(titleOf(t, 'a')).toBe('Title a');
    expectSaid(t, { titles: 1, total: 5, stopped: true });
    expect(world.opened).toHaveLength(4);
    expect(world.left()).toEqual([]);
  });

  it('tabs asked for meanwhile join the run; one already in it is done once', async () => {
    const { t, world } = await setUp(['a', 'b']);
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 3000);
    expect(world.opened).toHaveLength(1);
    expect(world.sent).toEqual([[100, url('b')]]);
    expectSaid(t, { titles: 2, total: 2 });
  });

  it('closing all windows ends it, and its tabs are closed first', async () => {
    const { t, world } = await setUp(['a', 'b']);
    world.show.set(url('a'), { title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const closing = t.fromView({ type: 'save-close-all' });
    await pass(t, 1000);
    await closing;
    expect(world.left()).toEqual([]);
    expectSaid(t, { stopped: true });
  });

  it.each(['saveAndCloseAll', 'saveCloseQuit'] as const)(
    'so does a keyboard shortcut for it, which calls the action itself: %s',
    async (action) => {
      const { t, world } = await setUp(['a', 'b']);
      world.show.set(url('a'), { title: '', status: 'loading' });
      await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
      await pass(t, 300);
      expect(world.left()).toEqual([100]);
      t.commit.enqueue(async () => void (await t.actions[action]()));
      await pass(t, 1000);
      expect(world.left()).toEqual([]);
      expectSaid(t, { stopped: true });
    },
  );

  it('undo ends it: its titles are taken back, none is written after, and redo stays', async () => {
    const { t, world } = await setUp(['a', 'b']);
    world.show.set(url('b'), { title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 2500);
    expect(titleOf(t, 'a')).toBe('Title a');
    world.show.delete(url('b'));
    await t.fromView({ type: 'undo' });
    await pass(t, 4000);
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual([url('a'), url('b')]);
    expect(world.left()).toEqual([]);
    expect(notices(t).at(-1)).toBe('Stopped. 0 of 2 titles fetched.');
    await t.fromView({ type: 'redo' });
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual(['Title a', url('b')]);
  });

  it('a look at a page under way as undo comes writes no title after it', async () => {
    const { t, world } = await setUp(['a', 'b']);
    world.show.set(url('b'), { title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 2500);
    world.show.delete(url('b'));
    await pass(t, 500);
    // The browser answers the next look only after the undo, by when the title has stayed.
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const [b] = world.left();
    vi.mocked(browser.tabs.get).mockImplementation((() => held.then(() => world.raw(b!))) as never);
    await pass(t, 1500);
    await t.fromView({ type: 'undo' });
    answer();
    await pass(t, 1000);
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual([url('a'), url('b')]);
    await t.fromView({ type: 'redo' });
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual(['Title a', url('b')]);
  });

  it('undo of another step ends it too; its own titles still count', async () => {
    const { t, world } = await setUp(['a', 'b']);
    world.show.set(url('b'), { title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 2500);
    await t.fromView({ type: 'rename', nodeId: 'w', name: 'Mine' });
    await t.fromView({ type: 'undo' });
    await pass(t, 1000);
    expect(titleOf(t, 'a')).toBe('Title a');
    expect(notices(t).at(-1)).toBe('Stopped. 1 of 2 titles fetched.');
  });

  it('its window closes: the page is tried once more in another', async () => {
    const { t, world } = await setUp(['a']);
    t.browserModel.open(2, false);
    t.events.tabCreated(t.browserModel.addTab(2, 2, url('two')));
    await t.settle();
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const { windowId } = t.browserModel.tab(100)!;
    world.close(100, true);
    t.browserModel.windows.delete(windowId);
    await pass(t, 3000);
    expect(world.opened).toHaveLength(2);
    expect(titleOf(t, 'a')).toBe('Title a');
    expectSaid(t, { titles: 1, title: 'Title a' });
  });

  it('its window closes and none is left: the notice says so', async () => {
    const { t, world } = await setUp(['a']);
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    world.close(100, true);
    t.browserModel.windows.clear();
    await pass(t, 1000);
    expectSaid(t, { noWindow: true });
  });

  it('"in a private window" where it is not allowed: many are asked about as without it', async () => {
    const names = Array.from({ length: TITLES_ASK }, (_, n) => `p${n}`);
    const { t, world } = await setUp(names);
    Object.assign(t.titleWay, { parallel: true, privateWindow: true, privateAllowed: false });
    const request = { type: 'get-titles' as const, nodeIds: ['w'], missing: true };
    await t.fromView(request);
    await pass(t, 500);
    expect(world.opened).toEqual([]);
    expect(t.views).toContainEqual({ type: 'confirm-open', count: TITLES_ASK, request });
  });

  it('many are asked about first with "parallel", with how many pages would open', async () => {
    const names = Array.from({ length: TITLES_ASK }, (_, n) => `p${n}`);
    const { t, world } = await setUp(names);
    t.titleWay.parallel = true;
    const request = { type: 'get-titles' as const, nodeIds: ['w'], missing: true };
    await t.fromView(request);
    await pass(t, 500);
    expect(world.opened).toEqual([]);
    expect(t.views).toContainEqual({ type: 'confirm-open', count: TITLES_ASK, request });
    await t.fromView({ ...request, confirmed: true });
    await pass(t, 500);
    expect(world.opened).toHaveLength(TITLES_AT_ONCE);
    await t.fromView({ type: 'stop-titles' });
    await pass(t, 1000);
  });

  it('a few are not asked about', async () => {
    const names = Array.from({ length: TITLES_ASK - 1 }, (_, n) => `p${n}`);
    const { t, world } = await setUp(names);
    t.titleWay.parallel = true;
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 500);
    expect(world.opened).toHaveLength(TITLES_AT_ONCE);
    await t.fromView({ type: 'stop-titles' });
    await pass(t, 1000);
  });

  it('an entry changed, moved or deleted meanwhile is left as it is', async () => {
    const { t } = await setUp(['a', 'b', 'c']);
    // All three pages open before the changes.
    t.titleWay.parallel = true;
    await savedWindow(t, 'other', ['x']);
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b', 'c'] });
    await pass(t, 300);
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>('a', { title: 'Renamed' });
      t.state.sync.tree.move('b', 'other');
    });
    await t.fromView({ type: 'delete', nodeId: 'c' });
    await pass(t, 3000);
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual(['Renamed', url('b')]);
    expect(t.state.sync.tree.get('c')).toBeUndefined();
    expectSaid(t, { left: 3, total: 3 });
  });

  it('without a browser window nothing opens, and the notice says why', async () => {
    const { t, world } = await setUp(['a']);
    t.browserModel.windows.clear();
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 500);
    expect(world.opened).toEqual([]);
    expectSaid(t, { noWindow: true });
  });

  it('refused for private lists, also for one made private while the page loads', async () => {
    const secret = listId('secret');
    const t = await testBackground({
      lists: [
        { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
        { id: secret, name: 'Secret', archiveSize: 50, private: true },
      ],
    });
    const world = pages(t);
    t.browserModel.open(1, false);
    t.events.tabCreated(t.browserModel.addTab(1, 1, url('mine')));
    await t.settle();
    await savedWindow(t, 'hidden', ['s'], secret);
    const asked = ['hidden', 's'];
    await t.fromView({ type: 'get-titles', nodeIds: asked, missing: true });
    await t.fromView({ type: 'get-titles', nodeIds: asked });
    await pass(t, 1000);
    expect(world.opened).toEqual([]);

    await savedWindow(t, 'w', ['a']);
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    expect(world.opened).toHaveLength(1);
    vi.spyOn(t.lists, 'keptPrivate').mockReturnValue(true);
    await pass(t, 2500);
    expect(titleOf(t, 'a')).toBe(url('a'));
  });
});

describe('the tab opened for a title', () => {
  it('a tab of the user’s opened at the same moment comes into the tree after it', async () => {
    const { t, world } = await setUp(['a']);
    let answer = () => {};
    world.answer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 100);
    t.events.tabCreated(t.browserModel.addTab(1, 2, url('new')));
    await pass(t, 100);
    expect(entries(t)).toEqual([url('a'), url('mine')]);
    answer();
    await pass(t, 100);
    expect(entries(t)).toEqual([url('a'), url('mine'), url('new')]);
    await pass(t, 2500);
    expect(titleOf(t, 'a')).toBe('Title a');
  });

  it('one opened with Ctrl+T then goes below the tab it was opened from', async () => {
    const { t, world } = await setUp(['a']);
    t.state.newTabBelow = true;
    const arrange = vi.spyOn(t.actions, 'arrangeNewTab').mockResolvedValue(true);
    let answer = () => {};
    world.answer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 100);
    // The browser brings it to the front right after its event.
    t.state.inFront.set(1, 1);
    t.events.tabCreated(t.browserModel.addTab(1, 2, url('new')));
    world.front(2);
    await pass(t, 100);
    answer();
    await pass(t, 500);
    expect(arrange).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), 1);
  });

  it('the browser answers too late: no entry, and the tab closes when it comes', async () => {
    const { t, world } = await setUp(['a']);
    let answer = () => {};
    world.answer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, TITLE_TAB_CREATE_MS + 500);
    expectSaid(t, { none: 1 });
    expect(entries(t)).toEqual([url('a'), url('mine')]);
    answer();
    await pass(t, 500);
    expect(world.left()).toEqual([]);
    expect(entries(t)).toEqual([url('a'), url('mine')]);
    expect(t.titleRecords.now).toEqual([]);
  });

  it('the user goes to it: an ordinary tab from then on, with sound, never closed', async () => {
    const { t, world } = await setUp(['a', 'b', 'c']);
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    world.front(100);
    await pass(t, 3000);
    expect(world.left()).toEqual([100]);
    expect(t.state.sync.nodeOfTab(100)).toMatchObject({ active: true });
    expect(browser.tabs.update).toHaveBeenCalledWith(100, { muted: false });
    expect(titleOf(t, 'a')).toBe(url('a'));
    expect(t.titleRecords.now).toEqual([]);
    expectSaid(t, { left: 1 });
  });

  it('the browser goes to it as the tab in front closes: another comes to the front', async () => {
    const { t, world } = await setUp(['a']);
    t.events.tabCreated(t.browserModel.addTab(1, 2, url('two')));
    world.front(2);
    await t.settle();
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    world.close(2);
    world.front(100);
    await pass(t, 3000);
    expect(t.browserModel.tab(1)?.active).toBe(true);
    expect(world.left()).toEqual([]);
    expect(titleOf(t, 'a')).toBe('Title a');
  });

  it('a window its page opens closes at once', async () => {
    const { t } = await setUp(['a']);
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const popup = { ...t.browserModel.addTab(1, 50, url('popup')), openerTabId: 100 };
    t.events.tabCreated(popup);
    await pass(t, 200);
    expect(t.browserModel.tab(50)).toBeUndefined();
    expect(entries(t)).toEqual([url('a'), url('mine')]);
  });

  it('the browser quits: it stays noted down, as the next start may bring it back', async () => {
    const { t, world } = await setUp(['a']);
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    world.close(100, true);
    t.browserModel.windows.clear();
    await pass(t, 500);
    expect(t.titleRecords.now).toMatchObject([{ nodeId: 'a', tabId: 100 }]);
    // It did not quit, only the window closed.
    await pass(t, QUIT_MS);
    expect(t.titleRecords.now).toEqual([]);
  });

  it('a stop in between: the next start closes it, and it never enters the tree', async () => {
    const kept = persisted('titles', [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    const { t, world } = await setUp(['a'], kept);
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    expect(kept.titleTabs.now).toEqual([{ nodeId: 'a', url: url('a'), windowId: 1, tabId: 100 }]);
    // The background stops: nothing of it runs on.
    vi.clearAllTimers();
    const again = await testBackground({ persisted: kept });
    await pass(again, 500);
    expect(world.left()).toEqual([]);
    expect(again.browserModel.tab(1)).toBeDefined();
    expect(entries(again)).toEqual([url('a'), url('mine')]);
  });
});

describe('one tab for all pages of a run', () => {
  it('goes from page to page, one after another, and closes at the end', async () => {
    const names = ['a', 'b', 'c'];
    const { t, world } = await setUp(names);
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 500);
    expect(world.left()).toEqual([100]);
    await pass(t, 5000);
    expect(names.map((name) => titleOf(t, name))).toEqual(names.map((name) => `Title ${name}`));
    expect(world.opened).toEqual([100]);
    expect(world.sent).toEqual([
      [100, url('b')],
      [100, url('c')],
    ]);
    expect(world.left()).toEqual([]);
    expect(t.titleRecords.now).toEqual([]);
    expectSaid(t, { titles: 3, total: 3 });
  });

  it('a title counts only once the tab shows the page asked for', async () => {
    const { t, world } = await setUp(['a', 'b']);
    // The page before stays there, done loading, for a while after the tab was sent on.
    world.navigateAfter = 2000;
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 6000);
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual(['Title a', 'Title b']);
    expectSaid(t, { titles: 2, total: 2 });
  });

  it('a tab that never leaves the page before gives no title', async () => {
    const { t, world } = await setUp(['a', 'b']);
    world.navigateAfter = 60_000;
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 20_000);
    expect([titleOf(t, 'a'), titleOf(t, 'b')]).toEqual(['Title a', url('b')]);
    expectSaid(t, { titles: 1, none: 1, total: 2 });
    expect(world.left()).toEqual([]);
  });

  it('the user takes the tab: the next page opens in a new one', async () => {
    const { t, world } = await setUp(['a', 'b', 'c']);
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 300);
    world.front(100);
    await pass(t, 3000);
    expect(world.opened).toEqual([100, 101]);
    expect(world.left()).toEqual([100]);
    expect(titleOf(t, 'b')).toBe('Title b');
    expectSaid(t, { titles: 1, left: 1, total: 2 });
  });

  it('a page in another container opens in a tab of its own', async () => {
    const { t, world } = await setUp(['a', 'b']);
    vi.spyOn(browser.permissions, 'contains').mockResolvedValue(true as never);
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>('b', { container: 'firefox-container-1' });
    });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 4000);
    expect(world.sent).toEqual([]);
    expect(world.opened).toHaveLength(2);
    expect(world.left()).toEqual([]);
  });

  it('the same page once more, or only another part after #, gets the title just read', async () => {
    const { t, world } = await setUp(['a', 'b']);
    await savedTabs(t, { a2: url('a'), a3: `${url('a')}#part` });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'a2', 'a3', 'b'] });
    await pass(t, 5000);
    expect(world.opened).toEqual([100]);
    expect(world.sent).toEqual([[100, url('b')]]);
    expect(['a', 'a2', 'a3', 'b'].map((id) => titleOf(t, id))).toEqual([
      'Title a',
      'Title a',
      'Title a',
      'Title b',
    ]);
    expect(world.left()).toEqual([]);
    expectSaid(t, { titles: 4, total: 4 });
  });

  it('a tab at the next page already (after a redirect): a new tab, then the old one closes', async () => {
    const { t, world } = await setUp(['a', 'b']);
    world.show.set(url('a'), { url: url('b'), title: 'Title b', status: 'complete' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 5000);
    expect(world.sent).toEqual([]);
    expect(world.opened).toEqual([100, 101]);
    expect(titleOf(t, 'b')).toBe('Title b');
    expect(world.left()).toEqual([]);
  });

  it('many are not asked about: the run leaves one closed tab', async () => {
    const names = Array.from({ length: TITLES_ASK }, (_, n) => `p${n}`);
    const { t, world } = await setUp(names);
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 500);
    expect(world.opened).toEqual([100]);
    await t.fromView({ type: 'stop-titles' });
    await pass(t, 1000);
    expect(world.left()).toEqual([]);
  });
});

describe('in a private window (Labs)', () => {
  /** What the tree, the log and the views have of the private window and its tabs. */
  function traces(t: Background, world: ReturnType<typeof pages>) {
    const ids = new Set([...world.privateWindows, ...world.opened]);
    const nodes = [...t.state.sync.tree.all()].filter(
      (node) =>
        (node.type === 'window' && ids.has(node.chromeWindowId ?? -1)) ||
        (node.type === 'tab' && ids.has(node.chromeTabId ?? -1)),
    );
    const logged = t.logged.filter((entry) =>
      JSON.stringify(entry.data ?? {})
        .match(/\d+/g)
        ?.some((n) => ids.has(Number(n))),
    );
    return { nodes, logged: logged.map((entry) => entry.kind) };
  }

  it('the pages open in a minimized private window, and nothing of it reaches the tree', async () => {
    const names = ['a', 'b'];
    const { t, world } = await setUp(names);
    t.titleWay.privateWindow = true;
    const before = entries(t);
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 500);
    expect(world.privateWindows).toHaveLength(1);
    expect(browser.tabs.create).not.toHaveBeenCalled();
    expect(traces(t, world)).toEqual({ nodes: [], logged: [] });
    // The tree reads the windows: the private one is not among them.
    const windowId = world.privateWindows[0]!;
    const read = t.titleTabs.reader({
      window: (id) => Promise.resolve(structuredClone(t.browserModel.windows.get(id))),
      allWindows: () => Promise.resolve(structuredClone([...t.browserModel.windows.values()])),
    });
    expect((await read.allWindows()).map((w) => w.id)).toEqual([1]);
    expect(await read.window(windowId)).toBeUndefined();
    // It takes no focus in the tree.
    t.events.focusChanged(windowId);
    expect(t.state.focusedWindowId).not.toBe(windowId);
    await pass(t, 4000);
    expect(names.map((name) => titleOf(t, name))).toEqual(names.map((name) => `Title ${name}`));
    expect(world.sent).toEqual([[100, url('b')]]);
    expect(t.browserModel.windows.has(windowId)).toBe(false);
    expect(entries(t)).toEqual(before);
    expect(traces(t, world)).toEqual({ nodes: [], logged: [] });
    expect(t.titleRecords.now).toEqual([]);
    expectSaid(t, { titles: 2, total: 2 });
  });

  it('with "parallel": a few tabs at once in the one private window', async () => {
    const names = ['a', 'b', 'c', 'd'];
    const { t, world } = await setUp(names);
    Object.assign(t.titleWay, { privateWindow: true, parallel: true });
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 500);
    expect(world.privateWindows).toHaveLength(1);
    expect(world.opened).toHaveLength(TITLES_AT_ONCE);
    const [windowId] = world.privateWindows;
    for (const id of world.left()) expect(t.browserModel.tab(id)?.windowId).toBe(windowId);
    await pass(t, 4000);
    expect(names.map((name) => titleOf(t, name))).toEqual(names.map((name) => `Title ${name}`));
    expect(world.left()).toEqual([]);
    expect(traces(t, world)).toEqual({ nodes: [], logged: [] });
  });

  it('a page there that opens another tab: closed, and not in the tree', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const windowId = world.privateWindows[0]!;
    const popup = { ...t.browserModel.addTab(windowId, 60, url('popup')), openerTabId: 100 };
    t.events.tabCreated(popup);
    // And one in a private window of its own.
    t.browserModel.open(8, true);
    t.events.tabCreated({ ...t.browserModel.addTab(8, 61, url('other')), openerTabId: 100 });
    await t.titles.windowOpened({ id: 8, incognito: true });
    await pass(t, 300);
    expect(t.browserModel.tab(60)).toBeUndefined();
    expect(t.browserModel.tab(61)).toBeUndefined();
    world.show.delete(url('a'));
    await pass(t, 2500);
    expect(t.browserModel.windows.has(windowId)).toBe(false);
    expect(traces(t, world).nodes).toEqual([]);
    expect(t.logged.some((entry) => entry.kind === 'title-tab-popup')).toBe(false);
    expectSaid(t, { titles: 1, total: 1, title: 'Title a' });
  });

  it('where Tab-Bat may not use private windows, the pages open as without it', async () => {
    const { t, world } = await setUp(['a']);
    Object.assign(t.titleWay, { privateWindow: true, privateAllowed: false });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 2500);
    expect(world.privateWindows).toEqual([]);
    expect(t.browserModel.tab(100)).toBeUndefined();
    expect(titleOf(t, 'a')).toBe('Title a');
  });

  it('the browser refuses the private window: the run ends and says so', async () => {
    const { t, world } = await setUp(['a', 'b']);
    t.titleWay.privateWindow = true;
    world.refusePrivate = true;
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 1000);
    expect(world.opened).toEqual([]);
    expectSaid(t, { none: 1, total: 2, privateRefused: true });
  });

  it('refused with "parallel": asked only once', async () => {
    const { t, world } = await setUp(['a', 'b', 'c', 'd']);
    Object.assign(t.titleWay, { privateWindow: true, parallel: true });
    world.refusePrivate = true;
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b', 'c', 'd'] });
    await pass(t, 1000);
    // Once, and once more without asking not to take the focus.
    expect(browser.windows.create).toHaveBeenCalledTimes(2);
    expect(world.opened).toEqual([]);
  });

  it('the user closes the last of their windows: the run ends and its window closes', async () => {
    const { t, world } = await setUp(['a', 'b']);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 300);
    world.close(1, true);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.titles.windowGone();
    await pass(t, 500);
    expect(t.browserModel.windows.size).toBe(0);
    expectSaid(t, { total: 2, stopped: true });
  });

  it('a private window of the user’s opened meanwhile comes into the tree after it', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    let answer = () => {};
    world.answer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 100);
    t.browserModel.open(7, true);
    t.events.windowCreated({ id: 7, incognito: true });
    t.events.tabCreated(t.browserModel.addTab(7, 70, url('mine-private')));
    await pass(t, 100);
    expect(t.state.sync.nodeOfTab(70)).toBeUndefined();
    answer();
    await pass(t, 300);
    expect(t.state.sync.nodeOfTab(70)).toBeDefined();
    expect(traces(t, world).nodes).toEqual([]);
  });

  it('a private window of the user’s that the tree knows stays in reads while it opens', async () => {
    const { t, world } = await setUp(['a']);
    t.browserModel.open(7, true);
    t.events.windowCreated({ id: 7, incognito: true });
    t.events.tabCreated(t.browserModel.addTab(7, 70, url('mine-private')));
    await t.settle();
    const node = t.state.sync.nodeOfTab(70)!;
    expect(node).toBeDefined();
    t.titleWay.privateWindow = true;
    // Opened just after the run looked for one.
    vi.mocked(browser.windows.getAll).mockResolvedValueOnce([] as never);
    let answer = () => {};
    world.answer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 100);
    const read = t.titleTabs.reader({
      window: (id) => Promise.resolve(structuredClone(t.browserModel.windows.get(id))),
      allWindows: () => Promise.resolve(structuredClone([...t.browserModel.windows.values()])),
    });
    const all = await read.allWindows();
    expect(all.find((w) => w.id === 7)?.tabs.map((tab) => tab.id)).toEqual([70]);
    expect(all.map((w) => w.id)).not.toContain(world.privateWindows[0]);
    // A tab opened there meanwhile goes into the tree at once.
    t.events.tabCreated(t.browserModel.addTab(7, 71, url('mine-private-2')));
    await t.settle();
    expect(t.state.sync.nodeOfTab(71)).toBeDefined();
    answer();
    await pass(t, 3000);
    expect(t.state.sync.nodeOfTab(70)?.id).toBe(node.id);
    expect(traces(t, world).nodes).toEqual([]);
    // The user's shares its session with the run's: that one closed without a title.
    expect(world.left()).toEqual([]);
    expect(titleOf(t, 'a')).toBe(url('a'));
    expectSaid(t, { total: 1, privateInUse: true });
  });

  /** A private window of the user's own, with a tab. */
  function openMine(t: Background) {
    t.browserModel.open(7, true);
    t.events.windowCreated({ id: 7, incognito: true });
    t.events.tabCreated(t.browserModel.addTab(7, 70, url('mine-private')));
  }

  it('with a private window of the user’s open: no page loads, and the notice says why', async () => {
    for (const parallel of [false, true]) {
      const { t, world } = await setUp(['a', 'b']);
      Object.assign(t.titleWay, { privateWindow: true, parallel });
      openMine(t);
      await t.settle();
      await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
      await pass(t, 2500);
      expect(world.opened).toEqual([]);
      expect(titleOf(t, 'a')).toBe(url('a'));
      expectSaid(t, { total: 2, privateInUse: true });
      expect(t.browserModel.windows.has(7)).toBe(true);
      // Closed again: the next run goes through.
      world.close(70, true);
      await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
      await pass(t, 6000);
      expect(titleOf(t, 'b')).toBe('Title b');
    }
  });

  it('whether one is open is not known: no page loads', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    vi.mocked(browser.windows.getAll).mockRejectedValueOnce(new Error('no answer'));
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 1000);
    expect(world.opened).toEqual([]);
    expectSaid(t, { total: 1, privateInUse: true });
  });

  it.each([true, false])(
    'the user opens one during a run: it ends, and no title read after that is stored (its event came: %s)',
    async (event) => {
      const { t, world } = await setUp(['a', 'b', 'c']);
      t.titleWay.privateWindow = true;
      world.show.set(url('b'), { url: url('b'), title: '', status: 'loading' });
      await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b', 'c'] });
      await pass(t, 4000);
      expect(titleOf(t, 'a')).toBe('Title a');
      openMine(t);
      world.show.delete(url('b'));
      if (event) await t.titles.windowOpened({ id: 7, incognito: true });
      await pass(t, 6000);
      expect(['b', 'c'].map((id) => titleOf(t, id))).toEqual([url('b'), url('c')]);
      expect(world.left()).toEqual([]);
      expect(t.browserModel.windows.has(world.privateWindows[0]!)).toBe(false);
      expect(t.state.sync.nodeOfTab(70)).toBeDefined();
      expectSaid(t, { titles: 1, total: 3, privateInUse: true });
    },
  );

  it('a normal window opened, or the run’s own, does not end it', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 200);
    await t.titles.windowOpened({ id: 9, incognito: false });
    await t.titles.windowOpened({ id: world.privateWindows[0]!, incognito: true });
    await pass(t, 3000);
    expect(titleOf(t, 'a')).toBe('Title a');
  });

  it.each([
    ['its event came', true, url('other'), {}],
    ['no event', false, url('other'), {}],
    ['Ctrl+T, opened from the tab in front', true, 'chrome://newtab/', { openerTabId: 100 }],
  ] as const)(
    'the user opens a tab in its window (%s): the run ends, and the window stays with it',
    async (_, event, address, from) => {
      const { t, world } = await setUp(['a', 'b']);
      t.titleWay.privateWindow = true;
      world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
      await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
      await pass(t, 300);
      const windowId = world.privateWindows[0]!;
      const mine = { ...t.browserModel.addTab(windowId, 62, address), ...from };
      if (event) t.events.tabCreated(mine);
      world.show.delete(url('a'));
      await pass(t, 6000);
      expect(['a', 'b'].map((id) => titleOf(t, id))).toEqual([url('a'), url('b')]);
      expectSaid(t, { total: 2, privateInUse: true });
      // Only the user's tab is left there, in the tree's private windows, nowhere stored.
      expect(world.left()).toEqual([]);
      expect(t.browserModel.windows.get(windowId)?.tabs.map(({ id }) => id)).toEqual([62]);
      const node = t.state.sync.nodeOfTab(62)!;
      expect(t.state.sync.tree.get(node.parentId!)).toMatchObject({ listId: PRIVATE_LIST });
      expect((await t.state.store.loadNodes()).map(({ id }) => id)).not.toContain(node.id);
    },
  );

  it('a tab opened in its window as the run is stopped stays, too', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    await t.fromView({ type: 'stop-titles' });
    t.events.tabCreated(t.browserModel.addTab(world.privateWindows[0]!, 62, url('other')));
    await pass(t, 2000);
    expect(t.browserModel.tab(62)).toBeDefined();
    expect(t.state.sync.nodeOfTab(62)).toBeDefined();
  });

  it('while the run goes on, a tab in its window and its changes never reach the tree', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const windowId = world.privateWindows[0]!;
    const other = t.browserModel.addTab(windowId, 62, url('other'));
    t.events.tabCreated(other);
    t.events.tabUpdated(62, { status: 'complete', title: 'Other' }, { ...other, title: 'Other' });
    await t.settle();
    expect(t.state.sync.nodeOfTab(62)).toBeUndefined();
    expect(traces(t, world).nodes).toEqual([]);
  });

  it('the user closes its window: the run ends, and no other window opens', async () => {
    const { t, world } = await setUp(['a', 'b', 'c']);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b', 'c'] });
    await pass(t, 300);
    const windowId = world.privateWindows[0]!;
    for (const tab of [...t.browserModel.windows.get(windowId)!.tabs]) world.close(tab.id, true);
    await pass(t, 3000);
    expect(world.privateWindows).toEqual([windowId]);
    expect(t.browserModel.windows.has(windowId)).toBe(false);
    expectSaid(t, { total: 3, stopped: true });
  });

  it('a tab that came and went while it opened is not handed on', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    let answer = () => {};
    world.answer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 100);
    t.browserModel.open(8, true);
    t.events.windowCreated({ id: 8, incognito: true });
    t.events.tabCreated(t.browserModel.addTab(8, 80, url('brief')));
    t.events.tabCreated(t.browserModel.addTab(8, 81, url('stays')));
    world.close(80);
    await t.settle();
    answer();
    await pass(t, 300);
    expect(t.state.sync.nodeOfTab(80)).toBeUndefined();
    expect(t.state.sync.nodeOfTab(81)).toBeDefined();
  });

  it('the same page twice in a row, or after a redirect: the run goes on in its window', async () => {
    const { t, world } = await setUp(['a', 'b', 'c']);
    t.titleWay.privateWindow = true;
    await savedTabs(t, { a2: url('a'), a3: `${url('a')}#part` });
    world.show.set(url('b'), { url: url('c'), title: 'Title c', status: 'complete' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'a2', 'a3', 'b', 'c'] });
    await pass(t, 8000);
    expect(world.privateWindows).toHaveLength(1);
    expect(['a', 'a2', 'a3', 'c'].map((id) => titleOf(t, id))).toEqual([
      'Title a',
      'Title a',
      'Title a',
      'Title c',
    ]);
    expect(world.left()).toEqual([]);
    expectSaid(t, { titles: 4, elsewhere: 1, total: 5 });
  });

  it('the user closes their last window while it opens: the run ends at once', async () => {
    const { t, world } = await setUp(['a', 'b']);
    t.titleWay.privateWindow = true;
    let answer = () => {};
    world.answer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b'] });
    await pass(t, 100);
    world.close(1, true);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.titles.windowGone();
    answer();
    await pass(t, 1000);
    expect(t.browserModel.windows.size).toBe(0);
    expectSaid(t, { total: 2, stopped: true });
  });

  it.each([
    ['written anew by the browser', (address: string) => new URL(address).href],
    ['sent on at once', (address: string) => `${address}/?from=start`],
  ])('several at once, their addresses %s: the tabs are the run’s own', async (_, asOpened) => {
    const { t, world } = await setUp([]);
    Object.assign(t.titleWay, { parallel: true, privateWindow: true });
    world.asOpened = asOpened;
    const addresses = { x: 'https://x.example', y: 'https://y.example', z: 'https://z.example' };
    await savedTabs(t, addresses);
    for (const address of Object.values(addresses)) {
      const shown = { url: address, title: 'Real title', status: 'complete' };
      world.show.set(address, shown).set(asOpened(address), shown);
    }
    await t.fromView({ type: 'get-titles', nodeIds: Object.keys(addresses) });
    await pass(t, 9000);
    expect(Object.keys(addresses).map((id) => titleOf(t, id))).toEqual(Array(3).fill('Real title'));
    expectSaid(t, { titles: 3, total: 3 });
    expect(world.privateWindows.filter((id) => t.browserModel.windows.has(id))).toEqual([]);
  });

  it('a tab of the user’s while others open there: nothing is stored, and it stays', async () => {
    const { t, world } = await setUp(['a', 'b', 'c']);
    Object.assign(t.titleWay, { parallel: true, privateWindow: true });
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    let answer!: () => void;
    world.tabAnswer = new Promise((resolve) => (answer = resolve));
    await t.fromView({ type: 'get-titles', nodeIds: ['a', 'b', 'c'] });
    await pass(t, 300);
    // The window is there, and the browser has not said yet which the other tabs are.
    expect(world.opened).toHaveLength(3);
    const windowId = world.privateWindows[0]!;
    t.events.tabCreated(t.browserModel.addTab(windowId, 62, 'https://user.example/'));
    // The first page is done meanwhile: its title waits for the answer.
    world.show.delete(url('a'));
    await pass(t, 3000);
    expect(titleOf(t, 'a')).toBe(url('a'));
    answer();
    await pass(t, 6000);
    expect(['a', 'b', 'c'].map((id) => titleOf(t, id))).toEqual([url('a'), url('b'), url('c')]);
    expectSaid(t, { privateInUse: true, total: 3 });
    expect(t.browserModel.windows.get(windowId)?.tabs.map((tab) => tab.id)).toEqual([62]);
    expect(world.left()).toEqual([]);
  });

  it('a tab opened by one that a page opened is a page’s too', async () => {
    const { t, world } = await setUp(['a']);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const windowId = world.privateWindows[0]!;
    t.events.tabCreated({ ...t.browserModel.addTab(windowId, 61, url('p')), openerTabId: 100 });
    await pass(t, 100);
    // The tab it was opened from is closed by now.
    t.events.tabCreated({ ...t.browserModel.addTab(windowId, 64, url('pp')), openerTabId: 61 });
    await pass(t, 100);
    expect(t.browserModel.tab(64)).toBeUndefined();
    world.show.delete(url('a'));
    await pass(t, 6000);
    expectSaid(t, { titles: 1, title: 'Title a' });
    expect(t.browserModel.windows.has(windowId)).toBe(false);
  });

  it('a stop in between, with a tab of the user’s there: only the run’s own closes', async () => {
    const kept = persisted('titles-private-used', [
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    ]);
    const { t, world } = await setUp(['a'], kept);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const windowId = world.privateWindows[0]!;
    vi.clearAllTimers();
    t.browserModel.addTab(windowId, 62, 'https://user.example/');
    const again = await testBackground({ persisted: kept });
    await pass(again, 3000);
    expect(again.browserModel.windows.get(windowId)?.tabs.map((tab) => tab.id)).toEqual([62]);
    // From now on a private window like any other.
    expect(again.privateWindows.isPrivate(windowId)).toBe(true);
    const { tree } = again.state.sync;
    const node = again.state.sync.nodeOfTab(62)!;
    expect(tree.get(node.parentId!)).toMatchObject({ listId: PRIVATE_LIST });
  });

  it('a stop in between: the next start closes the window, and nothing enters the tree', async () => {
    const kept = persisted('titles-private', [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    const { t, world } = await setUp(['a'], kept);
    t.titleWay.privateWindow = true;
    world.show.set(url('a'), { url: url('a'), title: '', status: 'loading' });
    await t.fromView({ type: 'get-titles', nodeIds: ['a'] });
    await pass(t, 300);
    const windowId = world.privateWindows[0]!;
    // Kept in the session's memory, which the browser empties as it quits.
    expect(kept.titleTabs.now).toEqual([]);
    expect(kept.session.titleTabsPrivate).toEqual([
      { nodeId: 'a', url: url('a'), windowId, tabId: 100, inPrivate: true },
    ]);
    vi.clearAllTimers();
    // Noted as a private window of the user's before the start read its records.
    kept.session.privateWindowIds = [windowId];
    const again = await testBackground({ persisted: kept });
    await pass(again, 500);
    expect(again.privateWindows.isPrivate(windowId)).toBe(false);
    expect(again.browserModel.windows.has(windowId)).toBe(false);
    expect(entries(again)).toEqual([url('a'), url('mine')]);
    expect(
      [...again.state.sync.tree.all()].some(
        (node) => node.type === 'window' && node.chromeWindowId === windowId,
      ),
    ).toBe(false);
  });
});
