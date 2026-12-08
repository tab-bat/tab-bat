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
    await t.actions.openFromRemote('machine-2', tabs, false);
    expect(createTab).toHaveBeenCalledTimes(2);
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
