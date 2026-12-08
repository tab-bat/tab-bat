/**
 * The import dialog given a storage location's daily backup: the background opens it (here
 * the real function behind a fake message), the key is asked for when this device has none
 * that fits, and the windows then show for choosing as with any backup.
 */
import { render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup } from '@/lib/backup';
import { uploadBackup } from '@/lib/background/sync-round';
import { MemoryStore } from '@/lib/lists/event-log';
import type { FromViewMessage, SettingsAnswer } from '@/lib/messages';
import { openBackupEnvelope, pickedParts, type OpenedEnvelope } from '@/lib/sync/backup-envelope';
import { partsByDigest } from '@/lib/sync/split';
import { t } from '@/lib/i18n';
import { codeFromBytes, exportRaw, generateKey } from '@/lib/sync/format';
import { deviceId, TestTree } from '@/lib/tree/test-tree';
import { asking } from '@/lib/ui/ask.svelte';
import { connectedView } from '@/test/view';
import ImportDialog from './ImportDialog.svelte';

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
function shown(stored?: CryptoKey) {
  const { client, sent } = connectedView(new TestTree().nodes);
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
    expect(await screen.findByText('Work')).toBeTruthy();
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
    expect(await screen.findByText('Work')).toBeTruthy();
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
    expect(await screen.findByText('Work')).toBeTruthy();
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
      '1 line is skipped that Tab-Bat does not import (without an address or with a special address, for example).',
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
      '1 line is skipped that Tab-Bat does not import (without an address or with a special address, for example).',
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
      '1 tab is skipped that Tab-Bat does not import (from private windows, with a special address or of the Tab-Bat window, for example).',
    );
  });
});
