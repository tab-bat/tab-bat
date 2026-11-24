import { describe, expect, it } from 'vitest';
import { Tree } from '../tree/tree';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode, type WindowNode } from '../tree/types';
import { isRoomEvent } from '../guards';
import {
  aheadOf,
  applyEvents,
  Clock,
  MAX_AHEAD_MS,
  diffEvents,
  emptyState,
  materialize,
  projections,
  stateEvents,
  type Projection,
  type RoomEvent,
  type RoomState,
  type SharedNode,
  lastChange,
} from './crdt';
import { applyShared } from './apply';

/** A small seeded random generator, so that a failing run can be repeated. */
function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    pick<T>(list: readonly T[]): T {
      return list[Math.floor(next() * list.length)]!;
    },
    shuffle<T>(list: T[]): T[] {
      const copy = [...list];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      }
      return copy;
    },
  };
}

/** The shared part of a tree, to compare trees from different computers. */
function shape(nodes: ReadonlyMap<NodeId, SharedNode>) {
  const known = projections(nodes);
  return Object.fromEntries(
    [...nodes.keys()]
      .sort()
      .map((id) => [id, { children: nodes.get(id)!.children, ...known.get(id)?.fields }]),
  );
}

/** One computer: its own tree, what it last agreed on, its clock, its copy of the state. */
class Member {
  tree = Tree.empty();
  known = new Map<NodeId, Projection>();
  state: RoomState = emptyState();
  clock: Clock;

  constructor(name: string, now: () => number) {
    this.clock = new Clock(name, now);
  }

  /** Turns its local changes into events. */
  record(): RoomEvent[] {
    const events = diffEvents(this.tree.map, this.known, this.clock);
    applyEvents(this.state, events);
    return events;
  }

  /** Takes events from elsewhere: its tree becomes the shared one. */
  catchUp(events: RoomEvent[]) {
    for (const event of events) this.clock.see(event.hlc);
    applyEvents(this.state, events);
    const shared = materialize(this.state);
    this.tree = Tree.fromNodes([...shared.values()] as unknown as TreeNode[]);
    this.known = projections(shared);
  }
}

const tab = (id: string) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

describe('room events', () => {
  it('orders all times, also with a clock that goes back', () => {
    let wall = 1000;
    const clock = new Clock('a', () => wall);
    const t1 = clock.tick();
    wall = 500;
    const t2 = clock.tick();
    expect(t2 > t1).toBe(true);
    clock.see('0000000009999:0003:b');
    expect(clock.tick() > '0000000009999:0003:b').toBe(true);
  });

  it('gives back the local tree of one computer exactly', () => {
    const a = new Member('a', () => 1);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 1, name: 'Work' },
      ROOT_ID,
    );
    for (const id of ['t1', 't2', 't3']) a.tree.insert(tab(id), 'w');
    a.tree.insert({ id: 'n', type: 'note', text: 'Note' }, 't2');
    a.tree.move('t3', 'w', 0);
    a.record();
    const shared = materialize(a.state);
    expect(shared.get('w')!.children).toEqual(['t3', 't1', 't2']);
    expect(shared.get('t2')!.children).toEqual(['n']);
    expect(shared.get('w')!.name).toBe('Work');
    // Clearing a field travels too.
    a.tree.update<WindowNode>('w', { name: undefined });
    a.record();
    expect(materialize(a.state).get('w')!.name).toBeUndefined();
  });

  it('keeps nodes whose parent was deleted elsewhere, on the top level', () => {
    const state = emptyState();
    applyEvents(state, [
      {
        node: 'w',
        hlc: '0000000000001:0000:a',
        fields: { type: 'window' },
        place: { parent: ROOT_ID, after: null },
      },
      {
        node: 't',
        hlc: '0000000000003:0000:b',
        fields: { type: 'tab', url: 'x' },
        place: { parent: 'w', after: null },
      },
      { node: 'w', hlc: '0000000000002:0000:a', deleted: true },
    ]);
    const shared = materialize(state);
    expect(shared.has('w')).toBe(false);
    expect(shared.get(ROOT_ID)!.children).toEqual(['t']);
  });

  it('breaks rings of two moves at once', () => {
    const state = emptyState();
    const base = (id: string): RoomEvent => ({
      node: id,
      hlc: `0000000000001:0000:${id}`,
      fields: { type: 'note', text: id },
      place: { parent: ROOT_ID, after: null },
    });
    applyEvents(state, [
      base('a'),
      base('b'),
      { node: 'a', hlc: '0000000000005:0000:x', place: { parent: 'b', after: null } },
      { node: 'b', hlc: '0000000000006:0000:y', place: { parent: 'a', after: null } },
    ]);
    const shared = materialize(state);
    expect(shared.get('b')!.parentId).toBe(ROOT_ID);
    expect(shared.get('a')!.parentId).toBe('b');
  });

  it('brings a change back that was deleted elsewhere meanwhile (no silent loss)', () => {
    const state = emptyState();
    applyEvents(state, [
      {
        node: 'n',
        hlc: '0000000000001:0000:a',
        fields: { type: 'note', text: 'x' },
        place: { parent: ROOT_ID, after: null },
      },
      { node: 'n', hlc: '0000000000002:0000:b', deleted: true },
      { node: 'n', hlc: '0000000000003:0000:a', fields: { text: 'still there' } },
    ]);
    expect(materialize(state).get('n')!.text).toBe('still there');
  });

  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    it(`brings three computers to the same tree, whatever the order (run ${seed})`, () => {
      const r = random(seed);
      let wall = 1;
      const members = ['a', 'b', 'c'].map((name) => new Member(name, () => wall));
      const sent: RoomEvent[] = [];
      let counter = 0;
      const created = new Set<NodeId>();
      const deleted = new Set<NodeId>();

      for (let step = 0; step < 80; step++) {
        wall += r.int(3);
        const m = r.pick(members);
        // Sometimes a computer catches up first, sometimes it works on an old state.
        if (r.next() < 0.4) m.catchUp(r.shuffle(sent));
        const nodes = [...m.tree.all()].filter((n) => n.id !== ROOT_ID);
        const containers = [
          m.tree.root,
          ...nodes.filter((n) => n.type === 'window' || n.type === 'tab'),
        ];
        const op = r.int(5);
        if (op <= 1 || nodes.length < 3) {
          const id = `n${counter++}`;
          const parent = r.pick(containers);
          const index = r.int(parent.children.length + 1);
          if (parent.id === ROOT_ID) {
            m.tree.insert(
              { id, type: 'window', chromeWindowId: null, createdAt: wall },
              ROOT_ID,
              index,
            );
          } else {
            m.tree.insert(tab(id), parent.id, index);
          }
          created.add(id);
        } else if (op === 2) {
          const node = r.pick(nodes);
          if (node.type === 'window') m.tree.update<WindowNode>(node.id, { name: `w${step}` });
          else if (node.type === 'tab') m.tree.update<TabNode>(node.id, { title: `t${step}` });
        } else if (op === 3) {
          const node = r.pick(nodes);
          const target = r.pick(containers);
          const inside =
            target.id === node.id || m.tree.descendantsOf(node.id).some((d) => d.id === target.id);
          if (!inside && (node.type !== 'window') === (target.id !== ROOT_ID)) {
            m.tree.move(node.id, target.id, r.int(target.children.length + 1));
          }
        } else {
          const node = r.pick(nodes);
          for (const d of [node, ...m.tree.descendantsOf(node.id)]) deleted.add(d.id);
          m.tree.remove(node.id);
        }
        sent.push(...m.record());
      }

      // Everyone gets everything, in its own order, some events twice.
      const trees = members.map(() => {
        const state = emptyState();
        applyEvents(state, r.shuffle([...sent, ...sent.slice(0, r.int(sent.length))]));
        return materialize(state);
      });
      for (const tree of trees.slice(1)) expect(shape(tree)).toEqual(shape(trees[0]!));
      // Nothing created and never deleted is lost.
      for (const id of created) if (!deleted.has(id)) expect(trees[0]!.has(id), id).toBe(true);
      // And a computer that takes everything in sees exactly that tree.
      const last = members[0]!;
      last.catchUp(sent);
      expect(shape(materialize(last.state))).toEqual(shape(trees[0]!));
    });
  }
});

describe('stateEvents', () => {
  it('gives the same state, deletions and own times included', () => {
    const clock = new Clock('a');
    const state = emptyState();
    const t1 = clock.tick();
    const t2 = clock.tick();
    const t3 = clock.tick();
    applyEvents(state, [
      {
        node: 'x',
        hlc: t1,
        fields: { type: 'tab', title: 'one' },
        place: { parent: 'w', after: null },
      },
      { node: 'x', hlc: t2, fields: { title: 'zwei' } },
      { node: 'y', hlc: t1, fields: { type: 'tab' }, place: { parent: 'w', after: 'x' } },
      { node: 'y', hlc: t3, deleted: true },
    ]);
    const copy = emptyState();
    applyEvents(copy, stateEvents(state));
    expect(copy).toEqual(state);
    // Taken in where something is newer, it does not win.
    const newer = emptyState();
    const t4 = clock.tick();
    applyEvents(newer, [{ node: 'x', hlc: t4, fields: { title: 'new' } }]);
    applyEvents(newer, stateEvents(state));
    expect(newer.get('x')!.fields.title!.value).toBe('new');
    expect(newer.get('y')!.deleted).toBe(t3);
  });
});

describe('the clock and newer versions', () => {
  it('after 9999 ticks in one millisecond, time still goes on', () => {
    const clock = new Clock('a', () => 1000);
    let last = clock.tick();
    for (let i = 0; i < 12000; i++) {
      const next = clock.tick();
      expect(next > last).toBe(true);
      last = next;
    }
  });

  it('a time far ahead of this clock does not move it; its next time stays valid', () => {
    const now = 1_700_000_000_000;
    const clock = new Clock('me', () => now);
    clock.see('9999999999999:9999:evil');
    clock.see(`${now + 2 * MAX_AHEAD_MS}:0000:evil`);
    const next = clock.tick();
    expect(next.startsWith(`${now}:`)).toBe(true);
    expect(isRoomEvent({ node: 'n', hlc: next, deleted: true })).toBe(true);
    // Up to the bound it follows, and what it makes after that is still valid.
    clock.see(`${now + MAX_AHEAD_MS}:0005:other`);
    const after = clock.tick();
    expect(after > `${now + MAX_AHEAD_MS}:0005:other`).toBe(true);
    expect(isRoomEvent({ node: 'n', hlc: after, deleted: true })).toBe(true);
    expect(aheadOf(after, now)).toBe(false);
    expect(aheadOf(`${now + MAX_AHEAD_MS + 1}:0000:x`, now)).toBe(true);
  });

  it('a kind of node this version does not know stays out of the tree, and is not deleted', () => {
    const state = emptyState();
    const clock = new Clock('a');
    applyEvents(state, [
      {
        node: 'w',
        hlc: clock.tick(),
        fields: { type: 'window' },
        place: { parent: ROOT_ID, after: null },
      },
      {
        node: 'f',
        hlc: clock.tick(),
        fields: { type: 'folder' },
        place: { parent: 'w', after: null },
      },
      {
        node: 't',
        hlc: clock.tick(),
        fields: { type: 'tab', url: 'u' },
        place: { parent: 'f', after: null },
      },
    ]);
    const shared = materialize(state);
    const known = projections(shared);
    expect([...known.keys()]).toEqual(['w']);
    const tree = Tree.empty();
    expect(() => applyShared(tree, shared, new Map())).not.toThrow();
    expect(tree.get('f')).toBeUndefined();
    expect(tree.get('t')).toBeUndefined();
    expect(tree.get('w')).toBeDefined();
    const events = diffEvents(tree.map, known, clock);
    expect(events.filter((e) => 'deleted' in e && e.deleted)).toEqual([]);
  });
});

describe('the last change of a list', () => {
  it('when, and by which device; with a device, its own newest', () => {
    const state = emptyState();
    const laptop = new Clock('laptop', () => 1000);
    const work = new Clock('work', () => 5000);
    applyEvents(state, [{ node: 'a', hlc: laptop.tick(), fields: { type: 'tab', url: 'x' } }]);
    applyEvents(state, [{ node: 'a', hlc: work.tick(), fields: { title: 'new' } }]);
    applyEvents(state, [{ node: 'b', hlc: laptop.tick(), deleted: true }]);
    expect(lastChange(state)).toEqual({ at: 5000, member: 'work' });
    expect(lastChange(state, 'laptop')).toEqual({ at: 1000, member: 'laptop' });
    expect(lastChange(state, 'phone')).toBeUndefined();
    expect(lastChange(emptyState())).toBeUndefined();
  });
});

describe('field names every object has', () => {
  it('are never fields of the state, whatever an event says', () => {
    const state = emptyState();
    const fields = JSON.parse(
      '{"__proto__": 1, "constructor": 2, "toString": 3, "url": "https://x"}',
    ) as Record<string, unknown>;
    applyEvents(state, [{ node: 'n', hlc: '0000000000001:0000:a', fields }]);
    expect(Object.keys(state.get('n')!.fields)).toEqual(['url']);
  });
});
