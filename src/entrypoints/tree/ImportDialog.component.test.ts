/**
 * The import dialog given a storage location's daily backup: the background opens it (here
 * the real function behind a fake message), the key is asked for when this device has none
 * that fits, and the windows then show for choosing as with any backup, grouped by the list
 * they come from.
 */
import {
  fireEvent,
  render,
  screen,
  waitFor as waitForASecond,
  within,
} from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup, type BackupData } from '@/lib/backup';
import { uploadBackup } from '@/lib/background/sync-round';
import { MemoryStore } from '@/lib/lists/event-log';
import { openedForChoosing, openPrivateLists } from '@/lib/lists/open-private-lists';
import { sealPrivateLists } from '@/lib/lists/sealed-backup';
import type { FromViewMessage, SettingsAnswer } from '@/lib/messages';
import { openBackupEnvelope, pickedParts, type OpenedEnvelope } from '@/lib/sync/backup-envelope';
import { partsByDigest } from '@/lib/sync/split';
import { t } from '@/lib/i18n';
import { syncSetting } from '@/lib/settings';
import { codeFromBytes, exportRaw, generateKey } from '@/lib/sync/format';
import { deviceId, listId, TestTree } from '@/lib/tree/test-tree';
import { asking } from '@/lib/ui/ask.svelte';
import { connectedView } from '@/test/view';
import ImportDialog from './ImportDialog.svelte';

/**
 * Opening a backup derives keys, for real: on a busy machine that takes longer than the usual
 * second a wait gets.
 */
const SLOW = 10_000;
const waitFor = <T>(check: () => T) => waitForASecond(check, { timeout: SLOW });

/** The file a storage location holds for a device and day, sealed with `key` if given. */
async function dailyBackup(key?: CryptoKey): Promise<File> {
  return (await dailyFiles(key, new MemoryStore()))[0]!;
}

/**
 * The files a storage location holds for a device and day: the backup first, then its parts
 * when the place takes fewer bytes a file than it has.
 */
async function dailyFiles(key: CryptoKey | undefined, store: MemoryStore): Promise<File[]> {
  const tree = new TestTree();
  tree.window('w', { name: 'Work' });
  tree.tab('a', 'w', { url: 'https://a.example/', title: 'A' });
  const machine = { id: deviceId('dev-a'), name: 'Laptop', browser: 'Chrome', app: '1' };
  await uploadBackup(
    store,
    'backups/dev-a',
    createBackup([...tree.nodes.values()], 1),
    machine,
    key,
  );
  return [...store.files.keys()]
    .sort((a, b) => Number(a.includes('.part')) - Number(b.includes('.part')) || (a < b ? -1 : 1))
    .map((path) => new File([store.files.get(path)!], path.split('/').at(-1)!));
}

/** The dialog, with a background that opens envelopes with `stored` as the key here. */
function shown(stored?: CryptoKey, nodes = new TestTree().nodes) {
  const { client, sent } = connectedView(nodes);
  const asked: { type: string; code?: string }[] = [];
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((async (message: {
    type: string;
    text: string;
    code?: string;
    parts?: string[];
  }) => {
    asked.push({ type: message.type, ...(message.code ? { code: message.code } : {}) });
    // As the background does.
    const parts = {
      get: await partsByDigest(pickedParts(message.parts)),
      unreadable: t.background.backupPartsPick,
    };
    return openBackupEnvelope(
      message.text,
      message.code,
      () => Promise.resolve(stored),
      undefined,
      parts,
    ).then(
      (value): SettingsAnswer<OpenedEnvelope> => ({ ok: true, value }),
      (error: Error): SettingsAnswer<OpenedEnvelope> => ({ ok: false, error: error.message }),
    );
  }) as unknown as typeof browser.runtime.sendMessage);
  const { component } = render(ImportDialog, { client });
  return {
    client,
    sent,
    asked,
    open: (file: File, others: File[] = []) => component.open(file, others),
  };
}

const imports = (sent: FromViewMessage[]) => sent.filter((m) => m.type === 'import');

describe('importing the daily backup of a storage location', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    asking.current = undefined;
  });
  afterEach(() => vi.restoreAllMocks());

  it('opened with the key on this device: its windows show for choosing', async () => {
    const { key } = await generateKey();
    const { client, asked, open } = shown(key);
    await open(await dailyBackup(key));
    expect(asked).toEqual([{ type: 'import-envelope' }]);
    expect(asking.current).toBeUndefined();
    expect(client.notice).toBeUndefined();
    expect(await screen.findByText('Work', undefined, { timeout: SLOW })).toBeTruthy();
  });

  it('replacing everything: says before that the other devices lose it too, with the lists', async () => {
    const tree = new TestTree();
    tree.window('w');
    const { open } = shown(undefined, tree.nodes);
    const ask = async () => {
      await open(await dailyBackup());
      await fireEvent.click(await screen.findByLabelText(t.dialogs.replaceAll, { exact: false }));
      for (const box of screen.getAllByRole<HTMLInputElement>('checkbox')) {
        if (!box.checked) await fireEvent.click(box);
      }
      await fireEvent.click(screen.getByRole('button', { name: t.dialogs.replaceAndImport }));
      await waitFor(() => expect(asking.current).toBeDefined());
      const { text } = asking.current!;
      asking.current!.answer(false);
      asking.current = undefined;
      return text;
    };
    expect(await ask()).not.toContain('other devices');
    await syncSetting.setValue({
      ...(await syncSetting.getValue()),
      connected: ['webdav'],
      url: 'https://dav.example/',
    });
    expect(await ask()).toContain('other devices, in the list: “My list”');
    expect(screen.getByText(t.dialogs.replaceHint(true))).toBeTruthy();
  });

  it('no key here: asked for; a wrong one is asked again, the right one opens it', async () => {
    const { key } = await generateKey();
    const other = codeFromBytes((await exportRaw((await generateKey()).key))!);
    const code = codeFromBytes((await exportRaw(key))!);
    const { asked, open } = shown();
    const opening = open(await dailyBackup(key));
    await waitFor(() => expect(asking.current).toBeDefined());
    expect(asking.current!.text).toContain('this device has no key');
    asking.current!.answer(other);
    await waitFor(() => expect(asking.current?.text).toContain('does not open this backup'));
    asking.current!.answer(` ${code} `);
    await opening;
    expect(asked).toEqual([
      { type: 'import-envelope' },
      { type: 'import-envelope', code: other },
      { type: 'import-envelope', code },
    ]);
    expect(await screen.findByText('Work', undefined, { timeout: SLOW })).toBeTruthy();
  });

  it('another key here: said; giving up opens nothing and sends nothing', async () => {
    const { key } = await generateKey();
    const { client, sent, open } = shown((await generateKey()).key);
    const opening = open(await dailyBackup(key));
    await waitFor(() => expect(asking.current).toBeDefined());
    expect(asking.current!.text).toContain('another key than the one on this device');
    asking.current!.answer(undefined);
    await opening;
    expect(screen.queryByText('Work')).toBeNull();
    expect(client.notice).toBeUndefined();
    expect(imports(sent)).toEqual([]);
  });

  it('one in parts: opened with its parts picked along; alone, said to pick them too', async () => {
    const { key } = await generateKey();
    const small = Object.assign(new MemoryStore(), { fileLimit: async () => 300 });
    const [backup, ...parts] = await dailyFiles(key, small);
    expect(parts.length).toBeGreaterThan(1);
    const { client, open } = shown(key);
    await open(backup!);
    expect(client.notice).toBe(t.background.backupPartsPick);
    expect(screen.queryByText('Work')).toBeNull();
    client.notice = undefined;
    await open(backup!, parts);
    expect(client.notice).toBeUndefined();
    expect(await screen.findByText('Work', undefined, { timeout: SLOW })).toBeTruthy();
  });

  it('a damaged file from a storage location: a notice that says so, no dialog', async () => {
    const { client, open } = shown();
    await open(new File(['{"format":"tab-bat-sync","version":2,"data":7}'], 'x.json'));
    expect(client.notice).toContain('damaged');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('no answer from the background: said, nothing opened', async () => {
    const { client, open } = shown();
    vi.mocked(browser.runtime.sendMessage).mockRejectedValue(new Error('gone'));
    await open(await dailyBackup());
    expect(client.notice).toBe('Tab-Bat did not answer. Try again.');
  });
});

describe('importing from OneTab and Session Buddy', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    asking.current = undefined;
  });
  afterEach(() => vi.restoreAllMocks());

  it("OneTab's list as a file: its groups show as windows, skipped lines counted", async () => {
    const { client, sent, open } = shown();
    const text = [
      'https://a.example/ | First page',
      'javascript:alert(1) | Run',
      '',
      'https://b.example/ | Second page',
    ].join('\r\n');
    await open(new File([text], 'onetab.txt'));
    expect(client.notice).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'Import from OneTab' })).toBeTruthy();
    expect(screen.getByText('First page')).toBeTruthy();
    expect(screen.getByText('Second page')).toBeTruthy();
    expect(document.body.textContent).toContain(
      'Tab-Bat skips 1 line it does not import (without an address or with a special address, for example).',
    );
    expect(imports(sent)).toEqual([]);
  });

  it('a plain list of addresses is not called OneTab', async () => {
    const { open } = shown();
    await open(new File(['https://a.example/\nhttps://b.example/'], 'links.txt'));
    expect(screen.getByRole('heading', { name: 'Import addresses' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Import from OneTab' })).toBeNull();
  });

  it("Tab-Bat's own tree page in an export is left out, whatever its title", async () => {
    const { open } = shown();
    const own = browser.runtime.getURL('/tree.html');
    const text = ['https://a.example/ | First page', `${own} | My tree`].join('\n');
    await open(new File([text], 'onetab.txt'));
    expect(screen.getByText('First page')).toBeTruthy();
    expect(screen.queryByText('My tree')).toBeNull();
    expect(document.body.textContent).toContain(
      'Tab-Bat skips 1 line it does not import (without an address or with a special address, for example).',
    );
  });

  it("Session Buddy's JSON export: its windows by name, private ones left out", async () => {
    const { client, open } = shown();
    const data = {
      collections: [
        {
          title: 'Pets',
          folders: [
            { title: 'Dogs', links: [{ title: 'Dog', url: 'https://dog.example/' }] },
            {
              title: 'Hidden',
              incognito: true,
              links: [{ title: 'Secret', url: 'https://secret.example/' }],
            },
          ],
        },
      ],
    };
    await open(new File([JSON.stringify(data)], 'session-buddy.json'));
    expect(client.notice).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'Import from Session Buddy' })).toBeTruthy();
    expect(screen.getByText('Dogs')).toBeTruthy();
    expect(screen.queryByText('Hidden')).toBeNull();
    expect(document.body.textContent).toContain(
      'Tab-Bat skips 1 tab it does not import (from private windows, with a special address or of the Tab-Bat window, for example).',
    );
  });
});

describe('choosing windows by the list they come from', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    asking.current = undefined;
  });
  afterEach(() => vi.restoreAllMocks());

  const home = listId('main');
  const work = listId('work');
  const vault = listId('vault');

  /**
   * A Tab-Bat backup with the lists "Home" and "Work", and "Vault" sealed with `key`: the
   * file as an export writes it.
   */
  async function exportFile(key: CryptoKey): Promise<File> {
    const tree = new TestTree();
    tree.window('h1', { name: 'Home one' });
    tree.tab('h1a', 'h1', { url: 'https://h1.example/' });
    tree.window('w1', { name: 'Work one', listId: work });
    tree.tab('w1a', 'w1', { url: 'https://w1.example/' });
    tree.window('w2', { name: 'Work two', listId: work });
    tree.tab('w2a', 'w2', { url: 'https://w2.example/' });
    tree.window('v1', { name: 'Vault window', listId: vault });
    tree.tab('v1a', 'v1', { url: 'https://v1.example/' });
    const backup = await sealPrivateLists(
      createBackup([...tree.nodes.values()], 1, [
        { id: home, name: 'Home' },
        { id: work, name: 'Work' },
        { id: vault, name: 'Vault', private: true },
      ]),
      [vault],
      () => Promise.resolve(key),
    );
    return new File([JSON.stringify(backup)], 'tab-bat-export.json');
  }

  /**
   * The dialog, with a background that opens private lists with the keys typed in. With
   * `forgetful`, one that does not take the keys of earlier rounds into account, to show
   * that the dialog keeps them all the same.
   */
  function shownUnsealing({ forgetful = false } = {}) {
    const { client, sent } = connectedView(new TestTree().nodes);
    vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((async (message: {
      type: string;
      data: BackupData;
      keys: string[];
      listKeys?: Record<string, string>;
    }) => {
      // As the background does (`unsealForImport`), without keys on this device.
      const earlier = forgetful ? {} : (message.listKeys ?? {});
      const opened = await openPrivateLists(message.data, message.keys, earlier, () =>
        Promise.resolve(undefined),
      );
      const listKeys: Record<string, string> = {};
      for (const [id, key] of opened.keys) listKeys[id] = codeFromBytes((await exportRaw(key))!);
      const data = openedForChoosing(message.data, opened);
      return { ok: true, value: { data, locked: opened.locked, listKeys } };
    }) as unknown as typeof browser.runtime.sendMessage);
    const { component } = render(ImportDialog, { client });
    return { client, sent, open: (file: File) => component.open(file) };
  }

  /** A checkbox by the start of its name: a group's by its list, a window's by its label. */
  const box = (name: string) =>
    screen.getByRole('checkbox', { name: new RegExp(`^${name}`) }) as HTMLInputElement;
  /** The windows of a list's group, named by the list. */
  const group = (name: string) => within(screen.getByRole('list', { name }));

  it('each list a group with its windows; the sealed one nameless and empty', async () => {
    const { key } = await generateKey();
    const { open } = shownUnsealing();
    await open(await exportFile(key));
    expect(group('Home').getByText('Home one')).toBeTruthy();
    expect(group('Work').getByText('Work one')).toBeTruthy();
    expect(group('Work').getByText('Work two')).toBeTruthy();
    expect(screen.getByText('Private list')).toBeTruthy();
    expect(screen.getByText(t.dialogs.importLockedList)).toBeTruthy();
    expect(document.body.textContent).not.toContain('Vault');
    // Nothing to choose in it until it is opened: no checkbox of its own.
    expect(screen.queryByRole('checkbox', { name: /^Private list/ })).toBeNull();
  });

  it("a group's checkbox chooses and leaves all its windows; mixed shows as mixed", async () => {
    const { key } = await generateKey();
    const { sent, open } = shownUnsealing();
    await open(await exportFile(key));
    const work = box('Work 2');
    expect(work.checked).toBe(false);
    expect(work.indeterminate).toBe(false);
    await fireEvent.click(work);
    expect(box('Work one').checked).toBe(true);
    expect(box('Work two').checked).toBe(true);
    expect(box('Home one').checked).toBe(false);
    expect(work.checked).toBe(true);
    await fireEvent.click(box('Work two'));
    expect(work.checked).toBe(false);
    expect(work.indeterminate).toBe(true);
    // Clicked when mixed: all of it.
    await fireEvent.click(work);
    expect(work.indeterminate).toBe(false);
    expect(box('Work two').checked).toBe(true);
    await fireEvent.click(work);
    expect(box('Work one').checked).toBe(false);
    expect(box('Work two').checked).toBe(false);
    await fireEvent.click(box('Home 1'));
    await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const [sentImport] = imports(sent);
    const nodes = sentImport?.type === 'import' ? sentImport.data.nodes : [];
    expect(nodes.filter((n) => n.type === 'window').map((n) => n.id)).toEqual(['h1']);
  });

  it('with a filter, a group chooses only the windows that show', async () => {
    const { key } = await generateKey();
    const { open } = shownUnsealing();
    await open(await exportFile(key));
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'two' } });
    expect(screen.queryByText('Home one')).toBeNull();
    expect(screen.queryByText('Private list')).toBeNull();
    await fireEvent.click(box('Work 1'));
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: '' } });
    expect(box('Work two').checked).toBe(true);
    expect(box('Work one').checked).toBe(false);
    expect(box('Work 2').indeterminate).toBe(true);
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'nothing' } });
    expect(screen.getByText(t.dialogs.noWindowMatches)).toBeTruthy();
  });

  it('opened with its key: the private list shows its name and windows, not chosen', async () => {
    const { key } = await generateKey();
    const { open } = shownUnsealing();
    await open(await exportFile(key));
    await fireEvent.input(screen.getByPlaceholderText('TBK-…'), {
      target: { value: codeFromBytes((await exportRaw(key))!) },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(group('Vault').getByText('Vault window')).toBeTruthy());
    expect(screen.queryByText('Private list')).toBeNull();
    // As everything in the dialog starts: opened to look into it, not to import it.
    expect(box('Vault 1').checked).toBe(false);
    expect(box('Vault window').checked).toBe(false);
  });

  it('opened: said, and the focus on what it opened, not lost with the key field', async () => {
    const { key } = await generateKey();
    const { open } = shownUnsealing();
    await open(await exportFile(key));
    await fireEvent.input(screen.getByPlaceholderText('TBK-…'), {
      target: { value: codeFromBytes((await exportRaw(key))!) },
    });
    const button = screen.getByRole('button', { name: 'Open' });
    button.focus();
    await fireEvent.click(button);
    await waitFor(() => expect(document.activeElement).toBe(box('Vault 1')));
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    const status = screen
      .getAllByRole('status')
      .find((element) => element.textContent === t.dialogs.importOpened(1, 1));
    expect(status).toBeTruthy();
  });

  it('a wrong key: the private list stays nameless', async () => {
    const { key } = await generateKey();
    const { open } = shownUnsealing();
    await open(await exportFile(key));
    const other = codeFromBytes((await exportRaw((await generateKey()).key))!);
    await fireEvent.input(screen.getByPlaceholderText('TBK-…'), { target: { value: other } });
    await fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(screen.getByText(t.dialogs.importStillLocked(1))).toBeTruthy());
    expect(screen.getByText('Private list')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Vault');
  });

  describe('two private lists, opened one key after the other', () => {
    const one = listId('one');
    const two = listId('two');

    /** A backup with the private lists "One" (sealed with `k1`) and "Two" (with `k2`). */
    async function twoListsFile(k1: CryptoKey, k2: CryptoKey): Promise<File> {
      const tree = new TestTree();
      tree.window('o1', { name: 'One window', listId: one });
      tree.tab('o1a', 'o1', { url: 'https://o1.example/' });
      tree.window('t1', { name: 'Two window', listId: two });
      tree.tab('t1a', 't1', { url: 'https://t1.example/' });
      const backup = await sealPrivateLists(
        createBackup([...tree.nodes.values()], 1, [
          { id: one, name: 'One', private: true },
          { id: two, name: 'Two', private: true },
        ]),
        [one, two],
        (id) => Promise.resolve(id === one ? k1 : k2),
      );
      return new File([JSON.stringify(backup)], 'tab-bat-export.json');
    }

    const code = async (key: CryptoKey) => codeFromBytes((await exportRaw(key))!);

    async function openWith(value: string) {
      await fireEvent.input(screen.getByPlaceholderText('TBK-…'), { target: { value } });
      await fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    }

    for (const forgetful of [false, true]) {
      it(`each keeps the key that opened it, a wrong key between${forgetful ? ' (whatever the background answers)' : ''}`, async () => {
        const k1 = (await generateKey()).key;
        const k2 = (await generateKey()).key;
        const { sent, open } = shownUnsealing({ forgetful });
        await open(await twoListsFile(k1, k2));
        await openWith(await code(k1));
        await waitFor(() => expect(group('One').getByText('One window')).toBeTruthy());
        // Opened unchosen; chosen here, a later round leaves it as chosen.
        expect(box('One window').checked).toBe(false);
        await fireEvent.click(box('One window'));
        await openWith(await code((await generateKey()).key));
        await waitFor(() => expect(screen.getByText(t.dialogs.importStillLocked(1))).toBeTruthy());
        await openWith(await code(k2));
        await waitFor(() => expect(group('Two').getByText('Two window')).toBeTruthy());
        expect(box('One window').checked).toBe(true);
        expect(box('Two window').checked).toBe(false);
        await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
        const [sentImport] = imports(sent);
        expect(sentImport?.type === 'import' && sentImport.listKeys).toEqual({
          [one]: await code(k1),
          [two]: await code(k2),
        });
      });
    }
  });

  it('a file without lists stays one flat list, without group checkboxes', async () => {
    const { open } = shownUnsealing();
    const text = ['https://a.example/ | A', '', 'https://b.example/ | B'].join('\n');
    await open(new File([text], 'onetab.txt'));
    expect(screen.getAllByRole('checkbox', { name: /^(A|B) / })).toHaveLength(2);
    expect(document.querySelector('dialog .list-name')).toBeNull();
  });
});
