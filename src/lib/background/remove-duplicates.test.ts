/**
 * "Duplicate tabs" of the clean-up, through the real queue, lists and handlers: what goes is
 * worked out on the tree as it is then, after a backup, as one undo step; no next tab opens
 * for it, and nothing of the pages is logged.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { t as texts } from '../i18n';
import { findDuplicates, KEEP_NONE, type DuplicateFilter } from '../tree/duplicates';
import { type ListInfo } from '../tree/lists';
import { MAIN_LIST, ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { testBackground, type TestBackground } from './test-background';

const LISTS: ListInfo[] = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }];
const SAME = 'https://example.com/secret-page';

function addTab(t: TestBackground, id: NodeId, parent: NodeId, more: Partial<TabNode> = {}): void {
  t.state.sync.tree.insert(
    {
      id,
      type: 'tab',
      chromeTabId: null,
      url: SAME,
      title: 'Secret title',
      pinned: false,
      active: false,
      ...more,
    },
    parent,
  );
}

function addWindow(t: TestBackground, id: NodeId, more: Partial<WindowNode> = {}): void {
  t.state.sync.tree.insert(
    { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST, ...more },
    ROOT_ID,
  );
}

async function change(t: TestBackground, edit: () => void): Promise<void> {
  t.commit.enqueue(() => edit());
  await t.settle();
}

/** A background whose tree `fill` made. */
async function made(fill: (t: TestBackground) => void): Promise<TestBackground> {
  const t = await testBackground({ lists: LISTS });
  await change(t, () => fill(t));
  return t;
}

/** What the dialog sends for all that is found: keeping `keep`, or what is suggested. */
function request(t: TestBackground, keep?: NodeId, within?: DuplicateFilter) {
  const groups = findDuplicates(t.state.sync.tree.map, { withQuery: false, within });
  return {
    type: 'remove-duplicates' as const,
    withQuery: false,
    ...(within ? { within } : {}),
    keep: groups.map((g): [string, NodeId] => [g.key, keep ?? g.keep]),
    remove: groups.flatMap((g) =>
      g.tabs.filter((tab) => tab.id !== (keep ?? g.keep) && !tab.marked).map((tab) => tab.id),
    ),
  };
}

const children = (t: TestBackground, id: NodeId) => t.state.sync.tree.get(id)?.children;
const undoStep = (t: TestBackground) => t.commit.latest('undo')?.label;

describe('removing duplicates', () => {
  it('only within the window asked for; one undo brings all back', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      for (const id of ['a', 'b', 'c']) addTab(b, id, 'w');
      addWindow(b, 'v');
      for (const id of ['d', 'e']) addTab(b, id, 'v');
    });
    await t.fromView(request(t, 'b', { windowIds: ['w'], others: false }));
    expect(children(t, 'w')).toEqual(['b']);
    expect(children(t, 'v')).toEqual(['d', 'e']);
    expect(undoStep(t)).toBe(texts.dialogs.duplicatesUndo(2));
    await t.fromView({ type: 'undo' });
    expect(children(t, 'w')).toEqual(['a', 'b', 'c']);
  });

  it('what is below a removed tab moves up, also out of a tab group; notes stay', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      addTab(b, 'a', 'w');
      b.state.sync.tree.insert(
        { id: 'g', type: 'group', chromeGroupId: null, title: 'G', color: 'blue' },
        'w',
      );
      addTab(b, 'b', 'g');
      addTab(b, 'below', 'b', { url: 'https://example.com/below' });
      b.state.sync.tree.insert({ id: 'n', type: 'note', text: 'Note' }, 'b');
    });
    await t.fromView(request(t, 'a'));
    expect(t.state.sync.tree.get('b')).toBeUndefined();
    expect(children(t, 'g')).toEqual(['below', 'n']);
  });

  it('no next tab opens where the open one of a window worked tab by tab goes', async () => {
    const t = await testBackground({ lists: LISTS });
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(1, 10, SAME));
    await t.settle();
    const open = t.state.sync.nodeOfTab(10)!;
    const window = open.parentId!;
    await change(t, () => {
      t.state.sync.tree.update<WindowNode>(window, { nextOnClose: 'order' });
      addTab(t, 'next', window, { url: 'https://example.com/next' });
      addWindow(t, 'named', { name: 'Named' });
      addTab(t, 'saved', 'named');
    });
    const create = vi.spyOn(browser.tabs, 'create');
    await t.fromView(request(t, 'saved'));
    expect(t.state.sync.tree.get(open.id)).toBeUndefined();
    expect(create).not.toHaveBeenCalled();
    expect(t.state.sync.tree.get('next')).toMatchObject({ chromeTabId: null });
    create.mockRestore();
  });

  it('a copy that changed since it was shown stays, and that is said', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      for (const id of ['a', 'b', 'c', 'd']) addTab(b, id, 'w');
    });
    const shown = request(t, 'a');
    await change(t, () => {
      t.state.sync.tree.update<TabNode>('b', { url: 'https://example.com/moved-on' });
      t.state.sync.tree.update<TabNode>('c', { note: 'Read this' });
      addTab(t, 'e', 'w');
    });
    await t.fromView(shown);
    expect(children(t, 'w')).toEqual(['a', 'b', 'c', 'e']);
    expect(undoStep(t)).toBe(texts.dialogs.duplicatesUndo(1));
    expect(JSON.stringify(t.views)).toContain(texts.background.duplicatesStayed(2));
  });

  it('a copy deleted since is not said to stay', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      for (const id of ['a', 'b', 'c']) addTab(b, id, 'w');
    });
    const shown = request(t, 'a');
    await t.fromView({ type: 'delete', nodeId: 'b' });
    t.views.length = 0;
    await t.fromView(shown);
    expect(children(t, 'w')).toEqual(['a']);
    expect(t.views.filter((message) => message.type === 'notice')).toEqual([]);
  });

  it('nothing goes when the one to keep is gone by now', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      for (const id of ['a', 'b', 'c']) addTab(b, id, 'w');
    });
    const shown = request(t, 'a');
    await t.fromView({ type: 'delete', nodeId: 'a' });
    const before = undoStep(t);
    await t.fromView(shown);
    expect(children(t, 'w')).toEqual(['b', 'c']);
    expect(undoStep(t)).toBe(before);
  });

  it('a pinned tab, a locked window: as with deleting; "Open with the window" stays', async () => {
    const t = await made((b) => {
      addWindow(b, 'w', { locked: true });
      addTab(b, 'a', 'w', { startTab: true });
      addTab(b, 'b', 'w', { pinned: true });
      addTab(b, 'c', 'w');
    });
    await t.fromView({ ...request(t, KEEP_NONE), remove: ['a', 'b', 'c'] });
    expect(children(t, 'w')).toEqual(['a']);
  });

  it('without a backup nothing goes', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      for (const id of ['a', 'b']) addTab(b, id, 'w');
    });
    const backup = vi.spyOn(t.commit, 'backup').mockRejectedValue(new Error('full'));
    await t.fromView(request(t, 'a'));
    expect(children(t, 'w')).toEqual(['a', 'b']);
    backup.mockRestore();
  });

  it('a request with a broken filter does nothing at all', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      for (const id of ['a', 'b']) addTab(b, id, 'w');
    });
    await t.fromView({ ...request(t, 'a'), within: { windowIds: [1] } } as never);
    expect(children(t, 'w')).toEqual(['a', 'b']);
  });

  it('logs counts only: no address, no title', async () => {
    const t = await made((b) => {
      addWindow(b, 'w');
      for (const id of ['a', 'b']) addTab(b, id, 'w');
    });
    await t.fromView(request(t, 'a'));
    const log = JSON.stringify(t.logged);
    expect(log).toContain('remove-duplicates');
    expect(log).not.toContain('secret');
    expect(log).not.toContain('Secret');
  });
});
