import { describe, expect, it } from 'vitest';
import { createBackup, readImportFile, type BackupData } from '../backup';
import { uploadBackup } from '../background/sync-round';
import { t } from '../i18n';
import { MemoryStore } from '../lists/event-log';
import { MAX_FILE_BYTES } from '../limits';
import { deviceId, listId, TestTree } from '../tree/test-tree';
import { isStorageFile, openBackupEnvelope } from './backup-envelope';
import {
  codeFromBytes,
  exportRaw,
  generateKey,
  SYNC_FORMAT,
  SYNC_VERSION,
  type OwnMachine,
} from './format';

const machine: OwnMachine = {
  id: deviceId('dev-a'),
  session: 'dev-a',
  name: 'Laptop',
  browser: 'Chrome',
  app: '1',
};
const PRIVATE = listId('11111111-2222-3333-4444-555555555555');

/** A backup of two windows, with a private list sealed inside (as every backup has them). */
function backup(): BackupData {
  const tree = new TestTree();
  tree.window('w1', { name: 'Work' });
  tree.tab('a', 'w1', { url: 'https://a.example/', title: 'A' });
  tree.tab('b', 'a', { url: 'https://b.example/', title: 'B' });
  tree.window('w2');
  tree.note('n', 'w2', { text: 'A note' });
  return {
    ...createBackup([...tree.nodes.values()], 86_400_000),
    lists: [
      { id: listId('main'), name: '' },
      { id: PRIVATE, name: 'Secret', private: true },
    ],
    sealed: [{ listId: PRIVATE, data: 'sealed-with-the-lists-own-key' }],
  };
}

/** The daily backup as the sync round writes it into a storage location: the file's text. */
async function written(key?: CryptoKey): Promise<string> {
  const store = new MemoryStore();
  await uploadBackup(store, 'backups/dev-a', backup(), machine, key);
  const [name] = [...store.files.keys()];
  expect(name).toMatch(/^backups\/dev-a\/1970-01-02T.*\.json$/);
  return store.files.get(name!)!;
}

const noKey = () => Promise.resolve(undefined);
const codeOf = async (key: CryptoKey) => codeFromBytes((await exportRaw(key))!);

describe('the daily backup of a storage location, read back by the import', () => {
  it('written without a key: recognized, and opened into the same backup', async () => {
    const text = await written();
    expect(JSON.parse(text)).toMatchObject({ format: SYNC_FORMAT, version: SYNC_VERSION });
    expect(isStorageFile(text)).toBe(true);
    // What the import said before: not a file it reads.
    expect(() => readImportFile(text)).toThrow(t.background.notAnExport);
    const opened = await openBackupEnvelope(text, undefined, noKey);
    expect(opened).toEqual({ data: readImportFile(JSON.stringify(backup())).backup });
  });

  it('written with the storage key: opened with the key on this device', async () => {
    const { key } = await generateKey();
    const text = await written(key);
    expect(isStorageFile(text)).toBe(true);
    const opened = await openBackupEnvelope(text, undefined, () => Promise.resolve(key));
    if (!('data' in opened)) throw new Error('not opened');
    expect(opened.data.nodes.map((node) => node.id)).toEqual(['root', 'w1', 'a', 'b', 'w2', 'n']);
    expect(opened.data.nodes.find((node) => node.id === 'b')?.parentId).toBe('a');
  });

  it('a private list inside stays sealed with its own key', async () => {
    const { key } = await generateKey();
    const opened = await openBackupEnvelope(await written(key), undefined, () =>
      Promise.resolve(key),
    );
    if (!('data' in opened)) throw new Error('not opened');
    expect(opened.data.sealed).toEqual([
      { listId: PRIVATE, data: 'sealed-with-the-lists-own-key' },
    ]);
    expect(opened.data.lists?.find((list) => list.id === PRIVATE)?.private).toBe(true);
  });

  it('no key on this device: the key is needed; typed in, it opens', async () => {
    const { key } = await generateKey();
    const text = await written(key);
    expect(await openBackupEnvelope(text, undefined, noKey)).toEqual({ needsKey: 'missing' });
    expect(await openBackupEnvelope(text, '  ', noKey)).toEqual({ needsKey: 'missing' });
    const opened = await openBackupEnvelope(text, await codeOf(key), noKey);
    expect('data' in opened).toBe(true);
  });

  it('another key on this device: said so; the typed key is tried first, then the one here', async () => {
    const { key } = await generateKey();
    const other = (await generateKey()).key;
    const text = await written(key);
    const here = () => Promise.resolve(other);
    expect(await openBackupEnvelope(text, undefined, here)).toEqual({ needsKey: 'wrong' });
    expect(await openBackupEnvelope(text, await codeOf(other), here)).toEqual({
      needsKey: 'wrong',
    });
    expect('data' in (await openBackupEnvelope(text, await codeOf(key), here))).toBe(true);
    // A wrong key typed, the right one here: the file still opens.
    const opened = await openBackupEnvelope(text, await codeOf(other), () => Promise.resolve(key));
    expect('data' in opened).toBe(true);
  });

  it('something typed that is not a key: asked again', async () => {
    const { key } = await generateKey();
    expect(await openBackupEnvelope(await written(key), 'TBK-OOPS', noKey)).toEqual({
      needsKey: 'wrong',
    });
  });

  it('a file written without a key opens whatever key is here or typed', async () => {
    const { key } = await generateKey();
    const text = await written();
    expect('data' in (await openBackupEnvelope(text, await codeOf(key), noKey))).toBe(true);
  });

  it('what cannot be read at all says why, in words', async () => {
    const text = await written();
    const changed = (change: Record<string, unknown>) =>
      JSON.stringify({ ...(JSON.parse(text) as Record<string, unknown>), ...change });
    await expect(openBackupEnvelope(changed({ data: '!!' }), undefined, noKey)).rejects.toThrow(
      t.background.damaged,
    );
    await expect(
      openBackupEnvelope(changed({ version: SYNC_VERSION + 1 }), undefined, noKey),
    ).rejects.toThrow(t.background.newerVersion);
    await expect(openBackupEnvelope(changed({ version: 1 }), undefined, noKey)).rejects.toThrow(
      t.background.oldBackup,
    );
  });

  it('a damaged sealed file is damaged, not a wrong key forever', async () => {
    const { key } = await generateKey();
    const text = await written(key);
    const cut = JSON.stringify({ ...(JSON.parse(text) as object), machine: 'nobody' });
    await expect(openBackupEnvelope(cut, undefined, noKey)).rejects.toThrow(t.background.damaged);
  });

  it('from a message: not a text, or longer than a file may be, is refused', async () => {
    await expect(openBackupEnvelope({ format: SYNC_FORMAT }, undefined, noKey)).rejects.toThrow(
      t.background.damaged,
    );
    const long = { length: MAX_FILE_BYTES + 1 } as unknown as string;
    await expect(openBackupEnvelope(long, undefined, noKey)).rejects.toThrow(t.background.damaged);
    await expect(openBackupEnvelope('x'.repeat(10), 7, noKey)).rejects.toThrow(
      t.background.damaged,
    );
  });

  it('an error reading the key here is passed on, the file not opened', async () => {
    const failing = () => Promise.reject(new Error('The key could not be read.'));
    await expect(openBackupEnvelope(await written(), undefined, failing)).rejects.toThrow(
      'could not be read',
    );
  });
});

describe('telling a storage location’s file from the other files to import', () => {
  it('an export, a Tabs Outliner file, a bookmark file and other text are not one', () => {
    expect(isStorageFile(JSON.stringify(backup()))).toBe(false);
    expect(isStorageFile('[{"type":2000}]')).toBe(false);
    expect(isStorageFile('<!DOCTYPE NETSCAPE-Bookmark-file-1>')).toBe(false);
    expect(isStorageFile('')).toBe(false);
  });

  it('an export whose first note quotes the format is still an export', () => {
    const quoting = JSON.stringify({
      format: 'tab-bat-backup',
      note: `"format":"${SYNC_FORMAT}"`,
    });
    expect(isStorageFile(quoting)).toBe(false);
  });

  it('with a byte order mark, or spaced as an editor saves it', () => {
    expect(
      isStorageFile(
        `${String.fromCharCode(0xfeff)}{\n  "format": "${SYNC_FORMAT}",\n  "version": 2\n}`,
      ),
    ).toBe(true);
  });
});
