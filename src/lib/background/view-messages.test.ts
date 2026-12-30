/**
 * The views' requests through the real handlers, queue and database (see
 * `test-background.ts`): batches, importing with "replace", undo, the diagnostic file.
 */
import { openingTabs, opensWith } from '../tree/open-window';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { createBackup } from '../backup';
import { t as texts } from '../i18n';
import { ROOT_ID, type TabNode, type TreeNode, type WindowNode } from '../tree/types';
import { MAIN_LIST } from '../tree/types';
import { testBackground } from './test-background';
import { shortName } from '../undo-label';
import { listId } from '../tree/test-tree';

type Background = Awaited<ReturnType<typeof testBackground>>;

/** A saved window with tabs, straight into the tree and saved. */
async function savedWindow(t: Background, id: string, tabs: string[]): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert(
      { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST, name: id },
      ROOT_ID,
    );
    for (const tab of tabs) {
      tree.insert(
        {
          id: tab,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${tab}`,
          title: tab,
          pinned: false,
          active: false,
        },
        id,
      );
    }
  });
  await t.settle();
}

const ids = (t: Background) => [...t.state.sync.tree.all()].map((node) => node.id).sort();

afterEach(() => vi.restoreAllMocks());

describe('how a saved window counts by the tabs open when it closed', () => {
  it('the menu asks for the half rule; the start takes two pages at least', async () => {
    const t = await testBackground();
    await savedWindow(t, 'reading', ['r0', 'r1']);
    const adopt = vi.spyOn(t.state.sync, 'adoptOpenWindows');

    await t.fromView({ type: 'link-open-windows' });
    expect(adopt.mock.calls.at(-1)?.[2]).toEqual({ lastOpenRule: 'half' });

    t.startDeps.adopt(['reading']);
    expect(adopt.mock.calls.at(-1)?.[2]).toEqual({ lastOpenRule: 'two' });
  });
});

describe('linking open windows leaves the other windows as they are', () => {
  /** An open window with a tab per name, as the browser's events bring it; gives its entry. */
  async function openWindow(
    t: Awaited<ReturnType<typeof testBackground>>,
    windowId: number,
    names: string[],
  ) {
    t.browserModel.open(windowId, false);
    t.events.windowCreated({ id: windowId, incognito: false });
    names.forEach((name, i) =>
      t.events.tabCreated(
        t.browserModel.addTab(windowId, windowId * 10 + i, `https://example.com/${name}`),
      ),
    );
    await t.settle();
    const node = t.state.sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    return node!.id;
  }

  /** An open window to link with the saved one "reading". */
  async function toLink() {
    const t = await testBackground();
    await openWindow(t, 1, ['r0', 'r1']);
    // Saved only now, so that it is not taken over by itself.
    await savedWindow(t, 'reading', ['r0', 'r1']);
    return t;
  }

  it('a tab that has just changed its address keeps its entry, its note and what is below it', async () => {
    const t = await toLink();
    const other = await openWindow(t, 2, ['a', 'below']);
    const [entry, below] = t.state.sync.tree.require(other).children as [string, string];
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>(entry, { note: 'keep me' });
      t.state.sync.tree.move(below, entry);
    });
    await t.settle();
    // The browser is ahead: its event about the new address is still to come.
    t.browserModel.windows.get(2)!.tabs[0]!.url = 'https://example.com/b';

    await t.fromView({ type: 'link-open-windows' });

    expect(t.state.sync.tree.get('reading')).toMatchObject({ chromeWindowId: 1 });
    expect(t.state.sync.tree.require(other).children).toEqual([entry]);
    expect(t.state.sync.tree.get(entry)).toMatchObject({
      chromeTabId: 20,
      note: 'keep me',
      children: [below],
    });
    // Then the event comes: the entry goes along.
    t.events.tabUpdated(20, { url: 'https://example.com/b' }, t.browserModel.tab(20)!);
    await t.settle();
    expect(t.state.sync.tree.get(entry)).toMatchObject({
      chromeTabId: 20,
      url: 'https://example.com/b',
      note: 'keep me',
    });
  });

  it('a tab of the linked window that has just changed its address keeps its entry, too', async () => {
    const t = await toLink();
    t.browserModel.windows.get(1)!.tabs[0]!.url = 'https://example.com/b';

    await t.fromView({ type: 'link-open-windows' });

    const children = t.state.sync.tree.childrenOf('reading') as TabNode[];
    expect(children.map((n) => [n.id, n.chromeTabId, n.url])).toEqual([
      ['r0', 10, 'https://example.com/b'],
      ['r1', 11, 'https://example.com/r1'],
    ]);
  });

  it('a window that is just closing is finished on its own time, as its own step', async () => {
    const t = await toLink();
    const other = await openWindow(t, 2, ['a']);
    t.browserModel.windows.delete(2);
    t.commit.enqueue(() => t.state.sync.windowRemoved(2));

    await t.fromView({ type: 'link-open-windows' });

    expect(t.state.sync.tree.get('reading')).toMatchObject({ chromeWindowId: 1 });
    const node = t.state.sync.tree.require(other) as WindowNode;
    expect(node.closingSince).toBeDefined();
    expect(node.archivedAt).toBeUndefined();
  });
});

describe('the mark "Open at start"', () => {
  it('goes on windows and sections that can carry it, is one undo step, and comes off', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const mark = (id: string) => {
      const node = t.state.sync.tree.get(id);
      return node?.type === 'window' || node?.type === 'separator' ? node.openAtStart : 'none';
    };
    await t.fromView({ type: 'set-open-at-start', nodeIds: ['w1', 'a', 'gone'], on: true });
    expect([mark('w1'), mark('a')]).toEqual([true, 'none']);
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.withEntries(texts.contextMenu.openAtStart, 'w1', 0),
    );
    await t.fromView({ type: 'undo' });
    expect(mark('w1')).toBeUndefined();
    await t.fromView({ type: 'redo' });
    expect(mark('w1')).toBe(true);
    await t.fromView({ type: 'set-open-at-start', nodeIds: ['w1'], on: false });
    expect(mark('w1')).toBeUndefined();
    const off = texts.background.withEntries(texts.contextMenu.notOpenAtStart, 'w1', 0);
    expect(t.commit.latest('undo')?.label).toBe(off);
    // Nothing that can carry it: no step.
    await t.fromView({ type: 'set-open-at-start', nodeIds: ['a'], on: true });
    expect(t.commit.latest('undo')?.label).toBe(off);
  });
});

describe('"Open with the window"', () => {
  it('only where the mark counts; the reading mark moves on in the same step; undo and redo', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a', 'b', 'c']);
    await savedWindow(t, 'w2', ['x']);
    const tab = (id: string) => t.state.sync.tree.get(id) as TabNode;
    const mark = async (nodeIds: string[], on: boolean) =>
      t.fromView({ type: 'set-start-tab', nodeIds, on });
    await mark(['a'], true);
    expect(tab('a').startTab).toBeUndefined();
    await t.fromView({ type: 'set-next-on-close', nodeId: 'w1', mode: 'order' });
    await t.fromView({ type: 'queue', nodeIds: ['b'], move: 'next' });
    const before = t.commit.latest('undo');
    await mark(['w1', 'x', 'gone'], true);
    expect(t.commit.latest('undo')).toBe(before);

    await mark(['a', 'b', 'x'], true);
    const state = () =>
      ['a', 'b', 'c', 'x'].map((id) => [tab(id).startTab === true, tab(id).readingMark === true]);
    const marked = [
      [true, false],
      [true, false],
      [false, true],
      [false, false],
    ];
    expect(state()).toEqual(marked);
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.withEntries(texts.contextMenu.openWithWindow, 'a', 1),
    );
    await t.fromView({ type: 'undo' });
    expect(state()).toEqual([
      [false, false],
      [false, true],
      [false, false],
      [false, false],
    ]);
    await t.fromView({ type: 'redo' });
    expect(state()).toEqual(marked);
    await mark(['b'], false);
    expect(tab('b').startTab).toBeUndefined();
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.withEntries(texts.contextMenu.notOpenWithWindow, 'b', 0),
    );
  });

  it('on a pinned tab it changes nothing but the mark, and counts once it is unpinned', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a', 'b']);
    await t.fromView({ type: 'set-locked', nodeIds: ['w1'], locked: true });
    await t.fromView({ type: 'set-pinned', nodeId: 'b', pinned: true });
    const opening = () => {
      const plan = opensWith(t.state.sync.tree.map, 'w1');
      return plan?.kind === 'tabs' ? [plan.tabs, plan.pinned] : plan?.kind;
    };
    expect(opening()).toEqual([['b'], ['b']]);
    await t.fromView({ type: 'set-start-tab', nodeIds: ['b'], on: true });
    expect(t.state.sync.tree.get('b')).toMatchObject({ pinned: true, startTab: true });
    expect(opening()).toEqual([['b'], ['b']]);
    await t.fromView({ type: 'set-pinned', nodeId: 'b', pinned: false });
    expect(opening()).toEqual([['b'], []]);
  });

  it('stays with a tab moved into a window with neither mode, without effect there', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a', 'b']);
    await savedWindow(t, 'w2', ['x']);
    await t.fromView({ type: 'set-locked', nodeIds: ['w1'], locked: true });
    await t.fromView({ type: 'set-start-tab', nodeIds: ['a'], on: true });
    await t.fromView({ type: 'move', nodeId: 'a', targetId: 'w2', position: 'inside' });
    const a = () => t.state.sync.tree.get('a') as TabNode;
    expect(a()).toMatchObject({ parentId: 'w2', startTab: true });
    expect(opensWith(t.state.sync.tree.map, 'w2')).toEqual({ kind: 'whole' });
    await t.fromView({ type: 'undo' });
    expect(a()).toMatchObject({ parentId: 'w1', startTab: true });
    expect(openingTabs(opensWith(t.state.sync.tree.map, 'w1'))).toEqual(['a']);
  });
});

describe('marks on saved entries: a step only when something changed', () => {
  it('pin, lock, keep from the archive and favorite: on and off, each its label; none on nothing', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const label = () => t.commit.latest('undo')?.label;
    // A window is not pinned: no step.
    await t.fromView({ type: 'set-pinned', nodeId: 'w1', pinned: true });
    expect(label()).toBeUndefined();
    await t.fromView({ type: 'set-pinned', nodeId: 'a', pinned: true });
    expect((t.state.sync.tree.get('a') as TabNode).pinned).toBe(true);
    await t.fromView({ type: 'set-pinned', nodeId: 'a', pinned: false });
    expect(label()).toBe(texts.background.withEntries(texts.contextMenu.unpin, 'a', 0));
    await t.fromView({ type: 'set-locked', nodeIds: ['w1'], locked: true });
    await t.fromView({ type: 'set-locked', nodeIds: ['w1'], locked: false });
    expect(label()).toBe(texts.background.withEntries(texts.background.unlock, 'w1', 0));
    // Nothing left to change: no new step.
    await t.fromView({ type: 'set-locked', nodeIds: ['w1'], locked: false });
    await t.fromView({ type: 'keep-from-archive', nodeIds: ['w1'] });
    expect(label()).toBe(texts.background.withEntries(texts.background.unlock, 'w1', 0));
    await t.fromView({ type: 'set-favorite', nodeIds: ['a'], favorite: true });
    await t.fromView({ type: 'set-favorite', nodeIds: ['a'], favorite: false });
    expect(label()).toBe(texts.background.withEntries(texts.background.unmarkFavorite, 'a', 0));
  });
});

describe('the switch "Keep in the list"', () => {
  it('on and off of a selection, each one step undo takes back; none on nothing', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    await savedWindow(t, 'w2', ['b']);
    // Unnamed: a named window stays anyway.
    t.commit.enqueue(() => {
      for (const id of ['w1', 'w2']) t.state.sync.tree.update<WindowNode>(id, { name: undefined });
    });
    const label = () => t.commit.latest('undo')?.label;
    const kept = () =>
      ['w1', 'w2'].map((id) => (t.state.sync.tree.get(id) as WindowNode).keepInList);
    await t.fromView({ type: 'set-keep-in-list', nodeIds: ['w1', 'w2'], on: true });
    expect(kept()).toEqual([true, true]);
    // Unnamed windows have no name for the step.
    expect(label()).toBe(texts.contextMenu.keepFromArchive);
    await t.fromView({ type: 'set-keep-in-list', nodeIds: ['w1'], on: false });
    expect(kept()).toEqual([undefined, true]);
    expect(label()).toBe(texts.contextMenu.notKeepInList);
    // Nothing left to change: no new step.
    await t.fromView({ type: 'set-keep-in-list', nodeIds: ['w1'], on: false });
    expect(label()).toBe(texts.contextMenu.notKeepInList);
    await t.fromView({ type: 'undo' });
    expect(kept()).toEqual([true, true]);
    await t.fromView({ type: 'undo' });
    expect(kept()).toEqual([undefined, undefined]);
  });
});

describe('a batch from a view', () => {
  // Deleting a selection where one entry is gone by now (deleted on another device, or in
  // a second view): the rest is deleted, and the whole can still be undone.
  it('with an entry that is gone by now is still one step undo takes back', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    await savedWindow(t, 'w2', ['b']);
    await t.fromView({
      type: 'batch',
      label: 'Delete',
      messages: [
        { type: 'delete', nodeId: 'w1', withChildren: true },
        { type: 'delete', nodeId: 'gone', withChildren: true },
        { type: 'delete', nodeId: 'w2', withChildren: true },
      ],
    });
    expect(ids(t)).toEqual([ROOT_ID]);
    expect(t.commit.latest('undo')?.label).toBe('Delete');

    await t.fromView({ type: 'undo' });
    expect(ids(t)).toEqual(['a', 'b', ROOT_ID, 'w1', 'w2'].sort());
  });

  it('with a part that cannot be undone is no step', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    await t.fromView({
      type: 'batch',
      label: 'Mixed',
      messages: [
        { type: 'delete', nodeId: 'w1', withChildren: true },
        // Changes nothing and makes no step of its own.
        { type: 'set-collapsed', nodeId: 'w1', collapsed: true },
      ],
    });
    expect(t.commit.latest('undo')).toBeUndefined();
  });
});

describe('a paste from a view', () => {
  // The views clean what they paste; the background does not take their word for it.
  it('is checked again: unknown kinds are left out, depth bounded', async () => {
    const t = await testBackground();
    let deep: unknown = { kind: 'note', text: 'deepest', children: [] };
    for (let i = 0; i < 1000; i++) deep = { kind: 'note', text: `${i}`, children: [deep] };
    await t.fromView({
      type: 'paste',
      items: [
        { kind: 'note', text: 'kept', children: [] },
        { kind: 'constructor', text: 'left out', children: [] },
        deep,
      ] as never,
    });
    const texts = [...t.state.sync.tree.all()].flatMap((node) =>
      node.type === 'note' ? [node.text] : [],
    );
    expect(texts).toContain('kept');
    expect(texts).toContain('deepest');
    expect(texts).not.toContain('left out');
    expect(texts).toHaveLength(1 + 1001);
  });

  it('says how many lines of a list were left out, with what was pasted', async () => {
    const t = await testBackground();
    const tab = { kind: 'tab' as const, url: 'https://a.example/', text: 'A', children: [] };
    await t.fromView({ type: 'paste', items: [{ kind: 'window', children: [tab] }], skipped: 2 });
    await t.fromView({ type: 'paste', items: [tab] });
    const notices = t.views.flatMap((m) => (m.type === 'notice' ? [m.message] : []));
    expect(notices).toEqual([
      '2 entries pasted. Tab-Bat skips 2 lines it does not import (without an address or with a special address, for example).',
      // Without lines left out, as before (the lone tab gets a window of its own).
      '2 entries pasted.',
    ]);
  });
});

describe('importing with "replace"', () => {
  it('a file that cannot take the place of everything deletes nothing', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const empty = createBackup([{ id: ROOT_ID, type: 'root', parentId: null, children: [] }]);
    await t.fromView({ type: 'import', data: empty, replace: true });
    expect(ids(t)).toEqual(['a', ROOT_ID, 'w1'].sort());
    expect((await t.store.loadNodes()).map((node) => node.id).sort()).toEqual(
      ['a', ROOT_ID, 'w1'].sort(),
    );
    expect(t.views).toContainEqual({ type: 'notice', message: expect.any(String) as string });
  });

  it('a file with a private list nothing opens deletes nothing', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const other = await testBackground();
    await savedWindow(other, 'x', ['y']);
    const data = {
      ...createBackup(other.state.sync.tree.all()),
      sealed: [{ listId: listId('locked'), data: 'not to be opened' }],
    };
    await t.fromView({ type: 'import', data, replace: true });
    expect(ids(t)).toEqual(['a', ROOT_ID, 'w1'].sort());
  });

  it('a file that cannot be read deletes nothing', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    t.commit.enqueue(async () => {
      await t.actions.addFromBackup(() => Promise.reject(new Error('unreadable')), undefined, [], {
        replace: true,
      });
    });
    await t.settle();
    expect(ids(t)).toEqual(['a', ROOT_ID, 'w1'].sort());
  });

  it('a failure after everything was cleared puts everything back, in the same step', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const other = await testBackground();
    await savedWindow(other, 'x', ['y']);
    vi.spyOn(t.state.sync, 'keepArchiveSurplus').mockImplementationOnce(() => {
      throw new Error('broken');
    });
    await t.fromView({
      type: 'import',
      data: createBackup(other.state.sync.tree.all()),
      replace: true,
    });
    // Never saved empty, nothing of the file: as before, and said so.
    expect(ids(t)).toEqual(['a', ROOT_ID, 'w1'].sort());
    expect((await t.store.loadNodes()).map((node) => node.id).sort()).toEqual(
      ['a', ROOT_ID, 'w1'].sort(),
    );
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.replaceFailed('broken'),
    });
    // No step to undo: nothing changed.
    expect(t.commit.latest('undo')).toBeUndefined();
  });

  it('a sound file takes the place of everything', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const other = await testBackground();
    await savedWindow(other, 'x', ['y']);
    await t.fromView({
      type: 'import',
      data: createBackup(other.state.sync.tree.all()),
      replace: true,
    });
    const tabs = [...t.state.sync.tree.all()].filter((node) => node.type === 'tab');
    expect(tabs.map((node) => node.type === 'tab' && node.url)).toEqual(['https://example.com/y']);
  });
});

describe('starting over and "replace" when something fails', () => {
  /** The tree here, and a file to replace it with. */
  async function setup() {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const other = await testBackground();
    await savedWindow(other, 'x', ['y']);
    const replace = () =>
      t.fromView({
        type: 'import',
        data: createBackup(other.state.sync.tree.all()),
        replace: true,
      });
    const storedIds = async () => (await t.store.loadNodes()).map((node) => node.id).sort();
    const notices = () => t.views.flatMap((m) => (m.type === 'notice' ? [m.message] : []));
    return { t, replace, storedIds, notices };
  }
  const before = ['a', ROOT_ID, 'w1'].sort();

  // Was a bug: "Deleted." was said on the settings page all the same.
  it('the backup before fails: nothing is deleted, and the settings page gets the reason', async () => {
    const { t, replace, storedIds, notices } = await setup();
    vi.spyOn(t.store, 'addBackup').mockRejectedValue(new Error('disk full'));
    const answer = await t.actions.clearAllAsked();
    expect(answer).toEqual({
      ok: false,
      error: texts.background.backupFailedNothingDeleted('disk full'),
    });
    await replace();
    expect(ids(t)).toEqual(before);
    expect(await storedIds()).toEqual(before);
    expect(notices().slice(-2)).toEqual(
      Array(2).fill(texts.background.backupFailedNothingDeleted('disk full')),
    );
    expect(t.commit.latest('undo')).toBeUndefined();
  });

  // Was a bug: the tree was cleared, then the windows could not be read, and it stayed empty
  // with no step to take back.
  it('the browser’s windows cannot be read: the tree stays as it was', async () => {
    const { t, replace, storedIds } = await setup();
    const read = vi.spyOn(t.read, 'allWindows');
    read.mockRejectedValueOnce(new Error('no windows'));
    const answer = await t.actions.clearAllAsked();
    expect(answer).toEqual({
      ok: false,
      error: texts.background.clearFailed(texts.errors.unexpected('no windows')),
    });
    expect(ids(t)).toEqual(before);
    read.mockRejectedValueOnce(new Error('no windows'));
    await replace();
    expect(ids(t)).toEqual(before);
    expect(await storedIds()).toEqual(before);
    expect(t.commit.latest('undo')).toBeUndefined();
  });

  it('putting the open windows back into the tree fails: everything is put back', async () => {
    const { t, replace, storedIds } = await setup();
    const reconcile = vi.spyOn(t.state.sync, 'reconcile');
    for (const run of [() => t.actions.clearAllAsked(), replace]) {
      reconcile.mockImplementationOnce(() => {
        throw new Error('broken');
      });
      await run();
      expect(ids(t)).toEqual(before);
      expect(await storedIds()).toEqual(before);
    }
  });

  it('a step after the import fails: said as imported, with a step to undo', async () => {
    const { t, replace, notices } = await setup();
    vi.spyOn(t.state.sync, 'adoptOpenWindows').mockImplementationOnce(() => {
      throw new Error('broken');
    });
    vi.spyOn(t.lists, 'giveFirstListPlace').mockRejectedValueOnce(new Error('broken'));
    await replace();
    expect(notices().at(-1)).toContain('1 window');
    expect(t.commit.latest('undo')).toBeDefined();
    await t.fromView({ type: 'undo' });
    expect(ids(t)).toEqual(before);
  });

  it('starting over: answered once it is done, and undo brings everything back', async () => {
    const { t } = await setup();
    expect(await t.actions.clearAllAsked()).toEqual({ ok: true, value: null });
    await t.settle();
    expect(ids(t)).toEqual([ROOT_ID]);
    await t.fromView({ type: 'undo' });
    expect(ids(t)).toEqual(before);
  });
});

describe('back up now', () => {
  it('says "saved" only when something was stored', async () => {
    const t = await testBackground();
    await t.fromView({ type: 'backup-now' });
    expect(await t.store.listBackups()).toEqual([]);
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.backupNothing,
    });
    await savedWindow(t, 'w', ['a']);
    await t.fromView({ type: 'backup-now' });
    const count = (await t.store.listBackups()).length;
    expect(count).toBeGreaterThan(0);
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.backupSaved(count),
    });
  });
});

describe('undo', () => {
  // A step that fails while it is taken back stays on the list, to be tried again; it is
  // not lost with nothing taken back.
  it('keeps the step when taking it back fails in the tree', async () => {
    const errors: unknown[] = [];
    const t = await testBackground({ onError: (error) => errors.push(error) });
    await savedWindow(t, 'w1', ['a']);
    await t.fromView({ type: 'delete', nodeId: 'w1', withChildren: true });
    const step = t.commit.latest('undo');
    expect(step).toBeDefined();

    const undo = vi.spyOn(t.state.sync, 'undo').mockImplementationOnce(() => {
      throw new Error('broken');
    });
    await t.fromView({ type: 'undo' });
    expect(errors).toHaveLength(1);
    expect(t.commit.latest('undo')).toBe(step);
    expect(ids(t)).toEqual([ROOT_ID]);

    undo.mockRestore();
    // The browser part after it has nothing to open; reading the screens is not the point.
    vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
      Promise.resolve([])) as never);
    await t.fromView({ type: 'undo' });
    expect(ids(t)).toEqual(['a', ROOT_ID, 'w1'].sort());
    expect(t.commit.latest('undo')).toBeUndefined();
  });
});

describe('a private window of a saved list that opens privately', () => {
  // Such a window is kept like any other when it closes: saved after the grace, and no
  // longer linked to a browser window.
  it('is saved when it closes, and no longer linked', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const t = await testBackground({
        lists: [
          { id: MAIN_LIST, name: 'Main' },
          { id: listId('secret'), name: 'Secret', private: true, openPrivately: true },
        ],
      });
      t.browserModel.open(2, true);
      t.events.windowCreated({ id: 2, incognito: true });
      const tab = t.browserModel.addTab(2, 20, 'https://example.com/private');
      t.events.tabCreated(tab);
      await settleWithTimers(t);
      const node = windowNode(t, 2)!;
      t.commit.enqueue(() => void t.state.sync.tree.update(node.id, { listId: listId('secret') }));
      await settleWithTimers(t);

      t.browserModel.windows.delete(2);
      t.events.tabRemoved(20, { windowId: 2, isWindowClosing: true });
      t.events.windowRemoved(2);
      await settleWithTimers(t);
      await vi.advanceTimersByTimeAsync(5000);
      await settleWithTimers(t);

      const kept = t.state.sync.tree.get(node.id);
      expect(kept?.type === 'window' && kept.chromeWindowId).toBe(null);
      expect(kept?.type === 'window' && kept.closingSince).toBeUndefined();
      const tabs = t.state.sync.tree.descendantsOf(node.id);
      expect(tabs.map((n) => n.type === 'tab' && [n.url, n.chromeTabId])).toEqual([
        ['https://example.com/private', null],
      ]);
      // Stored, as the list is (sealed in the places, but kept on this device).
      expect((await t.store.loadNodes()).some((n) => n.id === node.id)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('updating a saved window from the private window it was opened as', () => {
  it('takes its tabs, and the log has the node and how many tabs, nothing of them', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a']);
    await t.fromView({
      type: 'private-update',
      nodeId: 'w',
      window: {
        id: 9,
        focused: false,
        tabs: [
          { id: 90, url: 'https://example.com/a', title: 'Secret A', active: true },
          { id: 91, url: 'https://example.com/b', title: 'Secret B', active: false },
        ],
      },
    });
    await t.settle();
    expect(t.state.sync.tree.descendantsOf('w')).toHaveLength(2);
    expect(t.logged.filter((entry) => entry.kind === 'private-update')).toEqual([
      { kind: 'private-update', data: { node: 'w', tabCount: 2 } },
    ]);
  });
});

describe('closing private windows from a view', () => {
  it('closes only a private window or tab, never a normal one a view names by mistake', async () => {
    const t = await testBackground();
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(1, 10, 'https://example.com/normal'));
    t.browserModel.open(2, true);
    t.events.windowCreated({ id: 2, incognito: true });
    t.events.tabCreated(t.browserModel.addTab(2, 20, 'https://example.com/private'));
    await t.settle();
    const windows = vi.spyOn(browser.windows, 'remove').mockResolvedValue(undefined);
    const tabs = vi.spyOn(browser.tabs, 'remove').mockResolvedValue(undefined);
    vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) =>
      Promise.resolve({ id, windowId: id === 10 ? 1 : 2 })) as never);

    await t.fromView({ type: 'private-close', windowId: 1 });
    await t.fromView({ type: 'private-close', tabId: 10 });
    expect(windows).not.toHaveBeenCalled();
    expect(tabs).not.toHaveBeenCalled();

    await t.fromView({ type: 'private-close', tabId: 20 });
    await t.fromView({ type: 'private-close', windowId: 2 });
    expect(tabs).toHaveBeenCalledWith(20);
    expect(windows).toHaveBeenCalledWith(2);
    windows.mockClear();
    await t.fromView({ type: 'private-close' });
    expect(windows.mock.calls).toEqual([[2]]);
  });
});

describe('opening one saved window loading all its tabs', () => {
  it('asks before many tabs as Enter does, and the request keeps how it opens', async () => {
    const t = await testBackground();
    t.state.openWarning = 2;
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    for (const id of [10, 11, 12]) {
      t.events.tabCreated(t.browserModel.addTab(1, id, `https://example.com/${id}`));
    }
    await t.settle();
    const windowNode = t.state.sync.nodeOfTab(10)!.parentId!;
    t.state.sync.rename(windowNode, 'Kept');
    t.state.sync.saveWindow(windowNode);
    t.state.sync.windowRemoved(1);
    t.state.sync.finishPendingClosings();
    for (const request of [
      { type: 'restore', nodeId: windowNode },
      { type: 'restore', nodeId: windowNode, unloaded: false },
    ] as const) {
      await t.fromView(request);
      expect(t.views).toContainEqual({ type: 'confirm-open', count: 3, request });
    }
  });
});

describe('how many tabs a window set to one by one only opens', () => {
  it('its pinned tabs and next tab when opened; none with "open all tabs"', async () => {
    const t = await testBackground();
    await savedWindow(t, 'reading', ['r0', 'r1', 'r2']);
    t.commit.enqueue(() => {
      const tree = t.state.sync.tree;
      tree.update<WindowNode>('reading', { locked: true, nextOnClose: 'order' });
      tree.update<TabNode>('r0', { pinned: true });
    });
    await t.settle();
    const count = t.viewMessages.tabsOpenedBy;
    expect(count({ type: 'restore', nodeId: 'reading' })).toBe(2);
    expect(count({ type: 'open-all-tabs', nodeId: 'reading' })).toBe(0);
    expect(
      count({ type: 'batch', label: '', messages: [{ type: 'restore', nodeId: 'reading' }] }),
    ).toBe(2);
  });
});

describe('the panel window and a random tab', () => {
  it('the panel window names no entry: nothing changes, nothing is told', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    const before = ids(t);
    const shown = t.views.length;
    await t.fromView({ type: 'panel-window', windowId: 7 });
    expect(ids(t)).toEqual(before);
    expect(t.views).toHaveLength(shown);
  });

  it('opens one saved tab of the window, and says so when none is left', async () => {
    const t = await testBackground();
    await savedWindow(t, 'reading', ['r0', 'r1']);
    vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
      Promise.resolve([])) as never);
    await t.fromView({ type: 'open-random-tab', nodeId: 'reading' });
    await t.settle();
    const live = ['r0', 'r1'].filter((id) => {
      const tab = t.state.sync.tree.get(id);
      return tab?.type === 'tab' && tab.chromeTabId !== null;
    });
    expect(live).toHaveLength(1);
    expect(t.views).not.toContainEqual({ type: 'notice', message: texts.background.nextTabNone });

    await savedWindow(t, 'empty', []);
    await t.fromView({ type: 'open-random-tab', nodeId: 'empty' });
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.nextTabNone });
  });
});

describe('unloading tabs', () => {
  it('unloads the tabs the tree names now, not the active one, and says how many', async () => {
    const t = await testBackground();
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    for (const id of [10, 11, 12, 13]) {
      t.events.tabCreated(t.browserModel.addTab(1, id, `https://example.com/${id}`));
    }
    await t.settle();
    const discard = vi
      .spyOn(browser.tabs, 'discard')
      .mockImplementation(((id: number) =>
        id === 13 ? Promise.reject(new Error('refused')) : Promise.resolve({ id })) as never);
    const windowNode = t.state.sync.nodeOfTab(10)!.parentId!;

    await t.fromView({ type: 'unload', nodeIds: [windowNode] });
    // 10 is the active tab; 13 the browser refuses.
    expect(discard.mock.calls).toEqual([[11], [12], [13]]);
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.tabsUnloaded(2, 1, 0),
    });

    discard.mockClear();
    await t.fromView({ type: 'unload', nodeIds: [t.state.sync.nodeOfTab(11)!.id], others: true });
    expect(discard.mock.calls).toEqual([[12], [13]]);
    // Gone meanwhile: nothing.
    discard.mockClear();
    await t.fromView({ type: 'unload', nodeIds: ['gone'] });
    expect(discard).not.toHaveBeenCalled();
  });

  it('follows a tab Chrome replaces to unload it at once: an update of the new tab first makes no second entry', async () => {
    const t = await testBackground();
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    for (const id of [10, 11]) {
      t.events.tabCreated(t.browserModel.addTab(1, id, `https://example.com/${id}`));
    }
    await t.settle();
    const entry = t.state.sync.nodeOfTab(11)!.id;
    vi.spyOn(browser.tabs, 'discard').mockImplementation(((id: number) => {
      // As Chrome: the tab goes, a new one with a new id takes its place, unloaded.
      const window = t.browserModel.windows.get(1)!;
      const index = window.tabs.findIndex((tab) => tab.id === id);
      window.tabs[index] = { ...window.tabs[index]!, id: 111 };
      return Promise.resolve({ ...t.browserModel.tab(111)!, discarded: true });
    }) as never);

    await t.fromView({ type: 'unload', nodeIds: [entry] });
    expect(t.state.sync.nodeOfTab(111)?.id).toBe(entry);
    // The browser's events come after: an update of the new tab, then the replacement.
    t.events.tabUpdated(111, { discarded: true }, t.browserModel.tab(111)!);
    vi.spyOn(browser.tabs, 'get').mockImplementation((() =>
      Promise.resolve(t.browserModel.tab(111)!)) as never);
    t.events.tabReplaced(111, 11);
    await t.settle();
    const tabs = [...t.state.sync.tree.all()].filter((node) => node.type === 'tab');
    expect(tabs.map((tab) => tab.type === 'tab' && [tab.id, tab.chromeTabId])).toEqual([
      [t.state.sync.nodeOfTab(10)!.id, 10],
      [entry, 111],
    ]);
  });

  it('the notice: how many, what the browser refused, and that sound stays', () => {
    expect(texts.background.tabsUnloaded(1, 0, 0)).toBe('1 tab unloaded.');
    expect(texts.background.tabsUnloaded(3, 2, 1)).toBe(
      '3 tabs unloaded. The browser did not unload 2 tabs. Tabs that play sound stay loaded.',
    );
    expect(texts.background.tabsUnloaded(0, 1, 0)).toBe(
      '0 tabs unloaded. The browser did not unload 1 tab.',
    );
  });
});

describe('the diagnostic file', () => {
  it('has none of the nodes of an open private window', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w1', ['a']);
    t.browserModel.open(2, true);
    t.events.windowCreated({ id: 2, incognito: true });
    const tab = t.browserModel.addTab(2, 20, 'https://secret.example/page');
    t.events.tabCreated(tab);
    await t.settle();
    const privateNode = windowNode(t, 2)!;
    expect(privateNode).toBeDefined();

    await t.fromView({ type: 'get-diagnostics' });
    const file = t.views.find((message) => message.type === 'diagnostics');
    expect(file?.type).toBe('diagnostics');
    if (file?.type !== 'diagnostics') return;
    const ids = file.data.tree.map((node) => node.id);
    expect(ids).toContain('w1');
    expect(ids).not.toContain(privateNode.id);
    for (const child of t.state.sync.tree.descendantsOf(privateNode.id)) {
      expect(ids).not.toContain(child.id);
    }
    expect(JSON.stringify(file.data.tree)).not.toContain('"chromeWindowId":2');
  });
});

function windowNode(t: Background, chromeWindowId: number): TreeNode | undefined {
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === chromeWindowId);
}

/** `settle` waits with `setTimeout`, which fake timers hold: they are run along. */
async function settleWithTimers(t: Background): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await vi.advanceTimersByTimeAsync(0);
    await t.commit.settled();
  }
}

describe('undo steps name their entries', () => {
  const latest = (t: Background) => t.commit.latest('undo')?.label;

  it('rename, by the new name; a note edited, by its first line', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a']);
    await t.fromView({ type: 'rename', nodeId: 'w', name: 'Holidays' });
    expect(latest(t)).toBe(texts.background.renamed('Holidays'));
    await t.fromView({
      type: 'insert',
      node: { id: 'n', type: 'note', text: 'Call Anna\nabout the trip' },
      parentId: 'w',
      index: 0,
    });
    expect(latest(t)).toBe(texts.background.noteInserted('Call Anna'));
    await t.fromView({ type: 'rename', nodeId: 'n', name: 'Call Ben' });
    expect(latest(t)).toBe(texts.background.noteEdited('Call Ben'));
    // An empty note and a separator have no name to give.
    await t.fromView({ type: 'insert', node: { id: 'e', type: 'note' }, parentId: 'w', index: 0 });
    expect(latest(t)).toBe(texts.background.insertNote);
  });

  it('a move and a copy of a selection: the first name and how many more', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b', 'c']);
    await savedWindow(t, 'x', ['d']);
    await t.fromView({
      type: 'batch',
      label: texts.tree.undoMove,
      step: 'moved',
      messages: ['a', 'b', 'c'].map((nodeId) => ({
        type: 'move' as const,
        nodeId,
        targetId: 'x',
        position: 'inside' as const,
      })),
    });
    expect(latest(t)).toBe(texts.background.moved('a', 2));
    expect(t.commit.latest('undo')?.labelLists).toEqual([MAIN_LIST]);
    await t.fromView({ type: 'copy', nodeId: 'd', targetId: 'w', position: 'inside' });
    expect(latest(t)).toBe(texts.background.copiedNamed('d', 0));
  });

  it('the first name is the first entry in the tree, also for a move after a target', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b', 'c']);
    await savedWindow(t, 'x', ['d']);
    // After a target the view sends the last one first: each pushes the earlier ones down.
    await t.fromView({
      type: 'batch',
      label: texts.tree.undoMove,
      step: 'moved',
      messages: ['c', 'b', 'a'].map((nodeId) => ({
        type: 'move' as const,
        nodeId,
        targetId: 'd',
        position: 'after' as const,
      })),
    });
    expect(t.state.sync.tree.get('x')?.children).toEqual(['d', 'a', 'b', 'c']);
    expect(latest(t)).toBe(texts.background.moved('a', 2));
  });

  it('one entry closed or deleted: cut short, said with its child tabs, unnamed ones not quoted', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b']);
    const long = `Long ${'title '.repeat(40)}`;
    await t.commit.inQueue((tree) => {
      tree.update<TabNode>('a', { title: long });
      tree.update<TabNode>('b', { title: '' });
    });
    await t.settle();
    // A window without a name: no placeholder in quotes.
    await t.fromView({ type: 'rename', nodeId: 'w', name: '' });
    expect(latest(t)).toBe(texts.background.rename);
    await t.fromView({ type: 'delete', nodeId: 'a', withChildren: true });
    expect(latest(t)).toBe(texts.background.deletedWithChildren(shortName(long), 0));
    expect(latest(t)!.length).toBeLessThan(long.length);
    // Without a name: the step as before, no empty quotes, no placeholder in quotes.
    await t.fromView({ type: 'delete', nodeId: 'b' });
    expect(latest(t)).toBe(texts.background.deleteStep);
  });

  it('several deleted with their child tabs say so', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b']);
    await t.fromView({
      type: 'batch',
      label: texts.tree.undoDeleted(2),
      step: 'deleted',
      messages: [
        { type: 'delete', nodeId: 'a', withChildren: true },
        { type: 'delete', nodeId: 'b', withChildren: true },
      ],
    });
    expect(latest(t)).toBe(texts.background.deletedWithChildren('a', 1));
  });

  it('deleted entries by their names before they went', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b']);
    await t.fromView({
      type: 'batch',
      label: texts.tree.undoDeleted(2),
      step: 'deleted',
      messages: [
        { type: 'delete', nodeId: 'a' },
        { type: 'delete', nodeId: 'b' },
      ],
    });
    expect(latest(t)).toBe(texts.background.deletedNamed('a', 1));
  });

  it('flattened and merged: by the entry the view says the step is about', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b']);
    await t.fromView({
      type: 'batch',
      label: texts.tree.undoFlatten,
      step: 'flattened',
      about: ['w'],
      messages: [{ type: 'move', nodeId: 'b', targetId: 'a', position: 'inside' }],
    });
    expect(latest(t)).toBe(texts.background.flattened('w'));
  });

  it('a step the background does not know, or no entry left: the view’s label', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b']);
    const move = (step: unknown, about?: unknown) =>
      t.fromView({
        type: 'batch',
        label: 'Several',
        ...({ step, about } as object),
        messages: [{ type: 'move', nodeId: 'a', targetId: 'b', position: 'after' }],
      } as never);
    await move('rename-everything');
    expect(latest(t)).toBe('Several');
    await move('flattened', ['gone', 5]);
    expect(latest(t)).toBe('Several');
  });

  it('pasted entries by what was pasted, not a window made around them', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a']);
    await t.fromView({
      type: 'paste',
      items: [
        { kind: 'tab', text: 'Recipes', url: 'https://example.com/r', children: [] },
        { kind: 'tab', url: 'https://example.com/s', children: [] },
      ],
      rowId: 'a',
      position: 'after',
    });
    expect(latest(t)).toBe(texts.background.pasted('Recipes', 1));
  });

  it('marks and settings by their menu entry, with the entries', async () => {
    const t = await testBackground();
    await savedWindow(t, 'w', ['a', 'b']);
    await t.fromView({ type: 'set-favorite', nodeIds: ['a', 'b'], favorite: true });
    expect(latest(t)).toBe(texts.background.withEntries(texts.background.markFavorite, 'a', 1));
    await t.fromView({ type: 'set-locked', nodeIds: ['w'], locked: true });
    expect(latest(t)).toBe(texts.background.withEntries(texts.background.lock, 'w', 0));
  });
});
