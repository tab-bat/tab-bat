/**
 * Several steps taken back at once from the history, through the real queue, lists and
 * handlers (see `test-background.ts`): each a step of its own on the other list, one notice
 * for all, and each step asked about as it would be alone.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t as texts } from '../i18n';
import type { ToViewMessage } from '../messages';
import type { ListInfo } from '../tree/lists';
import { listOf } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId, type WindowNode } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];

afterEach(() => vi.restoreAllMocks());

/** A saved window with one tab, straight into the tree and saved (no step). */
async function savedWindow(t: Background, id: NodeId, listId: ListId): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
    tree.insert(
      {
        id: `${id}-tab`,
        type: 'tab',
        chromeTabId: null,
        url: `https://example.com/${id}`,
        title: id,
        pinned: false,
        active: false,
      },
      id,
    );
  });
  await t.settle();
}

const nameOf = (t: Background, id: NodeId) =>
  (t.state.sync.tree.get(id) as WindowNode | undefined)?.name;
const notices = (t: Background) =>
  t.views.flatMap((m: ToViewMessage) => (m.type === 'notice' ? [m] : []));
/** The id of a step as the views know it: 0 for the one taken next. */
const stepId = (t: Background, kind: 'undo' | 'redo', at: number) =>
  t.commit.undoState()[kind][at]!.id;
const labels = (t: Background) => {
  const state = t.commit.undoState();
  return { undo: state.undo.map((s) => s.label), redo: state.redo.map((s) => s.label) };
};

/** A saved window renamed three times: three steps. */
async function renamedThrice(): Promise<Background> {
  const t = await testBackground({ lists: LISTS });
  await savedWindow(t, 'w', MAIN_LIST);
  for (const name of ['one', 'two', 'three']) {
    await t.fromView({ type: 'rename', nodeId: 'w', name });
  }
  return t;
}

describe('the history: several steps at once', () => {
  it('tells the views each step with its label and time, the next one first', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const t = await renamedThrice();
    const state = t.commit.undoState();
    expect(state.undo).toHaveLength(3);
    expect(state.undo.every((step) => step.at === 1_000_000)).toBe(true);
    expect(state.redo).toEqual([]);
    // Labels, times and ids of the steps only: nothing of the entries themselves.
    expect(Object.keys(state.undo[0]!).sort()).toEqual(['at', 'id', 'label']);
  });

  it('undo of two steps: each on the redo list, one notice', async () => {
    const t = await renamedThrice();
    t.views.length = 0;
    await t.fromView({ type: 'undo', through: stepId(t, 'undo', 1) });
    expect(nameOf(t, 'w')).toBe('one');
    expect(labels(t).undo).toHaveLength(1);
    expect(labels(t).redo).toHaveLength(2);
    expect(notices(t).map((n) => n.message)).toEqual([texts.background.undoneSteps(2)]);

    // Redo of one, then the other: each step stayed a step of its own.
    await t.fromView({ type: 'redo' });
    expect(nameOf(t, 'w')).toBe('two');
    await t.fromView({ type: 'redo' });
    expect(nameOf(t, 'w')).toBe('three');
    expect(labels(t).redo).toEqual([]);
  });

  it('undo of all of them, and redo of several at once', async () => {
    const t = await renamedThrice();
    await t.fromView({ type: 'undo', through: stepId(t, 'undo', 2) });
    expect(nameOf(t, 'w')).toBeUndefined();
    expect(labels(t).undo).toEqual([]);
    t.views.length = 0;
    await t.fromView({ type: 'redo', through: stepId(t, 'redo', 1) });
    expect(nameOf(t, 'w')).toBe('two');
    expect(notices(t).map((n) => n.message)).toEqual([texts.background.redoneSteps(2)]);
  });

  it('the step meant is gone, or was never there: nothing is taken back, and that is said', async () => {
    const t = await renamedThrice();
    const gone = stepId(t, 'undo', 2);
    await t.fromView({ type: 'undo', through: gone });
    t.views.length = 0;
    for (const through of [gone, 'made-up', 3 as unknown as string]) {
      await t.fromView({ type: 'undo', through });
      await t.fromView({ type: 'redo', through });
    }
    expect(nameOf(t, 'w')).toBeUndefined();
    expect(labels(t).redo).toHaveLength(3);
    expect(new Set(notices(t).map((n) => n.message))).toEqual(
      new Set([texts.background.stepGone('undo'), texts.background.stepGone('redo')]),
    );
  });

  it('stops before a step that would leave a private list not agreed to, and says so', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w'], listId: VAULT });
    await t.fromView({ type: 'rename', nodeId: 'w', name: 'renamed' });
    expect(t.commit.undoState().undo.map((s) => s.leaves)).toEqual([undefined, [VAULT]]);
    t.views.length = 0;

    await t.fromView({ type: 'undo', through: stepId(t, 'undo', 1) });
    // The rename went back; the move stays, asked on its own.
    expect(nameOf(t, 'w')).toBeUndefined();
    expect(listOf(t.state.sync.tree.map, 'w')).toBe(VAULT);
    expect(labels(t).undo).toHaveLength(1);
    expect(notices(t).map((n) => n.message)).toEqual([
      `${texts.background.undone(texts.background.renamed('renamed'))} ${texts.background.stoppedAtPrivate('undo')}`,
    ]);

    // With the yes for the list, it goes.
    await t.fromView({ type: 'undo', through: stepId(t, 'undo', 0), leave: [VAULT] });
    expect(listOf(t.state.sync.tree.map, 'w')).toBe(MAIN_LIST);
  });

  it('with the yes for the lists named, every step up to the one clicked', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w'], listId: VAULT });
    await t.fromView({ type: 'rename', nodeId: 'w', name: 'renamed' });
    await t.fromView({ type: 'undo', through: stepId(t, 'undo', 1), leave: [VAULT] });
    expect(nameOf(t, 'w')).toBeUndefined();
    expect(listOf(t.state.sync.tree.map, 'w')).toBe(MAIN_LIST);
    expect(labels(t).redo).toHaveLength(2);
  });

  it('undo and redo inside a batch are left out: a step of their own only', async () => {
    const t = await renamedThrice();
    await t.fromView({
      type: 'batch',
      label: 'Batch',
      messages: [{ type: 'undo', through: stepId(t, 'undo', 1) }],
    });
    expect(nameOf(t, 'w')).toBe('three');
    expect(labels(t).undo).toHaveLength(3);
  });
});
