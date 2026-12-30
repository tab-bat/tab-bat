import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ListInfo } from './lists';
import {
  crossings,
  keptPrivate,
  keptPrivateIds,
  listPrivacy,
  looseIntoList,
  moveCrossing,
  movesIntoList,
  neverStored,
  opensPrivately,
  PrivateFilter,
  privateInNormalList,
  privateCopyOf,
  privateListsLeft,
  privateListsPasteLeaves,
  privateListsUndoLeaves,
  putBack,
  stoppedOpeningPrivately,
  windowFits,
} from './private-list';
import { Tree } from './tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type TabNode,
  type WindowNode,
} from './types';
import { listId } from './test-tree';

describe('one place decides what is never stored', () => {
  it('the private windows only; an entry without a list is in the main list', () => {
    expect(neverStored(PRIVATE_LIST)).toBe(true);
    expect(neverStored(MAIN_LIST)).toBe(false);
    expect(neverStored(listId('vault'))).toBe(false);
    expect(neverStored(undefined)).toBe(false);
  });

  it('no other place compares a list with the private windows, except to name them', () => {
    /**
     * Where the private windows' id is compared on purpose: `neverStored` itself, the ids a
     * list may not have, and the private windows' own name, hint and menu entries.
     */
    const NAMING: Record<string, number> = {
      'src/lib/tree/private-list.ts': 1,
      'src/lib/tree/types.ts': 1,
      'src/lib/tree/lists.ts': 2,
      'src/entrypoints/tree/tree-client.svelte.ts': 2,
      'src/entrypoints/tree/context-menu-items.ts': 3,
    };
    const found: Record<string, number> = {};
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        else if (/\.(ts|svelte)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
          const text = readFileSync(path, 'utf8');
          const count = text.match(/[!=]==\s*PRIVATE_LIST\b|includes\(PRIVATE_LIST\)/g)?.length;
          if (count) found[path] = count;
        }
      }
    };
    walk('src');
    expect(found).toEqual(NAMING);
  });
});

const tab = (id: string, url = `https://${id}`) => ({
  id,
  type: 'tab' as const,
  chromeTabId: 1,
  url,
  title: id,
  pinned: false,
  active: false,
});

function setup() {
  const tree = Tree.empty();
  const filter = new PrivateFilter();
  tree.insert(
    { id: 'n', type: 'window', chromeWindowId: 1, createdAt: 0, listId: listId('main') },
    ROOT_ID,
  );
  tree.insert(tab('nt'), 'n');
  tree.insert(
    { id: 'p', type: 'window', chromeWindowId: 2, createdAt: 0, listId: PRIVATE_LIST },
    ROOT_ID,
  );
  tree.insert(tab('pt', 'https://geheim.example'), 'p');
  tree.insert(tab('pt2'), 'pt');
  return { tree, filter };
}

/** What the filter lets through of the tree's changes, written: its memory moves. */
function written(filter: PrivateFilter, tree: Tree) {
  const storable = filter.storable(tree, tree.takeChanges());
  filter.stored(storable);
  return storable.changes;
}

describe('the private list is never stored', () => {
  it('nothing of it goes into the database, not even as a child of the root', () => {
    const { tree, filter } = setup();
    const stored = written(filter, tree);
    const text = JSON.stringify(stored.upserts);
    expect(text).not.toContain('geheim.example');
    expect(stored.upserts.map((n) => n.id).sort()).toEqual(['n', 'nt', ROOT_ID].sort());
    expect(stored.upserts.find((n) => n.id === ROOT_ID)?.children).toEqual(['n']);
    const storable = filter.storableNodes(tree, tree.all());
    expect(storable.map((n) => n.id)).not.toContain('pt');
    // The root of a backup or an export does not list the private windows either.
    expect(storable.find((n) => n.id === ROOT_ID)?.children).toEqual(['n']);
    expect(filter.heldNodes(tree).map((n) => n.id)).toEqual(['p', 'pt', 'pt2']);
  });

  it('what is deleted is not held any longer', () => {
    const { tree, filter } = setup();
    const held = () => (filter as unknown as { held: Set<string> }).held;
    written(filter, tree);
    expect([...held()].sort()).toEqual(['p', 'pt', 'pt2']);
    tree.remove('p');
    written(filter, tree);
    expect(held().size).toBe(0);
  });

  it('an entry moved into it leaves the database; one moved out goes in whole', () => {
    const { tree, filter } = setup();
    written(filter, tree);
    tree.move('nt', 'p');
    let stored = written(filter, tree);
    expect(stored.deletes).toContain('nt');
    expect(stored.upserts.map((n) => n.id)).not.toContain('nt');

    tree.move('pt', 'n');
    stored = written(filter, tree);
    expect(stored.upserts.map((n) => n.id)).toEqual(expect.arrayContaining(['pt', 'pt2']));
  });

  it('its memory moves only once a write went through: a failed one is worked out again', () => {
    const { tree, filter } = setup();
    written(filter, tree);
    tree.update('p', { listId: listId('main') });
    const changes = tree.takeChanges();
    // The write of this fails: nothing moves.
    const failed = filter.storable(tree, changes);
    const again = filter.storable(tree, changes);
    expect(again.changes.upserts.map((n) => n.id).sort()).toEqual(
      failed.changes.upserts.map((n) => n.id).sort(),
    );
    expect(again.changes.upserts.map((n) => n.id)).toEqual(
      expect.arrayContaining(['p', 'pt', 'pt2', ROOT_ID]),
    );
    filter.stored(again);
    tree.update('p', { listId: PRIVATE_LIST });
    const into = tree.takeChanges();
    filter.storable(tree, into);
    expect(filter.storable(tree, into).changes.deletes).toEqual(
      expect.arrayContaining(['p', 'pt', 'pt2']),
    );
  });

  it('an entry on the top level moved in or out writes the root as well', () => {
    const { tree, filter } = setup();
    written(filter, tree);
    tree.update('n', { listId: PRIVATE_LIST });
    let stored = written(filter, tree);
    expect(stored.upserts.find((n) => n.id === ROOT_ID)?.children).toEqual([]);
    tree.update('n', { listId: listId('main') });
    stored = written(filter, tree);
    expect(stored.upserts.find((n) => n.id === ROOT_ID)?.children).toEqual(['n']);
  });

  it('a change inside it goes nowhere', () => {
    const { tree, filter } = setup();
    written(filter, tree);
    tree.update('pt2', { collapsed: true });
    const stored = written(filter, tree);
    expect(stored.upserts).toEqual([]);
  });
});

describe('opensPrivately', () => {
  it('the private windows, and private lists set so', () => {
    const lists = [
      { id: listId('a'), name: 'A' },
      { id: listId('b'), name: 'B', private: true },
      { id: listId('c'), name: 'C', private: true, openPrivately: true },
      { id: listId('d'), name: 'D', openPrivately: true },
    ];
    expect(['private', 'a', 'b', 'c', 'd'].map((id) => opensPrivately(lists, listId(id)))).toEqual([
      true,
      false,
      false,
      true,
      false,
    ]);
  });
});

describe('lists that stop opening privately', () => {
  const vault = { id: listId('vault'), name: 'Vault', private: true, openPrivately: true };
  const main = { id: MAIN_LIST, name: 'Main' };
  const before = [main, vault];

  it('made public, or set to open in normal windows', () => {
    expect(stoppedOpeningPrivately(before, [main, { id: listId('vault'), name: 'Vault' }])).toEqual(
      [listId('vault')],
    );
    expect(
      stoppedOpeningPrivately(before, [
        main,
        { id: listId('vault'), name: 'Vault', private: true },
      ]),
    ).toEqual([listId('vault')]);
  });

  it('not when it keeps opening privately, starts to, is gone, or never did', () => {
    expect(stoppedOpeningPrivately(before, [main, { ...vault, name: 'New' }])).toEqual([]);
    expect(stoppedOpeningPrivately([main, { ...vault, openPrivately: false }], before)).toEqual([]);
    // A deleted list's windows go to the private windows (see deleting a list).
    expect(stoppedOpeningPrivately(before, [main])).toEqual([]);
    expect(stoppedOpeningPrivately([], [])).toEqual([]);
    // The private windows themselves always open privately.
    expect(
      stoppedOpeningPrivately(before, [...before, { id: listId('private'), name: '' }]),
    ).toEqual([]);
  });
});

describe('the kind of a window and its list', () => {
  const vault = { id: listId('vault'), name: 'Vault', private: true, openPrivately: true };
  const plain = { id: listId('plain'), name: 'Plain', private: true };
  const privacy = listPrivacy(() => [{ id: MAIN_LIST, name: 'Main' }, vault, plain]);

  it('a private window fits only a list that opens privately, a normal one any other', () => {
    const fits = (id: ListId) => [
      windowFits(privacy, id, { incognito: true }),
      windowFits(privacy, id, {}),
    ];
    expect(fits(vault.id)).toEqual([true, false]);
    expect(fits(PRIVATE_LIST)).toEqual([true, false]);
    expect(fits(plain.id)).toEqual([false, true]);
    expect(fits(MAIN_LIST)).toEqual([false, true]);
  });

  it('names private windows in other lists, not normal ones nor those of an unknown kind', () => {
    const lists = [vault.id, PRIVATE_LIST, plain.id, MAIN_LIST];
    const links = lists.map((id, i) => ({ nodeId: `n${i}`, windowId: i, listId: id }));
    const named = (kind: boolean | undefined) =>
      privateInNormalList(links, () => kind, privacy).map((link) => link.listId);
    expect(named(true)).toEqual([plain.id, MAIN_LIST]);
    expect(named(false)).toEqual([]);
    expect(named(undefined)).toEqual([]);
  });
});

describe('the three senses of private', () => {
  const lists: ListInfo[] = [
    { id: listId('a'), name: 'A' },
    { id: listId('b'), name: 'B', private: true },
    { id: listId('c'), name: 'C', private: true, openPrivately: true },
    { id: listId('d'), name: 'D', openPrivately: true },
  ];
  const ids = ['private', 'a', 'b', 'c', 'd', 'gone'].map(listId);

  it('kept private: the private windows and every private list, opening privately or not', () => {
    expect(ids.map((id) => keptPrivate(lists, id))).toEqual([
      true,
      false,
      true,
      true,
      false,
      false,
    ]);
    expect([...keptPrivateIds(lists)].sort()).toEqual(['b', 'c', 'private']);
  });

  it('each sense contains the one before it', () => {
    const privacy = listPrivacy(() => lists);
    for (const id of ids) {
      if (privacy.neverStored(id)) expect(privacy.opensPrivately(id)).toBe(true);
      if (privacy.opensPrivately(id)) expect(privacy.keptPrivate(id)).toBe(true);
    }
    expect(ids.filter((id) => privacy.neverStored(id))).toEqual([PRIVATE_LIST]);
  });

  it('asks the lists anew every time', () => {
    let now: ListInfo[] = [{ id: listId('a'), name: 'A' }];
    const privacy = listPrivacy(() => now);
    expect(privacy.keptPrivate(listId('a'))).toBe(false);
    now = [{ id: listId('a'), name: 'A', private: true }];
    expect(privacy.keptPrivate(listId('a'))).toBe(true);
  });
});

describe('privateListsLeft: the private lists a move or copy leaves', () => {
  const A = listId('a');
  const B = listId('b');
  const C = listId('c');
  const lists: ListInfo[] = [
    { id: A, name: 'A' },
    { id: B, name: 'B', private: true },
    { id: C, name: 'C', private: true, openPrivately: true },
  ];

  it('out of a private list, also one whose windows are normal windows, into a normal list', () => {
    expect(privateListsLeft(lists, [B, B, A, C], A)).toEqual([B, C]);
  });

  it('out of one private list into another, and out of the private windows', () => {
    expect(privateListsLeft(lists, [B], C)).toEqual([B]);
    expect(privateListsLeft(lists, [PRIVATE_LIST], C)).toEqual([PRIVATE_LIST]);
    expect(privateListsLeft(lists, [PRIVATE_LIST], A)).toEqual([PRIVATE_LIST]);
  });

  it('nothing within a list, out of a normal list, or into the private windows', () => {
    expect(privateListsLeft(lists, [B], B)).toEqual([]);
    expect(privateListsLeft(lists, [A, MAIN_LIST], B)).toEqual([]);
    expect(privateListsLeft(lists, [B, C], PRIVATE_LIST)).toEqual([]);
  });
});

describe('moveCrossing: what a move or copy crosses, as its question asks it', () => {
  const A = listId('a');
  const B = listId('b');
  const C = listId('c');
  const lists: ListInfo[] = [
    { id: A, name: 'A' },
    { id: B, name: 'B', private: true },
    { id: C, name: 'C', private: true, openPrivately: true },
  ];

  it('between normal lists nothing', () => {
    expect(moveCrossing(lists, [A, MAIN_LIST], A)).toEqual({
      toPrivate: false,
      across: false,
      keptNowhere: false,
      ephemeral: false,
      left: [],
    });
  });

  it('out of the private windows into a normal list: across, kept nowhere before, left', () => {
    expect(moveCrossing(lists, [PRIVATE_LIST], A)).toEqual({
      toPrivate: false,
      across: true,
      keptNowhere: false,
      ephemeral: true,
      left: [PRIVATE_LIST],
    });
  });

  it('into a list that opens privately: across, stored; out of a private one: left only', () => {
    expect(moveCrossing(lists, [A], C)).toMatchObject({
      toPrivate: true,
      across: true,
      ephemeral: false,
      left: [],
    });
    expect(moveCrossing(lists, [B], A)).toMatchObject({ across: false, left: [B] });
  });

  it('from a list that opens privately into the private windows: kept nowhere, no reload', () => {
    expect(moveCrossing(lists, [C], PRIVATE_LIST)).toEqual({
      toPrivate: true,
      across: false,
      keptNowhere: true,
      ephemeral: true,
      left: [],
    });
  });

  it('a copy reopens nothing and keeps nothing nowhere, but leaves all the same', () => {
    expect(moveCrossing(lists, [PRIVATE_LIST], A, { copy: true })).toEqual({
      toPrivate: false,
      across: false,
      keptNowhere: false,
      ephemeral: false,
      left: [PRIVATE_LIST],
    });
  });
});

describe('a paste of what was copied out of a private list', () => {
  const A = listId('a');
  const B = listId('b');
  const C = listId('c');
  const lists: ListInfo[] = [
    { id: A, name: 'A' },
    { id: B, name: 'B', private: true },
    { id: C, name: 'C', private: true, openPrivately: true },
  ];

  it('remembers a copy only when it came out of a list kept private', () => {
    expect(privateCopyOf(lists, 'x', [A, MAIN_LIST])).toBeUndefined();
    expect(privateCopyOf(lists, 'x', [])).toBeUndefined();
    expect(privateCopyOf(lists, 'x\r\n', [A, B, B, PRIVATE_LIST])).toEqual({
      text: 'x',
      from: [B, PRIVATE_LIST],
    });
  });

  it('leaves the lists of the copy, as a copy into that list would', () => {
    const copied = privateCopyOf(lists, '- [a](https://a)\n- [b](https://b)\n', [B, PRIVATE_LIST]);
    // The clipboard of Windows gives the lines back with CR LF.
    const pasted = '- [a](https://a)\r\n- [b](https://b)\r\n';
    expect(privateListsPasteLeaves(lists, copied, pasted, A)).toEqual([B, PRIVATE_LIST]);
    expect(privateListsPasteLeaves(lists, copied, pasted, C)).toEqual([B, PRIVATE_LIST]);
    // Within the list, and into the private windows: nothing left, as with a copy.
    expect(privateListsPasteLeaves(lists, copied, pasted, B)).toEqual([PRIVATE_LIST]);
    expect(privateListsPasteLeaves(lists, copied, pasted, PRIVATE_LIST)).toEqual([]);
    // Where it goes is unknown: asked.
    expect(privateListsPasteLeaves(lists, copied, pasted, undefined)).toEqual([B, PRIVATE_LIST]);
  });

  it('nothing for text copied elsewhere, or with nothing copied here', () => {
    const copied = privateCopyOf(lists, 'https://a', [B]);
    expect(privateListsPasteLeaves(lists, copied, 'https://b', A)).toEqual([]);
    expect(privateListsPasteLeaves(lists, undefined, 'https://a', A)).toEqual([]);
    // A list made public since leaves nothing.
    expect(privateListsPasteLeaves([{ id: B, name: 'B' }], copied, 'https://a', A)).toEqual([]);
  });
});

describe('movesIntoList: what a move to the end of a list closes and opens again', () => {
  const A = listId('a');
  const B = listId('b');
  const C = listId('c');
  const lists: ListInfo[] = [
    { id: A, name: 'A' },
    { id: B, name: 'B', private: true, openPrivately: true },
    { id: C, name: 'C' },
  ];
  const privately = (id: ReturnType<typeof listId>) => opensPrivately(lists, id);

  function tree() {
    const t = Tree.empty();
    const window = (id: string, list: ReturnType<typeof listId>) =>
      t.insert({ id, type: 'window', chromeWindowId: 1, createdAt: 0, listId: list }, ROOT_ID);
    window('a1', A);
    t.insert(tab('a1t'), 'a1');
    window('b1', B);
    window('p1', PRIVATE_LIST);
    window('c1', C);
    return t.map;
  }

  it('only what changes between private and normal windows reopens; the rest just moves', () => {
    expect(movesIntoList(tree(), ['a1', 'p1', 'b1', 'c1'], C, privately)).toEqual([
      { id: 'a1', reopen: false },
      { id: 'p1', reopen: true },
      { id: 'b1', reopen: true },
    ]);
    expect(movesIntoList(tree(), ['a1', 'p1', 'b1'], B, privately)).toEqual([
      { id: 'a1', reopen: true },
      { id: 'p1', reopen: false },
    ]);
  });

  it('leaves out what is in that list already, gone, below the top level, or named twice', () => {
    expect(movesIntoList(tree(), ['c1', 'gone', 'a1t', 'a1', 'a1'], C, privately)).toEqual([
      { id: 'a1', reopen: false },
    ]);
  });
});

describe('looseIntoList: what goes into a new window at the end of a list', () => {
  const A = listId('a');
  const B = listId('b');
  const lists: ListInfo[] = [
    { id: A, name: 'A' },
    { id: B, name: 'B', private: true, openPrivately: true },
  ];
  const privately = (id: ReturnType<typeof listId>) => opensPrivately(lists, id);

  /** A: a1 (t1 (t1c), group g (gt), note n); B: b1 (bt); a top-level note top. */
  function tree() {
    const t = Tree.empty();
    t.insert({ id: 'a1', type: 'window', chromeWindowId: 1, createdAt: 0, listId: A }, ROOT_ID);
    t.insert(tab('t1'), 'a1');
    t.insert(tab('t1c'), 't1');
    t.insert({ id: 'g', type: 'group', chromeGroupId: null, title: '', color: 'blue' }, 'a1');
    t.insert(tab('gt'), 'g');
    t.insert({ id: 'n', type: 'note', text: 'Note' }, 'a1');
    t.insert({ id: 'b1', type: 'window', chromeWindowId: 2, createdAt: 0, listId: B }, ROOT_ID);
    t.insert(tab('bt'), 'b1');
    t.insert({ id: 'top', type: 'note', text: 'Top', listId: A }, ROOT_ID);
    return t.map;
  }

  it('tabs, groups and notes from inside windows, in their order, with whether they reopen', () => {
    expect(looseIntoList(tree(), ['bt', 't1', 'g', 'n'], A, privately)).toEqual([
      { id: 'bt', reopen: true },
      { id: 't1', reopen: false },
      { id: 'g', reopen: false },
      { id: 'n', reopen: false },
    ]);
    // Into their own list too: put on its head, they get a window of their own there.
    expect(looseIntoList(tree(), ['t1'], A, privately)).toEqual([{ id: 't1', reopen: false }]);
  });

  it('leaves out the top level, what goes along with another, the gone and the twice named', () => {
    expect(
      looseIntoList(
        tree(),
        ['a1', 't1', 'top', 't1c', 'gt', 'g', 'gone', 'bt', 'bt'],
        B,
        privately,
      ),
    ).toEqual([
      // t1, t1c, g and gt go along with their window a1.
      { id: 'bt', reopen: false },
    ]);
    expect(looseIntoList(tree(), ['t1c', 't1'], A, privately)).toEqual([
      { id: 't1', reopen: false },
    ]);
  });
});

describe('privateListsUndoLeaves: what taking back a step takes out of private lists', () => {
  const A = listId('a');
  const B = listId('b');
  const isKept = (id: ReturnType<typeof listId>) => id === B || id === PRIVATE_LIST;

  function tree() {
    const t = Tree.empty();
    for (const [id, list] of [
      ['w', A],
      ['v', B],
      ['p', PRIVATE_LIST],
    ] as const) {
      t.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list }, ROOT_ID);
    }
    return t.map;
  }

  it('back out of a private list or the private windows into a normal list', () => {
    const step = {
      lists: new Map([
        ['v', A],
        ['p', A],
        ['w', B],
      ]),
      listsAfter: new Map([
        ['v', B],
        ['p', PRIVATE_LIST],
        ['w', A],
      ]),
    };
    expect(privateListsUndoLeaves(isKept, step, tree())).toEqual([B, PRIVATE_LIST]);
  });

  it('what the step took into the private windows with it, wherever it hangs there by now', () => {
    const step = (id: string, list: typeof MAIN_LIST) => ({
      lists: new Map<string, typeof MAIN_LIST>(),
      listsAfter: new Map<string, typeof MAIN_LIST>(),
      across: new Map([[id, { list, to: PRIVATE_LIST }]]),
    });
    expect(privateListsUndoLeaves(isKept, step('p', A), tree())).toEqual([PRIVATE_LIST]);
    // In a list by now, or gone.
    expect(privateListsUndoLeaves(isKept, step('v', A), tree())).toEqual([]);
    expect(privateListsUndoLeaves(isKept, step('gone', A), tree())).toEqual([]);
  });

  it('nothing back into a private list, for an entry moved since, gone, or new', () => {
    const now = tree();
    expect(
      privateListsUndoLeaves(
        isKept,
        {
          // w: back into B; v: in B now, but the step left it in another list; gone: not there.
          lists: new Map([
            ['w', B],
            ['v', A],
            ['gone', A],
          ]),
          listsAfter: new Map([
            ['w', A],
            ['v', PRIVATE_LIST],
            ['gone', B],
            ['new', B],
          ]),
        },
        now,
      ),
    ).toEqual([]);
  });
});

describe('crossings: entries that changed between private and normal', () => {
  /** Main and work (normal), vault (private), the private windows; a window with a tab in each. */
  function fourLists() {
    const tree = Tree.empty();
    for (const [id, list] of [
      ['m', MAIN_LIST],
      ['v', listId('vault')],
      ['p', PRIVATE_LIST],
      ['w', listId('work')],
    ] as const) {
      tree.insert(
        { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list },
        ROOT_ID,
      );
      tree.insert(tab(`${id}t`), id);
    }
    tree.takeChanges();
    return tree;
  }
  const isPrivate = (id: string) => id === 'vault' || id === PRIVATE_LIST;
  const found = (tree: Tree) => crossings(tree.pendingChanges(), tree.map, isPrivate);

  it('names a window whose list changed, not the tabs that came along', () => {
    const tree = fourLists();
    tree.update('v', { listId: MAIN_LIST });
    expect(found(tree)).toEqual([{ id: 'v', from: 'vault', to: MAIN_LIST }]);
  });

  it('names a tab moved below a window of the other kind, both ways', () => {
    const tree = fourLists();
    tree.move('mt', 'p');
    tree.move('vt', 'w');
    expect(found(tree)).toEqual([
      { id: 'mt', from: MAIN_LIST, to: PRIVATE_LIST },
      { id: 'vt', from: 'vault', to: 'work' },
    ]);
  });

  it('not between two normal lists, two private ones, or within one', () => {
    const tree = fourLists();
    tree.update('m', { listId: listId('work') });
    tree.move('pt', 'v');
    tree.update<TabNode>('vt', { title: 'renamed' });
    expect(found(tree)).toEqual([]);
  });

  it('not for new or deleted entries, nor a list that only changed its kind', () => {
    const tree = fourLists();
    tree.insert(tab('new'), 'v');
    tree.remove('m');
    tree.update<WindowNode>('w', { name: 'Work' });
    expect(found(tree)).toEqual([]);
    expect(crossings(tree.pendingChanges(), tree.map, (id) => id === 'work')).toEqual([]);
  });

  it('outer entries first', () => {
    const tree = fourLists();
    tree.move('vt', 'm');
    tree.update('v', { listId: MAIN_LIST });
    expect(found(tree).map((c) => c.id)).toEqual(['v', 'vt']);
  });

  it('an empty change has none', () => {
    expect(crossings({ previous: new Map(), lists: new Map() }, new Map(), isPrivate)).toEqual([]);
  });
});

describe('putBack: a refused crossing goes back into its list', () => {
  const rescue = { id: () => 'found', now: 5 };
  function twoLists() {
    const tree = Tree.empty();
    tree.insert(
      { id: 'v', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('vault') },
      ROOT_ID,
    );
    tree.insert(tab('a'), 'v');
    tree.insert(tab('b'), 'v');
    tree.insert(tab('b1'), 'b');
    tree.insert(
      { id: 'm', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
      ROOT_ID,
    );
    tree.takeChanges();
    return tree;
  }
  const back = (tree: Tree) => {
    const pending = tree.pendingChanges();
    putBack(
      tree,
      crossings(pending, tree.map, (id) => id === 'vault'),
      pending.previous,
      rescue,
    );
  };

  it('a window on the top level gets its list back', () => {
    const tree = twoLists();
    tree.update('v', { listId: MAIN_LIST });
    back(tree);
    expect(tree.get('v')?.listId).toBe('vault');
  });

  it('a tab goes back below its old parent, in its old place, with what is below it', () => {
    const tree = twoLists();
    tree.move('b', 'm');
    tree.move('a', 'm');
    back(tree);
    expect(tree.get('v')?.children).toEqual(['a', 'b']);
    expect(tree.get('b')?.children).toEqual(['b1']);
    expect(tree.get('m')?.children).toEqual([]);
  });

  it('into a saved window "found again" of its list when the old parent is gone', () => {
    const tree = twoLists();
    tree.move('a', 'm');
    tree.move('b', 'm');
    tree.remove('v');
    back(tree);
    const found = tree.get('found');
    expect(found?.type === 'window' && [found.listId, found.chromeWindowId]).toEqual([
      'vault',
      null,
    ]);
    expect([...(found?.children ?? [])].sort()).toEqual(['a', 'b']);
    // Nothing deleted.
    expect(tree.get('b1')?.parentId).toBe('b');
  });

  it('a window that went below another window goes back to the top level', () => {
    const tree = twoLists();
    tree.insert(
      { id: 'n', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('vault') },
      ROOT_ID,
    );
    tree.takeChanges();
    tree.move('n', 'm');
    back(tree);
    expect(tree.get('n')?.parentId).toBe(ROOT_ID);
    expect(tree.get('n')?.listId).toBe('vault');
  });

  it('leaves an entry alone that is back in its list already', () => {
    const tree = twoLists();
    tree.move('a', 'm');
    const pending = tree.pendingChanges();
    tree.move('a', 'v');
    putBack(tree, [{ id: 'a', from: listId('vault'), to: MAIN_LIST }], pending.previous, rescue);
    expect(tree.get('a')?.parentId).toBe('v');
    expect(tree.get('found')).toBeUndefined();
  });
});
