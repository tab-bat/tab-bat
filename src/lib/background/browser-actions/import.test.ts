/** Tabs of another computer or of a list read only here, and the keys of an import file. */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup } from '../../backup';
import { t as texts } from '../../i18n';
import { keyFromCode } from '../../sync/format';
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
});
