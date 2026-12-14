/** Tabs of another computer or of a list read only here, and the keys of an import file. */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup } from '../../backup';
import { t as texts } from '../../i18n';
import { sealPrivateLists } from '../../lists/sealed-backup';
import { codeFromBytes, exportRaw, generateKey, keyFromCode } from '../../sync/format';
import { listId, TestTree } from '../../tree/test-tree';
import { MAIN_LIST } from '../../tree/types';
import { testBackground } from '../test-background';

const SECRET = listId('secret');
const lists = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: SECRET, name: 'Diary', archiveSize: 50, private: true },
];

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('opening tabs from elsewhere', () => {
  it('nothing to open: nothing happens', async () => {
    const t = await testBackground({ lists });
    const create = vi.spyOn(browser.windows, 'create');
    await t.actions.openFromRemote('list:secret', [], true);
    expect(create).not.toHaveBeenCalled();
  });

  it('of a private list: only web pages, in a new private window', async () => {
    const t = await testBackground({ lists });
    const create = vi.spyOn(browser.windows, 'create').mockResolvedValue({ id: 9 } as never);
    await t.actions.openFromRemote(
      'list:secret',
      [
        { url: 'https://example.com/a', title: 'A' },
        { url: 'https://example.com/a', title: 'A again' },
        { url: 'chrome://settings/', title: 'Settings' },
      ],
      false,
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ incognito: true, url: ['https://example.com/a'] }),
    );
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.notOpenedPrivately(['Settings']),
    });
  });

  it('a one-by-one window as a new window: its pinned tabs pinned, its next tab in front', async () => {
    const t = await testBackground({ lists });
    const tabs = [
      { url: 'https://example.com/p', title: 'P', pinned: true },
      { url: 'https://example.com/a', title: 'A' },
    ];
    const opened = { tabs: [{ id: 30 }, { id: 31 }] };
    vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
    for (const machineId of ['other', 'list:secret']) {
      vi.spyOn(browser.windows, 'create').mockResolvedValue({ id: 9, ...opened } as never);
      const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
      await t.actions.openFromRemote(machineId, tabs, true, 1);
      expect(update.mock.calls).toEqual([
        [30, { pinned: true }],
        [31, { active: true }],
      ]);
      update.mockClear();
    }
  });

  it('of a private list: none that can open privately, or private windows not allowed', async () => {
    const t = await testBackground({ lists });
    const create = vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('not allowed'));
    await t.actions.openFromRemote('list:secret', [{ url: 'chrome://x/', title: 'X' }], true);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.privateNothing });
    await t.actions.openFromRemote(
      'list:secret',
      [{ url: 'https://a.example/', title: 'A' }],
      true,
    );
    expect(create).toHaveBeenCalled();
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.privateNotAllowed });
  });

  it('elsewhere: as a window or as tabs; what the browser refuses does not open', async () => {
    const t = await testBackground({ lists });
    const createWindow = vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('no'));
    const createTab = vi.spyOn(browser.tabs, 'create').mockRejectedValue(new Error('no'));
    const tabs = [
      { url: 'https://example.com/a', title: 'A' },
      { url: 'javascript:alert(1)', title: 'Code' },
    ];
    await t.actions.openFromRemote('machine-2', tabs, true);
    expect(createWindow.mock.calls[0]![0]!.url).toEqual([
      'https://example.com/a',
      expect.stringContaining('placeholder'),
    ]);
    // As tabs, with no normal window open: a new normal window, refused as well.
    await t.actions.openFromRemote('machine-2', tabs, false);
    expect(createTab).not.toHaveBeenCalled();
    expect(createWindow).toHaveBeenCalledTimes(2);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.tabsNotOpened(2) });
  });

  it('elsewhere, as tabs: never into a private window, a new normal window without one', async () => {
    const t = await testBackground({ lists });
    // A private window used last, beside a normal one: the normal one takes them.
    vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      id: 9,
      type: 'normal',
      incognito: true,
    } as never);
    const getAll = vi.spyOn(browser.windows, 'getAll').mockResolvedValue([
      { id: 9, type: 'normal', incognito: true },
      { id: 5, type: 'normal', incognito: false },
    ] as never);
    vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    const createTab = vi
      .spyOn(browser.tabs, 'create')
      .mockImplementation(async ({ windowId }) => ({ windowId }) as never);
    const createWindow = vi.spyOn(browser.windows, 'create').mockResolvedValue({ id: 6 } as never);
    const tabs = [{ url: 'https://example.com/a', title: 'A' }];
    await t.actions.openFromRemote('machine-2', tabs, false);
    expect(createTab).toHaveBeenCalledWith({ windowId: 5, url: 'https://example.com/a' });

    // Only private windows (or only the Tab-Bat window): a new normal window holds them.
    getAll.mockResolvedValue([{ id: 9, type: 'normal', incognito: true }] as never);
    createTab.mockClear();
    await t.actions.openFromRemote('machine-2', tabs, false);
    expect(createTab).not.toHaveBeenCalled();
    expect(createWindow).toHaveBeenCalledWith(
      expect.objectContaining({ url: ['https://example.com/a'], incognito: false }),
    );
    expect(t.views.filter((m) => m.type === 'notice')).toEqual([]);
  });

  it('elsewhere, as tabs: when nothing could open, a notice says so', async () => {
    const t = await testBackground({ lists });
    vi.spyOn(browser.windows, 'getLastFocused').mockRejectedValue(new Error('none'));
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('no'));
    await t.actions.openFromRemote('machine-2', [{ url: 'https://a.example/', title: 'A' }], false);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.tabNotOpened('A') });
    const two = [
      { url: 'https://a.example/', title: 'A' },
      { url: 'https://b.example/', title: 'B' },
    ];
    await t.actions.openFromRemote('machine-2', two, false);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.tabsNotOpened(2) });
  });

  it('elsewhere, as tabs: those refused after the first are named', async () => {
    const t = await testBackground({ lists });
    vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      id: 5,
      type: 'normal',
      incognito: false,
    } as never);
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    const createTab = vi.spyOn(browser.tabs, 'create');
    const tabs = ['A', 'B', 'C'].map((title) => ({
      url: `https://${title.toLowerCase()}.example/`,
      title,
    }));
    // One of three refused: named by its title.
    createTab.mockResolvedValueOnce({ windowId: 5 } as never);
    createTab.mockRejectedValueOnce(new Error('no'));
    createTab.mockResolvedValueOnce({ windowId: 5 } as never);
    await t.actions.openFromRemote('machine-2', tabs, false);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.tabNotOpened('B') });
    // Two of three refused: counted.
    createTab.mockResolvedValueOnce({ windowId: 5 } as never);
    createTab.mockRejectedValueOnce(new Error('no'));
    createTab.mockRejectedValueOnce(new Error('no'));
    await t.actions.openFromRemote('machine-2', tabs, false);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.tabsNotOpened(2) });
    // All opened: no notice.
    const before = t.views.length;
    createTab.mockResolvedValue({ windowId: 5 } as never);
    await t.actions.openFromRemote('machine-2', tabs, false);
    expect(t.views.slice(before).filter((m) => m.type === 'notice')).toEqual([]);
  });
});

describe('copying from elsewhere', () => {
  it('nothing from an unknown computer, and nothing out of a private list', async () => {
    const t = await testBackground({ lists });
    expect(t.actions.copyFromRemote('nobody', ['x'])).toBeUndefined();
    // A read-only private list, shown like another computer: its entries stay in it.
    const remote = new TestTree();
    remote.window('rw');
    remote.tab('rt', 'rw', { url: 'https://secret.example/' });
    const remotes = (id: string) => [
      { machine: { id, name: 'Diary' }, nodes: [...remote.nodes.values()] },
    ];
    const shown = vi.spyOn(t.lists, 'passiveRemotes');
    shown.mockReturnValue(remotes(`list:${SECRET}`) as never);
    const before = t.state.sync.tree.map.size;
    expect(t.actions.copyFromRemote(`list:${SECRET}`, ['rw'])).not.toHaveProperty('label');
    expect(t.state.sync.tree.map.size).toBe(before);
    expect(JSON.stringify([...t.state.sync.tree.all()])).not.toContain('secret.example');
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.remoteCopyPrivate });
    // The same entries of what is not private are copied: the refusal was for the list.
    shown.mockReturnValue(remotes('machine-2') as never);
    expect(t.actions.copyFromRemote('machine-2', ['rw'])).toMatchObject({
      label: expect.any(String) as string,
    });
    expect(JSON.stringify([...t.state.sync.tree.all()])).toContain('secret.example');
  });
});

describe('the keys of an import file', () => {
  it('each opened private list with its key as a code, for the import to keep', async () => {
    const t = await testBackground({ lists });
    const tree = new TestTree();
    tree.window('w', { listId: SECRET });
    tree.tab('a', 'w');
    const file = createBackup(tree.nodes.values(), 1, [
      { id: SECRET, name: 'Diary', private: true },
    ]);
    const opened = await t.actions.unsealForImport(file, []);
    expect(opened.locked).toBe(0);
    expect(Object.keys(opened.listKeys)).toEqual([SECRET]);
    expect(await keyFromCode(opened.listKeys[SECRET]!)).toBeDefined();
  });

  it('a list no key opens stays sealed in the file, to be opened with another', async () => {
    const t = await testBackground({ lists });
    const tree = new TestTree();
    tree.window('w', { listId: SECRET });
    tree.tab('a', 'w', { url: 'https://secret.example/' });
    const { key } = await generateKey();
    const file = await sealPrivateLists(
      createBackup(tree.nodes.values(), 1, [{ id: SECRET, name: 'Diary', private: true }]),
      [SECRET],
      () => Promise.resolve(key),
    );
    const other = codeFromBytes((await exportRaw((await generateKey()).key))!);
    const opened = await t.actions.unsealForImport(file, [other]);
    expect(opened.locked).toBe(1);
    expect(opened.listKeys).toEqual({});
    expect(opened.data.sealed).toEqual(file.sealed);
    expect(JSON.stringify(opened.data)).not.toContain('Diary');
    // Then the right key opens it.
    const right = codeFromBytes((await exportRaw(key))!);
    const again = await t.actions.unsealForImport(opened.data, [right]);
    expect(again.locked).toBe(0);
    expect(again.data.sealed).toBeUndefined();
    expect(again.data.lists).toContainEqual(expect.objectContaining({ name: 'Diary' }));
  });

  it('opened one key after the other: a list opened once keeps the key that opened it', async () => {
    const t = await testBackground({ lists });
    const one = listId('one');
    const two = listId('two');
    const tree = new TestTree();
    tree.window('w1', { listId: one });
    tree.tab('a', 'w1', { url: 'https://one.example/' });
    tree.window('w2', { listId: two });
    tree.tab('b', 'w2', { url: 'https://two.example/' });
    const k1 = (await generateKey()).key;
    const k2 = (await generateKey()).key;
    const file = await sealPrivateLists(
      createBackup(tree.nodes.values(), 1, [
        { id: one, name: 'One', private: true },
        { id: two, name: 'Two', private: true },
      ]),
      [one, two],
      (id) => Promise.resolve(id === one ? k1 : k2),
    );
    const code = async (key: CryptoKey) => codeFromBytes((await exportRaw(key))!);
    const [c1, c2] = [await code(k1), await code(k2)];
    const first = await t.actions.unsealForImport(file, [c1]);
    expect(first.locked).toBe(1);
    expect(first.listKeys).toEqual({ [one]: c1 });
    // A wrong key opens nothing and changes no key.
    const wrong = await code((await generateKey()).key);
    const missed = await t.actions.unsealForImport(first.data, [wrong], first.listKeys);
    expect(missed.locked).toBe(1);
    expect(missed.listKeys).toEqual({ [one]: c1 });
    // The second key opens the other list; the first keeps its own.
    const second = await t.actions.unsealForImport(missed.data, [c2], missed.listKeys);
    expect(second.locked).toBe(0);
    expect(second.listKeys).toEqual({ [one]: c1, [two]: c2 });
    // The import itself, with what the rounds gave: each list with the key that opened it.
    const imported = await t.actions.openPrivateLists(second.data, [], second.listKeys);
    expect(await code(imported.keys.get(one)!)).toBe(c1);
    expect(await code(imported.keys.get(two)!)).toBe(c2);
  });
});
