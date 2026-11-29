import { describe, expect, it } from 'vitest';
import { createBackup, type BackupData } from '../backup';
import {
  codeFromBytes,
  exportRaw,
  generateKey,
  keyFromPassphrase,
  sealText,
  toBase64,
} from '../sync/format';
import { listId } from '../tree/test-tree';
import { ROOT_ID, type TreeNode } from '../tree/types';
import { openPrivateLists } from './open-private-lists';
import { isOldBackup, sealPrivateLists, sealWithPassphrase } from './sealed-backup';

const SECRET = listId('secret');

const nodes: TreeNode[] = [
  { id: ROOT_ID, type: 'root', parentId: null, children: ['w1', 'w2'] },
  {
    id: 'w1',
    type: 'window',
    chromeWindowId: null,
    createdAt: 0,
    parentId: ROOT_ID,
    children: ['t1'],
    listId: listId('a'),
  },
  {
    id: 't1',
    type: 'tab',
    chromeTabId: null,
    url: 'https://open.example',
    title: 'Open',
    pinned: false,
    active: false,
    parentId: 'w1',
    children: [],
  },
  {
    id: 'w2',
    type: 'window',
    chromeWindowId: null,
    createdAt: 0,
    parentId: ROOT_ID,
    children: ['t2'],
    listId: SECRET,
  },
  {
    id: 't2',
    type: 'tab',
    chromeTabId: null,
    url: 'https://secret.example',
    title: 'Secret',
    pinned: false,
    active: false,
    parentId: 'w2',
    children: [],
  },
];
const lists = [
  { id: listId('a'), name: 'Work' },
  { id: SECRET, name: 'Diary', private: true },
];

const noOwnKey = () => Promise.resolve(undefined);
const ids = (data: BackupData) => data.nodes.map((node) => node.id);
const raw = async (key: CryptoKey | undefined) => (key ? await exportRaw(key) : undefined);

/** The sample backup with the private list sealed with a key of its own. */
async function sealed() {
  const { code, key } = await generateKey();
  const data = await sealPrivateLists(createBackup(nodes, 1, lists), [SECRET], async () => key);
  return { code, key, data };
}

describe('opening the private lists of a backup', () => {
  it('a key given opens its list, which keeps that key', async () => {
    const { code, key, data } = await sealed();
    const opened = await openPrivateLists(data, [code], {}, noOwnKey);
    expect(opened.locked).toBe(0);
    expect(ids(opened.data)).toContain('t2');
    expect(opened.data.sealed).toBeUndefined();
    expect(await raw(opened.keys.get(SECRET))).toEqual(await exportRaw(key));
  });

  it('a wrong key leaves the list locked and out', async () => {
    const { data } = await sealed();
    const other = await generateKey();
    const opened = await openPrivateLists(data, [other.code, 'no code'], {}, noOwnKey);
    expect(opened.locked).toBe(1);
    expect(ids(opened.data)).not.toContain('t2');
    expect(opened.keys.has(SECRET)).toBe(false);
    expect(opened.data.sealed).toBeUndefined();
  });

  it('without a key given, the one on this device opens it', async () => {
    const { key, data } = await sealed();
    const asked: string[] = [];
    const opened = await openPrivateLists(data, [], {}, (id) => {
      asked.push(id);
      return Promise.resolve(key);
    });
    expect(asked).toEqual([SECRET]);
    expect(opened.locked).toBe(0);
    expect(ids(opened.data)).toContain('t2');
  });

  it('with no key at all, the list stays locked', async () => {
    const { data } = await sealed();
    const opened = await openPrivateLists(data, [], {}, noOwnKey);
    expect(opened.locked).toBe(1);
    expect(ids(opened.data)).toEqual([ROOT_ID, 'w1', 't1']);
  });

  it('a passphrase opens a list sealed with one, which gets a new key', async () => {
    const data = await sealWithPassphrase(
      createBackup(nodes, 1, lists),
      SECRET,
      'correct horse',
      100_000,
    );
    const wrong = await openPrivateLists(data, ['wrong'], {}, noOwnKey);
    expect(wrong.locked).toBe(1);
    expect(ids(wrong.data)).not.toContain('t2');
    const right = await openPrivateLists(data, ['wrong', 'correct horse'], {}, noOwnKey);
    expect(right.locked).toBe(0);
    expect(ids(right.data)).toContain('t2');
    expect(right.keys.get(SECRET)).toBeDefined();
  });

  it('a list taken along in the clear is private again, with a new key or the one named', async () => {
    const clear = createBackup(nodes, 1, lists);
    const fresh = await openPrivateLists(clear, [], {}, noOwnKey);
    expect(fresh.keys.get(SECRET)).toBeDefined();
    expect(fresh.keys.has(listId('a'))).toBe(false);
    const { code, key } = await generateKey();
    const known = await openPrivateLists(clear, [], { [SECRET]: code }, noOwnKey);
    expect(await raw(known.keys.get(SECRET))).toEqual(await exportRaw(key));
    // A code that is none: a new key all the same.
    const damaged = await openPrivateLists(clear, [], { [SECRET]: 'not a code' }, noOwnKey);
    expect(damaged.keys.get(SECRET)).toBeDefined();
    // Only the backup's own entries count, not what any object has.
    const inherited = await openPrivateLists(
      { ...clear, lists: [{ id: listId('toString'), name: '', private: true }] },
      [],
      {},
      noOwnKey,
    );
    expect(inherited.keys.get(listId('toString'))).toBeDefined();
  });

  it('a list sealed before 0.41 that a key fits refuses the whole backup', async () => {
    const { code, key } = await generateKey();
    const content = { list: lists[1], nodes: nodes.slice(3) };
    // Format 1: bound to nothing.
    const old = await sealText(key, JSON.stringify(content));
    const data: BackupData = {
      ...createBackup(nodes.slice(0, 3), 1, [lists[0]!]),
      sealed: [{ listId: SECRET, data: old }],
    };
    const error = await openPrivateLists(data, [code], {}, noOwnKey).catch((e: unknown) => e);
    expect(isOldBackup(error)).toBe(true);
  });

  it('so does one sealed with a passphrase before 0.41', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await keyFromPassphrase('correct horse', salt, 100_000);
    const content = { list: lists[1], nodes: nodes.slice(3) };
    const data: BackupData = {
      ...createBackup(nodes.slice(0, 3), 1, [lists[0]!]),
      sealed: [
        {
          listId: SECRET,
          data: await sealText(key, JSON.stringify(content)),
          passphrase: { salt: toBase64(salt), rounds: 100_000 },
        },
      ],
    };
    const error = await openPrivateLists(data, ['correct horse'], {}, noOwnKey).catch(
      (e: unknown) => e,
    );
    expect(isOldBackup(error)).toBe(true);
  });

  it('a code is a key: the same code opens what its key sealed', async () => {
    const { key, data } = await sealed();
    const code = codeFromBytes((await exportRaw(key))!);
    const opened = await openPrivateLists(data, [code], {}, noOwnKey);
    expect(opened.locked).toBe(0);
  });
});
