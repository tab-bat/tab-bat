import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
} from '../tree/types';
import type { UndoStep } from './commit';
import { persisted, testBackground } from './test-background';
import { undoForSession, undoFromSession, UNDO_SESSION_KEY } from './undo-session';

const VAULT = listId('vault');
const WORK = listId('work');

const note = (id: NodeId, text: string): TreeNode => ({
  id,
  type: 'note',
  text,
  parentId: 'w',
  children: [],
});

/** A step that changed a note in a list. */
function step(label: string, list: ListId = MAIN_LIST, extra: Partial<UndoStep> = {}): UndoStep {
  return {
    id: `step-${label}`,
    label,
    at: 1_000,
    previous: new Map([[`n-${label}`, note(`n-${label}`, 'before')]]),
    lists: new Map([[`n-${label}`, list]]),
    listsAfter: new Map([[`n-${label}`, list]]),
    nodesAfter: new Map([[`n-${label}`, note(`n-${label}`, 'after')]]),
    ...extra,
  };
}

const isVault = (id: ListId) => id === VAULT;
const labels = (steps: readonly UndoStep[]) => steps.map((s) => s.label);
const roundTrip = (value: unknown, usable: (id: ListId) => boolean = () => true) =>
  undoFromSession(JSON.parse(JSON.stringify(value)), usable, 30);

describe('the undo steps in the session’s memory', () => {
  it('go there and come back as they were', () => {
    const steps = [
      step('a'),
      step('b', MAIN_LIST, {
        reopen: ['x'],
        close: ['y'],
        moveBack: ['z'],
        opened: ['w'],
        front: 'z',
        back: 'z',
      }),
      step('restore', MAIN_LIST, { restored: [WORK] }),
    ];
    const back = roundTrip(undoForSession(steps, [step('r')], isVault));
    expect(back.undo).toEqual(steps);
    expect(labels(back.redo)).toEqual(['r']);
  });

  it('never a step of a private list, nor any step older than it', () => {
    const stored = undoForSession([step('a'), step('b', VAULT), step('c')], [], isVault);
    expect(stored.undo.map((s) => s.label)).toEqual(['c']);
    expect(JSON.stringify(stored)).not.toContain('n-b');
    // Also when the entry went into a private list by the step, or left one.
    const into = step('d', MAIN_LIST, { listsAfter: new Map([['n-d', VAULT]]) });
    expect(undoForSession([into], [], isVault).undo).toEqual([]);
    // Also when it only restored one.
    const restored = step('f', MAIN_LIST, { restored: [VAULT] });
    expect(undoForSession([restored], [], isVault).undo).toEqual([]);
    const crossed = step('e', MAIN_LIST, { crossing: 'user-move' });
    expect(undoForSession([crossed], [], isVault).undo).toEqual([]);
  });

  it('never a step whose label names an entry of a private list, nor any older one', () => {
    // A copy out of a private list changes only entries of the normal one, but names one.
    const named = step('Copied “Secret plans”', MAIN_LIST, { labelLists: [VAULT] });
    const stored = undoForSession([step('a'), named, step('c')], [named], isVault);
    expect(labels(stored.undo as unknown as UndoStep[])).toEqual(['c']);
    expect(stored.redo).toEqual([]);
    expect(JSON.stringify(stored)).not.toContain('Secret plans');
    // Naming entries of normal lists only: stored, with their lists.
    const normal = step('Moved “Work”', MAIN_LIST, { labelLists: [MAIN_LIST, WORK] });
    expect(roundTrip(undoForSession([normal], [], isVault)).undo).toEqual([normal]);
  });

  it('a stored step naming an entry of a list not usable now goes, with every older one', () => {
    const named = step('b', MAIN_LIST, { labelLists: [WORK] });
    const stored = undoForSession([step('a'), named, step('c')], [], isVault);
    expect(labels(roundTrip(stored, (id) => id !== WORK).undo)).toEqual(['c']);
    // Lists that are no list ids: not a step Tab-Bat wrote.
    const odd = JSON.parse(JSON.stringify(stored)) as typeof stored;
    (odd.undo[2] as { labelLists?: unknown }).labelLists = ['not a list'];
    expect(roundTrip(odd).undo).toEqual([]);
  });

  it('the newest steps up to a size', () => {
    const big = (label: string) =>
      step(label, MAIN_LIST, {
        previous: new Map([[`n-${label}`, note(`n-${label}`, 'x'.repeat(1000))]]),
      });
    const stored = undoForSession([big('a'), big('b'), big('c')], [big('r')], isVault, 2570);
    expect(stored.undo.map((s) => s.label)).toEqual(['b', 'c']);
    expect(stored.redo).toEqual([]);
  });

  it('what does not fit, and everything older, is left out', () => {
    const stored = undoForSession([step('a'), step('b'), step('c')], [], isVault);
    const broken = structuredClone(stored);
    broken.undo[1]!.previous = [['n-b', { id: 'other', type: 'note' } as unknown as TreeNode]];
    expect(labels(roundTrip(broken).undo)).toEqual(['c']);
    for (const value of [undefined, null, 'x', [], { v: 2, undo: [] }, { v: 1, undo: 'x' }]) {
      expect(undoFromSession(value, () => true, 30)).toEqual({ undo: [], redo: [] });
    }
    const odd = { v: 1, undo: [{ ...stored.undo[0], label: 5 }], redo: [{ lists: [[1, 'x']] }] };
    expect(roundTrip(odd)).toEqual({ undo: [], redo: [] });
    // A time Tab-Bat did not write: the history could not say when.
    for (const at of [undefined, -1, 1.5, 'now', Number.MAX_VALUE]) {
      expect(roundTrip({ v: 1, undo: [{ ...stored.undo[0], at }], redo: [] })).toEqual({
        undo: [],
        redo: [],
      });
    }
  });

  it('a step that names a list not usable here now goes, with every older one', () => {
    const stored = undoForSession([step('a'), step('b', WORK), step('c')], [], isVault);
    expect(labels(roundTrip(stored, (id) => id !== WORK).undo)).toEqual(['c']);
  });

  it('also a step whose entries only went into such a list, or only came out of it', () => {
    // Redo would put the entries into the list that is gone, undo back into it.
    const into = step('into', MAIN_LIST, { listsAfter: new Map([['n-into', WORK]]) });
    const outOf = step('out', WORK, { listsAfter: new Map([['n-out', MAIN_LIST]]) });
    const notWork = (id: ListId) => id !== WORK;
    for (const crossing of [into, outOf]) {
      const stored = undoForSession([step('a'), crossing, step('c')], [crossing], isVault);
      expect(stored.undo).toHaveLength(3);
      expect(labels(roundTrip(stored).undo)).toEqual(['a', crossing.label, 'c']);
      const back = roundTrip(stored, notWork);
      expect(labels(back.undo)).toEqual(['c']);
      expect(back.redo).toEqual([]);
    }
  });

  it('a stored step holds each node under its own id, or it is no step', () => {
    const stored = undoForSession([step('a'), step('b')], [], isVault);
    expect(labels(roundTrip(stored).undo)).toEqual(['a', 'b']);
    // The node kept for "n-b" says it is another one: undo would write it over that id.
    for (const field of ['previous', 'nodesAfter'] as const) {
      const odd = JSON.parse(JSON.stringify(stored)) as typeof stored;
      (odd.undo[1]![field][0]![1] as { id: string }).id = 'n-a';
      expect(roundTrip(odd)).toEqual({ undo: [], redo: [] });
    }
  });

  it('no more steps than asked for, the newest', () => {
    const stored = undoForSession([step('a'), step('b'), step('c')], [], isVault);
    expect(labels(undoFromSession(stored, () => true, 2).undo)).toEqual(['b', 'c']);
  });
});

const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];

/** A saved window with one tab in a list, straight into the tree and saved. */
async function savedWindow(
  t: Awaited<ReturnType<typeof testBackground>>,
  id: NodeId,
  listId: ListId,
) {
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

describe('undo after the background slept', () => {
  it('a deleted entry comes back with undo after a restart, and redo works on', async () => {
    const kept = persisted('undo-session', LISTS);
    const before = await testBackground({ persisted: kept });
    await savedWindow(before, 'w', MAIN_LIST);
    await before.fromView({ type: 'delete', nodeId: 'w-tab' });
    expect(before.state.sync.tree.get('w-tab')).toBeUndefined();

    const after = await testBackground({ persisted: kept });
    expect(after.views).toContainEqual(expect.objectContaining({ type: 'undo-state' }));
    await after.fromView({ type: 'undo' });
    expect(after.state.sync.tree.get('w-tab')).toMatchObject({ parentId: 'w' });

    const again = await testBackground({ persisted: kept });
    await again.fromView({ type: 'redo' });
    expect(again.state.sync.tree.get('w-tab')).toBeUndefined();
  });

  it('a step of a private list stays in memory only, and stops the older ones', async () => {
    const kept = persisted('undo-session-private', LISTS);
    const before = await testBackground({ persisted: kept });
    await savedWindow(before, 'm', MAIN_LIST);
    await savedWindow(before, 'v', VAULT);
    await before.fromView({ type: 'rename', nodeId: 'm', name: 'Older' });
    await before.fromView({ type: 'rename', nodeId: 'v', name: 'Secret plans' });
    expect(JSON.stringify(kept.session[UNDO_SESSION_KEY])).not.toContain('Secret plans');
    expect(before.commit.latest('undo')?.label).toBeDefined();

    const after = await testBackground({ persisted: kept });
    expect(after.commit.latest('undo')).toBeUndefined();
  });

  // Was a bug, fixed in 0.48.19: a step's entries "after" were taken from everything the
  // save held, also what an earlier, failed save had left unsaved. A change in a private
  // list that failed to save went into the session's memory with the next step of a normal
  // list.
  it('a step after a failed save of a private list carries nothing of that list', async () => {
    const kept = persisted('undo-session-unsaved', LISTS);
    const t = await testBackground({ persisted: kept, onError: () => undefined });
    await savedWindow(t, 'm', MAIN_LIST);
    await savedWindow(t, 'v', VAULT);
    const save = vi.spyOn(t.store, 'save').mockRejectedValueOnce(new Error('quota'));
    await t.fromView({ type: 'rename', nodeId: 'v', name: 'Secret plans' });
    await t.settle();
    expect(save).toHaveBeenCalled();
    await t.fromView({ type: 'rename', nodeId: 'm', name: 'Newer' });
    await t.settle();
    const stored = JSON.stringify(kept.session[UNDO_SESSION_KEY]);
    expect(stored).toContain('Newer');
    expect(stored).not.toContain('Secret plans');
    // The private change is saved by then, with the later one.
    expect((await t.store.loadNodes()).find((n) => n.id === 'v')).toMatchObject({
      name: 'Secret plans',
    });
    save.mockRestore();
  });

  it('a list made private since: its steps leave the session’s memory', async () => {
    const lists: ListInfo[] = [...LISTS, { id: WORK, name: 'Work', archiveSize: 50 }];
    const kept = persisted('undo-session-made-private', lists);
    const t = await testBackground({ persisted: kept });
    await savedWindow(t, 'w', WORK);
    await t.fromView({ type: 'rename', nodeId: 'w', name: 'Soon private' });
    expect(JSON.stringify(kept.session[UNDO_SESSION_KEY])).toContain('Soon private');
    await t.lists.editLists((now) => now.map((l) => (l.id === WORK ? { ...l, private: true } : l)));
    t.commit.enqueue(() => undefined);
    await t.settle();
    expect(JSON.stringify(kept.session[UNDO_SESSION_KEY])).not.toContain('Soon private');
  });

  it('a label naming an entry of a private list reaches neither the session’s memory nor the log', async () => {
    const kept = persisted('undo-session-private-label', LISTS);
    const t = await testBackground({ persisted: kept });
    await savedWindow(t, 'm', MAIN_LIST);
    await savedWindow(t, 'v', VAULT);
    await t.commit.inQueue((tree) => tree.update<TabNode>('v-tab', { title: 'Secret plans' }));
    await t.settle();
    await t.fromView({ type: 'rename', nodeId: 'm', name: 'Older' });
    // Copied out of the private list with the user's yes: only the normal list changes.
    await t.fromView({
      type: 'copy',
      nodeId: 'v-tab',
      targetId: 'm',
      position: 'inside',
      leave: true,
    });
    await t.settle();
    const label = t.commit.latest('undo')?.label;
    // The history shows the name.
    expect(label).toContain('Secret plans');
    const session = () => JSON.stringify(kept.session[UNDO_SESSION_KEY]);
    expect(session()).not.toContain('Secret plans');
    // The step names a private entry: it stops the older ones, as a step of that list does.
    expect(session()).not.toContain('Older');
    expect(JSON.stringify(t.logged)).not.toContain('Secret plans');
    expect(JSON.stringify(t.diagnostics())).not.toContain('Secret plans');

    // Taken back, it waits for redo with its name: still in memory only.
    await t.fromView({ type: 'undo' });
    await t.settle();
    expect(t.commit.latest('redo')?.label).toBe(label);
    // The lists its label names come along: the rule holds for redo whatever else it touches.
    expect(t.commit.latest('redo')?.labelLists).toEqual([VAULT]);
    expect(session()).not.toContain('Secret plans');
    expect(JSON.stringify(t.logged)).not.toContain('Secret plans');
    expect(JSON.stringify(t.diagnostics())).not.toContain('Secret plans');
  });

  it('forgotten steps (a list left this device) do not come back', async () => {
    const kept = persisted('undo-session-forgotten', LISTS);
    const before = await testBackground({ persisted: kept });
    await savedWindow(before, 'w', MAIN_LIST);
    await before.fromView({ type: 'delete', nodeId: 'w-tab' });
    before.commit.forgetSteps();
    await before.settle();

    const after = await testBackground({ persisted: kept });
    expect(after.commit.latest('undo')).toBeUndefined();
  });
});
