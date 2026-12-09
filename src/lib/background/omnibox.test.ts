import { describe, expect, it, vi } from 'vitest';
import { createBackup } from '../backup';
import { searchRequestSetting } from '../omnibox';
import type { TreeStore } from '../storage/db';
import { TestTree, listId } from '../tree/test-tree';
import { TreeSync } from '../tree/sync';
import { Tree } from '../tree/tree';
import { Commit } from './commit';
import { newState } from './context';
import type { ListsController } from './lists-controller';
import { omniboxHandlers } from './omnibox';

/** "Trip" open with an open tab, a saved tab, and a tab in a private list. */
function sampleSync() {
  const t = new TestTree();
  t.window('w1', { chromeWindowId: 1, name: 'Trip' });
  t.tab('a', 'w1', { title: 'Train to Rome', url: 'https://rail.example/rome', chromeTabId: 10 });
  t.tab('b', 'w1', { title: 'Hotel Rome', url: 'https://hotel.example/' });
  t.window('w2', { listId: listId('secret') });
  t.tab('c', 'w2', { title: 'Rome secret', url: 'https://x.example/' });
  t.window('w3', { name: 'Reading', locked: true, nextOnClose: 'order' });
  t.tab('r', 'w3', { title: 'Pasta', url: 'https://pasta.example/', pinned: true });
  t.tab('s', 'w3', { title: 'Pizza', url: 'https://pizza.example/' });
  return new TreeSync(Tree.fromNodes(t.nodes.values()));
}

/**
 * The background as it wakes: the start is the first task in the queue and has not loaded
 * the tree yet; `start(ok)` lets it finish (or fail, as when the database does not open).
 */
function wakingBackground(openWarning = 0) {
  const state = newState({ moveIntoSaved: 'open-moved', openWarning });
  const commit = new Commit({
    store: () => ({ save: async () => {} }) as unknown as TreeStore,
    sync: () => state.sync as TreeSync | undefined,
    broadcast: () => {},
    now: () => 0,
    log: () => {},
    backupData: async () => createBackup([]),
    backupsKept: () => 20,
    backupIntervalMs: () => 60 * 60 * 1000,
    // A task run before the start finished, or after it failed, may not reach the tree.
    onError: () => {},
  });
  let finish: (ok: boolean) => void = () => {};
  const started = new Promise<boolean>((resolve) => (finish = resolve));
  commit.enqueue(async () => {
    if (await started) state.sync = sampleSync();
  });
  const lists = { keptPrivate: (id: string) => id === 'secret' } as unknown as ListsController;
  const showTreeWindow = vi.fn(async () => undefined);
  const toTreeWindow = vi.fn();
  const actions = { activate: vi.fn(async () => {}), restore: vi.fn(async () => {}) };
  const handlers = omniboxHandlers(
    { state, lists, commit, showTreeWindow, toTreeWindow },
    actions,
    { markup: false },
  );
  return {
    handlers,
    actions,
    showTreeWindow,
    start: async (ok = true) => {
      finish(ok);
      await commit.settled();
    },
  };
}

describe('the address bar while the background wakes', () => {
  it('typing before the tree is loaded answers once it is, without private entries', async () => {
    const bg = wakingBackground();
    const suggest = vi.fn();
    bg.handlers.inputChanged('rome', suggest);
    expect(suggest).not.toHaveBeenCalled();
    await bg.start();
    expect(suggest).toHaveBeenCalledTimes(1);
    const shown = (suggest.mock.calls[0]![0] as { content: string }[]).map((s) => s.content);
    expect(shown).toHaveLength(2);
    expect(shown.join(' ')).not.toContain('secret');
  });

  it('a pick entered before the tree is loaded opens it once it is', async () => {
    const bg = wakingBackground();
    bg.handlers.inputEntered('Hotel Rome #tb:b');
    bg.handlers.inputEntered('Train to Rome #tb:a');
    expect(bg.actions.restore).not.toHaveBeenCalled();
    await bg.start();
    expect(bg.actions.restore).toHaveBeenCalledWith('b');
    expect(bg.actions.activate).toHaveBeenCalledWith('a');
  });

  it('if the tree did not load: no suggestions, and Enter shows the tree window', async () => {
    const bg = wakingBackground();
    const suggest = vi.fn();
    bg.handlers.inputChanged('rome', suggest);
    bg.handlers.inputEntered('Hotel Rome #tb:b');
    await bg.start(false);
    expect(suggest).toHaveBeenCalledWith([]);
    expect(bg.actions.restore).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(bg.showTreeWindow).toHaveBeenCalled());
    expect(await searchRequestSetting.getValue()).toMatchObject({ query: 'Hotel Rome #tb:b' });
  });

  it('a closed one-by-one window picked opens as opening it anywhere does', async () => {
    const bg = wakingBackground();
    await bg.start();
    bg.handlers.inputEntered('Reading #tb:w3');
    await vi.waitFor(() => expect(bg.actions.restore).toHaveBeenCalledWith('w3'));
    expect(bg.showTreeWindow).not.toHaveBeenCalled();
  });

  it('a window that would open more tabs than the warning allows is shown in the tree', async () => {
    const bg = wakingBackground(1);
    await bg.start();
    bg.handlers.inputEntered('Reading #tb:w3');
    // The pinned tab and the next tab: two, more than one.
    await vi.waitFor(() => expect(bg.showTreeWindow).toHaveBeenCalled());
    expect(bg.actions.restore).not.toHaveBeenCalled();
  });

  it('a private entry picked from an old suggestion is not opened', async () => {
    const bg = wakingBackground();
    await bg.start();
    bg.handlers.inputEntered('Rome secret #tb:c');
    await vi.waitFor(() => expect(bg.showTreeWindow).toHaveBeenCalled());
    expect(bg.actions.restore).not.toHaveBeenCalled();
  });
});
