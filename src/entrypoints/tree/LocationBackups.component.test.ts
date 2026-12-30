/**
 * ⋯ → "Backup from a storage location …": the daily backups of every storage location, per
 * device, each with "Add". The background's part runs for real behind a fake message
 * (`listLocationBackups`, `openBackupToAdd` on stores in memory); adding sends the
 * backup the import's way, each window into its list.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup } from '@/lib/backup';
import { uploadBackup } from '@/lib/background/sync-round';
import { MemoryStore } from '@/lib/lists/event-log';
import type { FromViewMessage, SettingsAnswer } from '@/lib/messages';
import { codeFromBytes, exportRaw, generateKey } from '@/lib/sync/format';
import {
  listLocationBackups,
  openBackupToAdd,
  type OpenedLocation,
} from '@/lib/sync/location-backups';
import { deviceId, TestTree } from '@/lib/tree/test-tree';
import { asking } from '@/lib/ui/ask.svelte';
import { setLocale, t } from '@/lib/i18n';
import { expectAnnounced, liveRegions } from '@/test/live-region';
import { connectedView } from '@/test/view';
import LocationBackups from './LocationBackups.svelte';

const DAY = 86_400_000;
const A = deviceId('dev-a');
const SELF = deviceId('dev-self');

/** A storage location with one backup of device A (a window "Work") on day 1. */
async function storeWith(key?: CryptoKey): Promise<MemoryStore> {
  const tree = new TestTree();
  tree.window('w', { name: 'Work' });
  tree.tab('a', 'w', { url: 'https://a.example/', title: 'A' });
  const store = new MemoryStore();
  const machine = { id: A, name: 'Laptop', browser: 'Chrome', app: '1' };
  await uploadBackup(
    store,
    `backups/${A}`,
    createBackup([...tree.nodes.values()], DAY),
    machine,
    key,
  );
  return store;
}

const answer = <T>(work: () => Promise<T>) =>
  work().then(
    (value): SettingsAnswer<T> => ({ ok: true, value }),
    (error: Error): SettingsAnswer<T> => ({ ok: false, error: error.message }),
  );

/** The dialog, with a background that has these storage locations and `stored` as its key. */
function shown(locations: OpenedLocation[], stored?: CryptoKey, encryptedHere = false) {
  const { client, sent } = connectedView(new TestTree().nodes);
  const asked: { type: string; code?: string }[] = [];
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(((message: {
    type: string;
    place: string;
    device: string;
    file: string;
    code?: string;
  }) => {
    asked.push({ type: message.type, ...(message.code ? { code: message.code } : {}) });
    if (message.type === 'location-backups') {
      return answer(() =>
        listLocationBackups(locations, { self: SELF, names: new Map([[A, 'Laptop']]) }),
      );
    }
    return answer(() =>
      openBackupToAdd(
        locations,
        message,
        message.code,
        () => Promise.resolve(stored),
        encryptedHere,
      ),
    );
  }) as unknown as typeof browser.runtime.sendMessage);
  const { component } = render(LocationBackups, { client });
  return { client, sent, asked, open: () => component.open() };
}

const imports = (sent: FromViewMessage[]) => sent.filter((m) => m.type === 'import');

describe('the daily backups of the storage locations', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    asking.current = undefined;
  });
  afterEach(() => vi.restoreAllMocks());

  it('lists every storage location per device; "Add" adds the backup, each window into its list', async () => {
    const { client, sent, open } = shown([
      { place: 'webdav', name: 'dav.example', store: await storeWith() },
      { place: 'server', name: 'tab-bat.example', store: new MemoryStore() },
      { place: 'local', name: 'Tab-Bat', error: 'folder-access' },
    ]);
    await open();
    const dialog = screen.getByRole('dialog', { name: 'Backups in the storage locations' });
    const webdav = await within(dialog).findByRole('region', { name: 'WebDAV (dav.example)' });
    expect(within(webdav).getByRole('heading', { name: 'Laptop' })).toBeTruthy();
    const server = within(dialog).getByRole('region', { name: 'Tab-Bat server (tab-bat.example)' });
    expect(within(server).getByText('No backups there yet.')).toBeTruthy();
    const folder = within(dialog).getByRole('region', { name: 'Local folder (Tab-Bat)' });
    expect(folder.textContent).toContain('Not everything could be read.');
    expect(folder.textContent).toContain('may not use the local folder');

    const add = within(webdav).getByRole('button', { name: /^Add the backup of Laptop from / });
    expect(add.textContent?.trim()).toBe('Add');
    await fireEvent.click(add);
    await waitFor(() => expect(imports(sent)).toHaveLength(1));
    const [message] = imports(sent);
    expect(message).toMatchObject({ type: 'import', target: 'keep' });
    expect(
      message!.type === 'import' &&
        message!.data.nodes.some((node) => node.type === 'window' && node.name === 'Work'),
    ).toBe(true);
    expect(client.notice).toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('encrypted with a key not here: asked for, used for this backup only', async () => {
    const { key } = await generateKey();
    const code = codeFromBytes((await exportRaw(key))!);
    const { sent, asked, open } = shown([{ place: 'server', store: await storeWith(key) }]);
    await open();
    await fireEvent.click(await screen.findByRole('button', { name: /^Add the backup of/ }));
    await waitFor(() => expect(asking.current?.text).toContain('this device has no key'));
    // From a storage location, its passphrase can be typed too (#191).
    expect(asking.current?.text).toContain('enter the passphrase instead');
    expect(asking.current?.label).toBe('Key or passphrase of the storage location');
    asking.current!.answer(code);
    await waitFor(() => expect(imports(sent)).toHaveLength(1));
    expect(asked).toEqual([
      { type: 'location-backups' },
      { type: 'location-backup-open' },
      { type: 'location-backup-open', code },
    ]);
  });

  it('giving up on the key adds nothing and keeps the list open', async () => {
    const { key } = await generateKey();
    const { sent, open } = shown([{ place: 'server', store: await storeWith(key) }]);
    await open();
    await fireEvent.click(await screen.findByRole('button', { name: /^Add the backup of/ }));
    await waitFor(() => expect(asking.current).toBeDefined());
    asking.current!.answer(undefined);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Add the backup of/ })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    expect(imports(sent)).toEqual([]);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('not encrypted, but its storage location is: added only after a yes to the question', async () => {
    const { key } = await generateKey();
    const { sent, asked, open } = shown([{ place: 'webdav', store: await storeWith() }], key, true);
    await open();
    const add = await screen.findByRole('button', { name: /^Add the backup of/ });
    await fireEvent.click(add);
    await waitFor(() => expect(asking.current?.title).toBe('Add a backup that is not encrypted?'));
    // Named as in the list. The day is whatever the file is called: it proves nothing.
    expect(asking.current?.text).toContain('The backup of Laptop from Jan 2, 1970');
    expect(asking.current?.danger).toBeUndefined();
    expect(imports(sent)).toEqual([]);
    asking.current!.answer(undefined);
    // No: nothing added, and the list stays for another one.
    await waitFor(() => expect(add).toHaveProperty('disabled', false));
    expect(imports(sent)).toEqual([]);
    expect(screen.getByRole('dialog')).toBeTruthy();

    await fireEvent.click(add);
    await waitFor(() => expect(asking.current).toBeDefined());
    // What was asked about is what is added: the file is not read again after the yes.
    const requests = asked.length;
    asking.current!.answer(true);
    await waitFor(() => expect(imports(sent)).toHaveLength(1));
    expect(asked).toHaveLength(requests);
  });

  it('nothing encrypted here or there: no question, also with a key kept on this device', async () => {
    const { key } = await generateKey();
    const { sent, open } = shown([{ place: 'webdav', store: await storeWith() }], key);
    await open();
    await fireEvent.click(await screen.findByRole('button', { name: /^Add the backup of/ }));
    await waitFor(() => expect(imports(sent)).toHaveLength(1));
    expect(asking.current).toBeUndefined();
  });

  it('a backup gone meanwhile: a notice that says so, nothing added', async () => {
    const store = await storeWith();
    const { client, sent, open } = shown([{ place: 'server', store }]);
    await open();
    const add = await screen.findByRole('button', { name: /^Add the backup of/ });
    store.files.clear();
    await fireEvent.click(add);
    await waitFor(() => expect(client.notice).toContain('no longer in the storage location'));
    expect(imports(sent)).toEqual([]);
  });

  it('this device is named as such', async () => {
    const store = new MemoryStore();
    store.files.set(`backups/${SELF}/1970-01-02T00-00-00-000Z.json`, 'x');
    const first = shown([{ place: 'server', store }]);
    await first.open();
    expect(await screen.findByRole('heading', { name: 'This device' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /^Add the backup of this device from/ }),
    ).toBeTruthy();
  });

  it('no storage location, and no answer: each said in the dialog, in its live region', async () => {
    const { open } = shown([]);
    const regions = liveRegions();
    await open();
    await expectAnnounced(regions, /No storage location is set up yet/);
    vi.mocked(browser.runtime.sendMessage).mockRejectedValue(new Error('gone'));
    await open();
    await expectAnnounced(regions, /No answer from the background service/);
  });

  it('says in its live region that it is loading, then that the list arrived', async () => {
    const { open } = shown([{ place: 'webdav', name: 'dav.example', store: await storeWith() }]);
    const regions = liveRegions();
    const opened = open();
    await expectAnnounced(regions, 'Loading …');
    await opened;
    await expectAnnounced(regions, '1 backup found.');
  });

  it('names this device without a name within a sentence, in both languages', () => {
    const texts = () => {
      const device = t.dialogs.locationDeviceOf(undefined, true, SELF);
      return [t.dialogs.plainBackupText(device, 'X'), t.dialogs.locationBackupAdd(device, 'X')];
    };
    for (const text of texts()) expect(text).toMatch(/he backup of this device from X/);
    setLocale('de');
    try {
      for (const text of texts()) expect(text).toMatch(/as Backup von diesem Gerät vom X/);
    } finally {
      setLocale('en');
    }
  });

  it.each(['en', 'de'] as const)(
    'the name of "Add" starts with its visible word (%s), for voice control',
    async (locale) => {
      setLocale(locale);
      try {
        const { open } = shown([{ place: 'webdav', store: await storeWith() }]);
        await open();
        const add = await screen.findByRole('button', {
          name: (name) => name.startsWith(t.dialogs.restoreBackup),
        });
        expect(add.textContent?.trim()).toBe(t.dialogs.restoreBackup);
      } finally {
        setLocale('en');
      }
    },
  );
});
