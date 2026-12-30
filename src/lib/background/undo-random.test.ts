/**
 * Undo and the private windows at random, through the real queue, tree and handlers against a
 * fake browser: windows of a normal list, of a private list and private ones, whose entries are
 * moved, merged, closed, deleted, opened, put into the archive and taken out, undone and redone in
 * any order and in either history, while private windows close in between and the background goes
 * to sleep and wakes. After every step:
 *
 * - what is private is in no other list, not in the database, not in the session's undo steps, and
 *   in no step at all once its window has closed: a private entry unless a move of the user took
 *   it out, and a page visited in a private window unless its tab itself was moved out. What undo
 *   takes back into the private windows is private again;
 * - undo and redo take over the line between private windows and lists just what their step had
 *   taken over it, and nothing gets into a list with them that had not shown in one;
 * - undo and redo of the private history change no entry of a list, and those of the normal one
 *   no private entry its step was not about; neither brings back a private entry that something
 *   else than its step took away;
 * - the private history is gone with the last private entry and with the background, whose sleep
 *   the normal steps outlast, up to the first that has to do with something private;
 * - every other entry is in the tree or held by a step that undo can take back, unless the user
 *   deleted it; in the end undo of everything brings all of those back, into a list;
 * - every open window and tab has its entry, and none of them is in the archive (with every
 *   third seed the archive has room for two windows only, and deletes the older ones);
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
import { HISTORY_AREAS, type HistoryArea } from '../undo-history';
import {
  isArchivedWindow,
  isOpen,
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { WINDOW_CLOSE_GRACE_MS } from './context';
import type { UndoStep } from './commit';
import { persisted, testBackground, type TestBackground } from './test-background';
import { closesEmptied, fakeChrome } from './test-chrome';
import { UNDO_SESSION_KEY } from './undo-session';

const VAULT = listId('vault');
const lists = (archiveSize: number): ListInfo[] => [
  { id: MAIN_LIST, name: 'Main', archiveSize },
  { id: VAULT, name: 'Vault', private: true, archiveSize },
];
const YES = { reopen: true, leave: true };
const LEAVE = [PRIVATE_LIST, VAULT];
/** What tells an entry everywhere: `n12_` one of a normal window at first, `p12_` a private one. */
const MARK = /\b[np]\d+_/g;
const only = process.env.UNDO_SEED;
/** The seeds of every run. */
// The last ones: what came below a moved entry since, pages visited in tabs from a list, and one
// that comes back into a list and out of the private history.
const FOUND = [72271, 1188850, 2036183];
const FOUND_MIXED = [634520];
const FAST = [...Array.from({ length: 80 }, (_, i) => i + 1), ...FOUND, ...FOUND_MIXED];
/** Every other seed: more actions on normal and private entries at once, and on what they had. */
const mixes = (seed: number) => seed % 2 === 0 && !FOUND.includes(seed);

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
  /** The marks of what may be in a stored list now, and of what was allowed there at any time. */
  private readonly normal = new Set<string>();
  private readonly everNormal = new Set<string>();
  /**
   * What the latest thing the user did may have taken out of the private windows: as it is now,
   * and only with what it had shown in a list (no page visited privately since).
   */
  private takenOut: ReadonlySet<NodeId> = new Set();
  private broughtBack: ReadonlySet<NodeId> = new Set();
  /** Per step: the entries it took into the private windows (true) or out of them (false). */
  private readonly over = new Map<string, ReadonlyMap<NodeId, boolean>>();
  /** Each mark, also of a page visited since, and the window it was seen in last. */
  private readonly windowOf = new Map<string, { id: NodeId; beside: boolean }>();
  /** What was in each private window last, and those gone as all of it moved on, with where to. */
  private readonly inside = new Map<NodeId, NodeId[]>();
  private readonly movedOn = new Map<NodeId, NodeId>();
  /** Each entry's first mark, and the last list it was seen in. */
  private readonly markOf = new Map<NodeId, string>();
  private readonly seen = new Map<NodeId, { list: ListId; node: TreeNode }>();
  private readonly deleted = new Set<NodeId>();
  /** Gone without the user deleting them: undo must have them. */
  private readonly owed = new Set<NodeId>();
  private sessions = 0;
  /** In the private windows with no step any more that knows its list: the background slept. */
  private readonly stranded = new Set<NodeId>();

  constructor(
    private t: TestBackground,
    readonly random: ReturnType<typeof seeded>,
    private readonly wakes: () => Promise<TestBackground>,
    private readonly mixed: boolean,
  ) {}

  private steps(
    kinds: readonly ('undo' | 'redo')[],
    areas: readonly HistoryArea[] = HISTORY_AREAS,
  ) {
    return areas.flatMap((area) => kinds.flatMap((kind) => this.t.commit.stepsOf(kind, area)));
  }

  /** The background goes to sleep and wakes again: the private history is gone, no more. */
  private async sleeps(): Promise<void> {
    const lasting = (steps: readonly UndoStep[]) => {
      const lists = (step: UndoStep) => [
        ...step.lists.values(),
        ...step.listsAfter.values(),
        ...(step.labelLists ?? []),
        ...(step.restored ?? []),
      ];
      const stops = steps.findLastIndex(
        (step) => step.crossing ?? lists(step).some((list) => list !== MAIN_LIST),
      );
      return steps.slice(stops + 1).map(({ id }) => id);
    };
    const kept = (['undo', 'redo'] as const).map((kind) => lasting(this.t.commit.stepsOf(kind)));
    this.done.push('the background sleeps');
    vi.clearAllTimers();
    this.t = await this.wakes();
    this.sessions = 0;
    const why = `\n${this.done.join('\n')}\n`;
    expect(
      (['undo', 'redo'] as const).map((kind) => this.t.commit.stepsOf(kind).map(({ id }) => id)),
      `the steps after sleep${why}`,
    ).toEqual(kept);
    expect(this.t.commit.undoState().private, `the private steps after sleep${why}`).toBe(
      undefined,
    );
    // What only a step about something private knew cannot come back (decision 0004).
    const undoable = this.undoable();
    for (const id of this.owed) if (!undoable.has(id)) this.owed.delete(id);
    for (const [id, isPrivate] of this.isPrivate()) if (isPrivate) this.stranded.add(id);
  }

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

  /** The entry on the top level that this one is in. */
  private windowAt(id: NodeId): NodeId {
    const parentId = this.tree.get(id)!.parentId!;
    return parentId === ROOT_ID ? id : this.windowAt(parentId);
  }
  /** An entry without what the browser decides; an empty tab group goes by itself. */
  private ofUser(id: NodeId): Record<string, unknown> | undefined {
    const node = this.tree.get(id);
    if (!node || (node.type === 'group' && node.children.length === 0)) return undefined;
    const all: Record<string, unknown> = { ...node };
    for (const made of [
      'children',
      'chromeTabId',
      'chromeWindowId',
      'chromeGroupId',
      'active',
      'lastAccessed',
    ])
      delete all[made];
    return { ...all, list: listOf(this.tree.map, id) };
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

  /** Into the archive or out of it, or what keeps a window in the list. */
  private async archives(windows: TreeNode[]): Promise<void> {
    const { random } = this;
    const nodeIds = random
      .shuffle(windows)
      .slice(0, 1 + random.int(2))
      .map(({ id }) => id);
    const archived = windows.filter(isArchivedWindow).map(({ id }) => id);
    const nodeId = archived.length > 0 && random.chance(0.7) ? random.pick(archived) : nodeIds[0]!;
    const message = random.pick<() => FromViewMessage>([
      () => ({ type: 'move-to-archive', nodeIds }),
      () => ({ type: 'move-to-archive', nodeIds }),
      () => ({ type: 'take-from-archive', nodeIds: [nodeId] }),
      () => ({ type: 'restore', nodeId, confirmed: true }),
      () => ({ type: 'restore', nodeId, confirmed: true }),
      () => ({ type: 'set-keep-in-list', nodeIds: [nodeId], on: random.chance(0.7) }),
      () => ({ type: 'rename', nodeId, name: random.chance(0.6) ? 'Name' : '' }),
    ])();
    const ids = 'nodeIds' in message ? message.nodeIds : [nodeId];
    this.done.push(`${message.type} ${ids.map((id) => `${id.slice(0, 6)} ${this.name(id)}`)}`);
    await this.view(message);
  }

  /**
   * One action on normal and private tabs at once, or a private entry deleted that a normal step
   * is about. Gives what the user asked to delete.
   */
  private async mixes(tabs: TreeNode[]): Promise<Set<NodeId>> {
    const { random, tree } = this;
    const isPrivate = this.isPrivate();
    const known = this.steps(['undo', 'redo'], ['normal'])
      .flatMap((step) => [...step.previous.keys()])
      .filter((id) => isPrivate.get(id) && tree.get(id)?.type !== 'window');
    if (known.length > 0 && random.chance(0.5)) {
      const nodeId = random.pick(known);
      this.done.push(`delete ${this.name(nodeId)}, which a normal step is about`);
      await this.view({ type: 'delete', nodeId });
      return new Set([nodeId]);
    }
    const some = random.shuffle(tabs);
    const nodeIds = [true, false].flatMap(
      (own) => some.find(({ id }) => isPrivate.get(id) === own)?.id ?? [],
    );
    const names = nodeIds.map((id) => this.name(id)).join(' + ');
    if (random.chance(0.6)) {
      this.done.push(`favorites: ${names}`);
      const favorite = random.chance(0.8);
      await this.view({ type: 'set-favorite', nodeIds, favorite });
      return new Set();
    }
    this.done.push(`delete ${names}`);
    const messages = nodeIds.map((nodeId) => ({ type: 'delete', nodeId }) as const);
    await this.view({ type: 'batch', label: 'Deleted', messages } as FromViewMessage);
    return new Set(nodeIds);
  }

  private isPrivate(): Map<NodeId, boolean> {
    const { map } = this.tree;
    return new Map(this.nodes().map(({ id }) => [id, listOf(map, id) === PRIVATE_LIST]));
  }
  private stepIds(): string[] {
    return this.steps(['undo', 'redo']).map(({ id }) => id);
  }
  /** Every entry a step to undo can bring back. */
  private undoable(): Set<NodeId> {
    return new Set(
      this.steps(['undo']).flatMap((s) => [
        ...[...s.previous].flatMap(([id, node]) => (node ? [id] : [])),
        ...(s.across?.keys() ?? []),
      ]),
    );
  }

  /**
   * What went over the line since, as the doing of the step made since; none made: unknown.
   * `back`: what the step taken back by it had taken over the line, also what is gone meanwhile.
   */
  private noteOver(
    before: ReadonlyMap<NodeId, boolean>,
    steps: readonly string[],
    back: ReadonlyMap<NodeId, boolean> = new Map(),
  ): void {
    const made = this.stepIds().filter((id) => !steps.includes(id));
    // Two steps in one (a window closed by what was moved): not told apart.
    if (made.length !== 1) return;
    const now = this.isPrivate();
    const went = [...before].filter(([id, was]) => now.has(id) && now.get(id) !== was);
    this.over.set(
      made[0]!,
      new Map([
        ...[...back].map(([id, into]) => [id, !into] as const),
        ...went.map(([id, was]) => [id, !was] as const),
      ]),
    );
  }

  /**
   * Takes the latest step back, and checks what went over the line with it. False: another step
   * came up before.
   */
  private async takeBack(kind: 'undo' | 'redo', area: HistoryArea): Promise<boolean> {
    const { tree, t } = this;
    const step = t.commit.latest(kind, area)!;
    // Undo lets the tree follow the browser, also where a window is just closing: told apart
    // from what undo does only once nothing is under way.
    const quiet = this.random.chance(0.5);
    if (quiet) {
      await vi.advanceTimersByTimeAsync(WINDOW_CLOSE_GRACE_MS + 200);
      await t.settle();
      if (t.commit.latest(kind, area) !== step) return false;
    }
    const entries = new Map(
      this.nodes().map(({ id, children }) => [
        id,
        { was: this.ofUser(id), name: this.name(id), children },
      ]),
    );
    /** What the step is about: only that may change in the private windows with a normal step. */
    const about = new Set([
      ...step.previous.keys(),
      ...step.nodesAfter.keys(),
      ...(step.across?.keys() ?? []),
    ]);
    /** Gone since the step, which left them there: only what took them brings them back. */
    const goneSince = [...step.nodesAfter].flatMap(([id, node]) => {
      const place = node?.type === 'window' || node?.type === 'group';
      const isPrivate = step.listsAfter.get(id) === PRIVATE_LIST;
      return node && isPrivate && !place && !tree.get(id) && !step.across?.has(id) ? [id] : [];
    });
    const before = this.isPrivate();
    const ids = this.stepIds();
    const over = this.over.get(step.id);
    /** What the step moved over the line itself: the question before it goes out is about these. */
    const moved = new Set(
      [...step.lists.keys()].filter((id) => {
        const lists = [step.lists.get(id), step.listsAfter.get(id)];
        return lists.filter((list) => list === PRIVATE_LIST).length === 1;
      }),
    );
    /** In a list, but no longer below anything the step had moved there. */
    const parted = new Set(
      [...before.keys()].filter((id) => {
        for (let at: NodeId | null = id; at !== null; at = tree.get(at)?.parentId ?? null) {
          if (moved.has(at)) return false;
        }
        return true;
      }),
    );
    /** In another list since than the step had put it, with what hangs below it. */
    const movedOn = new Set(
      [...step.listsAfter].flatMap(([id, list]) =>
        tree.get(id) && listOf(tree.map, id) !== list
          ? [id, ...tree.descendantsOf(id).map((node) => node.id)]
          : [],
      ),
    );
    const gone = [...step.lists].flatMap(([id, list]) =>
      tree.get(id) || list === PRIVATE_LIST ? [] : [id],
    );
    // Without a note of the step, by what it says itself.
    const into = over
      ? [...over].flatMap(([id, went]) => (went ? [id] : []))
      : [...moved, ...(step.across?.keys() ?? [])];
    this.broughtBack = new Set([
      ...gone,
      ...into,
      ...[...before.keys()].filter((id) => !parted.has(id)),
    ]);
    this.done.push(`${kind} (${area}) ${step.label}`);
    await this.view({ type: kind, area, leave: LEAVE });
    this.noteOver(before, ids, over);
    const why = `\n${this.done.join('\n')}\n`;
    for (const [id, isPrivate] of before) {
      if (!quiet || (area === 'private' ? isPrivate : !isPrivate || about.has(id))) continue;
      const { was, name, children } = entries.get(id)!;
      // A window goes with the last of its entries that the step took over the line.
      if (!tree.get(id) && children.length > 0 && children.every((child) => about.has(child)))
        continue;
      // What hung below an entry that goes back over the line gets another place.
      const place = step.across ? { parentId: expect.anything() as string } : {};
      const still = was && { ...was, ...place };
      expect(this.ofUser(id), `${name}, of the other history${why}`).toEqual(still);
    }
    for (const id of goneSince) {
      expect(this.tree.get(id), `${this.markOf.get(id)} is back, not by its step${why}`).toBe(
        undefined,
      );
    }
    if (!over) return true;
    for (const [id, now] of this.isPrivate()) {
      const was = before.get(id);
      const name = this.markOf.get(id) ?? id;
      const by = over.get(id);
      if (by === undefined) {
        const what = `${name} went ${now ? 'private' : 'normal'}, not by the step`;
        expect(was === undefined || was === now, `${what}${why}`).toBe(true);
      } else if (now === by) {
        // Taken out of the private windows by the user's move, then parted from what was moved,
        // or gone on to another list (decision 0004): it stays in the list the user agreed to.
        const staysInList = !by && (parted.has(id) || movedOn.has(id));
        expect(staysInList, `${name} stays ${by ? 'private' : 'normal'}${why}`).toBe(true);
      }
    }
    return true;
  }

  /** One thing the user does. */
  async act(): Promise<void> {
    const { random, tree, t } = this;
    const line = this.isPrivate();
    const steps = this.stepIds();
    this.takenOut = this.broughtBack = new Set();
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
    } else if (this.mixed && random.chance(0.25)) {
      gone = await this.mixes(all.filter((n) => n.type === 'tab'));
    } else if (random.chance(0.2)) {
      await this.archives(all.filter((n) => n.type === 'window'));
    } else if (what < 36) {
      kind = 'move';
      const target = random.pick(all);
      const position = random.pick(['before', 'after', 'inside', 'inside'] as const);
      const some = random.shuffle(all).slice(0, random.chance(0.6) ? 1 : 3);
      const ids = some
        .filter((one) => !some.some((o) => o !== one && below([o.id]).has(one.id)))
        .map(({ id }) => id)
        .filter((id) => canMove(tree.map, id, target.id, position));
      if (ids.length === 0) return;
      this.takenOut = below(ids);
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
    } else if (what < 42) {
      kind = 'move';
      const ids = random
        .shuffle(all.filter((n) => n.type === 'window'))
        .slice(0, 1 + random.int(2))
        .map(({ id }) => id);
      const list = random.pick([MAIN_LIST, VAULT]);
      this.takenOut = below(ids);
      this.done.push(`to the list ${list}: ${ids.map((id) => this.name(id)).join(' + ')}`);
      await this.view({ type: 'move-to-list', nodeIds: ids, listId: list, ...YES });
    } else if (what < 50) {
      const node = random.pick(all);
      const withChildren = random.chance(0.5);
      gone = withChildren || node.type === 'window' ? below([node.id]) : new Set([node.id]);
      this.done.push(`delete ${this.name(node.id)}${withChildren ? ' with its children' : ''}`);
      await this.view({ type: 'delete', nodeId: node.id, withChildren });
    } else if (what < 55) {
      const node = random.pick(all.filter((n) => n.type === 'tab' || n.type === 'window'));
      // An entry of a private window that closes is gone, as the user knows.
      if (listOf(tree.map, node.id) === PRIVATE_LIST && node.type === 'tab')
        gone = new Set([node.id]);
      this.done.push(`close ${this.name(node.id)}`);
      await this.view({ type: 'save-close', nodeId: node.id });
    } else if (what < 60) {
      const node = random.pick(all.filter((n) => n.type === 'tab' || n.type === 'window'));
      this.done.push(`open ${this.name(node.id)}`);
      await this.view({ type: 'restore', nodeId: node.id, confirmed: true });
    } else if (what < 67) {
      const window = random.pick(privates);
      this.done.push(`the private window ${window.id.slice(0, 6)} closes`);
      await this.closes(window.chromeWindowId!);
    } else if (what < 70) {
      const window = random.pick(openWindows);
      this.done.push(`the window ${window.id.slice(0, 6)} (${window.listId}) closes`);
      await this.closes(window.chromeWindowId!);
    } else if (what < 72) {
      this.done.push('a while passes');
      await vi.advanceTimersByTimeAsync(WINDOW_CLOSE_GRACE_MS + 200);
      await t.settle();
    } else if (what < 73) {
      await this.sleeps();
    } else if (what < 83) {
      // Another page in a tab of a private window, mostly in one that came from a list.
      const tabs = this.nodes(
        ({ id, type }) => type === 'tab' && listOf(tree.map, id) === PRIVATE_LIST,
      );
      const came = tabs.filter(({ id }) => this.markOf.get(id)?.startsWith('n'));
      const { id } = random.pick(came.length > 0 && random.chance(0.8) ? came : tabs);
      if ((tree.get(id) as TabNode).chromeTabId === null) {
        this.done.push(`open ${this.name(id)}`);
        await this.view({ type: 'restore', nodeId: id, confirmed: true });
      }
      const chromeTabId = (tree.get(id) as TabNode).chromeTabId;
      const tab = [...t.browserModel.windows.values()]
        .flatMap((window) => window.tabs)
        .find((one) => one.id === chromeTabId);
      if (!tab) return;
      tab.url = `https://example.com/p${this.next++}_`;
      tab.title = `Title of ${tab.url}`;
      this.done.push(`${this.name(id)} goes to ${tab.url}`);
      const { url, title } = tab;
      t.events.tabUpdated(tab.id, { url, title }, t.browserModel.tab(tab.id)!);
      await t.settle();
    } else {
      kind = random.chance(0.6) ? 'undo' : 'redo';
      const area = random.chance(0.5) ? 'normal' : 'private';
      if (!t.commit.latest(kind as 'undo' | 'redo', area)) return;
      await this.takeBack(kind as 'undo' | 'redo', area);
    }
    if (kind !== 'undo' && kind !== 'redo') this.noteOver(line, steps);
    for (const id of gone) if (!this.tree.get(id)) this.deleted.add(id);
    await this.check(kind, before, gone);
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
    // The browser's open windows and tabs have their entries, none of them in the archive.
    for (const node of reached) {
      if (!isArchivedWindow(node)) continue;
      const open = [node, ...tree.descendantsOf(node.id)].some(
        (n) => n.type !== 'group' && isOpen(n),
      );
      const stays = node.children.length > 0 || node.name || node.locked || node.favoriteAt;
      expect(Boolean(stays), `${node.id.slice(0, 6)} empty in the archive${why}`).toBe(true);
      expect(open, `${node.id.slice(0, 6)} open and archived${why}`).toBe(false);
      expect(listOf(tree.map, node.id), `private in the archive${why}`).not.toBe(PRIVATE_LIST);
    }
    for (const [id, { tabs }] of t.browserModel.windows) {
      const entry = reached.find((n) => n.type === 'window' && n.chromeWindowId === id);
      expect(entry, `the entry of the open window ${id}${why}`).toBeDefined();
      for (const tab of tabs) {
        // Tab-Bat's own blank tab: the fake browser tells nothing of it.
        if (tab.url === 'chrome://newtab/') continue;
        const node = t.state.sync.nodeOfTab(tab.id);
        expect(node && tree.get(node.id), `the entry of ${tab.url}${why}`).toBeDefined();
      }
    }
    const marks = new Map<string, NodeId>();
    for (const node of reached) {
      const text = node.type === 'tab' ? node.url : node.type === 'note' ? node.text : '';
      const shown = text.match(MARK)?.[0] ?? (node.type === 'group' ? node.title : undefined);
      if (!shown) continue;
      expect(marks.get(shown), `${shown} twice${why}`).toBeUndefined();
      marks.set(shown, node.id);
      const mark = this.markOf.get(node.id) ?? shown;
      this.markOf.set(node.id, mark);
      const list = listOf(tree.map, node.id);
      const both = [mark, shown];
      if (list === PRIVATE_LIST) for (const one of both) this.normal.delete(one);
      else if (this.takenOut.has(node.id)) for (const one of both) this.normal.add(one);
      // One of a list at first may be in one, but not with a page visited privately.
      if (mark.startsWith('n')) this.normal.add(mark);
      // One that comes back into a list may show there again what it had shown in one.
      if (list !== PRIVATE_LIST && this.broughtBack.has(node.id)) {
        for (const one of both) if (this.everNormal.has(one)) this.normal.add(one);
      }
      for (const one of both) if (this.normal.has(one)) this.everNormal.add(one);
      const window = this.windowAt(node.id);
      this.windowOf.set(shown, { id: window, beside: tree.get(window)?.type !== 'window' });
      this.seen.set(node.id, { list, node });
      this.owed.delete(node.id);
    }
    for (const [window, ids] of this.inside) {
      if (tree.get(window)) this.movedOn.delete(window);
      else if (!this.movedOn.has(window)) {
        const to = ids.map((id) =>
          tree.get(id) && listOf(tree.map, id) === PRIVATE_LIST ? this.windowAt(id) : undefined,
        );
        if (to.every(Boolean)) this.movedOn.set(window, to[0]!);
      }
    }
    for (const node of reached) {
      if (node.type !== 'window' || node.listId !== PRIVATE_LIST) continue;
      const ids = tree.descendantsOf(node.id).flatMap((n) => (n.type === 'group' ? [] : [n.id]));
      if (ids.length > 0) this.inside.set(node.id, ids);
    }
    // Private stays private.
    const onlyPrivate = (text: string, allowed = this.normal) =>
      [...new Set(text.match(MARK) ?? [])].filter((mark) => !allowed.has(mark));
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
    // A step made while it was in a list may name it.
    const steps = JSON.stringify(
      this.steps(['undo', 'redo']).map((s) => [
        s.label,
        [...s.previous],
        [...s.nodesAfter],
        [...(s.across ?? [])],
      ]),
    );
    for (const mark of onlyPrivate(steps, this.everNormal)) {
      const last = this.windowOf.get(mark);
      // Beside the windows (a note): in none that could close.
      if (!last || last.beside) continue;
      let at = last.id;
      while (!tree.get(at) && this.movedOn.has(at)) at = this.movedOn.get(at)!;
      const window = tree.get(at);
      expect(
        window && listOf(tree.map, window.id) === PRIVATE_LIST,
        `${mark} in a step, its private window closed${why}`,
      ).toBeTruthy();
    }
    // The private history is about private entries only, and gone with the last of them.
    for (const step of this.steps(['undo', 'redo'], ['private'])) {
      for (const id of [...step.previous.keys(), ...(step.labelPrivate?.entries ?? [])]) {
        const list = id === ROOT_ID || !tree.get(id) ? PRIVATE_LIST : listOf(tree.map, id);
        expect(list, `${this.name(id)} in the private history${why}`).toBe(PRIVATE_LIST);
      }
    }
    if (reached.length === elsewhere.length) {
      expect(t.commit.undoState().private, `the private history${why}`).toBeUndefined();
    }
    // Nothing lost.
    const undoable = this.undoable();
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
      if (list !== PRIVATE_LIST || !this.stranded.has(id)) this.owed.add(id);
    }
    for (const id of this.owed) {
      if (kind === 'undo' && this.markOf.get(id)!.startsWith('p')) this.owed.delete(id);
      else expect(undoable.has(id), `${this.markOf.get(id)} is lost${why}`).toBe(true);
    }
  }

  /** Undo of everything: what is gone without being deleted comes back. */
  async takeAllBack(): Promise<void> {
    const wanted = [...this.owed];
    const areas = () => HISTORY_AREAS.filter((area) => this.t.commit.latest('undo', area));
    while (areas().length > 0) {
      const before = new Set(this.nodes().map(({ id }) => id));
      const area = this.random.pick(areas());
      const latest = this.t.commit.latest('undo', area);
      if (!(await this.takeBack('undo', area))) continue;
      await this.check('undo', before);
      const steps = this.steps(['undo']);
      expect(steps, `the step went\n${this.done.join('\n')}`).not.toContain(latest);
    }
    const lost = wanted
      .filter((id) => !this.tree.get(id) && this.owed.has(id))
      .map((id) => this.markOf.get(id));
    expect(lost, `not brought back\n${this.done.join('\n')}`).toEqual([]);
    const left = this.nodes(
      ({ id }) => listOf(this.tree.map, id) === PRIVATE_LIST && !this.stranded.has(id),
    )
      .map(({ id }) => this.markOf.get(id))
      .filter((mark) => mark?.startsWith('n'));
    expect(left, `left in the private windows\n${this.done.join('\n')}`).toEqual([]);
  }
}

it.each(only ? [Number(only)] : seeds(FAST, 500))(
  'nothing private gets out, nothing normal is lost (seed %i)',
  async (seed) => {
    const kept = persisted('undo-random', lists(seed % 3 === 0 ? 2 : 50));
    let starts = 0;
    const wakes = async () => {
      const t = await testBackground({ persisted: kept });
      fakeChrome(t, { after: 100_000 * starts++ });
      closesEmptied(t);
      tellsEvents(t);
      return t;
    };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const run = new Run(await wakes(), seeded(seed), wakes, mixes(seed));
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
