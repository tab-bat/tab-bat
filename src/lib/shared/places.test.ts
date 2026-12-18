import { describe, expect, it } from 'vitest';
import { seeded } from '../test/nothing-lost';
import { Tree } from '../tree/tree';
import { ROOT_ID, type NodeId, type TreeNode } from '../tree/types';
import {
  applyEvents,
  Clock,
  diffEvents,
  emptyState,
  isAlive,
  lastChange,
  materialize,
  memberOf,
  projections,
  type Projection,
  type RoomEvent,
  type RoomState,
} from './crdt';
import { inOrder, movedHere } from './places';

const tab = (id: string) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

/** A device: its tree, what it last agreed, its state of the list and its clock. */
class Member {
  tree = Tree.empty();
  known = new Map<NodeId, Projection>();
  state: RoomState = emptyState();
  clock: Clock;
  constructor(name: string, now: () => number) {
    this.clock = new Clock(name, now);
  }
  send(): RoomEvent[] {
    const events = diffEvents(this.tree.map, this.known, this.clock, this.state);
    applyEvents(this.state, events);
    return JSON.parse(JSON.stringify(events)) as RoomEvent[];
  }
  take(events: RoomEvent[]): void {
    for (const event of events) this.clock.see(event.hlc);
    applyEvents(this.state, events);
    const shared = materialize(this.state);
    this.tree = Tree.fromNodes([...shared.values()] as unknown as TreeNode[]);
    this.known = projections(shared);
  }
  tabs(): NodeId[] {
    return this.tree.require('w').children;
  }
}

/** Two devices with window w and tabs t1 … t5, everything agreed. */
function two() {
  let wall = 1_000_000;
  const now = () => (wall += 1000);
  const a = new Member('a', now);
  const b = new Member('b', now);
  a.tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
  for (const id of ['t1', 't2', 't3', 't4', 't5']) a.tree.insert(tab(id), 'w');
  b.take(a.send());
  a.take([]);
  return { a, b };
}

describe('a time that only holds a place', () => {
  it('comes right after the time it follows, before any later one of any device', () => {
    const clock = new Clock('0f9e2a7c-1111-2222-3333-444455556666', () => 5);
    const base = '0000000000005:0003:b';
    const held = clock.after(base);
    expect(held > base).toBe(true);
    expect(held < '0000000000005:0004:a').toBe(true);
    expect(clock.after(held) > held).toBe(true);
    expect(clock.after(held) < '0000000000005:0004:a').toBe(true);
    // Still made by the device of the place it follows.
    expect(memberOf(held)).toBe('b');
    expect(memberOf(clock.after(held))).toBe('b');
  });

  it('differs between two devices that hold the same entry at once', () => {
    const base = '0000000000005:0003:b';
    expect(new Clock('dev-a').after(base)).not.toBe(new Clock('dev-c').after(base));
  });

  it('is a time of now when there is no room left behind the device', () => {
    const clock = new Clock('a', () => 9_000);
    const long = `0000000000005:0003:${'x'.repeat(60)}`;
    expect(clock.after(long)).toBe('0000000009000:0000:a');
  });

  it('differs after a crash took the device back, by its wall time', () => {
    let wall = 5;
    const clock = new Clock('a', () => wall);
    const base = '0000000000005:0003:b';
    const first = clock.after(base);
    wall = 6;
    expect(clock.after(base)).not.toBe(first);
  });

  it('of a move among siblings wins over the holds of the same place, and loses to what came after', () => {
    const [here, there] = [new Clock('dev-a'), new Clock('dev-c')];
    const base = '0000000000005:0003:b';
    let held = base;
    for (let i = 0; i < 648; i++) held = there.after(held);
    const moved = here.moveAfter(base);
    expect(moved > held).toBe(true);
    // Held again, and moved again: each still above the one before.
    expect(here.moveAfter(there.after(moved)) > there.after(moved)).toBe(true);
    expect(moved < '0000000000005:0004:a').toBe(true);
    expect(memberOf(moved)).toBe('b');
  });
});

describe('siblings in order', () => {
  const first = (a: NodeId, b: NodeId) => (a < b ? -1 : 1);

  it('follow their anchors; one whose anchor is not among them comes last', () => {
    const anchors: Record<string, NodeId | null> = { a: null, b: 'a', c: 'gone', d: 'b' };
    expect(inOrder(['c', 'd', 'b', 'a'], (id) => anchors[id]!, first)).toEqual([
      'a',
      'b',
      'd',
      'c',
    ]);
  });

  it('a ring of anchors comes last, whole', () => {
    const anchors: Record<string, NodeId | null> = { a: null, b: 'c', c: 'b' };
    expect(inOrder(['a', 'b', 'c'], (id) => anchors[id]!, first)).toEqual(['a', 'c', 'b']);
  });
});

describe('what moved among its siblings', () => {
  const agreed = new Map<NodeId, NodeId | null>([
    ['t1', null],
    ['t2', 't1'],
    ['t3', 't2'],
    ['t4', 't3'],
  ]);

  it('is the one entry moved, not its neighbours', () => {
    expect(movedHere(['t2', 't3', 't1', 't4'], agreed)).toEqual(['t1']);
    expect(movedHere(['t1', 't2', 't3', 't4'], agreed)).toEqual([]);
  });

  it('is each entry of a block moved together, also the one whose neighbour is the same', () => {
    const five = new Map([...agreed, ['t5', 't4']]);
    expect(movedHere(['t3', 't4', 't5', 't1', 't2'], five)).toEqual(['t1', 't2']);
  });

  it('is nothing when a neighbour went or came', () => {
    expect(movedHere(['t1', 't3', 'new', 't4'], agreed)).toEqual([]);
  });
});

describe('places when entries are deleted at once', () => {
  it('the deletion of the neighbour sends no place for the entry after it', () => {
    const { a } = two();
    a.tree.remove('t2');
    const events = a.send();
    expect(events.filter((event) => event.place)).toEqual([]);
    // Deleted, it keeps its place: t3 stays after t1, not last.
    expect(a.tabs()).toEqual(['t1', 't3', 't4', 't5']);
    a.take([]);
    expect(a.tabs()).toEqual(['t1', 't3', 't4', 't5']);
  });

  it('one deletes an entry, the other the one before it: both stay deleted', () => {
    const { a, b } = two();
    a.tree.remove('t3');
    b.tree.remove('t2');
    const [fromA, fromB] = [a.send(), b.send()];
    a.take(fromB);
    b.take(fromA);
    expect(a.tabs()).toEqual(['t1', 't4', 't5']);
    expect(b.tabs()).toEqual(['t1', 't4', 't5']);
  });

  it('one deletes an entry, the other moves the one before it away: it stays deleted', () => {
    const { a, b } = two();
    a.tree.remove('t3');
    b.tree.move('t2', 'w', 5);
    const fromA = a.send();
    const fromB = b.send();
    // The entry after the moved one is held with a time older than the deletion.
    const held = fromB.find((event) => event.node === 't3');
    expect(held?.place).toEqual({ parent: 'w', after: 't1' });
    a.take(fromB);
    b.take(fromA);
    expect(isAlive(a.state, 't3')).toBe(false);
    expect(a.tabs()).toEqual(['t1', 't4', 't5', 't2']);
    expect(b.tabs()).toEqual(a.tabs());
  });

  it('a move into another window after the deletion brings the entry back', () => {
    const { a, b } = two();
    b.tree.insert({ id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    a.take(b.send());
    b.take([]);
    a.tree.remove('t3');
    const fromA = a.send();
    b.tree.move('t3', 'w2', 0);
    const fromB = b.send();
    a.take(fromB);
    b.take(fromA);
    expect(a.tree.require('w2').children).toEqual(['t3']);
    expect(b.tree.require('w2').children).toEqual(['t3']);
  });

  it('a move among its siblings at the same time does not: the deletion wins', () => {
    const { a, b } = two();
    a.tree.remove('t3');
    const fromA = a.send();
    b.tree.move('t3', 'w', 0);
    const fromB = b.send();
    a.take(fromB);
    b.take(fromA);
    expect(a.tabs()).toEqual(['t1', 't2', 't4', 't5']);
    expect(b.tabs()).toEqual(a.tabs());
  });

  it('a change after the deletion brings the entry back, where it was', () => {
    const { a, b } = two();
    a.tree.remove('t3');
    const fromA = a.send();
    b.tree.update('t3', { title: 'renamed' } as never);
    const fromB = b.send();
    a.take(fromB);
    b.take(fromA);
    expect(a.tabs()).toEqual(['t1', 't2', 't3', 't4', 't5']);
    expect(b.tabs()).toEqual(a.tabs());
  });
});

describe('places when an entry moves among its siblings while another device deletes', () => {
  it('Alt+Down past a neighbour deleted elsewhere does not bring it back', () => {
    const { a, b } = two();
    b.tree.remove('t2');
    const fromB = b.send();
    a.tree.move('t1', 'w', 1);
    const fromA = a.send();
    a.take(fromB);
    b.take(fromA);
    expect(a.tabs()).toEqual(['t1', 't3', 't4', 't5']);
    expect(b.tabs()).toEqual(a.tabs());
  });

  it('a block dragged past an entry deleted elsewhere does not bring it back', () => {
    const { a, b } = two();
    b.tree.remove('t4');
    const fromB = b.send();
    for (const id of ['t1', 't2', 't3']) a.tree.move(id, 'w', 4);
    const fromA = a.send();
    a.take(fromB);
    b.take(fromA);
    expect(a.tabs()).toEqual(['t5', 't1', 't2', 't3']);
    expect(b.tabs()).toEqual(a.tabs());
  });

  it('a move into another window elsewhere wins over the move among the siblings here', () => {
    const { a, b } = two();
    b.tree.insert({ id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    a.take(b.send());
    b.take([]);
    a.tree.move('t3', 'w', 0);
    const fromA = a.send();
    b.tree.move('t3', 'w2', 0);
    const fromB = b.send();
    a.take(fromB);
    b.take(fromA);
    expect(a.tree.require('w2').children).toEqual(['t3']);
    expect(b.tree.require('w2').children).toEqual(['t3']);
  });

  it('a move among the siblings here after reading a move into another window there sends nothing', () => {
    const { a, b } = two();
    b.tree.insert({ id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    a.take(b.send());
    b.take([]);
    b.tree.move('t3', 'w2', 0);
    const fromB = b.send();
    // Read into the state, not yet into the tree, while the user moved it here.
    for (const event of fromB) a.clock.see(event.hlc);
    applyEvents(a.state, structuredClone(fromB));
    a.tree.move('t3', 'w', 0);
    const fromA = a.send();
    expect(fromA.filter((event) => event.node === 't3')).toEqual([]);
    a.take([]);
    b.take(fromA);
    expect(a.tree.require('w2').children).toEqual(['t3']);
    expect(b.tree.require('w2').children).toEqual(['t3']);
  });

  it('a move among the siblings here wins over the place before it', () => {
    const { a, b } = two();
    a.tree.move('t5', 'w', 0);
    b.take(a.send());
    expect(b.tabs()).toEqual(['t5', 't1', 't2', 't3', 't4']);
  });
});

describe('a move among siblings as a change of the list', () => {
  it('counts for the device that made it, at the time it made it', () => {
    const { a, b } = two();
    expect(lastChange(b.state, 'b')).toBeUndefined();
    b.tree.move('t5', 'w', 0);
    const fromB = b.send();
    a.take(fromB);
    const moved = lastChange(b.state, 'b');
    expect(moved).toBeDefined();
    expect(moved!.at).toBeGreaterThan(lastChange(b.state, 'a')!.at);
    expect(lastChange(a.state)).toEqual(moved);
    expect(lastChange(a.state, 'b')).toEqual(moved);
  });

  it('is named by the device its id ends with', () => {
    const { a } = two();
    const id = '0f9e2a7c-1111-2222-3333-444455556666';
    a.clock = new Clock(id, () => 5_000_000);
    a.tree.move('t5', 'w', 0);
    a.send();
    expect(lastChange(a.state)?.member).toBe('444455556666');
    expect(lastChange(a.state, undefined, [id])).toEqual({ at: 5_000_000, member: id });
    expect(lastChange(a.state, id)).toEqual({ at: 5_000_000, member: id });
  });
});

describe('what a device sends', () => {
  it('gives the shared tree its own order exactly, whatever it moves and deletes', () => {
    const rng = seeded(11);
    for (let round = 0; round < 1000; round++) {
      const { a } = two();
      const log: string[] = [];
      for (let step = 0; step < 6; step++) {
        const tabs = a.tabs();
        if (tabs.length < 2) break;
        const id = rng.pick(tabs);
        if (rng.chance(0.3)) a.tree.remove(id);
        else if (rng.chance(0.2))
          a.tree.insert(tab(`n${round}-${step}`), 'w', rng.int(tabs.length));
        else a.tree.move(id, 'w', rng.int(tabs.length));
        log.push(`${JSON.stringify(a.tabs())}`);
        if (rng.chance(0.5)) a.send();
      }
      a.send();
      expect(materialize(a.state).get('w')?.children, log.join('\n')).toEqual(a.tabs());
    }
  });
});
