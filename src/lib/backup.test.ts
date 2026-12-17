import { beforeAll, describe, expect, it } from 'vitest';
import { setLocale, t } from './i18n';
import {
  createBackup,
  importBackup,
  listWindows,
  parseBackup,
  readImportFile,
  selectWindows,
  soundBackup,
  summarize,
  type BackupData,
} from './backup';
import { SHARED_FIELDS } from './shared/crdt';
import { COMMON, FIELDS } from './tree/field-checks';
import { TreeSync, type BrowserWindow } from './tree/sync';
import { Tree } from './tree/tree';
import {
  DEVICE_FIELDS,
  ROOT_ID,
  type SeparatorNode,
  type TabNode,
  type TreeNode,
  type WindowNode,
  type ListId,
} from './tree/types';
import { listId } from './tree/test-tree';

let counter = 0;
const newId = () => `i${++counter}`;

function win(id: number, urls: string[]): BrowserWindow {
  return {
    id,
    tabs: urls.map((url, i) => ({
      id: id * 100 + i,
      windowId: id,
      url,
      title: url,
      pinned: false,
      active: i === 0,
    })),
  };
}

function sampleTree(): Tree {
  const sync = new TreeSync(Tree.empty(), { newId, now: () => 0 });
  sync.reconcile([
    win(1, ['https://a.example', 'https://b.example']),
    win(2, ['https://c.example']),
  ]);
  sync.syncWindow({
    ...win(1, ['https://a.example', 'https://b.example']),
    state: 'normal',
    bounds: { left: 1, top: 2, width: 300, height: 400 },
  });
  const first = sync.tree.childrenOf(ROOT_ID)[0]!;
  sync.rename(first.id, 'manga');
  return sync.tree;
}

// The expected texts are the English ones, whatever language the machine has.
beforeAll(() => setLocale('en'));

describe('backups', () => {
  it('round-trips through JSON', () => {
    const backup = createBackup(sampleTree().all(), 42);
    const parsed = parseBackup(JSON.stringify(backup));

    expect(parsed.createdAt).toBe(42);
    expect(summarize(parsed.nodes)).toEqual({ windows: 2, tabs: 3 });
  });

  it('writes the nodes in tree order', () => {
    const tree = sampleTree();
    // Move the second window to the top, so that storage order and tree order differ.
    const [first, second] = tree.childrenOf(ROOT_ID);
    tree.move(second!.id, ROOT_ID, 0);

    const ids = createBackup(tree.all()).nodes.map((n) => n.id);

    const expected = [ROOT_ID, second!.id, ...second!.children, first!.id, ...first!.children];
    expect(ids).toEqual(expected);
  });

  it('imports windows as saved copies after the existing ones', () => {
    const backup = createBackup(sampleTree().all());
    const target = Tree.empty();
    target.insert(
      { id: 'own', type: 'window', chromeWindowId: 1, createdAt: 0, name: 'mine' },
      ROOT_ID,
    );
    target.insert(
      {
        id: 'own-tab',
        type: 'tab',
        chromeTabId: 1,
        url: 'https://own.example',
        title: 'own',
        pinned: false,
        active: true,
      },
      'own',
    );
    const before = target.childrenOf(ROOT_ID).map((n) => n.id);

    const added = importBackup(target, backup, newId);

    expect(added).toMatchObject({ windows: 2, tabs: 3 });
    expect(added.windowIds).toHaveLength(2);
    const windows = target.childrenOf(ROOT_ID);
    expect(windows.slice(0, 1).map((n) => n.id)).toEqual(before);
    const imported = windows.slice(1) as WindowNode[];
    expect(imported.map((w) => w.name)).toEqual(['manga', undefined]);
    expect(imported[0]!.bounds).toEqual({ left: 1, top: 2, width: 300, height: 400 });
    expect(imported.every((w) => w.chromeWindowId === null)).toBe(true);
    const tabs = imported.flatMap((w) => target.childrenOf(w.id)) as TabNode[];
    expect(tabs.map((t) => t.url)).toEqual([
      'https://a.example',
      'https://b.example',
      'https://c.example',
    ]);
    expect(tabs.every((t) => t.chromeTabId === null)).toBe(true);
    // The tab that was in front stays marked, so that it comes to the front on opening.
    expect(tabs.filter((t) => t.active).length).toBeLessThanOrEqual(imported.length);
  });

  it('fills in windows it has already instead of copying them again', () => {
    const backup = createBackup(sampleTree().all());
    const target = Tree.empty();
    importBackup(target, backup, newId);
    // Changed in the tree since: a name, and no position any more.
    const [first, second] = target.childrenOf(ROOT_ID) as WindowNode[];
    target.update<WindowNode>(first!.id, { name: 'renamed', bounds: undefined });
    target.update<WindowNode>(second!.id, { name: undefined });
    target.insert({ id: 'extra', type: 'note', text: 'new' }, second!.id);
    const before = target.childrenOf(ROOT_ID).map((n) => n.id);

    const added = importBackup(target, backup, newId);

    // The first window is the same: it got its position back and kept its new name. The
    // second has a note the file lacks, so it counts as different and comes again.
    expect(added).toMatchObject({ windows: 1, merged: 1 });
    const windows = target.childrenOf(ROOT_ID) as WindowNode[];
    expect(windows.map((w) => w.id).slice(0, 2)).toEqual(before);
    expect(windows[0]).toMatchObject({
      name: 'renamed',
      bounds: { left: 1, top: 2, width: 300, height: 400 },
    });
    expect(windows).toHaveLength(3);
  });

  it('keeps notes, favourites and the last open tabs of tabs, and favourite sections', () => {
    const source = sampleTree();
    const tab = [...source.all()].find((n) => n.type === 'tab')!;
    source.update<TabNode>(tab.id, { note: 'important', favoriteAt: 5, openAtClose: true });
    source.insert({ id: 'sec', type: 'separator', text: 'S', favoriteAt: 7 }, ROOT_ID, 0);
    const target = Tree.empty();

    importBackup(target, createBackup(source.all()), newId);

    const tabs = [...target.all()].filter((n): n is TabNode => n.type === 'tab');
    expect(tabs.find((n) => n.note === 'important')).toMatchObject({
      favoriteAt: 5,
      openAtClose: true,
    });
    expect([...target.all()].find((n) => n.type === 'separator')).toMatchObject({ favoriteAt: 7 });
  });

  it('rejects files that are not Tab-Bat exports', () => {
    expect(() => parseBackup('not json')).toThrow(t.background.notJson);
    expect(() => parseBackup('{"foo": 1}')).toThrow(t.background.notAnExport);
    expect(() =>
      parseBackup(JSON.stringify({ format: 'tab-bat-backup', version: 99, nodes: [] })),
    ).toThrow('newer version');
    expect(() =>
      parseBackup(JSON.stringify({ format: 'tab-bat-backup', version: 2, nodes: [{ id: 1 }] })),
    ).toThrow('damaged');
  });
});

describe('reading a file to import', () => {
  it('an export whose note holds bookmark HTML is still read as an export', () => {
    const tree = sampleTree();
    const window = tree.childrenOf(ROOT_ID)[0]!;
    tree.insert(
      { id: 'html-note', type: 'note', text: '<DL><p><DT><A HREF="https://x.example">X</A></DL>' },
      window.id,
    );
    const file = readImportFile(JSON.stringify(createBackup(tree.all(), 1)));
    expect(file.source).toBe('tab-bat');
    expect(summarize(file.backup.nodes)).toEqual({ windows: 2, tabs: 3 });
  });

  it('windows open when the file was written are offered and imported as such', () => {
    // Both windows of the sample are open; the second is saved in the file.
    const tree = sampleTree();
    const [open, saved] = tree.childrenOf(ROOT_ID) as WindowNode[];
    tree.update<WindowNode>(saved!.id, { chromeWindowId: null });
    const file = readImportFile(JSON.stringify(createBackup(tree.all(), 1)));
    expect(listWindows(file.backup).map((w) => [w.id, w.wasOpen])).toEqual([
      [open!.id, true],
      [saved!.id, false],
    ]);
    // As the view sends the chosen windows on, and the background makes them sound again.
    const sent = JSON.parse(
      JSON.stringify(selectWindows(file.backup, [open!.id, saved!.id])),
    ) as BackupData;
    const target = Tree.empty();
    const added = importBackup(target, soundBackup(sent), newId);
    expect([...added.wasOpen]).toEqual([added.windowIds[0]]);
    // Also when the file goes through the background to open its private lists.
    expect(listWindows(parseBackup(JSON.stringify(sent))).map((w) => w.wasOpen)).toEqual([
      true,
      false,
    ]);
  });
});

describe('backups with lists', () => {
  it('keeps the lists and their names, and imports into the lists asked for', () => {
    const source = Tree.empty();
    source.insert(
      {
        id: 'w1',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        name: 'A',
        listId: listId('main'),
      },
      ROOT_ID,
    );
    source.insert(
      {
        id: 'w2',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        name: 'B',
        listId: listId('work'),
      },
      ROOT_ID,
    );
    const backup = createBackup(source.all(), 1, [
      { id: listId('main'), name: '' },
      { id: listId('work'), name: 'Work' },
    ]);
    expect(parseBackup(JSON.stringify(backup)).lists).toEqual(backup.lists);

    const tree = Tree.empty();
    importBackup(tree, backup, undefined, (list) =>
      list === listId('work') ? listId('job') : listId('home'),
    );
    const lists = Object.fromEntries(
      tree.childrenOf(ROOT_ID).map((n) => [(n as WindowNode).name, n.listId]),
    );
    expect(lists).toEqual({ A: 'home', B: 'job' });
  });
});

describe('every field comes through export and import', () => {
  /** A tree with every field of every kind of node. */
  function fullTree(): Tree {
    const tree = Tree.empty();
    const bounds = { left: 1, top: 2, width: 300, height: 200 };
    tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 5,
        name: 'Everything',
        favoriteAt: 6,
        lastFocusedAt: 7,
        locked: true,
        nextOnClose: 'random',
        bounds,
        maximizedBounds: bounds,
        state: 'maximized',
        collapsed: true,
      },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 'g',
        type: 'group',
        chromeGroupId: null,
        title: 'Group',
        color: 'cyan',
        collapsed: true,
        favoriteAt: 3,
      },
      'w',
    );
    tree.insert(
      {
        id: 't',
        type: 'tab',
        chromeTabId: null,
        url: 'https://example.com/t',
        title: 'T',
        favIconUrl: 'https://example.com/icon.png',
        pinned: true,
        active: true,
        lastAccessed: 8,
        keptAt: 9,
        openAtClose: true,
        note: 'Note on the tab',
        favoriteAt: 10,
        readingMark: true,
        queueOrder: 1.5,
        startTab: true,
        container: 'firefox-container-2',
        collapsed: true,
      },
      'g',
    );
    tree.insert({ id: 'n', type: 'note', text: 'Note', collapsed: true }, 'w');
    tree.insert(
      {
        id: 's',
        type: 'separator',
        text: 'Section',
        color: 'red',
        favoriteAt: 11,
      },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 'a',
        type: 'window',
        chromeWindowId: null,
        createdAt: 1,
        archivedAt: 12,
        keepInList: true,
      },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 'at',
        type: 'tab',
        chromeTabId: null,
        url: 'https://a',
        title: 'A',
        pinned: false,
        active: false,
      },
      'a',
    );
    return tree;
  }
  /** A node's fields without id, place and list. */
  const fieldsOf = (node: Record<string, unknown>) => {
    const rest = { ...node };
    for (const field of ['id', 'parentId', 'children', 'listId']) delete rest[field];
    return rest;
  };

  it('the tree above has every field a backup carries', () => {
    // So that a field added to `FIELDS` cannot pass the round trip below untested.
    const present = new Map<string, Set<string>>();
    for (const node of fullTree().all()) {
      const keys = present.get(node.type) ?? new Set<string>();
      for (const key of Object.keys(node)) keys.add(key);
      present.set(node.type, keys);
    }
    for (const [type, checks] of Object.entries(FIELDS)) {
      if (type === 'root') continue;
      expect([...present.get(type)!]).toEqual(expect.arrayContaining(Object.keys(checks)));
    }
  });

  it('a field of this browser only is neither carried by a backup nor shared', () => {
    for (const [type, checks] of Object.entries(FIELDS)) {
      const fields = [
        ...Object.keys(checks),
        ...Object.keys(COMMON),
        ...SHARED_FIELDS[type as TreeNode['type']],
      ];
      for (const field of DEVICE_FIELDS) expect(fields).not.toContain(field);
    }
  });

  it('a tree with every field arrives with every field', () => {
    const source = fullTree();
    const file = parseBackup(JSON.stringify(createBackup(source.all(), 1)));
    const target = Tree.empty();
    importBackup(target, file, newId);
    const sourceNodes = [...source.all()].filter((n) => n.id !== ROOT_ID);
    const imported = [...target.all()].filter((n) => n.id !== ROOT_ID);
    const key = (n: Record<string, unknown>) =>
      `${n.type}:${n.title ?? n.text ?? n.name ?? n.url ?? n.createdAt}`;
    const byKey = new Map(imported.map((n) => [key(n as never), n]));
    for (const node of sourceNodes) {
      expect(fieldsOf(byKey.get(key(node as never)) as never)).toEqual(fieldsOf(node as never));
    }
  });

  it('sound, muting and being unloaded stay on this device', () => {
    const source = fullTree();
    source.update<TabNode>('t', { audible: true, muted: true, discarded: true });
    const target = Tree.empty();
    importBackup(target, parseBackup(JSON.stringify(createBackup(source.all(), 1))), newId);
    const tab = [...target.all()].find((n) => n.type === 'tab' && n.title === 'T') as TabNode;
    expect(tab.audible).toBeUndefined();
    expect(tab.muted).toBeUndefined();
    expect(tab.discarded).toBeUndefined();
  });

  it('the mark "Open at start" stays on this device: an import would open the windows twice', () => {
    const source = fullTree();
    source.update<WindowNode>('w', { openAtStart: true });
    source.update<SeparatorNode>('s', { openAtStart: true });
    const target = Tree.empty();
    importBackup(target, parseBackup(JSON.stringify(createBackup(source.all(), 1))), newId);
    const marked = [...target.all()].filter((n) => 'openAtStart' in n);
    expect(marked).toEqual([]);
  });

  it('archived windows stay archived', () => {
    const target = Tree.empty();
    importBackup(target, parseBackup(JSON.stringify(createBackup(fullTree().all(), 1))), newId);
    const archived = [...target.all()].filter(
      (n) => n.type === 'window' && n.archivedAt !== undefined,
    );
    expect(archived).toHaveLength(1);
  });

  it('a file of version 1 (before 0.42) is refused as old, a newer one says so; nothing changes', () => {
    const old = {
      format: 'tab-bat-backup',
      version: 1,
      createdAt: 1,
      nodes: [
        { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] },
        {
          id: 'w',
          type: 'window',
          parentId: ROOT_ID,
          children: ['t'],
          chromeWindowId: 3,
          createdAt: 0,
        },
        {
          id: 't',
          type: 'tab',
          parentId: 'w',
          children: [],
          chromeTabId: 4,
          url: 'https://x',
          title: 'X',
          pinned: false,
          active: false,
        },
      ],
    };
    expect(() => parseBackup(JSON.stringify(old))).toThrow(
      'made by a Tab-Bat older than 0.48.12 and can no longer be read. Make a new backup',
    );
    expect(() => readImportFile(JSON.stringify(old))).toThrow(/older than 0\.48\.12/);
    // The same file as 0.48.12 writes it (version 2, no lists) is read.
    const tree = Tree.empty();
    const current = { ...old, version: 2 };
    expect(importBackup(tree, parseBackup(JSON.stringify(current)), newId).tabs).toBe(1);
    expect(() => parseBackup(JSON.stringify({ ...old, version: 99 }))).toThrow(/newer/i);
    expect(() => parseBackup(JSON.stringify({ ...old, version: undefined }))).toThrow();
  });

  it('a failure in the middle leaves nothing half imported', () => {
    const tree = Tree.empty();
    let calls = 0;
    const failing = () => {
      if (++calls === 3) throw new Error('broken');
      return `f${calls}`;
    };
    expect(() => importBackup(tree, createBackup(fullTree().all(), 1), failing)).toThrow();
    expect(tree.root.children).toEqual([]);
  });
});

describe('what an import does with sections and damaged files', () => {
  /** Two headings in a row, a window, and a heading at the end. */
  const sections = () => {
    const tree = Tree.empty();
    tree.insert({ id: 'a', type: 'separator', text: 'A' }, ROOT_ID);
    tree.insert({ id: 'b', type: 'separator', text: 'B' }, ROOT_ID);
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    tree.insert(
      {
        id: 't',
        type: 'tab',
        chromeTabId: null,
        url: 'https://a',
        title: 'A',
        pinned: false,
        active: false,
      },
      'w',
    );
    tree.insert({ id: 'c', type: 'separator', text: 'C' }, ROOT_ID);
    return tree;
  };
  const texts = (tree: Tree) =>
    tree.childrenOf(ROOT_ID).map((n) => (n.type === 'separator' ? n.text : n.type));

  it('keeps sections that were empty in the file', () => {
    const target = Tree.empty();
    importBackup(target, createBackup(sections().all()), newId);
    expect(texts(target)).toEqual(['A', 'B', 'window', 'C']);
  });

  it('drops a section only when everything in it was already there', () => {
    const target = Tree.empty();
    importBackup(target, createBackup(sections().all()), newId);
    const added = importBackup(target, createBackup(sections().all()), newId);
    expect(added).toMatchObject({ windows: 0, merged: 1 });
    // The second B went with its window; the empty A and C of the file came along.
    expect(texts(target)).toEqual(['A', 'B', 'window', 'C', 'A', 'C']);
  });

  it('says how many twins differ from the window here, which stays as it is', () => {
    const target = Tree.empty();
    importBackup(target, createBackup(sections().all()), newId);
    const here = target.childrenOf(ROOT_ID).find((n) => n.type === 'window')!;
    target.update<WindowNode>(here.id, { name: 'Here' });
    const file = sections();
    file.update<WindowNode>('w', { name: 'There' });
    const added = importBackup(target, createBackup(file.all()), newId);
    expect(added).toMatchObject({ merged: 1, differed: 1 });
    expect(target.get(here.id)).toMatchObject({ name: 'Here' });
    // The same again, as it is here: nothing differs.
    const same = importBackup(target, createBackup(target.all()), newId);
    expect(same).toMatchObject({ differed: 0 });
  });

  it('a twin nested otherwise in the file differs too', () => {
    const target = Tree.empty();
    importBackup(target, createBackup(sections().all()), newId);
    const file = sections();
    file.insert(
      {
        id: 'u',
        type: 'tab',
        chromeTabId: null,
        url: 'https://b',
        title: 'B',
        pinned: false,
        active: false,
      },
      't',
    );
    const here = target.childrenOf(ROOT_ID).find((n) => n.type === 'window')!;
    target.insert(
      {
        id: 'u2',
        type: 'tab',
        chromeTabId: null,
        url: 'https://b',
        title: 'B',
        pinned: false,
        active: false,
      },
      here.id,
    );
    expect(importBackup(target, createBackup(file.all()), newId)).toMatchObject({
      merged: 1,
      differed: 1,
    });
  });

  it('counts what had to be repaired in a damaged file, also after a view read it', () => {
    const file = createBackup(sections().all());
    const text = JSON.stringify({
      ...file,
      // A second node with the same id, and one that is no node.
      nodes: [...file.nodes, { ...file.nodes.find((n) => n.id === 't')! }, 42],
    });
    const parsed = parseBackup(text);
    expect(parsed.repaired).toBeGreaterThanOrEqual(2);
    // Made sound again in the background: the count stays.
    expect(soundBackup(parsed).repaired).toBe(parsed.repaired);
    expect(soundBackup(createBackup(sections().all())).repaired).toBeUndefined();
    // A count that is no count is not taken.
    expect(soundBackup({ ...file, repaired: -5 }).repaired).toBeUndefined();
  });
});

describe('a window that is there already', () => {
  const window = (note?: string) => {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, name: 'Reading' },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 't',
        type: 'tab',
        chromeTabId: null,
        url: 'https://a',
        title: 'A',
        pinned: false,
        active: false,
        ...(note ? { note } : {}),
      },
      'w',
    );
    return tree;
  };

  it('gets back a note its tab lost, and says so', () => {
    const here = window();
    const result = importBackup(here, createBackup(window('important').all(), 1), newId);
    expect(result.merged).toBe(1);
    expect(result.filled).toBe(1);
    expect((here.get('t') as TabNode).note).toBe('important');
  });

  it('gets back "Open with the window" of its tab, and keeps one the file lacks', () => {
    const here = window();
    const file = window();
    file.update<TabNode>('t', { startTab: true });
    const result = importBackup(here, createBackup(file.all(), 1), newId);
    expect(result).toMatchObject({ merged: 1, filled: 1 });
    expect((here.get('t') as TabNode).startTab).toBe(true);
    expect(importBackup(here, createBackup(window().all(), 1), newId)).toMatchObject({
      merged: 1,
      filled: 0,
    });
    expect((here.get('t') as TabNode).startTab).toBe(true);
  });

  it('gets back the favourite and the lock of the window from the file', () => {
    const here = window();
    const file = window();
    file.update<WindowNode>('w', { favoriteAt: 3, locked: true });
    const result = importBackup(here, createBackup(file.all(), 1), newId);
    expect(result.merged).toBe(1);
    expect(here.get('w')).toMatchObject({ favoriteAt: 3, locked: true });
    // What the window here has counts more than the file.
    here.update<WindowNode>('w', { favoriteAt: 9 });
    importBackup(here, createBackup(file.all(), 1), newId);
    expect(here.get('w')).toMatchObject({ favoriteAt: 9, locked: true });
  });

  it('gets back that it was taken back from the archive, unless it is in the archive here', () => {
    const file = window();
    file.update<WindowNode>('w', { keepInList: true });
    const into = (archivedAt?: number) => {
      const here = window();
      here.update<WindowNode>('w', { archivedAt });
      expect(importBackup(here, createBackup(file.all(), 1), newId).merged).toBe(1);
      return (here.get('w') as WindowNode).keepInList;
    };
    expect(into()).toBe(true);
    expect(into(5)).toBeUndefined();
  });

  it('a window copied in keeps its favourite and its lock', () => {
    const file = window();
    file.update<WindowNode>('w', { favoriteAt: 3, locked: true });
    const here = Tree.empty();
    importBackup(here, parseBackup(JSON.stringify(createBackup(file.all(), 1))), newId);
    const [copied] = here.childrenOf(ROOT_ID) as WindowNode[];
    expect(copied).toMatchObject({ name: 'Reading', favoriteAt: 3, locked: true });
  });

  it('an open window of open tabs only is "there already" in a section marked "Open at start"', () => {
    const openHere = (marked: boolean) => {
      const tree = Tree.empty();
      tree.insert({ id: 's', type: 'separator', openAtStart: marked }, ROOT_ID);
      tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
      tree.insert(
        {
          id: 't',
          type: 'tab',
          chromeTabId: 10,
          url: 'https://a',
          title: 'A',
          pinned: false,
          active: false,
        },
        'w',
      );
      return tree;
    };
    const file = window();
    file.update<WindowNode>('w', { name: undefined });
    // Kept when closed, it has a place of its own: the import fills it in.
    expect(importBackup(openHere(true), createBackup(file.all(), 1), newId).merged).toBe(1);
    // Without the mark the import's window takes its place instead (`adoptOpenWindows`).
    expect(importBackup(openHere(false), createBackup(file.all(), 1), newId).merged).toBe(0);
  });

  it('a private window is never "there already": taking it over saves it', () => {
    const here = window();
    here.update<WindowNode>('w', { listId: listId('private') });
    const result = importBackup(here, createBackup(window().all(), 1), newId);
    expect(result.windows).toBe(1);
    expect(result.merged).toBe(0);
  });
});

describe('a twin in another list is not "there already"', () => {
  /** A saved window with tabs A and B in a list; with a name, tab A gets a note, too. */
  const twin = (tree: Tree, id: string, listId: ListId, extra: Partial<WindowNode> = {}) => {
    tree.insert(
      { id, type: 'window', chromeWindowId: null, createdAt: 0, listId, ...extra },
      ROOT_ID,
    );
    for (const url of ['https://a', 'https://b']) {
      tree.insert(
        {
          id: `${id}-${url}`,
          type: 'tab',
          chromeTabId: null,
          url,
          title: url,
          pinned: false,
          active: false,
          ...(extra.name && url === 'https://a' ? { note: `${extra.name} note` } : {}),
        },
        id,
      );
    }
  };
  // As the import routes them: every list into itself (a private list always is).
  const intoOwnList = (list: ListId) => list;

  it('a private list window does not fill in its twin in a normal list', () => {
    const here = Tree.empty();
    twin(here, 'normal', listId('main'));
    const file = Tree.empty();
    twin(file, 'w', listId('secret'), { name: 'Secret project', favoriteAt: 5 });

    const result = importBackup(here, createBackup(file.all(), 1), newId, intoOwnList);

    expect(result).toMatchObject({ windows: 1, merged: 0, filled: 0 });
    // The normal window stays as it was: nothing from the private list in the clear.
    const normal = here.get('normal') as WindowNode;
    expect(normal.name).toBeUndefined();
    expect(normal.favoriteAt).toBeUndefined();
    expect(here.descendantsOf('normal').some((n) => n.type === 'tab' && n.note)).toBe(false);
    // The private window arrives in its own list.
    const restored = here.get(result.windowIds[0]!) as WindowNode;
    expect(restored).toMatchObject({ listId: 'secret', name: 'Secret project', favoriteAt: 5 });
  });

  it('with the private list first in the tree, each import fills in only its own list', () => {
    const here = Tree.empty();
    twin(here, 'private', listId('secret'));
    twin(here, 'normal', listId('main'));
    const file = Tree.empty();
    twin(file, 'w', listId('main'), { name: 'Public' });

    const result = importBackup(here, createBackup(file.all(), 1), newId, intoOwnList);

    expect(result).toMatchObject({ windows: 0, merged: 1, filled: 1 });
    expect(here.get('normal')).toMatchObject({ name: 'Public' });
    expect((here.get('private') as WindowNode).name).toBeUndefined();

    const sealed = Tree.empty();
    twin(sealed, 'w', listId('secret'), { name: 'Secret project' });
    const again = importBackup(here, createBackup(sealed.all(), 1), newId, intoOwnList);
    expect(again).toMatchObject({ windows: 0, merged: 1 });
    expect(here.get('private')).toMatchObject({ name: 'Secret project' });
    expect(here.get('normal')).toMatchObject({ name: 'Public' });
  });

  it('a top-level note of a private list is kept beside the same note in a normal list', () => {
    const here = Tree.empty();
    here.insert({ id: 'n', type: 'note', text: 'plans', listId: listId('main') }, ROOT_ID);
    const file = Tree.empty();
    file.insert({ id: 'n', type: 'note', text: 'plans', listId: listId('secret') }, ROOT_ID);

    importBackup(here, createBackup(file.all(), 1), newId, intoOwnList);

    expect(here.childrenOf(ROOT_ID).map((n) => [n.type, n.listId])).toEqual([
      ['note', 'main'],
      ['note', 'secret'],
    ]);
  });
});

describe('the passphrase of a sealed list in a file', () => {
  const read = (rounds: unknown) => {
    const backup = {
      ...createBackup(Tree.empty().all(), 1),
      sealed: [{ listId: 'p', data: 'x', passphrase: { salt: 'c2FsdA==', rounds } }],
    };
    return parseBackup(JSON.stringify(backup)).sealed?.[0];
  };

  it('keeps rounds from 100 000 to 10 000 000', () => {
    expect(read(100_000)?.passphrase).toEqual({ salt: 'c2FsdA==', rounds: 100_000 });
    expect(read(10_000_000)?.passphrase).toEqual({ salt: 'c2FsdA==', rounds: 10_000_000 });
  });

  it.each([1, 99_999, 10_000_001, 1_000_000_000, 150_000.5, '200000', null])(
    'does not take %s rounds (too easy to guess, or opening would hang)',
    (rounds) => {
      const entry = read(rounds);
      expect(entry).toMatchObject({ listId: 'p' });
      expect(entry?.passphrase).toBeUndefined();
    },
  );
});
