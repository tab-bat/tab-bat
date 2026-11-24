import { describe, expect, it } from 'vitest';
import { Tree } from '../tree/tree';
import { ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { applyShared } from './apply';
import {
  applyEvents,
  Clock,
  diffEvents,
  emptyState,
  materialize,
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
  constructor(name: string) {
    this.clock = new Clock(name);
  }
  /** Its changes as events (also into its own state). */
  send(): RoomEvent[] {
    const events = diffEvents(this.tree.map, this.known, this.clock);
    applyEvents(this.state, events);
    return events;
  }
  /** Events from elsewhere into the state and the tree; then what is different here goes out. */
  receive(events: RoomEvent[]): RoomEvent[] {
    for (const event of events) this.clock.see(event.hlc);
    applyEvents(this.state, events);
    const shared = materialize(this.state);
    applyShared(this.tree, shared, this.known);
    this.known = projections(shared);
    return this.send();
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
      // What was made, and what someone deleted on purpose (with what was below it there).
      const made = new Set<NodeId>();
      const removed = new Set<NodeId>();
      for (let step = 0; step < 120; step++) {
        const c = computers[int(3)]!;
        if (rand() < 0.3) {
          post(c, c.receive(inbox.get(c)!.splice(0)));
        }
        const nodes = [...c.tree.all()].filter((n) => n.id !== ROOT_ID);
        const windows = nodes.filter((n) => n.type === 'window');
        const op = int(4);
        if (op === 0 || windows.length === 0) {
          made.add(`w${counter}`);
          c.tree.insert(
            { id: `w${counter++}`, type: 'window', chromeWindowId: null, createdAt: 1 },
            ROOT_ID,
          );
        } else if (op === 1) {
          const w = windows[int(windows.length)]!;
          made.add(`t${counter}`);
          c.tree.insert(tab(`t${counter++}`), w.id, int(w.children.length + 1));
        } else if (op === 2 && nodes.length > 0) {
          const n = nodes[int(nodes.length)]!;
          if (n.type === 'tab') c.tree.update<TabNode>(n.id, { title: `x${step}` });
          if (n.type === 'window') c.tree.update<WindowNode>(n.id, { name: `x${step}` });
        } else if (nodes.length > 0) {
          const n = nodes[int(nodes.length)]!;
          if (n.type === 'tab' && windows.length > 0 && rand() < 0.6) {
            const w = windows[int(windows.length)]!;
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
          post(c, c.receive(incoming));
        }
        if (!any) break;
      }
      const first = computers[0]!.tree;
      for (const c of computers.slice(1)) {
        expect(view(c.tree)).toEqual(view(first));
        for (const n of first.all()) expect(order(c.tree, n.id)).toEqual(n.children);
      }
      // Nothing made and never deleted on purpose is missing.
      const lost = [...made].filter((id) => !removed.has(id) && !first.get(id));
      expect(lost).toEqual([]);
    });
  }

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
