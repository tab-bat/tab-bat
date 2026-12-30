import { describe, expect, it } from 'vitest';
import { createBackup, readImportFile, type BackupData } from '../backup';
import { uploadBackup } from '../background/sync-round';
import { t } from '../i18n';
import { MemoryStore } from '../lists/event-log';
import { MAX_FILE_BYTES } from '../limits';
import { deviceId, listId, TestTree } from '../tree/test-tree';
import {
  backupOfPart,
  backupPartName,
  isStorageFile,
  leftoverParts,
  openBackupEnvelope,
  pickedMain,
  pickedParts,
} from './backup-envelope';
import { partsByDigest } from './split';
import {
  codeFromBytes,
  exportRaw,
  generateKey,
  splitEnvelopeText,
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
    expect(opened).toEqual({
      data: readImportFile(JSON.stringify(backup())).backup,
      encrypted: false,
    });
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

  it('a file above the size limit is refused even when it would open', async () => {
    // Blanks beyond the limit after a good file, built as a rope so that no copy is made.
    let padding = ' ';
    while (padding.length < MAX_FILE_BYTES) padding += padding;
    await expect(
      openBackupEnvelope(`${await written()}${padding} `, undefined, noKey),
    ).rejects.toThrow(t.background.damaged);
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

  it('only the start of the text is looked at', () => {
    expect(isStorageFile(`{${' '.repeat(500)}"format": "${SYNC_FORMAT}"}`)).toBe(false);
  });

  it('with a byte order mark, or spaced as an editor saves it', () => {
    expect(
      isStorageFile(
        `${String.fromCharCode(0xfeff)}{\n  "format": "${SYNC_FORMAT}",\n  "version": 2\n}`,
      ),
    ).toBe(true);
  });
});

describe('a daily backup too large for its storage location, in parts', () => {
  /** Written as the sync round does into a place that takes few bytes a file. */
  async function inParts(key?: CryptoKey) {
    const store = Object.assign(new MemoryStore(), { fileLimit: async () => 300 });
    await uploadBackup(store, 'backups/dev-a', backup(), machine, key);
    const names = [...store.files.keys()].sort();
    const head = names.find((name) => !name.includes('.part'))!;
    const parts = names.filter((name) => name.includes('.part')).map((n) => store.files.get(n)!);
    return { text: store.files.get(head)!, parts };
  }
  const picked = async (parts: string[]) => ({
    get: await partsByDigest(parts),
    unreadable: t.background.backupPartsPick,
  });

  it('opens with its parts picked along, in any order, sealed or not', async () => {
    const plain = await inParts();
    expect(isStorageFile(plain.text)).toBe(true);
    expect(plain.parts.length).toBeGreaterThan(1);
    const opened = await openBackupEnvelope(
      plain.text,
      undefined,
      noKey,
      undefined,
      await picked([...plain.parts].reverse()),
    );
    expect(opened).toEqual({ data: backup(), encrypted: false });
    const { key } = await generateKey();
    const sealed = await inParts(key);
    expect(
      await openBackupEnvelope(
        sealed.text,
        undefined,
        async () => key,
        undefined,
        await picked(sealed.parts),
      ),
    ).toEqual({ data: backup(), encrypted: true });
  });

  it('alone, or with a part missing or another one: says to pick it with its parts', async () => {
    const { text, parts } = await inParts();
    await expect(openBackupEnvelope(text, undefined, noKey)).rejects.toThrow(
      t.background.backupPartsPick,
    );
    await expect(
      openBackupEnvelope(text, undefined, noKey, undefined, await picked(parts.slice(1))),
    ).rejects.toThrow(t.background.backupPartsPick);
    const other = await inParts();
    await expect(
      openBackupEnvelope(text, undefined, noKey, undefined, await picked(other.parts)),
    ).rejects.toThrow(t.background.backupPartsPick);
  });

  it('a part is named after its backup, and the backup is told from its parts when picked', () => {
    const file = '2026-12-08T10-00-00-000Z.json';
    const digest = `0123456789ab${'f'.repeat(52)}`;
    expect(backupPartName(file, 0, digest)).toBe(
      '2026-12-08T10-00-00-000Z.part1-0123456789ab.json',
    );
    expect(backupOfPart('2026-12-08T10-00-00-000Z.part12-0123456789ab.json')).toBe(file);
    expect(backupOfPart('2026-12-08T10-00-00-000Z.part12.json')).toBeUndefined();
    expect(backupOfPart(file)).toBeUndefined();
    const named = (...names: string[]) => names.map((name) => ({ name }));
    expect(
      pickedMain(named('x.part1-0123456789ab.json', file, 'x.part2-0123456789ab.json')),
    ).toEqual([{ name: file }, named('x.part1-0123456789ab.json', 'x.part2-0123456789ab.json')]);
    expect(pickedMain(named(file))).toEqual([{ name: file }, []]);
    expect(pickedMain(named('x.part1-0123456789ab.json'))).toEqual([
      { name: 'x.part1-0123456789ab.json' },
      [],
    ]);
    expect(pickedMain([])).toBeUndefined();
  });

  it('parts from a message: texts only, bounded', () => {
    expect(pickedParts(['a', 2, null, 'b'])).toEqual(['a', 'b']);
    expect(pickedParts('a')).toEqual([]);
    expect(pickedParts(['x'.repeat(65 * 1024 * 1024)])).toEqual([]);
  });
});

describe('parts left beside a backup', () => {
  const file = '2026-12-08T10-00-00-000Z.json';
  const other = '2026-12-07T10-00-00-000Z.json';
  const gone = '2026-12-06T10-00-00-000Z.json';
  const [a, b, c] = ['a', 'b', 'c'].map((x) => x.repeat(64)) as [string, string, string];
  const part = (of: string, index: number, digest: string) => backupPartName(of, index, digest);

  it('are those its file does not name, all of one written whole or gone; others are kept', () => {
    const names = [
      file,
      part(file, 0, a),
      part(file, 1, b),
      // The parts of before: the second one differs.
      part(file, 1, c),
      other,
      part(other, 0, a),
      part(other, 1, b),
      part(gone, 0, a),
      // Not a part, and a part of a backup not asked about.
      'notes.txt',
      part('2026-12-05T10-00-00-000Z.json', 0, a),
    ];
    const heads = new Map<string, string | undefined>([
      [file, splitEnvelopeText([a, b])],
      // Written whole now.
      [other, '{"format":"x"}'],
      [gone, undefined],
    ]);
    expect(leftoverParts(names, heads)).toEqual([
      part(file, 1, c),
      part(other, 0, a),
      part(other, 1, b),
      part(gone, 0, a),
    ]);
    expect(leftoverParts(names, new Map())).toEqual([]);
  });
});
