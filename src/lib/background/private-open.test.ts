/**
 * Opening saved entries of private windows and of lists that open privately, through the
 * real queue, lists and actions (see `test-background.ts`), against a fake browser that does
 * what Chrome does with pages of an extension that runs "spanning": it cannot load them in a
 * private window and opens them in a normal one instead.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { listOf, type ListInfo } from '../tree/lists';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { testBackground } from './test-background';
import { t as i18n } from '../i18n';
import { listId } from '../tree/test-tree';

type Background = Awaited<ReturnType<typeof testBackground>>;

const SECRET: ListId = listId('secret');
const MARKER = 'secretMARKER';
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: SECRET, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
];

/** A saved window with tabs, straight into the tree and saved. */
async function savedWindow(
  t: Background,
  id: string,
  listId: ListId,
  tabs: Record<string, string>,
): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
    for (const [tab, url] of Object.entries(tabs)) {
      tree.insert(
        {
          id: tab,
          type: 'tab',
          chromeTabId: null,
          url,
          title: `title-${tab}-${MARKER}`,
          pinned: false,
          active: false,
        },
        id,
      );
    }
  });
  await t.settle();
}

/**
 * The browser's windows and tabs as far as opening uses them. A page of the extension asked
 * for in a private window lands in the normal window `normalId`, as in Chrome.
 * `elsewhere`: every new tab lands there, whatever was asked. `created` lists the tabs asked
 * for, a window's first tab (created with it) among them.
 */
function fakeChrome(
  t: Background,
  { normalId = 1, elsewhere }: { normalId?: number; elsewhere?: number } = {},
) {
  const created: Browser.tabs.CreateProperties[] = [];
  const removed: number[] = [];
  let nextTabId = 100;
  let nextWindowId = 5;
  const own = browser.runtime.getURL('/');
  // The typings pick the callback form of `getInfo`; the code awaits the promise form.
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data?: Browser.windows.CreateData) => {
    const id = nextWindowId++;
    t.browserModel.open(id, Boolean(data?.incognito));
    const url = typeof data?.url === 'string' ? data.url : undefined;
    const cookieStoreId = (data as { cookieStoreId?: string } | undefined)?.cookieStoreId;
    if (url !== undefined || cookieStoreId !== undefined) {
      created.push({ windowId: id, url, ...(cookieStoreId ? { cookieStoreId } : {}) });
    }
    const tab = t.browserModel.addTab(id, nextTabId++, url ?? 'chrome://newtab/');
    return Promise.resolve({ id, incognito: Boolean(data?.incognito), tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) => {
    const window = t.browserModel.windows.get(id);
    return window
      ? Promise.resolve({ id, incognito: Boolean(window.incognito) })
      : Promise.reject(new Error('No window'));
  }) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) => {
    created.push(props);
    const url = props.url ?? 'chrome://newtab/';
    // Without a window: the current one, here the normal window.
    let windowId = props.windowId ?? normalId;
    if (elsewhere !== undefined) windowId = elsewhere;
    else if (url.startsWith(own) && t.browserModel.windows.get(windowId)?.incognito) {
      windowId = normalId;
    }
    return Promise.resolve(t.browserModel.addTab(windowId, nextTabId++, url));
  }) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((id: number) => {
    removed.push(id);
    t.browserModel.removeTab(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      (t.browserModel.windows.get(query.windowId!)?.tabs ?? []).map((tab) =>
        t.browserModel.tab(tab.id)!,
      ),
    )) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = t.browserModel.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
  return { created, removed };
}

/** A normal window open with one tab, known to the tree. */
async function normalWindow(t: Background): Promise<void> {
  t.browserModel.open(1, false);
  const tab = t.browserModel.addTab(1, 10, 'https://example.com/normal');
  t.events.windowCreated({ id: 1, incognito: false });
  t.events.tabCreated(tab);
  await t.settle();
}

/** Whether the marker is anywhere it must not be: a normal window, a normal list, the database. */
async function leaked(t: Background): Promise<string[]> {
  const where: string[] = [];
  for (const window of t.browserModel.windows.values()) {
    if (!window.incognito && JSON.stringify(window.tabs).includes(MARKER)) {
      where.push(`normal window ${window.id}`);
    }
  }
  for (const node of t.state.sync.tree.all()) {
    if (node.type === 'root') continue;
    const list = listOf(t.state.sync.tree.map, node.id);
    if (!t.lists.keptPrivate(list) && JSON.stringify(node).includes(MARKER)) {
      where.push(`node ${node.id} in ${list}`);
    }
  }
  const stored = (await t.store.loadNodes()).filter(
    (node) => node.type === 'tab' && JSON.stringify(node).includes(MARKER),
  );
  for (const node of stored) {
    if (node.listId !== undefined && !t.lists.keptPrivate(node.listId)) where.push('database');
  }
  return where;
}

const tabNode = (t: Background, id: string) => t.state.sync.tree.get(id) as TabNode;

afterEach(() => vi.restoreAllMocks());

describe('opening a tab of a private window', () => {
  it('never opens the placeholder page: a tab that cannot open privately stays saved', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    const fake = fakeChrome(t);
    await savedWindow(t, 'w', SECRET, {
      good: 'https://example.com/good',
      bad: `view-source:https://example.com/${MARKER}`,
    });

    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();

    // The window opened privately with the web page; the other one was not asked for.
    expect(fake.created.map((props) => props.url)).toEqual(['https://example.com/good']);
    expect(tabNode(t, 'good').chromeTabId).not.toBeNull();
    expect(tabNode(t, 'bad').chromeTabId).toBeNull();
    expect(listOf(t.state.sync.tree.map, 'bad')).toBe(SECRET);
    expect(t.state.sync.tree.get('bad')?.parentId).toBe('w');
    expect(await leaked(t)).toEqual([]);
    expect(t.views.some((view) => view.type === 'notice')).toBe(true);
  });

  it('a tab the browser puts into another window is closed and stays saved', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    await savedWindow(t, 'w', SECRET, {
      first: 'https://example.com/first',
      a: `https://example.com/${MARKER}`,
    });
    // The window opens privately with its first tab, and then the browser puts the next tab
    // into the normal window.
    const fake = fakeChrome(t, { elsewhere: 1 });

    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();

    expect(fake.removed).toHaveLength(1);
    expect(tabNode(t, 'a').chromeTabId).toBeNull();
    expect(listOf(t.state.sync.tree.map, 'a')).toBe(SECRET);
    expect(await leaked(t)).toEqual([]);
  });

  it('a window the browser cannot tell about counts as private: no placeholder page there', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    const fake = fakeChrome(t);
    vi.spyOn(browser.windows, 'get').mockRejectedValue(new Error('No window'));
    await savedWindow(t, 'w', MAIN_LIST, {
      good: 'https://example.com/good',
      bad: `view-source:https://example.com/${MARKER}`,
    });

    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();

    expect(fake.created.map((props) => props.url)).toEqual(['https://example.com/good']);
    expect(tabNode(t, 'bad').chromeTabId).toBeNull();
  });

  it('in "Private windows": undo of a closed tab keeps it out of normal windows and lists', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    // A private window with a tab that cannot open privately, which the user closes.
    t.browserModel.open(2, true);
    t.events.windowCreated({ id: 2, incognito: true });
    const first = t.browserModel.addTab(2, 20, 'https://example.com/first');
    t.events.tabCreated(first);
    const odd = t.browserModel.addTab(2, 21, `view-source:https://example.com/${MARKER}`);
    t.events.tabCreated(odd);
    await t.settle();
    const oddId = t.state.sync.nodeOfTab(21)!.id;
    expect(listOf(t.state.sync.tree.map, oddId)).toBe(PRIVATE_LIST);
    t.browserModel.removeTab(21);
    t.events.tabRemoved(21, { windowId: 2, isWindowClosing: false });
    await t.settle();

    const fake = fakeChrome(t);
    vi.spyOn(browser.windows, 'getAll').mockImplementation((() =>
      Promise.resolve(
        [...t.browserModel.windows.values()].map((w) => ({
          id: w.id,
          incognito: w.incognito,
          type: 'normal',
          tabs: w.tabs.map((tab) => t.browserModel.tab(tab.id)!),
        })),
      )) as never);
    t.commit.enqueue(() => t.actions.takeBack('undo', { area: 'private' }));
    await t.settle();

    expect(fake.created.filter((props) => props.url !== undefined)).toEqual([]);
    expect(listOf(t.state.sync.tree.map, oddId)).toBe(PRIVATE_LIST);
    expect(tabNode(t, oddId).chromeTabId).toBeNull();
    expect(await leaked(t)).toEqual([]);
  });

  it('in a normal window, an address that does not open by itself still opens as the placeholder page', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    const fake = fakeChrome(t);
    await savedWindow(t, 'w', MAIN_LIST, { odd: 'view-source:https://example.com/page' });

    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();

    expect(fake.created.map((props) => props.url)).toEqual([
      expect.stringContaining('placeholder.html'),
    ]);
    expect(tabNode(t, 'odd').chromeTabId).not.toBeNull();
  });
});

describe('a private list read only on this device', () => {
  /** The lists, with a saved window in `listId`, which is then set to read only here. */
  async function readOnly(lists: ListInfo[], listId: ListId) {
    const t = await testBackground({ lists });
    await normalWindow(t);
    await savedWindow(t, 'w', listId, {
      web: `https://example.com/${MARKER}`,
      odd: `view-source:https://example.com/${MARKER}`,
    });
    await t.lists.setStatus(listId, 'passive');
    t.commit.enqueue(() => t.lists.applyListStatus());
    await t.settle();
    expect(t.state.sync.tree.get('w')).toBeUndefined();
    expect(t.lists.passiveRemotes().map((remote) => remote.machine.id)).toEqual([`list:${listId}`]);
    return t;
  }

  const tabsOf = (t: Background) =>
    t.lists
      .passiveRemotes()[0]!
      .nodes.filter((node): node is TabNode => node.type === 'tab')
      .map(({ url, title }) => ({ url, title }));

  const normalList: ListInfo = { id: listId('other'), name: 'Other', archiveSize: 50 };

  for (const [name, list] of [
    ['that opens privately', LISTS[1]!],
    ['that opens in normal windows', { id: SECRET, name: 'Vault', private: true, archiveSize: 50 }],
  ] as const) {
    describe(name, () => {
      const lists = [LISTS[0]!, list];

      it('copies nothing into another list', async () => {
        const t = await readOnly(lists, SECRET);
        await t.fromView({ type: 'remote-copy', machineId: `list:${SECRET}`, nodeIds: ['w'] });
        expect(JSON.stringify([...t.state.sync.tree.all()])).not.toContain(MARKER);
        expect(t.views.some((view) => view.type === 'notice')).toBe(true);
        expect(await leaked(t)).toEqual([]);
      });

      it('opens its entries only in a private window, and only web pages', async () => {
        const t = await readOnly(lists, SECRET);
        const fake = fakeChrome(t);
        const create = vi.mocked(browser.windows.create);
        for (const asWindow of [true, false]) {
          create.mockClear();
          await t.fromView({
            type: 'remote-open',
            machineId: `list:${SECRET}`,
            tabs: tabsOf(t),
            asWindow,
          });
          expect(create.mock.calls.map(([data]) => data)).toEqual([
            expect.objectContaining({ incognito: true, url: [`https://example.com/${MARKER}`] }),
          ]);
        }
        expect(fake.created).toEqual([]);
        expect(await leaked(t)).toEqual([]);
      });
    });
  }

  it('a normal list read only opens as before: in normal windows, unsafe ones as placeholders', async () => {
    const t = await readOnly([LISTS[0]!, normalList], listId('other'));
    const fake = fakeChrome(t);
    const create = vi.mocked(browser.windows.create);
    const tabs = tabsOf(t);
    await t.fromView({ type: 'remote-open', machineId: 'list:other', tabs, asWindow: true });
    expect(create.mock.calls.map(([data]) => data)).toEqual([
      expect.objectContaining({
        url: [`https://example.com/${MARKER}`, expect.stringContaining('placeholder.html')],
      }),
    ]);
    expect(create.mock.calls[0]![0]?.incognito).toBeFalsy();
    // As tabs, with no normal window open here: in a new normal window.
    await t.fromView({ type: 'remote-open', machineId: 'list:other', tabs, asWindow: false });
    expect(fake.created).toEqual([]);
    expect(create.mock.calls[1]![0]).toEqual(
      expect.objectContaining({
        url: [`https://example.com/${MARKER}`, expect.stringContaining('placeholder.html')],
        incognito: false,
      }),
    );
  });

  it('copying a normal list read only still works', async () => {
    const t = await readOnly([LISTS[0]!, normalList], listId('other'));
    await t.fromView({ type: 'remote-copy', machineId: 'list:other', nodeIds: ['w'] });
    expect(JSON.stringify([...t.state.sync.tree.all()])).toContain(MARKER);
  });
});

describe('Firefox containers', () => {
  /** A saved window with a tab in container 2, and whether opening into containers is allowed. */
  async function containerTab(allowed: boolean, lists = LISTS, listId: ListId = MAIN_LIST) {
    const t = await testBackground({ lists });
    await normalWindow(t);
    const fake = fakeChrome(t);
    vi.spyOn(browser.permissions, 'contains').mockResolvedValue(allowed as never);
    await savedWindow(t, 'w', listId, { work: 'https://example.com/work' });
    t.commit.enqueue(
      () => void t.state.sync.tree.update<TabNode>('work', { container: 'firefox-container-2' }),
    );
    await t.settle();
    return { t, fake };
  }
  const containers = (fake: { created: Browser.tabs.CreateProperties[] }) =>
    fake.created.map((props) => (props as { cookieStoreId?: string }).cookieStoreId);

  it('a saved tab opens in its container again, and keeps it', async () => {
    const { t, fake } = await containerTab(true);
    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();
    expect(containers(fake)).toEqual(['firefox-container-2']);
    expect(tabNode(t, 'work').container).toBe('firefox-container-2');
  });

  it('without the permission to open into containers, it opens without, and keeps it', async () => {
    const { t, fake } = await containerTab(false);
    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();
    expect(containers(fake)).toEqual([undefined]);
    expect(tabNode(t, 'work').chromeTabId).not.toBeNull();
    expect(tabNode(t, 'work').container).toBe('firefox-container-2');
  });

  it('a container removed meanwhile: the tab opens without it, and keeps it', async () => {
    const { t, fake } = await containerTab(true);
    const create = vi.mocked(browser.tabs.create);
    const plain = create.getMockImplementation()!;
    create.mockImplementation(((props: Browser.tabs.CreateProperties) =>
      'cookieStoreId' in props
        ? Promise.reject(new Error('No cookie store'))
        : (plain as (p: Browser.tabs.CreateProperties) => unknown)(props)) as never);
    // The window cannot be created with the tab in its container either: it opens empty.
    const createWindow = vi.mocked(browser.windows.create);
    const plainWindow = createWindow.getMockImplementation()!;
    createWindow.mockImplementation(((data?: Browser.windows.CreateData) =>
      data && 'cookieStoreId' in data
        ? Promise.reject(new Error('No cookie store'))
        : (plainWindow as (d?: Browser.windows.CreateData) => unknown)(data)) as never);
    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();
    expect(fake.created.map((props) => props.url)).toEqual(['https://example.com/work']);
    expect(tabNode(t, 'work').chromeTabId).not.toBeNull();
    expect(tabNode(t, 'work').container).toBe('firefox-container-2');
  });

  it('never into a private window: those have no containers', async () => {
    const { t, fake } = await containerTab(true, LISTS, SECRET);
    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();
    expect(containers(fake).filter(Boolean)).toEqual([]);
  });
});

describe('what the browser refuses while opening', () => {
  it('a permission check that fails opens without the container; a refused address as the placeholder page', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    const fake = fakeChrome(t);
    vi.spyOn(browser.permissions, 'contains').mockRejectedValue(new Error('unknown'));
    await savedWindow(t, 'w', MAIN_LIST, { work: 'https://example.com/work' });
    t.commit.enqueue(
      () => void t.state.sync.tree.update<TabNode>('work', { container: 'firefox-container-2' }),
    );
    await t.settle();
    const create = vi.mocked(browser.tabs.create);
    const plain = create.getMockImplementation()! as (p: Browser.tabs.CreateProperties) => unknown;
    create.mockImplementation(((props: Browser.tabs.CreateProperties) =>
      props.url === 'https://example.com/work'
        ? Promise.reject(new Error(`Refused https://example.com/work`))
        : plain(props)) as never);
    // Refused as the window's first tab too: the window opens empty, as before.
    const createWindow = vi.mocked(browser.windows.create);
    const plainWindow = createWindow.getMockImplementation()! as (
      d?: Browser.windows.CreateData,
    ) => unknown;
    createWindow.mockImplementation(((data?: Browser.windows.CreateData) =>
      data?.url === 'https://example.com/work'
        ? Promise.reject(new Error(`Refused https://example.com/work`))
        : plainWindow(data)) as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();
    expect(
      fake.created.map((props) => (props as { cookieStoreId?: string }).cookieStoreId),
    ).toEqual([undefined]);
    expect(fake.created.map((props) => props.url)).toEqual([
      expect.stringContaining('placeholder.html'),
    ]);
    // The console gets the kind of the error, not its text with the address.
    expect(JSON.stringify(warn.mock.calls)).not.toContain('example.com');
  });

  it('a window position the browser rejects: the window opens where the browser likes', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    fakeChrome(t);
    const screen = { left: 0, top: 0, width: 2000, height: 1200 };
    vi.mocked(browser.system.display.getInfo).mockImplementation((() =>
      Promise.resolve([{ bounds: screen, workArea: screen, isPrimary: true }])) as never);
    const bounds = { left: 10, top: 10, width: 800, height: 600 };
    await savedWindow(t, 'w', MAIN_LIST, { a: 'https://example.com/a' });
    t.commit.enqueue(() => void t.state.sync.tree.update<WindowNode>('w', { bounds }));
    await t.settle();
    const create = vi.mocked(browser.windows.create);
    const plain = create.getMockImplementation()! as (d?: Browser.windows.CreateData) => unknown;
    create.mockImplementation(((data?: Browser.windows.CreateData) =>
      data?.left !== undefined
        ? Promise.reject(new Error('Invalid bounds'))
        : plain(data)) as never);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();
    // With its tab at the place, then empty at the place, then empty where the browser likes.
    expect(create).toHaveBeenCalledTimes(3);
    expect(tabNode(t, 'a').chromeTabId).not.toBeNull();
  });

  it('tab groups the browser refuses: said, and the tabs stay open', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    fakeChrome(t);
    t.commit.enqueue(() => {
      const tree = t.state.sync.tree;
      tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
      tree.insert({ id: 'g', type: 'group', chromeGroupId: null, color: 'blue' }, 'w');
      tree.insert(
        {
          id: 'a',
          type: 'tab',
          chromeTabId: null,
          url: 'https://example.com/a',
          title: 'A',
          pinned: false,
          active: false,
        },
        'g',
      );
    });
    await t.settle();
    vi.spyOn(browser.tabs, 'group').mockRejectedValue(new Error('No groups'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    t.commit.enqueue(() => t.actions.restore('w'));
    await t.settle();
    expect(tabNode(t, 'a').chromeTabId).not.toBeNull();
    expect(JSON.stringify(t.views)).toContain(i18n.background.groupingRefused);
  });

  it('a private window the browser refuses: said, nothing opens', async () => {
    const t = await testBackground({ lists: LISTS });
    await normalWindow(t);
    fakeChrome(t);
    await savedWindow(t, 'w', MAIN_LIST, { a: 'https://example.com/a' });
    vi.mocked(browser.windows.create).mockRejectedValue(new Error('Not allowed'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await t.fromView({ type: 'open-private', nodeIds: ['w'] });
    expect(tabNode(t, 'a').chromeTabId).toBeNull();
    expect(JSON.stringify(t.views)).toContain(i18n.background.privateNotAllowed);
  });
});
