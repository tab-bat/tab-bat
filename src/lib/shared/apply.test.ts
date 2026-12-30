import { describe, expect, it } from 'vitest';
import { Tree } from '../tree/tree';
import {
  isOpen,
  ROOT_ID,
  type GroupNode,
  type NodeId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from '../tree/types';
import { MAX_DEPTH } from '../limits';
import { applyShared, type Applied } from './apply';
import {
  applyEvents,
  Clock,
  diffEvents,
  emptyState,
  materialize,
  project,
  projections,
  type Projection,
  type RoomEvent,
  type RoomState,
} from './crdt';

const tab = (id: string, extra: Partial<TabNode> = {}) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
  ...extra,
});

/** A computer in a room, as the background will run it. */
class Computer {
  tree = Tree.empty();
  known = new Map<NodeId, Projection>();
  state: RoomState = emptyState();
  clock: Clock;
  /** Deleted there, open here: kept until the browser closed them (as `exchange` does). */
  pending: NodeId[] = [];
  /** What the browser was asked to close. */
  close: Applied['close'] = { windows: [], tabs: [] };
  constructor(name: string) {
    this.clock = new Clock(name);
  }
  /** Its changes as events (also into its own state). */
  send(): RoomEvent[] {
    // Closed by now: gone; still open: taken as agreed, not sent back.
    this.pending = this.pending.filter((id) => {
      const node = this.tree.get(id);
      if (node && isOpen(node)) return true;
      if (node) this.tree.remove(id);
      return false;
    });
    for (const id of this.pending) {
      const node = this.tree.get(id)!;
      const parent = this.tree.get(node.parentId!)!;
      this.known.set(id, project(node, parent.children));
    }
    const events = diffEvents(this.tree.map, this.known, this.clock, this.state);
    applyEvents(this.state, events);
    return events;
  }
  /** Events from elsewhere into the state and the tree; then what is different here goes out. */
  receive(events: RoomEvent[], { closeFirst = false } = {}): RoomEvent[] {
    for (const event of events) this.clock.see(event.hlc);
    applyEvents(this.state, events);
    const shared = materialize(this.state);
    const applied = applyShared(this.tree, shared, this.known);
    this.known = projections(shared);
    this.pending = [...new Set([...this.pending, ...applied.pending])];
    this.close.windows.push(...applied.close.windows);
    this.close.tabs.push(...applied.close.tabs);
    if (closeFirst) this.browserCloses();
    return this.send();
  }
  /** The browser closed what it was asked to: a window with everything in it. */
  browserCloses(): void {
    const closed = (node: TreeNode) =>
      (node.type === 'window' && this.close.windows.includes(node.chromeWindowId!)) ||
      (node.type === 'tab' && this.close.tabs.includes(node.chromeTabId!));
    for (const node of [...this.tree.all()]) {
      if (!closed(node)) continue;
      for (const shut of [node, ...this.tree.descendantsOf(node.id)]) {
        if (shut.type === 'window') this.tree.update<WindowNode>(shut.id, { chromeWindowId: null });
        if (shut.type === 'tab') this.tree.update<TabNode>(shut.id, { chromeTabId: null });
        if (shut.type === 'group') this.tree.update<GroupNode>(shut.id, { chromeGroupId: null });
      }
    }
    this.close = { windows: [], tabs: [] };
  }
}

/** The shared part of a local tree, to compare computers. */
const view = (tree: Tree) =>
  Object.fromEntries(
    [...tree.all()]
      .filter((n) => n.id !== ROOT_ID)
      .map((n) => {
        const parent = tree.get(n.parentId!)!;
        return [
          n.id,
          projections(
            new Map([
              [n.id, n as never],
              [parent.id, parent as never],
            ]),
          ).get(n.id)?.fields,
        ];
      }),
  );
const order = (tree: Tree, id: NodeId) => tree.get(id)!.children;

describe('taking in the room', () => {
  it('brings new windows, names and order from elsewhere', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 1, name: 'Work' },
      ROOT_ID,
    );
    a.tree.insert(tab('t1'), 'w');
    a.tree.insert(tab('t2'), 'w');
    b.receive(a.send());
    expect((b.tree.get('w') as WindowNode).name).toBe('Work');
    expect(order(b.tree, 'w')).toEqual(['t1', 't2']);
    expect((b.tree.get('t1') as TabNode).chromeTabId).toBeNull();
    // A reorders and renames; B follows.
    a.tree.reorderChildren('w', ['t2', 't1']);
    a.tree.update<WindowNode>('w', { name: 'Office' });
    b.receive(a.send());
    expect(order(b.tree, 'w')).toEqual(['t2', 't1']);
    expect((b.tree.get('w') as WindowNode).name).toBe('Office');
  });

  it('another kind from elsewhere is not taken: an open tab stays a tab, and goes out again', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 1 }, ROOT_ID);
    a.tree.insert(tab('t', { chromeTabId: 10, title: 'Hotel' }), 'w');
    a.tree.insert({ id: 'n', type: 'note', text: 'old' }, 'w');
    b.receive(a.send());
    // B (or someone with the storage key) turns the tab into a note, and the note into a
    // separator (which Tab-Bat itself does with a note of "---").
    const hlc = (n: number) => `${String(Date.now() + n).padStart(13, '0')}:0000:b`;
    const events: RoomEvent[] = [
      { node: 't', hlc: hlc(1), fields: { type: 'note', text: 'taken over' } },
      { node: 'n', hlc: hlc(2), fields: { type: 'separator', text: null } },
    ];
    const back = a.receive(events);
    const t = a.tree.get('t') as TabNode;
    expect(t).toMatchObject({ type: 'tab', chromeTabId: 10, title: 'Hotel' });
    expect('text' in t).toBe(false);
    expect(a.tree.get('n')?.type).toBe('separator');
    // What is here goes out again, newer: the others get the tab back.
    expect(back.some((event) => event.node === 't' && event.fields?.type === 'tab')).toBe(true);
    b.receive([...events, ...back]);
    expect(b.tree.get('t')?.type).toBe('tab');
  });

  it('keeps a change here that was not sent yet, next to one from elsewhere', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert(tab('t', { title: 'old' }), ROOT_ID);
    b.receive(a.send());
    b.tree.update<TabNode>('t', { note: 'my note' });
    a.tree.update<TabNode>('t', { title: 'new' });
    const back = b.receive(a.send());
    const t = b.tree.get('t') as TabNode;
    expect(t.title).toBe('new');
    expect(t.note).toBe('my note');
    // The note goes out now, and A gets it.
    a.receive(back);
    expect((a.tree.get('t') as TabNode).note).toBe('my note');
  });

  it('says what the browser has to follow in a window open here', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 1 }, ROOT_ID);
    a.tree.insert(tab('t1', { chromeTabId: 10 }), 'w');
    b.receive(a.send());
    b.tree.update<WindowNode>('w', { chromeWindowId: 7 });
    b.tree.update<TabNode>('t1', { chromeTabId: 70 });
    // On A: a new tab, t1 goes elsewhere, another tab in front.
    a.tree.insert(tab('t2', { chromeTabId: 11 }), 'w', 0);
    a.tree.update<TabNode>('t1', { url: 'https://moved' });
    a.tree.update<WindowNode>('w', { activeTab: 't2' });
    const events = a.send();
    for (const event of events) b.clock.see(event.hlc);
    applyEvents(b.state, events);
    const shared = materialize(b.state);
    const result = applyShared(b.tree, shared, b.known);
    expect(result.mirror).toEqual({ added: ['t2'], navigated: ['t1'], activated: ['w'] });
    expect(b.tree.require('w').children).toEqual(['t2', 't1']);
    // Not open here: nothing to follow.
    b.known = projections(shared);
    b.tree.update<TabNode>('t1', { chromeTabId: null });
    a.tree.update<TabNode>('t1', { url: 'https://again' });
    const more = a.send();
    applyEvents(b.state, more);
    const again = applyShared(b.tree, materialize(b.state), b.known);
    expect(again.mirror.navigated).toEqual([]);
  });

  it('closes here what was deleted elsewhere, and does not send it back', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    a.tree.insert(tab('t1'), 'w');
    a.tree.insert(tab('t2'), 'w');
    a.tree.insert({ id: 's', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    b.receive(a.send());
    // On B, the window is open with t1 open; t2 saved in it.
    b.tree.update<WindowNode>('w', { chromeWindowId: 7 });
    b.tree.update<TabNode>('t1', { chromeTabId: 70 });
    // A deletes the tab t1, then the whole saved window s.
    a.tree.remove('t1');
    a.tree.remove('s');
    const deleted = a.send();
    for (const event of deleted) b.clock.see(event.hlc);
    applyEvents(b.state, deleted);
    const shared = materialize(b.state);
    const result = applyShared(b.tree, shared, b.known);
    expect(result.close).toEqual({ windows: [], tabs: [70] });
    expect(result.pending).toEqual(['t1']);
    expect(b.tree.get('s')).toBeUndefined();
    // Until the browser closed it, it is not sent back.
    b.known = projections(shared);
    for (const id of result.pending) {
      const node = b.tree.get(id)!;
      b.known.set(
        id,
        projections(
          new Map([
            [id, node as never],
            ['w', b.tree.get('w') as never],
          ]),
        ).get(id)!,
      );
    }
    expect(b.send().filter((e) => e.node === 't1' && !e.deleted)).toEqual([]);
  });

  it('closes a window open here that was deleted elsewhere', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    a.tree.insert(tab('t'), 'w');
    b.receive(a.send());
    b.tree.update<WindowNode>('w', { chromeWindowId: 7 });
    b.tree.update<TabNode>('t', { chromeTabId: 70 });
    a.tree.remove('w');
    applyEvents(b.state, a.send());
    const result = applyShared(b.tree, materialize(b.state), b.known);
    expect(result.close).toEqual({ windows: [7], tabs: [] });
    expect(result.pending.sort()).toEqual(['t', 'w']);
  });

  it('does not archive what is open here, and says so to the room', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    b.receive(a.send());
    b.tree.update<WindowNode>('w', { chromeWindowId: 3 });
    a.tree.update<WindowNode>('w', { archivedAt: 99 });
    const back = b.receive(a.send());
    expect((b.tree.get('w') as WindowNode).archivedAt).toBeUndefined();
    a.receive(back);
    expect((a.tree.get('w') as WindowNode).archivedAt).toBeUndefined();
  });

  it('keeps a node that is only here right where it is', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    for (const id of ['t1', 't2', 't3']) a.tree.insert(tab(id), 'w');
    b.receive(a.send());
    b.tree.insert(tab('mine'), 'w', 1);
    a.tree.reorderChildren('w', ['t3', 't1', 't2']);
    b.receive(a.send());
    expect(order(b.tree, 'w')).toEqual(['t3', 't1', 'mine', 't2']);
  });

  it('ends with the same tree on both sides after edits on both', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    for (const id of ['t1', 't2']) a.tree.insert(tab(id), 'w');
    b.receive(a.send());
    a.tree.insert(tab('a1'), 'w', 0);
    a.tree.update<TabNode>('t2', { title: 'from A' });
    b.tree.insert(tab('b1'), 'w');
    b.tree.remove('t1');
    const fromA = a.send();
    const fromB = b.send();
    const back = [...a.receive(fromB), ...b.receive(fromA)];
    a.receive(back.filter((e) => e.hlc.endsWith(':b')));
    b.receive(back.filter((e) => e.hlc.endsWith(':a')));
    expect(view(a.tree)).toEqual(view(b.tree));
    expect(order(a.tree, 'w')).toEqual(order(b.tree, 'w'));
    expect(a.tree.get('t1')).toBeUndefined();
    expect((a.tree.get('t2') as TabNode).title).toBe('from A');
  });

  for (const seed of Array.from({ length: 24 }, (_, i) => 11 + i)) {
    it(`brings the local trees of three computers together (run ${seed})`, () => {
      let x = seed;
      const rand = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
      const int = (n: number) => Math.floor(rand() * n);
      const computers = ['a', 'b', 'c'].map((name) => new Computer(name));
      const inbox = new Map(computers.map((c) => [c, [] as RoomEvent[]]));
      const post = (from: Computer, events: RoomEvent[]) => {
        for (const c of computers) if (c !== from) inbox.get(c)!.push(...events);
      };
      let counter = 0;
      /** Browser ids, the same nowhere twice. */
      let browserId = 1;
      // What was made, and what someone deleted on purpose (with what was below it there).
      const made = new Set<NodeId>();
      const removed = new Set<NodeId>();
      for (let step = 0; step < 120; step++) {
        const c = computers[int(3)]!;
        if (rand() < 0.3) {
          // The browser closes at once what was deleted elsewhere.
          post(c, c.receive(inbox.get(c)!.splice(0), { closeFirst: true }));
        }
        const nodes = [...c.tree.all()].filter((n) => n.id !== ROOT_ID);
        const windows = nodes.filter((n) => n.type === 'window');
        const tabs = nodes.filter((n) => n.type === 'tab');
        const op = int(5);
        if (op === 0 || windows.length === 0) {
          made.add(`w${counter}`);
          // Some windows are open here (never on the others: open is this computer's own).
          const open = rand() < 0.4 ? browserId++ : null;
          c.tree.insert(
            { id: `w${counter++}`, type: 'window', chromeWindowId: open, createdAt: 1 },
            ROOT_ID,
          );
        } else if (op === 1) {
          const w = windows[int(windows.length)]!;
          made.add(`t${counter}`);
          // Into an open window: most often open too.
          const open = isOpen(w) && rand() < 0.7 ? browserId++ : null;
          c.tree.insert(
            tab(`t${counter++}`, { chromeTabId: open }),
            w.id,
            int(w.children.length + 1),
          );
        } else if (op === 2 && tabs.length > 0) {
          // A saved entry below a tab (also one that is open).
          const t = tabs[int(tabs.length)]!;
          made.add(`t${counter}`);
          c.tree.insert(tab(`t${counter++}`), t.id);
        } else if (op === 3 && nodes.length > 0) {
          const n = nodes[int(nodes.length)]!;
          if (n.type === 'tab') c.tree.update<TabNode>(n.id, { title: `x${step}` });
          if (n.type === 'window') c.tree.update<WindowNode>(n.id, { name: `x${step}` });
        } else if (nodes.length > 0) {
          const n = nodes[int(nodes.length)]!;
          // Something open moves only into an open window, as in the browser.
          const into = windows.filter((w) => isOpen(w) || !c.tree.hasOpen(n.id));
          if (n.type === 'tab' && into.length > 0 && rand() < 0.6) {
            const w = into[int(into.length)]!;
            c.tree.move(n.id, w.id, int(w.children.length + 1));
          } else if (rand() < 0.5) {
            removed.add(n.id);
            for (const d of c.tree.descendantsOf(n.id)) removed.add(d.id);
            c.tree.remove(n.id);
          }
        }
        // Sometimes the change waits, as in a real round: what came in is applied first.
        if (rand() < 0.5) post(c, c.send());
      }
      for (const c of computers) post(c, c.send());
      // Exchange until nothing is left to say.
      for (let round = 0; round < 10; round++) {
        let any = false;
        for (const c of computers) {
          const incoming = inbox.get(c)!.splice(0);
          if (incoming.length === 0) continue;
          any = true;
          post(c, c.receive(incoming, { closeFirst: true }));
        }
        if (!any) break;
      }
      const first = computers[0]!.tree;
      for (const c of computers.slice(1)) {
        expect(view(c.tree)).toEqual(view(first));
        for (const n of first.all()) expect(order(c.tree, n.id)).toEqual(n.children);
      }
      // Nothing made and never deleted on purpose is missing, on any computer.
      for (const c of computers) {
        const lost = [...made].filter((id) => !removed.has(id) && !c.tree.get(id));
        expect(lost).toEqual([]);
      }
    });
  }

  describe('deleted elsewhere, inside a window open here', () => {
    /** W open on B with saved tabs; A and B in step. */
    const openOnB = () => {
      const a = new Computer('a');
      const b = new Computer('b');
      a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
      for (const id of ['o', 't', 'other']) a.tree.insert(tab(id), 'w');
      b.receive(a.send());
      b.tree.update<WindowNode>('w', { chromeWindowId: 7 });
      b.tree.update<TabNode>('o', { chromeTabId: 70 });
      return { a, b };
    };
    const foundAgain = (c: Computer, id: NodeId) =>
      (c.tree.get(c.tree.get(id)!.parentId!) as WindowNode).name;

    it('a saved entry deleted elsewhere keeps what was added below it here', () => {
      const { a, b } = openOnB();
      b.tree.insert({ id: 'n', type: 'note', text: 'remember' }, 't');
      a.tree.remove('t');
      const back = b.receive(a.send(), { closeFirst: true });
      a.receive(back);
      for (const c of [a, b]) {
        expect(c.tree.get('t')).toBeUndefined();
        expect(c.tree.get('n')).toBeDefined();
        expect(foundAgain(c, 'n')).toBe('Found again');
      }
      // The window stays open on B, with its open tab.
      expect(b.tree.get('w')).toMatchObject({ chromeWindowId: 7 });
      expect(b.tree.get('o')).toMatchObject({ chromeTabId: 70 });
      expect(view(a.tree)).toEqual(view(b.tree));
    });

    it('the window deleted elsewhere keeps what was changed or added in it here', () => {
      const { a, b } = openOnB();
      b.tree.update<TabNode>('t', { note: 'changed here' });
      b.tree.insert(tab('brandnew'), 'w');
      b.tree.insert(tab('opened', { chromeTabId: 71 }), 'w');
      a.tree.remove('w');
      const events = a.send();
      for (const event of events) b.clock.see(event.hlc);
      applyEvents(b.state, events);
      const shared = materialize(b.state);
      const applied = applyShared(b.tree, shared, b.known);
      expect(applied.close).toEqual({ windows: [7], tabs: [] });
      // What changed or is new here is lifted out, saved; what goes waits for the browser.
      expect(applied.pending.sort()).toEqual(['o', 'other', 'w']);
      for (const id of ['t', 'brandnew', 'opened']) expect(foundAgain(b, id)).toBe('Found again');
      expect(b.tree.get('opened')).toMatchObject({ chromeTabId: null });
      b.known = projections(shared);
      b.pending = applied.pending;
      b.close = applied.close;
      b.browserCloses();
      a.receive(b.send());
      for (const c of [a, b]) {
        for (const id of ['w', 'o', 'other']) expect(c.tree.get(id)).toBeUndefined();
        expect(c.tree.get('t')).toMatchObject({ note: 'changed here' });
        for (const id of ['t', 'brandnew', 'opened']) expect(foundAgain(c, id)).toBe('Found again');
      }
      expect(view(a.tree)).toEqual(view(b.tree));
    });

    it('an open tab new here below a saved one deleted elsewhere stays open in its window', () => {
      const { a, b } = openOnB();
      b.tree.insert(tab('sub', { chromeTabId: 72 }), 't');
      a.tree.remove('t');
      const events = a.send();
      for (const event of events) b.clock.see(event.hlc);
      applyEvents(b.state, events);
      const applied = applyShared(b.tree, materialize(b.state), b.known);
      expect(applied.close).toEqual({ windows: [], tabs: [] });
      expect(b.tree.get('t')).toBeUndefined();
      // Right where the deleted tab was, still open.
      expect(b.tree.require('w').children).toEqual(['o', 'sub', 'other']);
      expect(b.tree.get('sub')).toMatchObject({ chromeTabId: 72 });
    });
  });

  it('a window deleted elsewhere keeps what was added or moved into it here', () => {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    a.tree.insert(tab('t1'), 'w');
    a.tree.insert({ id: 'w2', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    a.tree.insert(tab('x'), 'w2');
    b.receive(a.send());
    // A deletes W; B, not yet in step, adds a tab to W and drags X from W2 into it.
    a.tree.remove('w');
    const fromA = a.send();
    b.tree.insert(tab('new'), 'w');
    b.tree.move('x', 'w');
    const fromB = b.receive(fromA);
    a.receive(fromB);
    for (const c of [a, b]) {
      expect(c.tree.get('w')).toBeUndefined();
      expect(c.tree.get('t1')).toBeUndefined();
      expect(c.tree.get('x')?.parentId).toBe('w2');
      const found = c.tree.get(c.tree.get('new')!.parentId!) as WindowNode;
      expect(found.name).toBe('Found again');
    }
    expect(view(a.tree)).toEqual(view(b.tree));
  });
});

describe('entries turned around elsewhere', () => {
  /** On A and B: a window with t1 > t2 > t3; the ids in the order the state has them. */
  function nested(ids: readonly [string, string, string]) {
    const a = new Computer('a');
    const b = new Computer('b');
    a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    ids.forEach((id, i) => a.tree.insert(tab(id), i === 0 ? 'w' : ids[i - 1]!));
    b.receive(a.send());
    return { a, b };
  }

  it('all moves arrive, whichever comes first, and none goes back', () => {
    const { a, b } = nested(['t1', 't2', 't3']);
    a.tree.move('t3', 'w');
    a.tree.move('t2', 't3');
    a.tree.move('t1', 't2');
    expect(b.receive(a.send())).toEqual([]);
    expect(b.tree.get('t3')?.parentId).toBe('w');
    expect(b.tree.get('t2')?.parentId).toBe('t3');
    expect(b.tree.get('t1')?.parentId).toBe('t2');
    // And back again, so that the state has them in the other order too.
    a.receive([]);
    a.tree.move('t1', 'w');
    a.tree.move('t2', 't1');
    a.tree.move('t3', 't2');
    expect(b.receive(a.send())).toEqual([]);
    expect(view(b.tree)).toEqual(view(a.tree));
  });

  it('a window and the group in it, both open here, stay linked to the browser', () => {
    const { a, b } = nested(['t1', 't2', 't3']);
    a.tree.insert({ id: 'g', type: 'group', title: 'G', color: 'blue', chromeGroupId: null }, 'w');
    a.tree.move('t1', 'g');
    b.receive(a.send());
    b.tree.update<WindowNode>('w', { chromeWindowId: 7 });
    b.tree.update<GroupNode>('g', { chromeGroupId: 5 });
    b.tree.update<TabNode>('t1', { chromeTabId: 70 });
    b.tree.update<TabNode>('t2', { chromeTabId: 71 });
    b.send();
    a.tree.move('t2', 'g');
    a.tree.move('t1', 't2');
    expect(b.receive(a.send())).toEqual([]);
    expect(b.tree.get('t2')).toMatchObject({ parentId: 'g', chromeTabId: 71 });
    expect(b.tree.get('t1')).toMatchObject({ parentId: 't2', chromeTabId: 70 });
    expect(b.close).toEqual({ windows: [], tabs: [] });
    expect(view(b.tree)).toEqual(view(a.tree));
  });
});

describe('entries deeper than the bound', () => {
  /** A window with a chain of tabs, each below the one before; `open`: the last one is open. */
  function chain(count: number, open = false): Tree {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: open ? 1 : null, createdAt: 0 },
      ROOT_ID,
    );
    let parent = 'w';
    for (let i = 0; i < count; i++) {
      const last = i === count - 1;
      tree.insert(tab(`t${i}`, open && last ? { chromeTabId: 7 } : {}), parent);
      parent = `t${i}`;
    }
    return tree;
  }
  const depthOf = (tree: Tree, id: NodeId) => {
    let depth = 0;
    for (let at = tree.get(id)?.parentId ?? null; at !== null; at = tree.get(at)?.parentId ?? null)
      depth++;
    return depth;
  };
  const sharedOf = (tree: Tree) => {
    const state = emptyState();
    applyEvents(state, diffEvents(tree.map, new Map(), new Clock('a'), state));
    return materialize(state);
  };

  it('are lifted into "found again" when taken in, none left out', () => {
    const here = Tree.empty();
    applyShared(here, sharedOf(chain(MAX_DEPTH + 10)), new Map());
    // The window is level 1: the tab at level MAX_DEPTH stays, the one below it is lifted.
    expect(depthOf(here, `t${MAX_DEPTH - 2}`)).toBe(MAX_DEPTH);
    const lifted = here.get(`t${MAX_DEPTH - 1}`)!;
    expect(here.get(lifted.parentId!)).toMatchObject({ type: 'window', name: 'Found again' });
    for (let i = 0; i < MAX_DEPTH + 10; i++) expect(here.get(`t${i}`)).toBeDefined();
  });

  it('what is open, or holds something open, stays where it is', () => {
    const here = chain(MAX_DEPTH + 10, true);
    const shared = sharedOf(here);
    applyShared(here, shared, projections(shared));
    expect(depthOf(here, `t${MAX_DEPTH + 9}`)).toBe(MAX_DEPTH + 11);
    expect([...here.all()].filter((node) => node.type === 'window')).toHaveLength(1);
  });
});
