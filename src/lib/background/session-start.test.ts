import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { TreeSync } from '../tree/sync';
import { Tree } from '../tree/tree';
import { MAIN_LIST, ROOT_ID, type TreeNode } from '../tree/types';
import { matchSession, type SessionStart, type SessionStartDeps } from './session-start';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

/**
 * A tree as the last session left it, loaded as the start loads it: a window still linked
 * to that session's ids.
 */
async function lastSession(t: Background): Promise<void> {
  t.commit.enqueue(() => {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: 5, createdAt: 0, listId: MAIN_LIST },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 'a',
        type: 'tab',
        chromeTabId: 50,
        url: 'https://example.com/a',
        title: 'a',
        pinned: false,
        active: true,
      },
      'w',
    );
    t.state.sync = new TreeSync(tree, t.lists.treeOptions());
  });
  await t.settle();
  expect(links(await t.store.loadNodes()).sort()).toEqual([5, 50]);
}

/** The session's marker as the browser keeps it, and what was stored when it was set. */
function marker(seen = false) {
  const state: { seen: boolean; storedWhenSet?: TreeNode[] } = { seen };
  return state;
}

/** Starts as the tracker does: in the queue, then waits until all is saved. */
async function start(
  t: Background,
  seen: ReturnType<typeof marker>,
  deps: Partial<SessionStartDeps> = {},
): Promise<SessionStart | Error> {
  const result = new Promise<SessionStart | Error>((resolve) => {
    t.commit.enqueue(async () => {
      await matchSession({
        commit: t.commit,
        sync: t.state.sync,
        sessionSeen: {
          get: () => Promise.resolve(seen.seen),
          set: async () => {
            seen.storedWhenSet ??= await t.store.loadNodes();
            seen.seen = true;
          },
        },
        allWindows: () => Promise.resolve([...t.browserModel.windows.values()]),
        log: () => undefined,
        backupFailed: () => undefined,
        matchFailed: () => undefined,
        ...deps,
      }).then(resolve, (error: unknown) => resolve(error as Error));
    });
  });
  const done = await result;
  await t.settle();
  return done;
}

/** The browser ids entries are linked to. */
const links = (nodes: Iterable<TreeNode>) =>
  [...nodes].flatMap((n) =>
    n.type === 'window' && n.chromeWindowId !== null
      ? [n.chromeWindowId]
      : n.type === 'tab' && n.chromeTabId !== null
        ? [n.chromeTabId]
        : [],
  );

describe('the start of a browser session', () => {
  it('counts as seen only once the matching is saved', async () => {
    const t = await testBackground();
    await lastSession(t);
    const seen = marker();
    const result = await start(t, seen);
    expect(result).toMatchObject({ newSession: true });
    expect(seen.seen).toBe(true);
    // When the marker was set, no stored entry still carried an id of the last session.
    expect(links(seen.storedWhenSet!)).toEqual([]);
  });

  it('names the windows matched with a window from before, not the new ones', async () => {
    const t = await testBackground();
    await lastSession(t);
    // The browser brought window w back (new ids), and opened an empty start window.
    t.browserModel.open(9, false);
    t.browserModel.addTab(9, 90, 'https://example.com/a');
    t.browserModel.open(10, false);
    t.browserModel.addTab(10, 100, 'chrome://newtab/');
    const result = await start(t, marker());
    expect(result).toMatchObject({ newSession: true, recognized: new Set([9]) });
    expect(links(t.state.sync.tree.all()).sort((a, b) => a - b)).toEqual([9, 10, 90, 100]);
  });

  it('a failed backup is said and does not stop the start', async () => {
    const t = await testBackground();
    await lastSession(t);
    vi.spyOn(t.commit, 'backup').mockRejectedValueOnce(new Error('quota'));
    const backupFailed = vi.fn();
    const seen = marker();
    await start(t, seen, { backupFailed });
    expect(backupFailed).toHaveBeenCalledOnce();
    expect(seen.seen).toBe(true);
    expect(links(t.state.sync.tree.all())).toEqual([]);
  });

  it('windows not readable: no id of the last session stays reachable, said, the session unseen', async () => {
    const t = await testBackground();
    await lastSession(t);
    const seen = marker();
    const matchFailed = vi.fn();
    const result = await start(t, seen, {
      allWindows: () => Promise.reject(new Error('no windows')),
      matchFailed,
    });
    expect(result).toMatchObject({ newSession: true, matched: false });
    expect(matchFailed).toHaveBeenCalledOnce();
    // Neither in the tree the handlers use nor in the database: the browser's small ids
    // would hit other tabs.
    expect(links(t.state.sync.tree.all())).toEqual([]);
    expect(links(await t.store.loadNodes())).toEqual([]);
    // Nothing deleted: the window and its tab are saved.
    expect([...t.state.sync.tree.all()].map((n) => n.id).sort()).toEqual(['a', 'root', 'w']);
    // The next start is a new session again and matches by address.
    expect(seen.seen).toBe(false);
  });

  it('not known whether the session was seen: taken as a new one', async () => {
    const t = await testBackground();
    await lastSession(t);
    const matchFailed = vi.fn();
    const result = await start(t, marker(), {
      sessionSeen: {
        get: () => Promise.reject(new Error('session storage')),
        set: () => Promise.resolve(),
      },
      matchFailed,
    });
    expect(result).toMatchObject({ matched: false });
    expect(matchFailed).toHaveBeenCalledOnce();
    expect(links(t.state.sync.tree.all())).toEqual([]);
  });

  it('woken in the same session, windows not readable: the links of this session stay', async () => {
    const t = await testBackground();
    await lastSession(t);
    const result = await start(t, marker(true), {
      allWindows: () => Promise.reject(new Error('no windows')),
    });
    expect(result).toMatchObject({ newSession: false, matched: false });
    expect(links(t.state.sync.tree.all()).sort()).toEqual([5, 50]);
  });

  it('woken within the same session, it neither backs up nor sets the marker again', async () => {
    const t = await testBackground();
    await lastSession(t);
    const backup = vi.spyOn(t.commit, 'backup');
    const seen = marker(true);
    const result = await start(t, seen);
    expect(result).toMatchObject({ newSession: false, linkedBefore: new Set([5]) });
    expect(backup).not.toHaveBeenCalled();
    expect(seen.storedWhenSet).toBeUndefined();
  });
});
