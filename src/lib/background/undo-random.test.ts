/**
 * Undo and the private windows at random, through the real queue, tree and handlers against a
 * fake browser: windows of a normal list, of a private list and private ones, whose entries are
 * moved, merged, closed, deleted, opened, undone and redone in any order, while private windows
 * close in between. After every step:
 *
 * - what only ever was in a private window is in no other list, not in the database, not in the
 *   session's undo steps, and in no step at all once its window has closed;
 * - every other entry is in the tree or held by a step that undo can take back, unless the user
 *   deleted it; in the end undo of everything brings all of those back;
 * - the tree is whole: no entry twice, every one where its parent has it, and the database has
 *   just what is not in a private window.
 *
 * `NOTHING_LOST=long` runs many more seeds and steps; `UNDO_SEED=n` one seed, with what it did.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import { seeded, seeds, TIMEOUT } from '../test/nothing-lost';
import { listAt, listOf, type ListInfo } from '../tree/lists';
import { canMove } from '../tree/rules';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from '../tree/types';
import { WINDOW_CLOSE_GRACE_MS } from './context';
import { testBackground, type TestBackground } from './test-background';
import { closesEmptied, fakeChrome } from './test-chrome';
import { UNDO_SESSION_KEY } from './undo-session';

const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];
const YES = { reopen: true, leave: true };
const LEAVE = [PRIVATE_LIST, VAULT];
/** What tells an entry everywhere: `n12_` one of a normal window at first, `p12_` a private one. */
const MARK = /\b[np]\d+_/g;
const only = process.env.UNDO_SEED;
/** The seeds of every run. */
const FAST = Array.from({ length: 80 }, (_, i) => i + 1);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The browser says what it opened and closed, as the real one does. */
function tellsEvents(t: TestBackground): void {
  const model = t.browserModel;
  const windowGone = (id: number) => {
    for (const tab of model.windows.get(id)?.tabs ?? []) {
      t.events.tabRemoved(tab.id, { windowId: id, isWindowClosing: true });
    }
    if (model.windows.delete(id)) t.events.windowRemoved(id);
  };
  vi.mocked(browser.windows.remove).mockImplementation(((id: number) => {
    windowGone(id);
    return Promise.resolve();
  }) as never);
  const remove = vi.mocked(browser.tabs.remove).getMockImplementation() as unknown as (
    ids: number | number[],
  ) => Promise<void>;
  vi.mocked(browser.tabs.remove).mockImplementation((async (ids: number | number[]) => {
    const tabs = [ids].flat().flatMap((id) => model.tab(id) ?? []);
    await remove(ids);
    for (const tab of tabs) {
      t.events.tabRemoved(tab.id!, { windowId: tab.windowId, isWindowClosing: false });
    }
  }) as never);
  const create = vi.mocked(browser.windows.create).getMockImplementation() as unknown as (
    data: unknown,
  ) => Promise<{ id: number; incognito: boolean }>;
  vi.mocked(browser.windows.create).mockImplementation((async (data: unknown) => {
    const made = await create(data);
    t.events.windowCreated({ id: made.id, incognito: made.incognito });
    return made;
  }) as never);
}

class Run {
  private next = 1;
  /** Far from the ids `fakeChrome` gives. */
  private nextWindow = 1001;
  readonly done: string[] = [];
  /** The marks of entries that were in a stored list by the user's own doing. */
  private readonly normal = new Set<string>();
  /** Each entry's mark, and the last private window and list it was seen in. */
  private readonly markOf = new Map<NodeId, string>();
  private readonly seen = new Map<
    NodeId,
    { list: ListId; window: NodeId; beside: boolean; node: TreeNode }
  >();
  private readonly deleted = new Set<NodeId>();
  /** Gone without the user deleting them: undo must have them. */
  private readonly owed = new Set<NodeId>();
  private sessions = 0;

  constructor(
    readonly t: TestBackground,
    readonly random: ReturnType<typeof seeded>,
  ) {}

  get tree() {
    return this.t.state.sync.tree;
  }
  private nodes(fits: (node: TreeNode) => boolean = () => true): TreeNode[] {
    return this.tree.descendantsOf(ROOT_ID).filter(fits);
  }
  private name(id: NodeId): string {
    const node = this.tree.get(id);
    const list = node ? listOf(this.tree.map, id) : 'gone';
    return `${node?.type} ${this.markOf.get(id) ?? id.slice(0, 6)} (${list})`;
  }

  /** A window with three open tabs, the second below the first, saved entries and a group. */
  async open(list: ListId): Promise<void> {
    const { t } = this;
    const incognito = list === PRIVATE_LIST;
    const mark = () => `${incognito ? 'p' : 'n'}${this.next++}_`;
    const windowId = this.nextWindow++;
    t.browserModel.open(windowId, incognito);
    t.events.windowCreated({ id: windowId, incognito });
    for (let i = 1; i <= 3; i++) {
      const url = `https://example.com/${mark()}`;
      t.events.tabCreated(t.browserModel.addTab(windowId, windowId * 10 + i, url));
    }
    await t.settle();
    const window = this.nodes(
      (n) => n.type === 'window' && n.chromeWindowId === windowId,
    )[0] as WindowNode;
    t.commit.enqueue(() => {
      const { tree } = this;
      if (list === VAULT) {
        t.commit.allowCrossing('user-move');
        tree.update<WindowNode>(window.id, { listId: VAULT });
      }
      const [first, second] = tree.childrenOf(window.id).map(({ id }) => id) as [NodeId, NodeId];
      if (tree.get(second)?.parentId === window.id) tree.move(second, first);
      const saved = (under: NodeId) => {
        const id = crypto.randomUUID();
        const url = `https://saved.example/${mark()}`;
        const tab = { type: 'tab', chromeTabId: null, title: url, pinned: false } as const;
        tree.insert({ ...tab, id, url, active: false }, under);
        return id;
      };
      const below = saved(saved(second));
      tree.insert({ id: crypto.randomUUID(), type: 'note', text: mark() }, below);
      const group = crypto.randomUUID();
      const title = mark();
      tree.insert(
        { id: group, type: 'group', chromeGroupId: null, title, color: 'red' },
        window.id,
      );
      saved(group);
    });
    await t.settle();
    this.done.push(`opened ${this.name(window.id)} ${window.id.slice(0, 6)}`);
  }

  private async view(message: FromViewMessage): Promise<void> {
    await this.t.fromView(message);
    await this.t.settle();
  }

  /** The user closes a window in the browser. */
  private async closes(windowId: number): Promise<void> {
    await browser.windows.remove(windowId);
    await this.t.settle();
  }

  /** One thing the user does. */
  async act(): Promise<void> {
    const { random, tree, t } = this;
    const before = new Set(this.nodes().map(({ id }) => id));
    const all = this.nodes();
    let kind = 'other';
    /** What the user asked to delete. */
    let gone = new Set<NodeId>();
    const below = (ids: readonly NodeId[]) =>
      new Set(ids.flatMap((id) => [id, ...tree.descendantsOf(id).map((n) => n.id)]));
    const what = random.int(100);
    const openWindows = this.nodes(
      (n) => n.type === 'window' && n.chromeWindowId !== null,
    ) as WindowNode[];
    const privates = openWindows.filter((n) => n.listId === PRIVATE_LIST);
    if (privates.length === 0 || all.length < 12) {
      await this.open(privates.length === 0 ? PRIVATE_LIST : MAIN_LIST);
    } else if (what < 38) {
      kind = 'move';
      const target = random.pick(all);
      const position = random.pick(['before', 'after', 'inside', 'inside'] as const);
      const some = random.shuffle(all).slice(0, random.chance(0.6) ? 1 : 3);
      const ids = some
        .filter((one) => !some.some((o) => o !== one && below([o.id]).has(one.id)))
        .map(({ id }) => id)
        .filter((id) => canMove(tree.map, id, target.id, position));
      if (ids.length === 0) return;
      this.done.push(
        `move ${ids.map((id) => this.name(id)).join(' + ')} ${position} ${this.name(target.id)}` +
          ` (${listAt(tree.map, target.id)})`,
      );
      const messages = ids.map(
        (nodeId) => ({ type: 'move', nodeId, targetId: target.id, position, ...YES }) as const,
      );
      await this.view(
        messages.length === 1
          ? messages[0]!
          : { type: 'batch', label: 'Moved', step: 'moved', messages },
      );
    } else if (what < 44) {
      kind = 'move';
      const ids = random
        .shuffle(all.filter((n) => n.type === 'window'))
        .slice(0, 1 + random.int(2))
        .map(({ id }) => id);
      const list = random.pick([MAIN_LIST, VAULT]);
      this.done.push(`to the list ${list}: ${ids.map((id) => this.name(id)).join(' + ')}`);
      await this.view({ type: 'move-to-list', nodeIds: ids, listId: list, ...YES });
    } else if (what < 54) {
      const node = random.pick(all);
      const withChildren = random.chance(0.5);
      gone = below([node.id]);
      this.done.push(`delete ${this.name(node.id)}${withChildren ? ' with its children' : ''}`);
      await this.view({ type: 'delete', nodeId: node.id, withChildren });
    } else if (what < 60) {
      const node = random.pick(all.filter((n) => n.type === 'tab' || n.type === 'window'));
      // An entry of a private window that closes is gone, as the user knows.
      if (listOf(tree.map, node.id) === PRIVATE_LIST && node.type === 'tab')
        gone = new Set([node.id]);
      this.done.push(`close ${this.name(node.id)}`);
      await this.view({ type: 'save-close', nodeId: node.id });
    } else if (what < 66) {
      const node = random.pick(all.filter((n) => n.type === 'tab' || n.type === 'window'));
      this.done.push(`open ${this.name(node.id)}`);
      await this.view({ type: 'restore', nodeId: node.id, confirmed: true });
    } else if (what < 74) {
      const window = random.pick(privates);
      this.done.push(`the private window ${window.id.slice(0, 6)} closes`);
      await this.closes(window.chromeWindowId!);
    } else if (what < 77) {
      const window = random.pick(openWindows);
      if (window.listId !== PRIVATE_LIST) gone = below([window.id]);
      this.done.push(`the window ${window.id.slice(0, 6)} (${window.listId}) closes`);
      await this.closes(window.chromeWindowId!);
    } else if (what < 80) {
      this.done.push('a while passes');
      await vi.advanceTimersByTimeAsync(WINDOW_CLOSE_GRACE_MS + 200);
      await t.settle();
    } else {
      kind = random.chance(0.6) ? 'undo' : 'redo';
      const steps = t.commit.undoState()[kind as 'undo' | 'redo'];
      if (steps.length === 0) return;
      const through = random.chance(0.2) ? steps[Math.min(2, steps.length - 1)]!.id : undefined;
      this.done.push(`${kind} ${steps[0]!.label}${through ? ' and up to two before' : ''}`);
      await this.view({
        type: kind as 'undo' | 'redo',
        leave: LEAVE,
        ...(through ? { through } : {}),
      });
    }
    for (const id of gone) if (!tree.get(id)) this.deleted.add(id);
    await this.check(kind, before, gone);
  }

  /** Every step to undo or redo, as text. */
  private steps(kinds: readonly ('undo' | 'redo')[]): string {
    return JSON.stringify(
      kinds.flatMap((kind) =>
        this.t.commit
          .stepsOf(kind)
          .map((s) => [s.label, [...s.previous], [...s.nodesAfter], [...(s.held ?? [])]]),
      ),
    );
  }

  async check(
    kind: string,
    before: ReadonlySet<NodeId> = new Set(),
    gone: ReadonlySet<NodeId> = new Set(),
  ): Promise<void> {
    const { tree, t } = this;
    const why = `\n${this.done.join('\n')}\n`;
    // The tree is whole.
    const reached = this.nodes();
    expect(reached.length, `reached from the top${why}`).toBe(tree.map.size - 1);
    expect(new Set(reached.map(({ id }) => id)).size, `each once${why}`).toBe(reached.length);
    for (const node of tree.map.values()) {
      for (const child of node.children) {
        expect(tree.get(child)?.parentId, `the parent of ${child}${why}`).toBe(node.id);
      }
    }
    const marks = new Map<string, NodeId>();
    for (const node of reached) {
      const text = node.type === 'tab' ? node.url : node.type === 'note' ? node.text : '';
      const mark = text.match(MARK)?.[0] ?? (node.type === 'group' ? node.title : undefined);
      if (!mark) continue;
      expect(marks.get(mark), `${mark} twice${why}`).toBeUndefined();
      marks.set(mark, node.id);
      this.markOf.set(node.id, mark);
      const list = listOf(tree.map, node.id);
      // Moved out by the user: from now on as any other.
      if (list !== PRIVATE_LIST && (kind === 'move' || mark.startsWith('n'))) this.normal.add(mark);
      let window: TreeNode = node;
      while (window.parentId !== ROOT_ID) window = tree.get(window.parentId!)!;
      this.seen.set(node.id, {
        list,
        window: window.id,
        beside: window.type !== 'window',
        node,
      });
      this.owed.delete(node.id);
    }
    // Private stays private.
    const onlyPrivate = (text: string) =>
      [...new Set(text.match(MARK) ?? [])].filter((mark) => !this.normal.has(mark));
    const elsewhere = reached.filter((n) => listOf(tree.map, n.id) !== PRIVATE_LIST);
    expect(onlyPrivate(JSON.stringify(elsewhere)), `private in another list${why}`).toEqual([]);
    const stored = await t.state.store.loadNodes();
    expect(onlyPrivate(JSON.stringify(stored)), `private in the database${why}`).toEqual([]);
    expect(
      stored
        .map(({ id }) => id)
        .filter((id) => id !== ROOT_ID)
        .sort(),
      `the database has what the tree has${why}`,
    ).toEqual(elsewhere.map(({ id }) => id).sort());
    for (const items of t.session.slice(this.sessions)) {
      if (!(UNDO_SESSION_KEY in items)) continue;
      const kept = JSON.stringify(items[UNDO_SESSION_KEY]);
      expect(onlyPrivate(kept), `private in the session's steps${why}`).toEqual([]);
    }
    this.sessions = t.session.length;
    const held = onlyPrivate(this.steps(['undo', 'redo']));
    for (const [id, mark] of this.markOf) {
      if (!held.includes(mark)) continue;
      const last = this.seen.get(id)!;
      // Beside the windows (a note): in none that could close.
      if (last.beside) continue;
      const window = tree.get(last.window);
      expect(
        window && listOf(tree.map, window.id) === PRIVATE_LIST,
        `${mark} in a step, its private window closed${why}`,
      ).toBeTruthy();
    }
    // Nothing lost.
    const undoable = new Set(
      t.commit
        .stepsOf('undo')
        .flatMap((s) => [
          ...[...s.previous].flatMap(([id, node]) => (node ? [id] : [])),
          ...(s.held?.keys() ?? []),
        ]),
    );
    const again = kind === 'undo' || kind === 'redo';
    for (const id of before) {
      const mark = this.markOf.get(id);
      if (!mark || tree.get(id) || gone.has(id) || (again && this.deleted.has(id))) continue;
      // One of a private window that an undo takes back into it is as private again as before.
      const { list, node: was } = this.seen.get(id)!;
      // A tab group goes once what was in it is elsewhere, or deleted.
      const emptied =
        was.type === 'group' &&
        was.children.every(
          (child) => tree.get(child) || gone.has(child) || this.deleted.has(child),
        );
      if (emptied || (mark.startsWith('p') && (kind === 'undo' || list === PRIVATE_LIST))) continue;
      this.owed.add(id);
    }
    for (const id of this.owed) {
      if (kind === 'undo' && this.markOf.get(id)!.startsWith('p')) this.owed.delete(id);
      else expect(undoable.has(id), `${this.markOf.get(id)} is lost${why}`).toBe(true);
    }
  }

  /** Undo of everything: what is gone without being deleted comes back. */
  async takeAllBack(): Promise<void> {
    const wanted = [...this.owed];
    while (this.t.commit.undoState().undo.length > 0) {
      const { length } = this.t.commit.undoState().undo;
      const before = new Set(this.nodes().map(({ id }) => id));
      this.done.push(`undo ${this.t.commit.undoState().undo[0]!.label}`);
      await this.view({ type: 'undo', leave: LEAVE });
      await this.check('undo', before);
      const left = this.t.commit.undoState().undo.length;
      expect(left, `the step went\n${this.done.join('\n')}`).toBeLessThan(length);
    }
    const lost = wanted.filter((id) => !this.tree.get(id)).map((id) => this.markOf.get(id));
    expect(lost, `not brought back\n${this.done.join('\n')}`).toEqual([]);
  }
}

it.each(only ? [Number(only)] : seeds(FAST, 500))(
  'nothing private gets out, nothing normal is lost (seed %i)',
  async (seed) => {
    const t = await testBackground({ lists: LISTS });
    fakeChrome(t);
    closesEmptied(t);
    tellsEvents(t);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const run = new Run(t, seeded(seed));
    for (const list of [MAIN_LIST, VAULT, PRIVATE_LIST, MAIN_LIST, PRIVATE_LIST]) {
      await run.open(list);
    }
    await run.check('move');
    // Fewer than the steps kept, so that none goes for being too old.
    for (let step = 0; step < 24; step++) await run.act();
    if (only) console.log(run.done.join('\n'));
    await run.takeAllBack();
  },
  TIMEOUT,
);
