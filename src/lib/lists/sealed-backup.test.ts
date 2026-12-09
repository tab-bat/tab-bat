import { describe, expect, it } from 'vitest';
import { createBackup, parseBackup, soundBackup } from '../backup';
import { generateKey, sealText } from '../sync/format';
import { listOf } from '../tree/lists';
import { ROOT_ID, type TreeNode } from '../tree/types';
import {
  keyForPassphrase,
  onlyList,
  openSealedList,
  privateListsWithoutKey,
  sealPrivateLists,
  sealWithPassphrase,
  withoutListInClear,
} from './sealed-backup';
import { listId } from '../tree/test-tree';

const nodes: TreeNode[] = [
  { id: ROOT_ID, type: 'root', children: ['w1', 'w2'] } as TreeNode,
  {
    id: 'w1',
    type: 'window',
    chromeWindowId: null,
    createdAt: 0,
    parentId: ROOT_ID,
    children: ['t1'],
    listId: 'a',
  } as TreeNode,
  {
    id: 't1',
    type: 'tab',
    chromeTabId: null,
    url: 'https://open',
    title: 'Open',
    parentId: 'w1',
    children: [],
  } as unknown as TreeNode,
  {
    id: 'w2',
    type: 'window',
    chromeWindowId: null,
    createdAt: 0,
    parentId: ROOT_ID,
    children: ['t2'],
    listId: 'secret',
  } as TreeNode,
  {
    id: 't2',
    type: 'tab',
    chromeTabId: null,
    url: 'https://secret.example',
    title: 'Secret',
    parentId: 'w2',
    children: [],
  } as unknown as TreeNode,
];
const lists = [
  { id: listId('a'), name: 'Work' },
  { id: listId('secret'), name: 'Diary', private: true },
];

/**
 * A damaged backup: a window of the list that names the root as its parent but that the
 * root does not list, with a tab below it, and a tab below one of the list's listed windows
 * that this window does not list.
 */
function unlistedOf(list: string, window: string): TreeNode[] {
  return [
    ...nodes,
    {
      id: 'u1',
      type: 'window',
      chromeWindowId: null,
      createdAt: 0,
      parentId: ROOT_ID,
      children: ['u2'],
      listId: list,
    } as TreeNode,
    {
      id: 'u2',
      type: 'tab',
      chromeTabId: null,
      url: 'https://unlisted.example/window',
      title: 'Unlisted window',
      parentId: 'u1',
      children: [],
    } as unknown as TreeNode,
    {
      id: 'u3',
      type: 'tab',
      chromeTabId: null,
      url: 'https://unlisted.example/tab',
      title: 'Unlisted tab',
      parentId: window,
      children: [],
    } as unknown as TreeNode,
    // Windows of the list that hang nowhere: no parent, or one that is not there.
    ...['u4', 'u6'].flatMap((id, i) => [
      {
        id,
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        parentId: i === 0 ? null : 'gone',
        children: [`${id}t`],
        listId: list,
      } as unknown as TreeNode,
      {
        id: `${id}t`,
        type: 'tab',
        chromeTabId: null,
        url: `https://unlisted.example/${id}`,
        title: 'Unlisted nowhere',
        parentId: id,
        children: [],
      } as unknown as TreeNode,
    ]),
  ];
}

describe('private lists in backups', () => {
  it('names the private lists left out as their key is not here', async () => {
    const { key } = await generateKey();
    const all = [...lists, { id: listId('locked'), name: 'Locked', private: true }];
    const sealed = await sealPrivateLists(
      createBackup(nodes, 1, all),
      [listId('secret'), listId('locked')],
      async (id) => (id === listId('secret') ? key : undefined),
    );
    expect(sealed.missing).toEqual([listId('locked')]);
  });

  it('a backup without a root is refused, never given back in the clear', async () => {
    const { key } = await generateKey();
    const backup = createBackup(nodes, 1, lists);
    const rootless = { ...backup, nodes: backup.nodes.filter((n) => n.id !== ROOT_ID) };
    await expect(sealPrivateLists(rootless, [listId('secret')], async () => key)).rejects.toThrow();
    // Without private lists there is nothing to seal: as it is.
    expect(await sealPrivateLists(rootless, [], async () => key)).toBe(rootless);
  });

  it('nothing of a private list is in the clear; its key opens it again', async () => {
    const { key } = await generateKey();
    const sealed = await sealPrivateLists(
      createBackup(nodes, 1, lists),
      [listId('secret')],
      async () => key,
    );
    const text = JSON.stringify(sealed);
    expect(text).not.toContain('secret.example');
    expect(text).not.toContain('Diary');
    expect(sealed.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w1', 't1']);
    expect(sealed.sealed).toHaveLength(1);

    const { key: other } = await generateKey();
    await expect(openSealedList(sealed, listId('secret'), other)).rejects.toThrow();

    const opened = await openSealedList(sealed, listId('secret'), key);
    expect(opened.sealed).toBeUndefined();
    expect(opened.nodes.find((n) => n.id === ROOT_ID)?.children).toEqual(['w1', 'w2']);
    expect(opened.lists).toContainEqual({ id: listId('secret'), name: 'Diary', private: true });
  });

  it('a private list whose key is not here is left out, never in the clear, and named as missing', async () => {
    const sealed = await sealPrivateLists(
      createBackup(nodes, 1, lists),
      [listId('secret')],
      async () => undefined,
    );
    expect(JSON.stringify(sealed)).not.toContain('secret.example');
    expect(sealed.sealed).toBeUndefined();
    // The backup says that it is not complete.
    expect(sealed.missing).toEqual([listId('secret')]);
  });

  it('a damaged backup: a window the root does not list, and what lies below, is sealed too', async () => {
    const { key } = await generateKey();
    const sealed = await sealPrivateLists(
      createBackup(unlistedOf('secret', 'w2'), 1, lists),
      [listId('secret')],
      async () => key,
    );
    expect(sealed.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w1', 't1']);
    const text = JSON.stringify(sealed);
    for (const clear of ['unlisted.example', 'Unlisted', 'secret.example', 'Diary']) {
      expect(text).not.toContain(clear);
    }
    // Its key opens all of it again, in the list.
    const opened = await openSealedList(sealed, listId('secret'), key);
    const ids = opened.nodes.map((n) => n.id);
    for (const id of ['w2', 't2', 'u1', 'u2', 'u3', 'u4', 'u4t', 'u6', 'u6t'])
      expect(ids).toContain(id);
    for (const id of ['u1', 'u4', 'u6']) {
      expect(opened.nodes.find((n) => n.id === id)?.listId).toBe('secret');
    }
    // Without its key: left out, never in the clear.
    const without = await sealPrivateLists(
      createBackup(unlistedOf('secret', 'w2'), 1, lists),
      [listId('secret')],
      async () => undefined,
    );
    expect(without.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w1', 't1']);
    expect(without.missing).toEqual([listId('secret')]);
  });

  it('a backup with every key here misses nothing', async () => {
    const { key } = await generateKey();
    const sealed = await sealPrivateLists(
      createBackup(nodes, 1, lists),
      [listId('secret')],
      async () => key,
    );
    expect(sealed.missing).toBeUndefined();
  });

  it('a list not sealed in the backup leaves it as it is', async () => {
    const backup = createBackup(nodes, 1, lists);
    expect(await openSealedList(backup, listId('secret'), (await generateKey()).key)).toBe(backup);
  });

  it('content of another shape is refused as damaged, not taken as it is', async () => {
    const { key } = await generateKey();
    const backup = {
      ...createBackup([nodes[0]!], 1, []),
      sealed: [
        {
          listId: listId('secret'),
          data: await sealText(
            key,
            JSON.stringify({ list: { id: 'secret' }, nodes: [] }),
            'backup|secret',
          ),
        },
      ],
    };
    await expect(openSealedList(backup, listId('secret'), key)).rejects.toThrow();
  });

  it('opening one of two sealed lists keeps the other sealed', async () => {
    const { key } = await generateKey();
    const two = [...lists, { id: listId('b'), name: 'Notes', private: true }];
    const withB = [
      ...nodes.map((n) => (n.id === ROOT_ID ? { ...n, children: [...n.children, 'w3'] } : n)),
      {
        id: 'w3',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        parentId: ROOT_ID,
        children: [],
        listId: listId('b'),
      } as TreeNode,
    ];
    const sealed = await sealPrivateLists(
      createBackup(withB, 1, two),
      [listId('secret'), listId('b')],
      async () => key,
    );
    const opened = await openSealedList({ ...sealed, lists: undefined }, listId('secret'), key);
    expect(opened.sealed?.map((s) => s.listId)).toEqual(['b']);
    expect(opened.lists).toEqual([{ id: listId('secret'), name: 'Diary', private: true }]);
  });

  it('a window of a sealed list that was open is still known as such once opened', async () => {
    const { key } = await generateKey();
    const open = nodes.map((n) => (n.id === 'w2' ? { ...n, chromeWindowId: 5 } : n));
    const sealed = await sealPrivateLists(
      createBackup(open, 1, lists),
      [listId('secret')],
      async () => key,
    );
    const opened = await openSealedList(sealed, listId('secret'), key);
    expect(opened.nodes.find((n) => n.id === 'w2')).toMatchObject({ chromeWindowId: null });
    expect(opened.wasOpen).toEqual(['w2']);
  });

  it('an entry of a sealed list whose parent is missing stays in that list', async () => {
    const { key } = await generateKey();
    const content = {
      list: { id: listId('secret'), name: 'Diary' },
      nodes: [
        nodes[3],
        nodes[4],
        { ...nodes[4], id: 't3', parentId: 'gone', url: 'https://secret.example/stray' },
      ],
    };
    const backup = {
      ...createBackup(nodes.slice(0, 3), 1, [lists[0]!]),
      sealed: [
        {
          listId: listId('secret'),
          data: await sealText(key, JSON.stringify(content), 'backup|secret'),
        },
      ],
    };
    const opened = soundBackup(await openSealedList(backup, listId('secret'), key));
    const byId = new Map(opened.nodes.map((n) => [n.id, n]));
    expect(listOf(byId, 't3')).toBe('secret');
    expect(listOf(byId, 't2')).toBe('secret');
    expect(listOf(byId, 't1')).toBe('a');
  });

  it('without its key a private list is left out, never in the clear', async () => {
    const sealed = await sealPrivateLists(
      createBackup(nodes, 1, lists),
      [listId('secret')],
      async () => undefined,
    );
    expect(JSON.stringify(sealed)).not.toContain('secret.example');
    expect(sealed.sealed).toBeUndefined();
  });
});

describe('the copy taken along when leaving a private list', () => {
  it('holds only that list, under a new id, marked private', () => {
    const copy = onlyList(createBackup(nodes, 1, lists), listId('secret'), listId('new'));
    expect(copy.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w2', 't2']);
    expect(copy.nodes.find((n) => n.id === 'w2')?.listId).toBe('new');
    expect(copy.lists).toEqual([{ id: listId('new'), name: 'Diary', private: true }]);
  });

  it('marked private also when the backup does not say so', () => {
    const copy = onlyList(createBackup(nodes, 1, lists), listId('a'), listId('new'));
    expect(copy.lists).toEqual([{ id: listId('new'), name: 'Work', private: true }]);
  });

  it('sealed with a passphrase: nothing in the clear, the passphrase alone opens it', async () => {
    const copy = onlyList(createBackup(nodes, 1, lists), listId('secret'), listId('new'));
    const sealed = await sealWithPassphrase(copy, listId('new'), 'correct horse', 100_000);
    const text = JSON.stringify(sealed);
    expect(text).not.toContain('secret.example');
    expect(text).not.toContain('Diary');
    // As read from the file again.
    const read = parseBackup(text);
    const entry = read.sealed![0]!;
    expect(entry.passphrase?.rounds).toBe(100_000);
    await expect(
      openSealedList(read, listId('new'), (await keyForPassphrase(entry, 'wrong'))!),
    ).rejects.toThrow();
    const opened = await openSealedList(
      read,
      listId('new'),
      (await keyForPassphrase(entry, 'correct horse'))!,
    );
    expect(opened.nodes.map((n) => n.id)).toContain('t2');
    expect(opened.lists).toContainEqual({ id: listId('new'), name: 'Diary', private: true });
  });

  it('a list sealed with its key, not a passphrase: no key is made of what is typed', async () => {
    const sealed = await sealPrivateLists(
      createBackup(nodes, 1, lists),
      [listId('secret')],
      async () => (await generateKey()).key,
    );
    expect(keyForPassphrase(sealed.sealed![0]!, 'correct horse')).toBeUndefined();
  });

  it('a file asking for too few or too many rounds is not taken for one with a passphrase', () => {
    const file = (rounds: number) =>
      JSON.stringify({
        ...createBackup(nodes, 1, lists),
        sealed: [{ listId: 'x', data: '{}', passphrase: { salt: 'AA==', rounds } }],
      });
    expect(parseBackup(file(1000)).sealed![0]!.passphrase).toBeUndefined();
    expect(parseBackup(file(1e9)).sealed![0]!.passphrase).toBeUndefined();
    expect(parseBackup(file(600_000)).sealed![0]!.passphrase).toEqual({
      salt: 'AA==',
      rounds: 600_000,
    });
  });
});

describe('the private lists backups and exports leave out here', () => {
  it('those whose key is not on this device; a key not readable is unknown', async () => {
    const key = (await generateKey()).key;
    const lists = [
      { id: listId('main'), name: 'Main' },
      { id: listId('keyed'), name: 'Keyed', private: true },
      { id: listId('keyless'), name: 'Keyless', private: true },
      { id: listId('unreadable'), name: 'Unreadable', private: true },
    ];
    const keyOf = (id: string) =>
      id === 'keyed'
        ? Promise.resolve(key)
        : id === 'unreadable'
          ? Promise.reject(new Error('store closed'))
          : Promise.resolve(undefined);
    expect(await privateListsWithoutKey(lists, keyOf)).toEqual(['keyless']);
  });
});

describe('a list taken out of a backup in the clear', () => {
  const work = listId('a');

  it('takes its entries and its name, and leaves the rest as it was', () => {
    const backup = { ...createBackup(nodes, 5, lists), wasOpen: ['w1', 'w2'] };
    const cleaned = withoutListInClear(backup, work)!;
    expect(cleaned.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w2', 't2']);
    expect(cleaned.nodes.find((n) => n.id === ROOT_ID)?.children).toEqual(['w2']);
    expect(cleaned.lists).toEqual([lists[1]]);
    expect(cleaned.wasOpen).toEqual(['w2']);
    expect(cleaned.createdAt).toBe(5);
    // The backup it came from is not changed.
    expect(backup.nodes).toHaveLength(5);
    // What is left still reads as a sound backup.
    expect(parseBackup(JSON.stringify(cleaned)).nodes).toHaveLength(3);
  });

  it('a backup without it in the clear is not written again', () => {
    const without = createBackup(
      nodes.filter((n) => n.id !== 'w1' && n.id !== 't1'),
      1,
      [lists[1]!],
    );
    without.nodes[0] = { ...without.nodes[0]!, children: ['w2'] };
    expect(withoutListInClear(without, work)).toBeUndefined();
  });

  it('an empty list goes with its name', () => {
    const backup = createBackup(nodes, 1, [...lists, { id: listId('empty'), name: 'Plans' }]);
    const cleaned = withoutListInClear(backup, listId('empty'))!;
    expect(cleaned.lists?.map((l) => l.id)).toEqual(['a', 'secret']);
    expect(cleaned.nodes).toHaveLength(5);
  });

  it('keeps the list sealed with a key, and takes what lies below its windows', async () => {
    const { key } = await generateKey();
    const deep: TreeNode[] = [
      ...nodes.slice(0, 2),
      { ...nodes[2]!, children: ['t3'] } as TreeNode,
      {
        id: 't3',
        type: 'tab',
        chromeTabId: null,
        url: 'https://below',
        title: 'Below',
        parentId: 't1',
        children: [],
      } as unknown as TreeNode,
      ...nodes.slice(3),
    ];
    const sealed = await sealPrivateLists(
      createBackup(deep, 1, lists),
      [listId('secret')],
      async () => key,
    );
    const cleaned = withoutListInClear(sealed, work)!;
    expect(cleaned.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
    expect(cleaned.sealed).toEqual(sealed.sealed);
    // The sealed list itself is not in the clear: nothing to take.
    expect(withoutListInClear(cleaned, listId('secret'))).toBeUndefined();
  });

  it('a backup without a root is refused', () => {
    const backup = createBackup(nodes, 1, lists);
    const rootless = { ...backup, nodes: backup.nodes.filter((n) => n.id !== ROOT_ID) };
    expect(() => withoutListInClear(rootless, work)).toThrow();
  });

  it('a damaged backup: entries below its windows that no parent lists go too, nothing of the list left', () => {
    // A tab whose window goes but does not name it (a backup half written), and one below that.
    const orphan = (id: string, parentId: string, url: string): TreeNode =>
      ({
        id,
        type: 'tab',
        chromeTabId: null,
        url,
        title: `Orphan ${id}`,
        parentId,
        children: [],
      }) as unknown as TreeNode;
    const damaged = createBackup(
      [
        ...nodes,
        // Stored before the orphan it is below: found all the same.
        orphan('o2', 'o1', 'https://orphan.example/2'),
        orphan('o1', 'w1', 'https://orphan.example/1'),
      ],
      1,
      lists,
    );
    const cleaned = withoutListInClear(damaged, work)!;
    expect(cleaned.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w2', 't2']);
    const text = JSON.stringify(cleaned);
    for (const clear of ['orphan.example', 'Orphan', 'https://open', 'Work']) {
      expect(text).not.toContain(clear);
    }
  });

  it('a damaged backup: a window of the list the root does not list goes too, with what lies below', () => {
    const cleaned = withoutListInClear(createBackup(unlistedOf('a', 'w1'), 1, lists), work)!;
    expect(cleaned.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w2', 't2']);
    const text = JSON.stringify(cleaned);
    for (const clear of ['unlisted.example', 'Unlisted', 'https://open', 'Work']) {
      expect(text).not.toContain(clear);
    }
  });

  it('an entry of the list that names the root as its child: the root and the other lists stay', () => {
    const looped = createBackup(
      nodes.map((n) => (n.id === 'w1' ? ({ ...n, children: ['t1', ROOT_ID] } as TreeNode) : n)),
      1,
      lists,
    );
    const cleaned = withoutListInClear(looped, work)!;
    expect(cleaned.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w2', 't2']);
    expect(cleaned.nodes.find((n) => n.id === ROOT_ID)?.children).toEqual(['w2']);
  });

  it('open windows all of the list: the backup names none open any more', () => {
    const backup = { ...createBackup(nodes, 1, lists), wasOpen: ['w1'] };
    const cleaned = withoutListInClear(backup, work)!;
    expect('wasOpen' in cleaned).toBe(false);
  });
});
