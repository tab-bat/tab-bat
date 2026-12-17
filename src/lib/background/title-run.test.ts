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
import { MAIN_LIST, ROOT_ID, type ListId, type TabNode } from '../tree/types';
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
    eventBeforeAnswer: true,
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
    const tab = model.addTab(properties.windowId!, id, properties.url!);
    world.opened.push(id);
    if (world.eventBeforeAnswer) t.events.tabCreated(tab);
    await world.answer;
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
  const update = (id: number, change: { active?: boolean }) => {
    if (change.active) world.front(id);
    return get(id);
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
    ...{ stopped: false, noWindow: false, title: '' },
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
    await pass(t, 20_000);
    expect(names.map((id) => titleOf(t, id))).toEqual(names.map((id) => `Good ${id}`));
    expectSaid(t, { titles: 1, none: 3, total: 4 });
    // The title was right already: nothing to undo.
    expect(t.commit.latest('undo')).toBeUndefined();
  });

  it('several: a few at a time, all of them one step to undo', async () => {
    const names = ['a', 'b', 'c', 'd', 'e'];
    const { t, world } = await setUp(names);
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
    await pass(t, 3000);
    expect(['a', 'b', 'c'].map((id) => titleOf(t, id))).toEqual([url('a'), url('b'), 'Title c']);
    expectSaid(t, { titles: 1, elsewhere: 1, none: 1, total: 3 });
    expect(world.left()).toEqual([]);
  });

  it('stopped: the titles there stay, the tabs close, the rest is not opened', async () => {
    const { t, world } = await setUp(['a', 'b', 'c', 'd', 'e']);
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
    expect(world.opened).toHaveLength(2);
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

  it('many are asked about first, with how many pages would open', async () => {
    const names = Array.from({ length: TITLES_ASK }, (_, n) => `p${n}`);
    const { t, world } = await setUp(names);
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
    await t.fromView({ type: 'get-titles', nodeIds: ['w'], missing: true });
    await pass(t, 500);
    expect(world.opened).toHaveLength(TITLES_AT_ONCE);
    await t.fromView({ type: 'stop-titles' });
    await pass(t, 1000);
  });

  it('an entry changed, moved or deleted meanwhile is left as it is', async () => {
    const { t } = await setUp(['a', 'b', 'c']);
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
