import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { t as texts } from '../i18n';
import { createBackup, type BackupData } from '../backup';
import type { StoredUndo } from './undo-session';
import type { ToViewMessage } from '../messages';
import { TreeStore } from '../storage/db';
import { listOf } from '../tree/lists';
import { TreeSync, type BrowserWindow } from '../tree/sync';
import { Tree } from '../tree/tree';
import {
  PRIVATE_LIST,
  ROOT_ID,
  type TabNode,
  type TreeNode,
  type ListId,
  type WindowNode,
} from '../tree/types';
import { UNDO_STEPS_KEPT } from '../undo-history';
import { BACKUP_RETRY_MS, Commit, QUEUE_STUCK_MS, SAVE_RETRY_MS, treeFromStore } from './commit';
import type { Timer } from './time-limit';
import { listId } from '../tree/test-tree';
import { UNKNOWN } from '../unknown';

const HOUR = 60 * 60 * 1000;
let dbCount = 0;

const window = (id: number, tabs: number[], incognito = false): BrowserWindow => ({
  id,
  incognito,
  tabs: tabs.map((tabId, index) => ({
    id: tabId,
    windowId: id,
    url: `https://example.com/${tabId}`,
    title: `Tab ${tabId}`,
    pinned: false,
    active: index === 0,
  })),
});

/** A commit around a real tree and a real database (fake-indexeddb). */
async function setup({
  failSaves = 0,
  failBackups = 0,
  failBroadcasts = 0,
  afterBackup,
  keptPrivate,
  readSession,
  keepUndo,
  timers,
  failSessions = 0,
  missing,
  timer,
}: {
  /** The timer that watches for a task holding the queue too long. */
  timer?: Timer;
  /** Private lists the backups are without (their keys not here). */
  missing?: () => ListId[];
  /** Writing the private list into the session's memory fails this many times. */
  failSessions?: number;
  /** Retries of failed saves wait here instead of on a timer. */
  timers?: { run: () => void; ms: number }[];
  keptPrivate?: () => ReadonlySet<ListId>;
  keepUndo?: (steps: StoredUndo) => Promise<void>;
  /** Reads the session's private list again (after the read at the start failed). */
  readSession?: () => Promise<readonly TreeNode[] | undefined>;
  failSaves?: number;
  failBackups?: number;
  /** Telling the views throws this many times (a port closing). */
  failBroadcasts?: number;
  afterBackup?: (data: BackupData) => Promise<void>;
} = {}) {
  const real = await TreeStore.open(`commit-test-${++dbCount}`);
  let savesToFail = failSaves;
  let backupsToFail = failBackups;
  let broadcastsToFail = failBroadcasts;
  const store = {
    save: (...args: Parameters<TreeStore['save']>) => {
      if (savesToFail > 0) {
        savesToFail--;
        return Promise.reject(new DOMException('full', 'QuotaExceededError'));
      }
      return real.save(...args);
    },
    addBackup: (...args: Parameters<TreeStore['addBackup']>) => {
      if (backupsToFail > 0) {
        backupsToFail--;
        return Promise.reject(new Error('no space'));
      }
      return real.addBackup(...args);
    },
  } as unknown as TreeStore;
  let counter = 0;
  const clock = { now: 1_000_000 };
  const sync = new TreeSync(Tree.empty(), { newId: () => `n${++counter}`, now: () => clock.now });
  const messages: ToViewMessage[] = [];
  const logged: { kind: string; data?: Record<string, unknown> }[] = [];
  const session: TreeNode[][] = [];
  const saved: number[] = [];
  const marks: (string | undefined)[] = [];
  const commit: Commit = new Commit({
    store: () => store,
    sync: () => sync,
    broadcast: (message) => {
      if (broadcastsToFail > 0) {
        broadcastsToFail--;
        throw new Error('Attempting to use a disconnected port object');
      }
      messages.push(message);
    },
    now: () => clock.now,
    log: (kind, data) => logged.push({ kind, data }),
    backupData: () => {
      const data = createBackup(commit.storableNodes(sync.tree.all()), clock.now);
      const without = missing?.() ?? [];
      return Promise.resolve(without.length > 0 ? { ...data, missing: without } : data);
    },
    ...(afterBackup ? { afterBackup } : {}),
    ...(keptPrivate ? { keptPrivate } : {}),
    ...(readSession ? { readSession } : {}),
    backupsKept: () => 20,
    backupIntervalMs: () => HOUR,
    saved: () => saved.push(clock.now),
    ...(keepUndo ? { keepUndo } : {}),
    keepInSession: (nodes) => {
      if (failSessions > 0) {
        failSessions--;
        return Promise.reject(new Error('QUOTA_BYTES quota exceeded'));
      }
      session.push(nodes);
      return Promise.resolve();
    },
    onError: () => undefined,
    saveFailing: (reason) => marks.push(reason),
    ...(timers ? { retryLater: (run: () => void, ms: number) => timers.push({ run, ms }) } : {}),
    ...(timer ? { timer } : {}),
  });
  const run = async (task: Parameters<Commit['enqueue']>[0]) => {
    commit.enqueue(task);
    await commit.settled();
  };
  const stored = async () => new Map((await real.loadNodes()).map((node) => [node.id, node]));
  const backups = async (): Promise<BackupData[]> => {
    const all = await real.listBackups();
    return Promise.all(all.map(async (info) => (await real.getBackup(info.id))!));
  };
  const notices = () =>
    messages.flatMap((message) => (message.type === 'notice' ? [message.message] : []));
  return {
    commit,
    sync,
    store: real,
    clock,
    messages,
    logged,
    session,
    saved,
    marks,
    run,
    stored,
    backups,
    notices,
    /** The next `n` saves fail. */
    failSaves: (n: number) => {
      savesToFail = n;
    },
  };
}

describe('Commit: every change in the database', () => {
  it('saves what a task changed before the next task runs', async () => {
    const { sync, run, stored, messages } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    const nodes = await stored();
    const top = nodes.get(ROOT_ID)!.children;
    expect(top).toHaveLength(1);
    expect([...nodes.values()].filter((n) => n.type === 'tab')).toHaveLength(2);
    // The views get the same changes.
    expect(messages.some((m) => m.type === 'patch' && m.upserts.length > 0)).toBe(true);
  });

  it('removes from the database what left the tree', async () => {
    const { sync, run, stored } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    await run(() => {
      sync.tabRemoved(11);
    });
    const tabs = [...(await stored()).values()].filter((n) => n.type === 'tab');
    expect(tabs.map((n) => n.type === 'tab' && n.chromeTabId)).toEqual([10]);
  });

  it('saves what a failing task changed before it threw, as no step', async () => {
    const { commit, sync, run, stored, logged } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      throw new Error('boom');
    });
    expect([...(await stored()).values()].some((n) => n.type === 'tab')).toBe(true);
    expect(commit.latest('undo')).toBeUndefined();
    expect(logged.some((entry) => entry.kind === 'task-error')).toBe(true);
  });

  it('names the message of a view that asked for a change in its patch, and in no other', async () => {
    const { commit, sync, messages } = await setup();
    const add = (id: string) => () =>
      void sync.insertNode({ id, type: 'note', text: id }, ROOT_ID, 0);
    commit.enqueue(add('n1'), 'the ask');
    commit.enqueue(add('n2'));
    await commit.settled();
    const patches = messages.flatMap((m) => (m.type === 'patch' ? [m] : []));
    expect(patches.map((m) => [m.upserts.some((n) => n.id === 'n1'), m.answers])).toEqual([
      [true, 'the ask'],
      [false, undefined],
    ]);
  });

  it('tells the sync after saving', async () => {
    const { sync, run, saved } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    expect(saved).toHaveLength(1);
    // Nothing changed: nothing to save, nothing to tell.
    await run(() => undefined);
    expect(saved).toHaveLength(1);
  });
});

describe('Commit: the reading mark moves on in the step that took it away', () => {
  /** A window worked tab by tab in order: tab 10 open with the mark, two saved tabs after it. */
  async function reading() {
    const t = await setup();
    await t.run(() => {
      t.sync.syncWindow(window(1, [10]));
      const w = t.sync.tree.childrenOf(ROOT_ID)[0]!.id;
      t.sync.tree.update<WindowNode>(w, { nextOnClose: 'order' });
      t.sync.tree.update<TabNode>(t.sync.nodeOfTab(10)!.id, { readingMark: true });
      for (const id of ['s1', 's2']) {
        t.sync.tree.insert(
          {
            id,
            type: 'tab',
            chromeTabId: null,
            url: `https://${id}`,
            title: id,
            pinned: false,
            active: false,
          },
          w,
        );
      }
    });
    const marked = () =>
      [...t.sync.tree.all()]
        .filter((n) => n.type === 'tab' && n.readingMark === true)
        .map((n) => n.id);
    return { ...t, marked };
  }

  it('a step of this device: the mark jumps, saved with it', async () => {
    const { sync, run, marked, stored } = await reading();
    await run(() => {
      sync.tabRemoved(10);
      return { label: 'closed' };
    });
    expect(marked()).toEqual(['s1']);
    expect((await stored()).get('s1')).toMatchObject({ readingMark: true });
  });

  it('a change from another device, an undo and a redo: no jump', async () => {
    const { commit, sync, marked } = await reading();
    await commit.inQueueSaved(() => sync.tabRemoved(10));
    expect(marked()).toEqual([]);
    for (const kind of ['undo', 'redo'] as const) {
      const again = await reading();
      await again.run(() => {
        again.sync.tabRemoved(10);
        return { label: 'step', kind };
      });
      expect(again.marked()).toEqual([]);
    }
  });
});

describe('Commit: a window in the archive that a step here empties goes in it', () => {
  /** A window in the archive with one saved tab. */
  async function archived() {
    const t = await setup();
    await t.run(() => {
      t.sync.tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, archivedAt: 1 },
        ROOT_ID,
      );
      t.sync.tree.insert(
        {
          id: 't',
          type: 'tab',
          chromeTabId: null,
          url: 'https://t',
          title: 't',
          pinned: false,
          active: false,
        },
        'w',
      );
    });
    return t;
  }

  it('a step of this device: the window goes with its last tab', async () => {
    const { sync, run, stored } = await archived();
    await run(() => {
      sync.tree.remove('t');
      return { label: 'deleted' };
    });
    expect(sync.tree.get('w')).toBeUndefined();
    expect((await stored()).has('w')).toBe(false);
  });

  // Emptied by another device, it can be one round ahead of its entries coming back: removed
  // here, the deletion would go out newer than everything.
  it('a change from another device, an undo and a redo: it stays', async () => {
    const { commit, sync } = await archived();
    await commit.inQueueSaved(() => sync.tree.remove('t'));
    expect(sync.tree.get('w')).toBeDefined();
    for (const kind of ['undo', 'redo'] as const) {
      const again = await archived();
      await again.run(() => {
        again.sync.tree.remove('t');
        return { label: 'step', kind };
      });
      expect(again.sync.tree.get('w')).toBeDefined();
    }
  });
});

describe('Commit: the private list never in the database', () => {
  it('keeps private windows out of the database and its root, but in the session', async () => {
    const { sync, run, stored, session } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      sync.syncWindow(window(2, [20, 21], true));
    });
    const nodes = await stored();
    const privateTop = sync.tree
      .childrenOf(ROOT_ID)
      .filter((n) => n.listId === PRIVATE_LIST)
      .map((n) => n.id);
    expect(privateTop).toHaveLength(1);
    for (const node of sync.tree.all()) {
      if (node.type === 'tab' && node.chromeTabId! >= 20) expect(nodes.has(node.id)).toBe(false);
    }
    expect(nodes.has(privateTop[0]!)).toBe(false);
    expect(nodes.get(ROOT_ID)!.children).not.toContain(privateTop[0]);
    // In the session's memory, so that it outlives the background going to sleep.
    expect(session.at(-1)!.some((n) => n.id === privateTop[0])).toBe(true);
    const urls = JSON.stringify([...nodes.values()]);
    expect(urls).not.toContain('example.com/20');
  });

  it('keeps changes of private tabs out, also later ones', async () => {
    const { sync, run, stored } = await setup();
    await run(() => {
      sync.syncWindow(window(2, [20], true));
    });
    await run(() => {
      sync.syncWindow(window(2, [20, 21], true));
    });
    expect(JSON.stringify([...(await stored()).values()])).not.toContain('example.com/2');
  });

  it('puts nothing private into a backup', async () => {
    const { commit, sync, run, backups } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      sync.syncWindow(window(2, [20], true));
    });
    await commit.backup();
    const all = await backups();
    expect(all.length).toBeGreaterThan(0);
    for (const backup of all) {
      expect(JSON.stringify(backup)).not.toContain('example.com/20');
      expect(backup.nodes.some((n) => n.listId === PRIVATE_LIST)).toBe(false);
    }
  });

  it('a failed write into the session is said once and done again with the next save', async () => {
    // Twice: a private window that opens is written there before the database and after.
    const { sync, run, session, notices, logged } = await setup({ failSessions: 2 });
    await run(() => {
      sync.syncWindow(window(2, [20], true));
    });
    expect(session).toEqual([]);
    expect(notices()).toEqual([texts.background.privateNotKept]);
    expect(logged.map((entry) => entry.kind)).toContain('session-private-error');
    // A change of a normal window only: the private list is written all the same.
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    expect(session).toHaveLength(1);
    expect(JSON.stringify(session[0])).toContain('example.com/20');
    expect(notices()).toHaveLength(1);
  });

  it('a failed write into the session is done again by itself, without a change', async () => {
    const timers: { run: () => void; ms: number }[] = [];
    const { commit, sync, run, session } = await setup({ failSessions: 1, timers });
    await run(() => {
      sync.syncWindow(window(2, [20], true));
    });
    expect(timers).toHaveLength(1);
    timers[0]!.run();
    await commit.settled();
    expect(session).toHaveLength(1);
  });

  it('writes the private list into the session only when it changed', async () => {
    const { commit, sync, run, session } = await setup();
    await run(() => {
      sync.syncWindow(window(2, [20], true));
    });
    expect(session).toHaveLength(1);
    const held = vi.spyOn(commit.privateFilter, 'heldNodes');
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    // Not written, not even put together.
    expect(session).toHaveLength(1);
    expect(held).not.toHaveBeenCalled();
    await run(() => {
      sync.syncWindow(window(2, [20, 21], true));
    });
    expect(session).toHaveLength(2);
    // A private window closing changes it too.
    await run(() => {
      sync.windowRemoved(2);
    });
    expect(session).toHaveLength(3);
  });

  it('takes the private list back from the session after a restart, still never stored', async () => {
    const first = await setup();
    await first.run(() => {
      first.sync.syncWindow(window(2, [20], true));
    });
    const kept = first.session.at(-1)!;
    const second = await setup();
    second.commit.holdPrivate(kept);
    // Loaded as the start does: the kept nodes go back under the root.
    const restored = Tree.fromNodes([
      {
        id: ROOT_ID,
        type: 'root',
        parentId: null,
        children: kept.filter((n) => n.parentId === ROOT_ID).map((n) => n.id),
      } as TreeNode,
      ...kept,
    ]);
    const sync = new TreeSync(restored);
    const commit = new Commit({
      store: () => second.store,
      sync: () => sync,
      broadcast: () => undefined,
      now: () => 0,
      log: () => undefined,
      backupData: () => Promise.resolve(createBackup([])),
      backupsKept: () => 1,
      backupIntervalMs: () => HOUR,
      onError: () => undefined,
    });
    commit.holdPrivate(kept);
    commit.enqueue(() => {
      sync.tree.update<TabNode>(kept.find((n) => n.type === 'tab')!.id, { title: 'changed' });
    });
    await commit.settled();
    expect(JSON.stringify(await second.store.loadNodes())).not.toContain('example.com/20');
  });
});

describe('Commit: the session not readable at the start', () => {
  /** The private list a session kept: a private window closed meanwhile, with its tab. */
  const keptBefore = async () => {
    const first = await setup();
    await first.run(() => {
      first.sync.syncWindow(window(2, [20], true));
    });
    // Ids of its own: the next setup's ids start at n1 again.
    const own = (id: string | null) => (id === null || id === ROOT_ID ? id : `old-${id}`);
    return first.session.at(-1)!.map(
      (node) =>
        ({
          ...node,
          id: own(node.id),
          parentId: own(node.parentId),
          children: node.children.map(own),
        }) as TreeNode,
    );
  };

  it('writes nothing over the kept private list while it cannot be read', async () => {
    const kept = await keptBefore();
    const { commit, sync, run, session, logged } = await setup({
      readSession: () => Promise.reject(new Error('session not readable')),
    });
    commit.holdPrivate(UNKNOWN);
    await run(() => {
      sync.syncWindow(window(3, [30], true));
    });
    // Nothing written: what the session keeps stays there.
    expect(session).toEqual([]);
    expect(logged.some((entry) => entry.kind === 'private-session-unread')).toBe(true);
    expect(JSON.stringify(logged)).not.toContain('example.com');
    expect(kept.length).toBeGreaterThan(0);
  });

  it('once it can be read, keeps what it held next to the private list of now', async () => {
    const kept = await keptBefore();
    let readable = false;
    const { commit, sync, run, session } = await setup({
      readSession: () =>
        readable ? Promise.resolve(kept) : Promise.reject(new Error('session not readable')),
    });
    commit.holdPrivate(UNKNOWN);
    await run(() => {
      sync.syncWindow(window(3, [30], true));
    });
    expect(session).toEqual([]);
    readable = true;
    await run(() => {
      sync.syncWindow(window(3, [30, 31], true));
    });
    const written = JSON.stringify(session.at(-1));
    for (const tab of [20, 30, 31]) expect(written).toContain(`example.com/${tab}`);
    // Later writes keep it too, until a start takes it back into the tree.
    await run(() => {
      sync.syncWindow(window(3, [30], true));
    });
    expect(JSON.stringify(session.at(-1))).toContain('example.com/20');
    const { tree } = treeFromStore([], session.at(-1));
    expect(JSON.stringify([...tree.all()])).toContain('example.com/20');
  });

  it('without a way to read it again, never writes over it', async () => {
    const { commit, sync, run, session } = await setup();
    commit.holdPrivate(UNKNOWN);
    await run(() => {
      sync.syncWindow(window(3, [30], true));
    });
    expect(session).toEqual([]);
  });
});

describe('Commit: undo and redo', () => {
  it('puts a step with a label onto the undo list, with what it changed', async () => {
    const { commit, sync, run, messages } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      return { label: 'opened' };
    });
    const state = {
      type: 'undo-state',
      undo: [{ id: expect.any(String), label: 'opened', at: expect.any(Number) }],
      redo: [],
    };
    expect(commit.undoState()).toEqual(state);
    expect(commit.latest('undo')!.previous.size).toBeGreaterThan(0);
    expect(messages).toContainEqual(state);
  });

  it('does not make a step of a task that changed nothing', async () => {
    const { commit, sync, run } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    await run(() => ({ label: 'nothing' }));
    expect(commit.latest('undo')).toBeUndefined();
  });

  it('moves an undo to the redo list, and a new step clears the redo list', async () => {
    const { commit, sync, run } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      return { label: 'first' };
    });
    const step = commit.latest('undo')!;
    await run(() => {
      sync.undo(step.previous);
      commit.taken('undo', step);
      return { label: 'first', kind: 'undo' };
    });
    expect(commit.latest('undo')).toBeUndefined();
    expect(commit.latest('redo')?.label).toBe('first');
    await run(() => {
      sync.syncWindow(window(3, [30]));
      return { label: 'second' };
    });
    expect(commit.latest('redo')).toBeUndefined();
    expect(commit.latest('undo')?.label).toBe('second');
  });

  it('keeps only the latest steps', async () => {
    const { commit, sync, run } = await setup();
    for (let i = 0; i < UNDO_STEPS_KEPT + 5; i++) {
      await run(() => {
        sync.syncWindow(window(100 + i, [1000 + i]));
        return { label: `step ${i}` };
      });
    }
    let count = 0;
    while (commit.latest('undo')) {
      commit.taken('undo', commit.latest('undo')!);
      count++;
    }
    expect(count).toBe(UNDO_STEPS_KEPT);
  });

  it('a step that goes on over several tasks, one entry changed in each: undo gives the first state', async () => {
    const { commit, sync, run } = await setup();
    const id = 'st';
    await run(() => {
      sync.tree.insert(
        { id: 'sw', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('main') },
        ROOT_ID,
      );
      sync.tree.insert(savedTab(id), 'sw');
    });
    const titleOf = () => (sync.tree.get(id) as TabNode).title;
    const before = titleOf();
    for (const title of ['first', 'second']) {
      await run(() => {
        sync.tree.update<TabNode>(id, { title });
        return { label: 'titles', joins: 'titles' };
      });
    }
    expect(commit.undoState().undo).toHaveLength(1);
    const step = commit.latest('undo')!;
    await run(() => {
      sync.undo(step.previous);
      commit.taken('undo', step);
      return { label: 'titles', kind: 'undo' };
    });
    expect(titleOf()).toBe(before);
    const back = commit.latest('redo')!;
    await run(() => {
      sync.undo(back.previous);
      commit.taken('redo', back);
      return { label: 'titles', kind: 'redo' };
    });
    expect(titleOf()).toBe('second');
  });

  it('forgets all steps when a list leaves', async () => {
    const { commit, sync, run } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      return { label: 'step' };
    });
    commit.forgetSteps();
    expect(commit.undoState()).toEqual({ type: 'undo-state', undo: [], redo: [] });
  });
});

describe('Commit: entries cross between private and normal only with leave', () => {
  /** A saved window in the private list "vault" and one in "main", saved. */
  async function twoLists(privateLists: Set<ListId> = new Set([PRIVATE_LIST, listId('vault')])) {
    const kept = { now: privateLists };
    const t = await setup({ keptPrivate: () => kept.now });
    await t.run(() => {
      for (const [id, list] of [
        ['v', listId('vault')],
        ['m', listId('main')],
      ] as const) {
        t.sync.tree.insert(
          { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list, name: id },
          ROOT_ID,
        );
        t.sync.tree.insert(savedTab(`${id}t`), id);
      }
    });
    return { ...t, kept };
  }
  const refusals = (logged: { kind: string; data?: Record<string, unknown> }[]) =>
    logged.filter((entry) => entry.kind === 'crossing-refused');

  it('a change without the mark (the sync, a repair) is put back: the entry stays saved in its list', async () => {
    const { sync, run, stored, logged } = await twoLists();
    await run(() => {
      sync.tree.update('v', { listId: listId('main') });
      sync.tree.move('mt', 'v');
    });
    expect(listOf(sync.tree.map, 'v')).toBe('vault');
    expect(listOf(sync.tree.map, 'mt')).toBe('main');
    const nodes = await stored();
    expect(nodes.get('v')?.listId).toBe('vault');
    expect(nodes.get('vt')?.parentId).toBe('v');
    expect(nodes.get('mt')?.parentId).toBe('m');
    // The kind of step only: no ids, nothing of the entries.
    expect(refusals(logged)).toEqual([{ kind: 'crossing-refused', data: { kind: 'change' } }]);
  });

  it('an undo that would take an entry back across is put back too', async () => {
    const { commit, sync, run, logged } = await twoLists();
    await run(() => {
      sync.rename('m', 'renamed');
      return { label: 'rename' };
    });
    // Taken into the private list with leave, not as a step (as "take the open windows").
    await run(() => {
      commit.allowCrossing('take-open');
      sync.tree.update('m', { listId: listId('vault') });
    });
    expect(refusals(logged)).toEqual([]);
    const step = commit.latest('undo')!;
    expect(step.crossing).toBeUndefined();
    await run(() => {
      sync.undo(step.previous, step.lists);
      commit.taken('undo', step);
      return { label: 'rename', kind: 'undo' };
    });
    const node = sync.tree.get('m');
    expect(node?.type === 'window' && [node.name, node.listId]).toEqual(['m', 'vault']);
    expect(refusals(logged)).toEqual([{ kind: 'crossing-refused', data: { kind: 'undo' } }]);
  });

  it('a marked step crosses, and remembers it for undo; the mark holds for that step only', async () => {
    const { commit, sync, run, stored, logged } = await twoLists();
    await run(() => {
      commit.allowCrossing('user-move');
      sync.tree.update('v', { listId: listId('main') });
      return { label: 'move' };
    });
    expect((await stored()).get('v')?.listId).toBe('main');
    expect(commit.latest('undo')?.crossing).toBe('user-move');
    await run(() => {
      sync.tree.update('v', { listId: listId('vault') });
    });
    expect(sync.tree.get('v')?.listId).toBe('main');
    expect(refusals(logged)).toHaveLength(1);
  });

  it('a save in the middle of a confirmed move: stored at once, still one step; without the mark nothing', async () => {
    const { commit, sync, run, stored } = await twoLists();
    const during: (string | undefined)[] = [];
    const listStored = async () => (await stored()).get('v')?.listId;
    const before = await listStored();
    await run(async () => {
      sync.tree.update('v', { listId: listId('main') });
      expect(await commit.saveConfirmedMove()).toBe(false);
      during.push(await listStored());
      commit.allowCrossing('confirmed-move');
      expect(await commit.saveConfirmedMove()).toBe(true);
      during.push(await listStored());
      return { label: 'move' };
    });
    expect(during).toEqual([before, 'main']);
    const step = commit.latest('undo');
    expect(step?.crossing).toBe('confirmed-move');
    expect(step?.previous.get('v')).toMatchObject({ listId: 'vault' });
    expect(await listStored()).toBe('main');
  });

  it('a save in the middle of a confirmed move after a failed save: what that one had is written too', async () => {
    const { commit, sync, run, stored, failSaves } = await twoLists();
    failSaves(1);
    await run(() => {
      sync.tree.insert(
        { id: 'n', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('main') },
        ROOT_ID,
      );
    });
    expect((await stored()).has('n')).toBe(false);
    let during = new Map<string, TreeNode>();
    await run(async () => {
      commit.allowCrossing('confirmed-move');
      sync.tree.move('vt', 'n');
      expect(await commit.saveConfirmedMove()).toBe(true);
      // What a start would find if the background stopped here.
      during = await stored();
    });
    expect(during.get('vt')?.parentId).toBe('n');
    expect(during.get('n')?.children).toEqual(['vt']);
    expect(during.get(ROOT_ID)?.children).toContain('n');
  });

  it('into the private windows (kept nowhere) is a crossing as well', async () => {
    const { sync, run, stored } = await twoLists();
    await run(() => {
      sync.tree.move('mt', 'v');
      sync.tree.update('m', { listId: PRIVATE_LIST });
    });
    expect(sync.tree.get('m')?.listId).toBe('main');
    expect((await stored()).has('m')).toBe(true);
    expect(sync.tree.get('mt')?.parentId).toBe('m');
  });

  it('a list made public or deleted just now still counts as private for what was in it', async () => {
    const { sync, run, kept, logged } = await twoLists();
    kept.now = new Set([PRIVATE_LIST]);
    await run(() => {
      sync.tree.update('v', { listId: listId('main') });
    });
    expect(sync.tree.get('v')?.listId).toBe('vault');
    expect(refusals(logged)).toHaveLength(1);
    // Once saved as public, moves between it and a normal list are plain moves.
    await run(() => {
      sync.tree.update('v', { listId: listId('main') });
    });
    expect(sync.tree.get('v')?.listId).toBe('main');
    expect(refusals(logged)).toHaveLength(1);
  });

  it('between two normal lists and within one, nothing is refused', async () => {
    const { sync, run, logged } = await twoLists(new Set([PRIVATE_LIST]));
    await run(() => {
      sync.tree.update('v', { listId: listId('main') });
      sync.tree.move('mt', 'v');
    });
    expect(sync.tree.get('v')?.listId).toBe('main');
    expect(refusals(logged)).toEqual([]);
  });
});

function savedTab(id: string): Omit<TabNode, 'parentId' | 'children'> {
  return {
    id,
    type: 'tab',
    chromeTabId: null,
    url: `https://example.com/${id}`,
    title: id,
    pinned: false,
    active: false,
  };
}

describe('Commit: a save that fails while an entry crosses into or out of the private windows', () => {
  /**
   * A saved window "w" in `from` with a tab below it that does not change itself, and a
   * window "m" in the main list, all saved. Then the confirmed move takes "w" into `to`, and
   * that save fails once; the next change's save goes through.
   */
  async function crossing(from: ListId, to: ListId) {
    const t = await setup();
    await t.run(() => {
      t.sync.tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: from, name: 'w' },
        ROOT_ID,
      );
      t.sync.tree.insert(savedTab('wt'), 'w');
      t.sync.tree.insert(
        { id: 'm', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN, name: 'm' },
        ROOT_ID,
      );
    });
    t.failSaves(1);
    await t.run(() => {
      t.commit.allowCrossing('confirmed-move');
      t.sync.tree.update('w', { listId: to });
    });
    await t.run(() => {
      t.sync.rename('m', 'm2');
    });
    return t;
  }
  const MAIN = listId('main');

  it('out of them: the retry stores what is below the entry too', async () => {
    const { stored, session, sync } = await crossing(PRIVATE_LIST, MAIN);
    expect(sync.tree.get('w')?.listId).toBe(MAIN);
    const nodes = await stored();
    expect(nodes.get('w')?.children).toEqual(['wt']);
    expect(nodes.get('wt')?.parentId).toBe('w');
    expect(nodes.get(ROOT_ID)?.children).toContain('w');
    // No longer kept in the session's memory: the database holds it now.
    expect(session.at(-1)!.map((node) => node.id)).toEqual([]);
  });

  it('into them: the retry takes what is below the entry out of the database too', async () => {
    const { stored, session, sync } = await crossing(MAIN, PRIVATE_LIST);
    expect(sync.tree.get('w')?.listId).toBe(PRIVATE_LIST);
    const nodes = await stored();
    expect(nodes.has('w')).toBe(false);
    expect(nodes.has('wt')).toBe(false);
    expect(nodes.get(ROOT_ID)?.children).not.toContain('w');
    expect(JSON.stringify([...nodes.values()])).not.toContain('example.com/wt');
    expect(session.at(-1)!.map((node) => node.id)).toEqual(['w', 'wt']);
  });
});

describe('Commit: saving fails', () => {
  it('keeps the changes, says so once, and writes them with the next change', async () => {
    const { sync, run, stored, notices, logged, saved } = await setup({ failSaves: 2 });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    expect(await stored()).toEqual(new Map());
    expect(
      notices().filter((n) => n.includes('QuotaExceededError') || n.includes('full')),
    ).toHaveLength(1);
    expect(logged.filter((entry) => entry.kind === 'save-error')).toHaveLength(2);
    // The sync hears of nothing that is not saved.
    expect(saved).toHaveLength(0);
    await run(() => {
      sync.syncWindow(window(2, [20]));
    });
    const nodes = await stored();
    // Everything of the three tasks, in one write.
    expect([...nodes.values()].filter((n) => n.type === 'tab')).toHaveLength(3);
    expect(nodes.get(ROOT_ID)!.children).toHaveLength(2);
    expect(notices()).toHaveLength(2);
    expect(saved).toHaveLength(1);
  });

  it('a history cleared meanwhile leaves the session too, though its first write failed', async () => {
    let failing = false;
    let inSession: StoredUndo | undefined;
    const { commit, sync, run, failSaves } = await setup({
      keepUndo: (steps) => {
        if (failing) return Promise.reject(new Error('QUOTA_BYTES quota exceeded'));
        inSession = steps;
        return Promise.resolve();
      },
    });
    await run(() => {
      sync.syncWindow(window(1, [10]));
      return { label: 'step' };
    });
    expect(inSession?.undo).toHaveLength(1);
    failing = true;
    commit.forgetSteps();
    await commit.settled();
    failing = false;
    expect(inSession?.undo).toHaveLength(1);
    // The disk is full: the steps go all the same with the next change.
    failSaves(1);
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    expect(inSession).toMatchObject({ undo: [], redo: [] });
  });

  it('a step is still a step when its save fails', async () => {
    const { commit, sync, run } = await setup({ failSaves: 1 });
    await run(() => {
      sync.syncWindow(window(1, [10]));
      return { label: 'step' };
    });
    expect(commit.latest('undo')?.label).toBe('step');
  });

  it('a step that cannot be built is dropped, its changes are saved and told all the same', async () => {
    const { commit, sync, run, stored, messages, logged } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      return { label: 'first' };
    });
    const first = commit.latest('undo')!;
    await run(() => {
      sync.undo(first.previous);
      commit.taken('undo', first);
      return { label: 'first', kind: 'undo' };
    });
    expect(commit.latest('redo')).toBeDefined();
    messages.length = 0;
    // Only the step takes an id from here.
    const id = vi.spyOn(crypto, 'randomUUID').mockImplementationOnce(() => {
      throw new Error('no step');
    });
    await run(() => {
      sync.syncWindow(window(2, [20]));
      return { label: 'second' };
    });
    id.mockRestore();
    expect([...(await stored()).values()].some((n) => n.type === 'tab')).toBe(true);
    expect([...(await stored()).keys()].sort()).toEqual(
      [...sync.tree.all()].map((node) => node.id).sort(),
    );
    expect(messages.some((m) => m.type === 'patch' && m.upserts.length > 0)).toBe(true);
    expect(logged.some((entry) => entry.kind === 'undo-step-error')).toBe(true);
    expect(commit.latest('undo')).toBeUndefined();
    // It stood on the state before this change.
    expect(commit.latest('redo')).toBeUndefined();
    await run(() => {
      sync.syncWindow(window(3, [30]));
      return { label: 'third' };
    });
    expect(commit.latest('undo')?.label).toBe('third');
  });

  it('steps that cannot forget a private window all go, the changes are saved', async () => {
    const { commit, sync, run, stored, logged } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
      sync.syncWindow(window(2, [20], true));
      return { label: 'step' };
    });
    expect(commit.latest('undo')?.privately).toBeDefined();
    const inner = commit as unknown as { withoutGone: () => unknown };
    vi.spyOn(inner, 'withoutGone').mockImplementationOnce(() => {
      throw new Error('cannot forget');
    });
    await run(() => {
      sync.syncWindow(window(3, [30]));
    });
    expect(logged.some((entry) => entry.kind === 'undo-step-error')).toBe(true);
    expect(commit.latest('undo')).toBeUndefined();
    const tabs = [...(await stored()).values()].filter((n) => n.type === 'tab');
    expect(tabs.map((n) => n.type === 'tab' && n.chromeTabId).sort()).toEqual([10, 30]);
  });

  it('a view that cannot be told loses no change: the step is saved all the same', async () => {
    const { sync, run, stored, commit } = await setup({ failBroadcasts: 1 });
    await run(() => {
      sync.syncWindow(window(1, [10]));
      return { label: 'step' };
    });
    // The database has what the tree has.
    expect([...(await stored()).keys()].sort()).toEqual(
      [...sync.tree.all()].map((node) => node.id).sort(),
    );
    expect(commit.latest('undo')?.label).toBe('step');
  });

  it('runs what waits for a save only once a save went through', async () => {
    // The first write fails, and so does its retry after the waiting task.
    const { commit, sync, run } = await setup({ failSaves: 2 });
    const marked: string[] = [];
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    await run(() => commit.whenSaved(() => void marked.push('seen')));
    expect(marked).toEqual([]);
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    expect(marked).toEqual(['seen']);
    // With nothing failing, at once.
    await run(() => commit.whenSaved(() => void marked.push('again')));
    expect(marked).toEqual(['seen', 'again']);
  });

  it('says whether a step waited for is in the database', async () => {
    // The first write fails, and so does the next one (still holding the first's changes).
    const { commit, sync } = await setup({ failSaves: 2 });
    const first = await commit.inQueueSaved(() => sync.syncWindow(window(1, [10])));
    expect(first.saved).toBe(false);
    // Nothing changed by this step, but what is unsaved from before is not in yet either.
    expect((await commit.inQueueSaved(() => 'nothing')).saved).toBe(false);
    expect(await commit.inQueueSaved(() => 'value')).toEqual({ value: 'value', saved: true });
  });

  it('with no view and no next change, tries again by itself and leaves a mark until then', async () => {
    const timers: { run: () => void; ms: number }[] = [];
    const { commit, sync, run, stored, marks } = await setup({ failSaves: 2, timers });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    // Marked where it outlasts the background, and said to a view that opens now.
    expect(marks).toEqual(['full']);
    expect(commit.failingNotice).toContain('full');
    expect(timers.map((t) => t.ms)).toEqual([SAVE_RETRY_MS]);
    // The retry fails as well: the next one waits longer.
    timers[0]!.run();
    await commit.settled();
    expect(timers.map((t) => t.ms)).toEqual([SAVE_RETRY_MS, SAVE_RETRY_MS * 2]);
    expect(await stored()).toEqual(new Map());
    // The third try works: everything is in, the mark goes, nothing more is tried.
    timers[1]!.run();
    await commit.settled();
    expect([...(await stored()).values()].filter((n) => n.type === 'tab')).toHaveLength(1);
    expect(marks).toEqual(['full', undefined]);
    expect(commit.failingNotice).toBeUndefined();
    expect(timers).toHaveLength(2);
  });

  it('a retry whose changes went in with a change meanwhile does nothing', async () => {
    const timers: { run: () => void; ms: number }[] = [];
    const { commit, sync, run, logged } = await setup({ failSaves: 1, timers });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    timers[0]!.run();
    await commit.settled();
    expect(logged.filter((entry) => entry.kind === 'save-error')).toHaveLength(1);
    expect(timers).toHaveLength(1);
  });

  it('makes no backup while saving fails', async () => {
    const { sync, run, backups } = await setup({ failSaves: 1 });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    expect(await backups()).toHaveLength(0);
  });
});

describe('Commit: the agreements with the sync records', () => {
  const home = listId('home');

  it('are saved with the step that brought them, also when nothing else changed', async () => {
    const { commit, sync, store } = await setup();
    const agreed = async () => (await store.loadMarks()).agreed.get(home);
    const step = await commit.inQueueSaved(() => {
      sync.syncWindow(window(1, [10]));
      commit.agree(home, 3);
    });
    expect([step.saved, await agreed()]).toEqual([true, 3]);
    expect((await commit.inQueueSaved(() => commit.agree(home, 4))).saved).toBe(true);
    expect([commit.agreedOf(home), await agreed()]).toEqual([4, 4]);
  });

  it('a step whose agreement is not in the database is not saved; a later write has it', async () => {
    const { commit, store, failSaves } = await setup();
    failSaves(1);
    expect((await commit.inQueueSaved(() => commit.agree(home, 1))).saved).toBe(false);
    expect((await store.loadMarks()).agreed.size).toBe(0);
    await commit.inQueueSaved(() => undefined);
    expect((await store.loadMarks()).agreed).toEqual(new Map([[home, 1]]));
  });
});

describe('Commit: backups when due', () => {
  it('makes the first backup with the first change, the next after the interval', async () => {
    const { sync, run, backups, clock } = await setup();
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    expect(await backups()).toHaveLength(1);
    clock.now += HOUR / 2;
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    expect(await backups()).toHaveLength(1);
    clock.now += HOUR / 2;
    await run(() => {
      sync.syncWindow(window(1, [10, 11, 12]));
    });
    expect(await backups()).toHaveLength(2);
  });

  it('a last backup made while the clock was ahead does not hold the next one back', async () => {
    const { sync, run, backups, clock } = await setup();
    clock.now += 365 * 24 * HOUR;
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    // The clock right again.
    clock.now -= 365 * 24 * HOUR;
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    expect(await backups()).toHaveLength(2);
  });

  it('makes no backup of an empty tree', async () => {
    const { commit, backups } = await setup();
    await commit.backup();
    expect(await backups()).toHaveLength(0);
  });

  it('after a failed backup, says so and tries again only after a while', async () => {
    const { sync, run, backups, clock, notices, logged } = await setup({ failBackups: 1 });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    expect(await backups()).toHaveLength(0);
    expect(notices()).toHaveLength(1);
    expect(logged.some((entry) => entry.kind === 'backup-error')).toBe(true);
    clock.now += BACKUP_RETRY_MS - 1;
    await run(() => {
      sync.syncWindow(window(1, [10, 11]));
    });
    expect(await backups()).toHaveLength(0);
    clock.now += 1;
    await run(() => {
      sync.syncWindow(window(1, [10, 11, 12]));
    });
    expect(await backups()).toHaveLength(1);
  });

  it('what follows a backup (the download folder) does not hold the queue', async () => {
    let release: () => void = () => undefined;
    const stalled = new Promise<void>((resolve) => (release = resolve));
    const { sync, run, stored, commit } = await setup({ afterBackup: () => stalled });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    // The next task ran and was saved although the download has not finished.
    await run(() => {
      sync.syncWindow(window(2, [20]));
    });
    expect((await stored()).has(sync.tree.childrenOf(ROOT_ID)[1]!.id)).toBe(true);
    release();
    await commit.afterBackupsDone();
  });

  it('a private list without its key here: said once, and nothing deleted on a backup without it', async () => {
    let missing = [listId('secret')];
    const { commit, sync, run, notices, backups } = await setup({ missing: () => missing });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    await commit.backup();
    expect(notices()).toEqual([texts.background.backupMissingLists(1)]);
    let deleted = false;
    await commit.afterPinnedBackup(() => (deleted = true));
    expect(deleted).toBe(false);
    expect(notices().at(-1)).toBe(
      texts.background.backupFailedNothingDeleted(texts.background.backupMissing(1)),
    );
    // Stored all the same: it holds the rest.
    expect((await backups()).length).toBeGreaterThanOrEqual(2);
    // The list the deletion is about may be missing.
    await expect(commit.backup({ pinned: true, without: listId('secret') })).resolves.toBeDefined();
    // Said once only, until it changes.
    expect(notices().filter((n) => n === texts.background.backupMissingLists(1))).toHaveLength(1);
    missing = [];
    await commit.afterPinnedBackup(() => (deleted = true));
    expect(deleted).toBe(true);
  });

  it('an empty tree is not stored, and that is told to the caller', async () => {
    const { commit, backups } = await setup();
    expect(await commit.backup()).toBeUndefined();
    expect(await backups()).toEqual([]);
  });

  it('deletes after a pinned backup, and not at all if that backup fails', async () => {
    // The automatic backup with the first change fails, and so does the one before deleting.
    const { commit, sync, run, store, notices } = await setup({ failBackups: 2 });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    const deleted: string[] = [];
    expect(await commit.afterPinnedBackup(() => deleted.push('first'))).toBeUndefined();
    expect(deleted).toEqual([]);
    expect(notices().at(-1)).toContain('Nothing was deleted');
    expect(await commit.afterPinnedBackup(() => deleted.push('second'))).toBe(1);
    expect(deleted).toEqual(['second']);
    const [info] = await store.listBackups();
    expect(info?.pinnedUntil).toBeDefined();
  });
});

describe('Commit: waiting for a step', () => {
  it('inQueue gives the step its result once saved, and makes a step with a label', async () => {
    const { commit, sync, stored } = await setup();
    const result = await commit.inQueue((tree) => {
      sync.syncWindow(window(1, [10]));
      return tree.childrenOf(ROOT_ID).length;
    }, 'joined');
    expect(result).toBe(1);
    await commit.settled();
    expect((await stored()).get(ROOT_ID)!.children).toHaveLength(1);
    expect(commit.latest('undo')?.label).toBe('joined');
  });

  it('inQueueAsync passes the error on', async () => {
    const { commit } = await setup();
    await expect(commit.inQueueAsync(() => Promise.reject(new Error('nope')))).rejects.toThrow(
      'nope',
    );
  });
});

describe('Commit: a task that holds the queue too long', () => {
  /** A timer run by hand: `fire` runs what still waits. */
  function handTimer() {
    const waiting: { run: () => void; ms: number; stopped: boolean }[] = [];
    const timer: Timer = (run, ms) => {
      const entry = { run, ms, stopped: false };
      waiting.push(entry);
      return () => {
        entry.stopped = true;
      };
    };
    const fire = () => {
      for (const entry of waiting.splice(0)) if (!entry.stopped) entry.run();
    };
    return { timer, waiting, fire };
  }

  it('is logged with times only, and again when it ends; a quick one is not', async () => {
    const { timer, waiting, fire } = handTimer();
    const { commit, sync, clock, logged, run } = await setup({ timer });
    await run(() => {
      sync.syncWindow(window(1, [10]));
    });
    expect(waiting).toEqual([expect.objectContaining({ ms: QUEUE_STUCK_MS, stopped: true })]);
    waiting.length = 0;
    let answer!: () => void;
    commit.enqueue(() => new Promise<void>((resolve) => (answer = resolve)));
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    fire();
    expect(logged).toContainEqual({ kind: 'queue-stuck', data: { ms: QUEUE_STUCK_MS } });
    clock.now += 60_000;
    answer();
    await commit.settled();
    expect(logged).toContainEqual({ kind: 'queue-moving', data: { ms: 60_000 } });
    expect(logged.filter((e) => e.kind.startsWith('queue-'))).toHaveLength(2);
  });

  it('a step waited for until saved is watched too', async () => {
    const { timer, waiting } = handTimer();
    const { commit } = await setup({ timer });
    await commit.inQueueSaved(() => undefined);
    await commit.settled();
    expect(waiting).toEqual([expect.objectContaining({ ms: QUEUE_STUCK_MS, stopped: true })]);
  });
});

describe('treeFromStore: the tree at the start', () => {
  const root = (children: string[]): TreeNode =>
    ({ id: ROOT_ID, type: 'root', parentId: null, children }) as TreeNode;
  const windowNode = (id: string, listId: ListId): TreeNode =>
    ({
      id,
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: null,
      createdAt: 0,
      listId,
    }) as TreeNode;

  it('puts the private list from the session back under the root', () => {
    const { tree, privateNodes, healed } = treeFromStore(
      [root(['w']), windowNode('w', listId('main'))],
      [windowNode('p', PRIVATE_LIST)],
    );
    expect(tree.root.children).toEqual(['w', 'p']);
    expect(privateNodes.map((n) => n.id)).toEqual(['p']);
    expect(healed).toBe(0);
  });

  it('a private node whose parent is gone stays in the private list', () => {
    const tab = {
      id: 't',
      type: 'tab',
      parentId: 'gone',
      children: [],
      chromeTabId: null,
      url: 'https://secret.example',
      title: 'Secret',
      pinned: false,
      active: false,
    } as TreeNode;
    const { tree, healed } = treeFromStore([root(['w']), windowNode('w', listId('main'))], [tab]);
    expect(healed).toBe(1);
    expect(listOf(tree.map, 't')).toBe(PRIVATE_LIST);
  });

  it('takes the stored node where the session has one of the same id', () => {
    const { tree, privateNodes } = treeFromStore(
      [root(['w']), windowNode('w', listId('main'))],
      [windowNode('w', PRIVATE_LIST)],
    );
    expect(privateNodes).toEqual([]);
    expect(tree.get('w')?.listId).toBe('main');
    expect(tree.root.children).toEqual(['w']);
  });

  it('keeps a node the root lost, reachable in the tree', () => {
    const { tree } = treeFromStore([root([]), windowNode('lost', listId('main'))], undefined);
    expect(tree.root.children).toContain('lost');
  });
});
