/**
 * A window taken out of the archive on one device while another deletes it from its archive:
 * it stays, whole, whichever device syncs first and wherever their changes meet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeInBrowser, seeded, seeds, TIMEOUT } from '../test/nothing-lost';
import { deviceId, listId, placeId } from '../tree/test-tree';
import { holdsKept } from '../tree/archive';
import { TreeSync } from '../tree/sync';
import { Tree } from '../tree/tree';
import { ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { applyEvents, Clock, emptyState, materialize } from '../shared/crdt';
import { MAX_PRUNED_ENTRIES, rememberPruned, takeBackDeletions } from './archive-return';
import { FileLog, MemoryStore } from './event-log';
import {
  clockFor,
  exchange,
  newListRecord,
  pull,
  push,
  type ListRecord,
  type Place,
  type Seal,
} from './replica';

const LIST = listId('s');

// The rounds of the devices one after the other in time, not within one millisecond.
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());
const OTHER = listId('other');
const plain: Seal = {
  seal: async (events) => JSON.stringify(events),
  open: async (data) => JSON.parse(data) as never,
};
const tab = (id: string) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

class Device {
  readonly tree = Tree.empty();
  readonly sync: TreeSync;
  record: ListRecord;
  away = new Set<string>();
  time = 100;
  /** The number of the last agreement the tree has, when a crash took one of the two back. */
  agreed: number | undefined;
  constructor(
    name: string,
    readonly places: Place[],
    size = 1,
  ) {
    this.record = newListRecord(LIST, deviceId(name));
    this.sync = new TreeSync(this.tree, { archiveSizeOf: () => size, now: () => ++this.time });
  }
  /**
   * What `Commit.flush` does after a task: the marks and the emptied archive only after a step
   * made here (`here`), the lists after every one.
   */
  flush(here: boolean) {
    if (here) this.sync.settleArchiveTimes();
    this.sync.normalizeLists(LIST);
    if (here) this.sync.dropEmptiedArchived();
    this.tree.takeChanges();
  }
  async round() {
    // What was changed here since the last round was saved after its step.
    this.flush(true);
    // Each round later than the one before, so that its changes have the later time.
    vi.setSystemTime(Date.now() + 3);
    const places = this.places.filter((place) => !this.away.has(place.id));
    const clock = clockFor(this.record);
    const pulled = await pull(this.record, places, plain, clock);
    const { applied, events } = exchange(this.record, this.tree, clock, pulled, false, this.agreed);
    this.agreed = undefined;
    if (applied) closeInBrowser(this.tree, applied.close);
    this.flush(false);
    const all = this.places.map((place) => place.id);
    await push(this.record, places, plain, events, all);
    return events.length;
  }
  window(id: string, archivedAt?: number, tabs = [`${id}-t`]) {
    this.tree.insert(
      {
        id,
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: LIST,
        ...(archivedAt === undefined ? {} : { archivedAt }),
      },
      ROOT_ID,
    );
    for (const each of tabs) this.tree.insert(tab(each), id);
  }
  /** A window closed here: the archive, one window large, deletes the older ones. */
  closeOne(id = 'newer') {
    this.window(id, ++this.time);
    this.sync.pruneArchive([LIST]);
  }
  outline(id: NodeId): unknown {
    const node = this.tree.get(id);
    return node && [node.id, node.children.map((child) => this.outline(child))];
  }
}

/** Window w as it is whole: a tab, a group of two and, where given, a note. */
const whole = (note: boolean) => [
  'w',
  [
    ['t1', []],
    [
      'g',
      [
        ['t2', []],
        ['t3', []],
      ],
    ],
    ...(note ? [['n', []]] : []),
  ],
];

/** Devices that all have window w, the only one in the archive, in `count` storage locations. */
async function devices(count: number, names = ['a', 'b'], note = false) {
  const places = ['one', 'two'].slice(0, count).map((id) => ({
    id: placeId(id),
    log: new FileLog(new MemoryStore()),
  }));
  const all = names.map((name) => new Device(name, places));
  const [a] = all as [Device];
  a.window('w', 5, ['t1']);
  a.tree.insert({ id: 'g', type: 'group', chromeGroupId: null, title: 'G', color: 'blue' }, 'w');
  for (const id of ['t2', 't3']) a.tree.insert(tab(id), 'g');
  if (note) a.tree.insert({ id: 'n', type: 'note', text: 'a note' }, 'w');
  await settle(...all);
  return all;
}

const settle = async (...all: Device[]) => {
  for (let i = 0; i < 4; i++) for (const device of all) await device.round();
};

const WAYS: Record<string, (device: Device) => void> = {
  'moved back to the list': (d) => void d.sync.takeFromArchive(['w']),
  'moved to the end of the list': (d) => d.sync.moveToListEnd('w', LIST),
  'dragged out': (d) => {
    if (!d.tree.get('beside')) d.window('beside');
    expect(d.sync.move('w', 'beside', 'before')).toBeDefined();
  },
  named: (d) => d.sync.rename('w', 'kept'),
  'set to one by one only': (d) => void d.sync.setLocked(['w'], true),
  starred: (d) => void d.sync.setFavorite(['w'], true),
  opened: (d) => d.sync.linkWindow('w', 5, { fromArchive: true }),
  'opened and closed into the archive again': (d) => {
    d.sync.linkWindow('w', 5, { fromArchive: true });
    d.tree.update<WindowNode>('w', { chromeWindowId: null, archivedAt: 9000 });
  },
};

/** When each device syncs, after both changed w. */
const ORDERS: Record<string, (out: Device, gone: Device) => Promise<unknown>> = {
  'the deletion first': async (_out, gone) => gone.round(),
  'the taking out first': async (out) => out.round(),
  'each in a storage location of its own first': async (out, gone) => {
    out.away = new Set(['two']);
    gone.away = new Set(['one']);
    await out.round();
    await gone.round();
    out.away = gone.away = new Set();
  },
  'the same, the other one later': async (out, gone) => {
    out.away = new Set(['two']);
    gone.away = new Set(['one']);
    await gone.round();
    await out.round();
    out.away = gone.away = new Set();
  },
};

describe('taken out of the archive here, deleted from it there', () => {
  const cases = Object.keys(WAYS).flatMap((way) =>
    Object.keys(ORDERS).flatMap((order) =>
      [1, 2]
        .filter((count) => count === 2 || (!order.includes('own') && !order.includes('same')))
        .flatMap((count) =>
          (['pruned', 'by hand'] as const).flatMap((how) =>
            [true, false].map((outFirst) => ({ way, order, count, how, outFirst })),
          ),
        ),
    ),
  );
  it.each(cases)(
    '$way, $order, $count storage locations, $how: whole and once (next: $outFirst)',
    async ({ way, order, count, how, outFirst }) => {
      const note = how === 'by hand';
      const [a, b] = (await devices(count, undefined, note)) as [Device, Device];
      WAYS[way]!(a);
      if (how === 'pruned') b.closeOne();
      else b.tree.remove('w');
      expect(b.tree.get('w')).toBeUndefined();
      await ORDERS[order]!(a, b);
      await settle(...(outFirst ? [a, b] : [b, a]));
      for (const device of [a, b]) {
        expect(device.outline('w')).toEqual(whole(note));
        expect(device.tree.require('w')).toMatchObject({ listId: LIST, parentId: ROOT_ID });
        // Nothing beside it: no tab found again in a window of its own.
        expect(
          device.tree
            .childrenOf(ROOT_ID)
            .map((node) => node.id)
            .sort(),
        ).toEqual(
          [
            ...(way === 'dragged out' ? ['beside'] : []),
            ...(how === 'pruned' ? ['newer'] : []),
            'w',
          ].sort(),
        );
        const mark = (device.tree.require('w') as WindowNode).archivedAt;
        expect(mark).toBe(way.startsWith('opened and') ? 9000 : undefined);
      }
      // Quiet: nothing goes back and forth.
      expect([await a.round(), await b.round(), await a.round()]).toEqual([0, 0, 0]);
    },
  );

  it('opened there and known here before the deletion went out: it stays open all the time', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    b.closeOne();
    WAYS['opened']!(a);
    a.tree.update<TabNode>('t1', { chromeTabId: 50 });
    await a.round();
    await settle(b, a);
    expect(a.tree.require('w')).toMatchObject({ chromeWindowId: 5 });
    expect(a.tree.require('t1')).toMatchObject({ chromeTabId: 50 });
    expect(b.outline('w')).toEqual(whole(false));
  });

  // The deleting device takes its deletion back later, which would hide it: it stays away.
  it('the deletion read first, the deleting device never back: whole and open at once', async () => {
    const [a, b, c] = (await devices(1, ['a', 'b', 'c'])) as [Device, Device, Device];
    b.closeOne();
    await b.round();
    WAYS['opened']!(a);
    a.tree.update<TabNode>('t1', { chromeTabId: 50 });
    await a.round();
    expect(a.tree.require('w')).toMatchObject({ chromeWindowId: 5 });
    expect(a.tree.require('t1')).toMatchObject({ chromeTabId: 50 });
    await settle(c, a);
    for (const device of [a, c]) expect(device.outline('w')).toEqual(whole(false));
  });

  it('a group moved out, the deletion read first, the deleting device never back: whole', async () => {
    const [a, b, c] = (await devices(1, ['a', 'b', 'c'])) as [Device, Device, Device];
    a.window('beside');
    await settle(a, b, c);
    b.closeOne();
    await b.round();
    a.tree.move('g', 'beside');
    await settle(a, c);
    for (const device of [a, c]) {
      expect(device.tree.get('g')?.parentId).toBe('beside');
      expect(device.tree.childrenOf('g').map((node) => node.id)).toEqual(['t2', 't3']);
      expect(device.tree.get('w')).toBeUndefined();
    }
  });

  it('deleted by a third device too, which reads both before it sends anything', async () => {
    const [a, b, c] = (await devices(2, ['a', 'b', 'c'])) as [Device, Device, Device];
    a.away = new Set(['two']);
    b.away = new Set(['one']);
    a.sync.takeFromArchive(['w']);
    for (const device of [b, c]) device.tree.remove('w');
    await b.round();
    // Taken out later than deleted, not in the same millisecond: the window is there, its tabs not.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await a.round();
    a.away = b.away = new Set();
    await c.round();
    await settle(a, b, c);
    for (const device of [a, b, c]) expect(device.outline('w')).toEqual(whole(false));
  });

  it('deleted later by a third device as well: what was in it waits for the window', () => {
    const at = (second: number, member: string) =>
      `${String(second).padStart(13, '0')}:0000:${member}`;
    const state = emptyState();
    const made = {
      fields: { type: 'window', archivedAt: 5 },
      place: { parent: ROOT_ID, after: null },
    };
    applyEvents(state, [
      { node: 'w', hlc: at(1, 'a'), ...made },
      { node: 't1', hlc: at(1, 'a'), fields: { type: 'tab' }, place: { parent: 'w', after: null } },
      { node: 'w', hlc: at(2, 'b'), deleted: true },
      { node: 't1', hlc: at(3, 'b'), deleted: true },
      { node: 'w', hlc: at(4, 'c'), deleted: true },
      { node: 'w', hlc: at(2, 'a'), fields: { archivedAt: null } },
    ]);
    const pruned = [{ id: 'w', archivedAt: 5, ids: ['w', 't1'], from: at(2, 'b'), to: at(3, 'b') }];
    const clock = new Clock('b');
    expect(takeBackDeletions(state, pruned, clock)).toEqual({ events: [], pruned });
    applyEvents(state, [{ node: 'w', hlc: at(5, 'c'), fields: { type: 'window' } }]);
    const { events, pruned: left } = takeBackDeletions(state, pruned, clock);
    expect(events.map((event) => event.node)).toEqual(['t1']);
    expect(left).toEqual([]);
    expect(materialize(state).get('w')?.children).toEqual(['t1']);
  });

  it('a group dragged out of it stays with its tabs', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    a.window('beside');
    a.tree.move('g', 'beside');
    b.closeOne();
    await b.round();
    await settle(a, b);
    for (const device of [a, b]) {
      expect(device.tree.get('w')).toBeUndefined();
      expect(device.outline('g')).toEqual([
        'g',
        [
          ['t2', []],
          ['t3', []],
        ],
      ]);
    }
  });

  it('what was changed in it elsewhere before the deletion is there', async () => {
    const [a, b, c] = (await devices(1, ['a', 'b', 'c'])) as [Device, Device, Device];
    c.tree.update<TabNode>('t1', { note: 'from c' });
    await c.round();
    a.sync.takeFromArchive(['w']);
    b.tree.remove('w');
    await b.round();
    await settle(a, b, c);
    for (const device of [a, b, c]) {
      expect(device.outline('w')).toEqual(whole(false));
      expect(device.tree.require('t1')).toMatchObject({ note: 'from c' });
    }
  });

  it('deleted by two devices at once, taken out by a third that synced before', async () => {
    for (const order of [0, 1]) {
      const [a, b, c] = (await devices(2, ['a', 'b', 'c'])) as [Device, Device, Device];
      a.away = new Set(['two']);
      b.away = c.away = new Set(['one']);
      a.sync.takeFromArchive(['w']);
      for (const device of [b, c]) device.closeOne(`new-${order}`);
      for (const device of [a, b, c]) await device.round();
      a.away = b.away = c.away = new Set();
      await settle(...(order ? [a, b, c] : [c, b, a]));
      for (const device of [a, b, c]) expect(device.outline('w')).toEqual(whole(false));
    }
  });

  it('moved to another list, it stays there and does not come back in this one', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    a.sync.takeFromArchive(['w']);
    a.tree.update<WindowNode>('w', { listId: OTHER });
    b.closeOne();
    await b.round();
    await settle(a, b);
    expect(a.outline('w')).toEqual(whole(false));
    expect((a.tree.require('w') as WindowNode).listId).toBe(OTHER);
    expect(b.tree.get('w')).toBeUndefined();
  });
});

describe('together with a crash of the computer', () => {
  /** The tree or the record of a device as it was at a moment, with the number of then. */
  const at = (device: Device) =>
    structuredClone({ nodes: [...device.tree.all()], record: device.record });
  const treeBack = (device: Device, then: ReturnType<typeof at>) => {
    for (const node of device.tree.childrenOf(ROOT_ID)) device.tree.remove(node.id);
    const add = (parent: NodeId) => {
      for (const node of then.nodes.filter((each) => each.parentId === parent)) {
        const { children, parentId, ...rest } = node;
        void children;
        void parentId;
        device.tree.insert(rest as never, parent);
        add(node.id);
      }
    };
    add(ROOT_ID);
    device.agreed = then.record.agreed;
  };

  it.each(['tree', 'record'] as const)(
    'the %s of the device that deleted it goes back to before: whole and once',
    async (part) => {
      for (const synced of [false, true]) {
        const [a, b] = (await devices(1)) as [Device, Device];
        const before = at(b);
        b.closeOne();
        await b.round();
        a.sync.takeFromArchive(['w']);
        if (synced) await settle(a, b);
        b.agreed = b.record.agreed;
        if (part === 'tree') treeBack(b, before);
        else b.record = before.record;
        await settle(a, b);
        for (const device of [a, b]) expect(device.outline('w')).toEqual(whole(false));
      }
    },
  );

  it.each(['tree', 'record'] as const)(
    'both out, then the %s of the deleting device goes back: whole and once',
    async (part) => {
      for (const when of ['before', 'after'] as const) {
        const [a, b] = (await devices(2)) as [Device, Device];
        const before = at(b);
        a.sync.takeFromArchive(['w']);
        b.closeOne();
        a.away = new Set(['two']);
        b.away = new Set(['one']);
        await a.round();
        await b.round();
        a.away = b.away = new Set();
        if (when === 'after') await settle(a, b);
        b.agreed = b.record.agreed;
        if (part === 'tree') treeBack(b, before);
        else b.record = before.record;
        await settle(a, b);
        for (const device of [a, b]) {
          expect(device.outline('w')).toEqual(whole(false));
          expect((device.tree.require('w') as WindowNode).archivedAt).toBeUndefined();
        }
      }
    },
  );

  /** What one device does on its own, in steps, each synced: then all of w is gone for good. */
  const ALONE: Record<string, ((device: Device) => void)[]> = {
    'a window taken out and deleted': [
      (d) => void d.sync.takeFromArchive(['w']),
      (d) => d.tree.remove('w'),
    ],
    'a window opened, closed and pruned later': [
      WAYS['opened and closed into the archive again']!,
      (d) => d.tree.remove('w'),
    ],
    'a tab dragged out and deleted, then the window pruned': [
      (d) => d.tree.move('t1', 'beside'),
      (d) => d.tree.remove('t1'),
      (d) => d.closeOne(),
    ],
    'a group dragged out and deleted, then the window pruned': [
      (d) => d.tree.move('g', 'beside'),
      (d) => d.tree.remove('g'),
      (d) => d.closeOne(),
    ],
    'a star put on a tab, the window deleted': [
      (d) => void d.sync.setFavorite(['t2'], true),
      (d) => d.tree.remove('w'),
    ],
    'a note put on a tab, the window deleted': [
      (d) => void d.tree.update<TabNode>('t1', { note: 'keep' }),
      (d) => d.tree.remove('w'),
    ],
    'a note put beside the tabs, the window deleted': [
      (d) => void d.tree.insert({ id: 'n', type: 'note', text: 'keep' }, 'w'),
      (d) => d.tree.remove('w'),
    ],
  };
  it.each(Object.keys(ALONE).flatMap((what) => [1, 2].map((count) => ({ what, count }))))(
    '$what by one device, then its record goes back: all stays deleted ($count)',
    async (how) => {
      const [a, b] = (await devices(how.count)) as [Device, Device];
      b.window('beside');
      await settle(a, b);
      const before = at(b);
      for (const step of ALONE[how.what]!) {
        step(b);
        await b.round();
        await a.round();
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      b.agreed = b.record.agreed;
      b.record = before.record;
      await settle(b, a);
      for (const device of [a, b]) {
        for (const id of ['w', 't1', 'g', 't2', 't3', 'n'])
          expect(device.tree.get(id), id).toBeUndefined();
        expect(device.outline('beside')).toEqual(['beside', [['beside-t', []]]]);
      }
    },
  );

  it('taken out elsewhere, read here and deleted, then the record goes back: it comes back', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    const before = at(b);
    a.sync.takeFromArchive(['w']);
    await settle(a, b);
    b.tree.remove('w');
    await settle(b, a);
    expect(a.tree.get('w')).toBeUndefined();
    b.agreed = b.record.agreed;
    b.record = before.record;
    await settle(b, a);
    // The old record does not say that the change was known here: keeping wins.
    for (const device of [a, b]) expect(device.outline('w')).toEqual(whole(false));
  });

  it('a star put on one tab there and on another one here, then the record goes back', async () => {
    const [a, b] = (await devices(2)) as [Device, Device];
    const before = at(b);
    b.sync.setFavorite(['t2'], true);
    await b.round();
    a.sync.setFavorite(['t1'], true);
    b.tree.remove('w');
    a.away = new Set(['two']);
    b.away = new Set(['one']);
    await a.round();
    await b.round();
    a.away = b.away = new Set();
    b.agreed = b.record.agreed;
    b.record = before.record;
    await settle(b, a);
    for (const device of [a, b]) expect(device.outline('w')).toEqual(whole(false));
  });

  it('both out, the record of the deleting device back, its numbers missing in one location', async () => {
    const [a, b] = (await devices(2)) as [Device, Device];
    const before = at(b);
    a.sync.takeFromArchive(['w']);
    b.closeOne();
    a.away = new Set(['two']);
    b.away = new Set(['one']);
    await a.round();
    await b.round();
    // Its packs are in location two only; it goes on in location one, with those numbers unused
    // there, and reads them back later.
    b.agreed = b.record.agreed;
    b.record = before.record;
    b.window('more');
    // Later than what it sent before: its clock does not know of that any more.
    await new Promise((resolve) => setTimeout(resolve, 5));
    b.away = new Set(['two']);
    await b.round();
    a.away = b.away = new Set();
    await settle(b, a);
    for (const device of [a, b]) {
      expect(device.outline('w')).toEqual(whole(false));
      expect(device.outline('more')).toEqual(['more', [['more-t', []]]]);
    }
  });

  it.each(['tree', 'record'] as const)(
    'the %s of the device that took it out goes back to before: whole and once',
    async (part) => {
      const [a, b] = (await devices(1)) as [Device, Device];
      const before = at(a);
      a.sync.takeFromArchive(['w']);
      await a.round();
      b.closeOne();
      a.agreed = a.record.agreed;
      if (part === 'tree') treeBack(a, before);
      else a.record = before.record;
      await settle(b, a);
      for (const device of [a, b]) {
        expect(device.outline('w')).toEqual(whole(false));
        expect((device.tree.require('w') as WindowNode).archivedAt).toBeUndefined();
      }
    },
  );
});

describe('changed in the archive here, deleted from it there, in every order', () => {
  const orders = Object.keys(ORDERS).flatMap((order) =>
    [1, 2]
      .filter((count) => count === 2 || (!order.includes('own') && !order.includes('same')))
      .flatMap((count) => [true, false].map((outFirst) => ({ order, count, outFirst }))),
  );
  /** Both change w, sync in that order, and settle. */
  async function run(
    { order, count, outFirst }: (typeof orders)[number],
    change: (device: Device) => void,
    remove: (device: Device) => void = (device) => device.closeOne(),
  ) {
    const [a, b] = (await devices(count)) as [Device, Device];
    for (const id of ['beside', 'too']) a.window(id);
    await settle(a, b);
    change(a);
    remove(b);
    await ORDERS[order]!(a, b);
    await settle(...(outFirst ? [a, b] : [b, a]));
    expect([await a.round(), await b.round(), await a.round()]).toEqual([0, 0, 0]);
    expect(b.outline(ROOT_ID)).toBeDefined();
    return [a, b] as const;
  }
  const inBeside = (device: Device) =>
    device.tree
      .childrenOf('beside')
      .map((node) => node.id)
      .sort();

  it.each(orders)('a tab dragged out of it ($order, $count, $outFirst)', async (how) => {
    for (const device of await run(how, (a) => a.tree.move('t1', 'beside'))) {
      expect(inBeside(device)).toEqual(['beside-t', 't1']);
      // The group can be there without its tabs, as its neighbour went.
      for (const id of ['w', 't2', 't3']) expect(device.tree.get(id)).toBeUndefined();
    }
  });

  it.each(orders)('a group dragged out of it ($order, $count, $outFirst)', async (how) => {
    for (const device of await run(how, (a) => a.tree.move('g', 'beside'))) {
      expect(device.outline('g')).toEqual([
        'g',
        [
          ['t2', []],
          ['t3', []],
        ],
      ]);
      expect(inBeside(device)).toEqual(['beside-t', 'g']);
      expect(device.tree.get('t1')).toBeUndefined();
    }
  });

  it.each(orders)(
    'taken out, and a tab of it dragged on ($order, $count, $outFirst)',
    async (how) => {
      const all = await run(how, (a) => {
        a.sync.takeFromArchive(['w']);
        a.tree.move('t1', 'beside');
      });
      for (const device of all) {
        expect(inBeside(device)).toEqual(['beside-t', 't1']);
        expect(device.outline('w')).toEqual([
          'w',
          [
            [
              'g',
              [
                ['t2', []],
                ['t3', []],
              ],
            ],
          ],
        ]);
      }
    },
  );

  const keeps: Record<string, (device: Device) => void> = {
    'a star on a tab': (d) => void d.sync.setFavorite(['t2'], true),
    'a note on a tab': (d) => void d.tree.update<TabNode>('t1', { note: 'keep' }),
    'a note beside the tabs': (d) =>
      void d.tree.insert({ id: 'n', type: 'note', text: 'keep' }, 'w'),
  };
  it.each(orders.flatMap((how) => Object.keys(keeps).map((keep) => ({ ...how, keep }))))(
    '$keep put into it ($order, $count, $outFirst)',
    async ({ keep, ...how }) => {
      for (const device of await run(how, keeps[keep]!)) {
        expect(device.outline('w')).toEqual(whole(keep.includes('beside')));
        expect(holdsKept((id) => device.tree.get(id), 'w')).toBe(true);
      }
    },
  );

  it.each(orders)('a tab only renamed keeps nothing ($order, $count, $outFirst)', async (how) => {
    for (const device of await run(how, (a) => a.tree.update<TabNode>('t1', { title: 'other' }))) {
      expect(device.tree.get('g')).toBeUndefined();
      expect(device.tree.get('t2')).toBeUndefined();
    }
  });

  it.each(orders)(
    'one more star in a window kept already ($order, $count, $outFirst)',
    async (how) => {
      const [a, b] = (await devices(how.count)) as [Device, Device];
      a.sync.setFavorite(['t2'], true);
      await settle(a, b);
      a.tree.update<TabNode>('t1', { title: 'other' });
      b.tree.remove('w');
      await ORDERS[how.order]!(a, b);
      await settle(...(how.outFirst ? [a, b] : [b, a]));
      for (const device of [a, b]) expect(device.tree.get('g')).toBeUndefined();
    },
  );

  // Its mark renewed in the step (`settleArchiveTimes`): later than the deletion, it stays.
  it.each(orders)(
    'its name taken away, deleted there by hand ($order, $count, $outFirst)',
    async (how) => {
      const [a, b] = (await devices(how.count)) as [Device, Device];
      a.tree.update<WindowNode>('w', { name: 'Trip' });
      await settle(a, b);
      a.sync.rename('w', '');
      b.tree.remove('w');
      await ORDERS[how.order]!(a, b);
      await settle(...(how.outFirst ? [a, b] : [b, a]));
      for (const device of [a, b]) {
        expect(device.outline('w')).toEqual(whole(false));
        const w = device.tree.require('w') as WindowNode;
        expect([w.name, w.parentId]).toEqual([undefined, ROOT_ID]);
        expect(w.archivedAt).toBeGreaterThan(5);
      }
      expect([await a.round(), await b.round(), await a.round()]).toEqual([0, 0, 0]);
    },
  );

  // Empty here for a round until the deleting device takes its deletion back.
  it.each<[string, (device: Device) => void]>([
    ['folded', (d) => d.tree.update<WindowNode>('w', { collapsed: true })],
    ['set to go on in order', (d) => d.tree.update<WindowNode>('w', { nextOnClose: 'order' })],
  ])('both out, %s while it waits for its entries: whole', async (_name, step) => {
    const [a, b] = (await devices(2)) as [Device, Device];
    WAYS['opened and closed into the archive again']!(a);
    b.closeOne();
    a.away = new Set(['two']);
    b.away = new Set(['one']);
    await b.round();
    await a.round();
    a.away = b.away = new Set();
    await a.round();
    expect(a.tree.childrenOf('w')).toEqual([]);
    step(a);
    await settle(a, b);
    for (const device of [a, b]) expect(device.outline('w')).toEqual(whole(false));
  });

  // The third device has the window without its entries for a round: it keeps it.
  it.each(
    ['opened and closed into the archive again', 'its name taken away'].flatMap((way) =>
      [true, false].map((third) => ({ way, third })),
    ),
  )(
    'both out, a third device reads them before the deletion is taken back: $way (next: $third)',
    async ({ way, third }) => {
      const [a, b, c] = (await devices(2, ['a', 'b', 'c'])) as [Device, Device, Device];
      if (way === 'its name taken away') {
        a.tree.update<WindowNode>('w', { name: 'Trip' });
        await settle(a, b, c);
        a.sync.rename('w', '');
        b.tree.remove('w');
      } else {
        WAYS[way]!(a);
        b.closeOne();
      }
      a.away = new Set(['two']);
      b.away = new Set(['one']);
      await b.round();
      await a.round();
      a.away = b.away = new Set();
      await c.round();
      expect(c.tree.get('w')).toBeDefined();
      await settle(...(third ? [c, a, b] : [a, b, c]));
      for (const device of [a, b, c]) expect(device.outline('w')).toEqual(whole(false));
      expect([await a.round(), await b.round(), await c.round()]).toEqual([0, 0, 0]);
    },
  );

  it.each(orders)(
    'closed on both devices, deleted on one ($order, $count, $outFirst)',
    async (how) => {
      const all = await run(
        how,
        (a) => WAYS['opened and closed into the archive again']!(a),
        (b) => {
          b.sync.linkWindow('w', 7, { fromArchive: true });
          b.tree.update<WindowNode>('w', { chromeWindowId: null, archivedAt: 50 });
          b.closeOne();
        },
      );
      for (const device of all) {
        expect(device.outline('w')).toEqual(whole(false));
        // One over its size until the next window closes.
        expect(archivedOn(device)).toEqual(['newer', 'w']);
      }
      const [a, b] = all;
      b.time = 20_000;
      b.closeOne('last');
      await settle(a, b);
      for (const device of all) expect(archivedOn(device)).toEqual(['last']);
    },
  );
});

const archivedOn = (device: Device) =>
  device.tree
    .childrenOf(ROOT_ID)
    .flatMap((node) => (node.type === 'window' && node.archivedAt !== undefined ? [node.id] : []))
    .sort();

it('an archive of 600 windows cleared while four are taken out elsewhere: all four are whole', async () => {
  const [a, b] = (await devices(2)) as [Device, Device];
  for (let i = 0; i < 600; i++) a.window(`m${i}`, 10 + i, [`m${i}-1`, `m${i}-2`]);
  await settle(a, b);
  a.away = new Set(['two']);
  b.away = new Set(['one']);
  const out = ['m0', 'm200', 'm400', 'm599'];
  a.sync.takeFromArchive(out);
  for (const id of archivedOn(b)) b.tree.remove(id);
  await a.round();
  await b.round();
  a.away = b.away = new Set();
  await settle(a, b);
  for (const device of [a, b]) {
    expect(archivedOn(device)).toEqual([]);
    for (const id of out) {
      expect(device.outline(id)).toEqual([
        id,
        [
          [`${id}-1`, []],
          [`${id}-2`, []],
        ],
      ]);
    }
  }
});

describe('deletions made on purpose', () => {
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  const bothOut = async (first: Device, second: Device) => {
    first.away = new Set(['two']);
    second.away = new Set(['one']);
    await first.round();
    await pause();
    await second.round();
    first.away = second.away = new Set();
    await settle(first, second);
  };

  it('a tab deleted by hand in the round that deletes its window gives way with it', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    a.sync.takeFromArchive(['w']);
    b.tree.remove('t1');
    b.closeOne();
    await a.round();
    await settle(b, a);
    for (const device of [a, b]) expect(device.outline('w')).toEqual(whole(false));
  });

  it('a tab deleted by hand in an earlier round stays deleted', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    b.tree.remove('t1');
    await b.round();
    a.sync.takeFromArchive(['w']);
    b.closeOne();
    await a.round();
    await settle(b, a);
    for (const device of [a, b]) {
      expect(device.tree.get('t1')).toBeUndefined();
      expect(device.outline('g')).toEqual([
        'g',
        [
          ['t2', []],
          ['t3', []],
        ],
      ]);
      expect(device.tree.get('w')).toBeDefined();
    }
  });

  it.each(['a tab of it', 'the window itself'])(
    'both out, %s deleted where it was taken out: gives way to a newer deletion there',
    async (what) => {
      const [a, b] = (await devices(2)) as [Device, Device];
      a.sync.takeFromArchive(['w']);
      a.away = new Set(['two']);
      await a.round();
      a.tree.remove(what === 'a tab of it' ? 't1' : 'w');
      b.closeOne();
      await bothOut(a, b);
      for (const device of [a, b]) {
        // The tab can come after the group, which had become the first one without it.
        const inside = device.tree.childrenOf('w').map((node) => node.id);
        expect(inside.sort()).toEqual(['g', 't1']);
        expect(device.tree.childrenOf('g').map((node) => node.id)).toEqual(['t2', 't3']);
      }
    },
  );

  it('deleted by a device that had read that it was taken out: it stays deleted', async () => {
    const [a, b] = (await devices(2)) as [Device, Device];
    a.sync.takeFromArchive(['w']);
    await settle(a, b);
    b.tree.remove('w');
    a.tree.update<TabNode>('t1', { title: 'other' });
    await bothOut(a, b);
    for (const device of [a, b]) {
      for (const id of ['w', 'g', 't2', 't3']) expect(device.tree.get(id)).toBeUndefined();
    }
  });
});

describe('a deletion stays one', () => {
  const gone = (...all: Device[]) => {
    for (const device of all) {
      for (const id of ['w', 't1', 'g', 't2', 't3']) expect(device.tree.get(id)).toBeUndefined();
    }
  };

  it('from the archive, with no one taking it out', async () => {
    const [a, b] = (await devices(2)) as [Device, Device];
    b.closeOne();
    a.tree.update<TabNode>('t1', { favIconUrl: undefined });
    await settle(a, b);
    gone(a, b);
  });

  it('once the device that deletes it knows that it was taken out', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    a.sync.takeFromArchive(['w']);
    await settle(a, b);
    b.tree.remove('w');
    await settle(b, a);
    gone(a, b);
  });

  it('made by the device that took it out, before and after the other one deleted it', async () => {
    for (const synced of [false, true]) {
      const [a, b] = (await devices(1)) as [Device, Device];
      a.sync.takeFromArchive(['w']);
      if (synced) await a.round();
      a.tree.remove('w');
      b.closeOne();
      await b.round();
      await settle(a, b);
      gone(a, b);
    }
  });

  it('after it came back once', async () => {
    const [a, b] = (await devices(2)) as [Device, Device];
    b.closeOne();
    a.sync.takeFromArchive(['w']);
    await b.round();
    await settle(a, b);
    expect(b.outline('w')).toEqual(whole(false));
    a.tree.remove('w');
    await settle(a, b);
    gone(a, b);
  });

  it('of one tab on purpose, in a window that stays', async () => {
    const [a, b] = (await devices(1)) as [Device, Device];
    b.tree.remove('t1');
    a.sync.takeFromArchive(['w']);
    await b.round();
    await settle(a, b);
    for (const device of [a, b]) {
      expect(device.tree.get('t1')).toBeUndefined();
      expect(device.outline('g')).toEqual([
        'g',
        [
          ['t2', []],
          ['t3', []],
        ],
      ]);
    }
  });
});

it.each<[string, unknown]>([
  ['no ids', { id: 'x', archivedAt: 5, from: '1', to: '2' }],
  ['ids of another kind', { id: 'x', archivedAt: 5, ids: [1], from: '1', to: '2' }],
  ['no times', { id: 'x', archivedAt: 5, ids: ['x'] }],
  ['no mark', { id: 'x', ids: ['x'], from: '1', to: '2' }],
  ['nothing', null],
  ['a text', 'x'],
])('a memory with an entry that has %s does not stop the list', async (_what, bad) => {
  for (const stored of [(good: unknown[]) => [bad, ...good], () => bad]) {
    const [a, b] = (await devices(2)) as [Device, Device];
    b.closeOne();
    a.sync.takeFromArchive(['w']);
    a.away = new Set(['two']);
    b.away = new Set(['one']);
    await a.round();
    await b.round();
    a.away = b.away = new Set();
    b.record.pruned = stored(b.record.pruned!) as never;
    b.window('more');
    await settle(b, a);
    expect(a.outline('more')).toEqual(['more', [['more-t', []]]]);
    expect(b.record.pruned).toBeUndefined();
    // What is sound in it still counts.
    if (Array.isArray(stored([]))) expect(a.outline('w')).toEqual(whole(false));
  }
});

it('a list remembers the deletions of the newest exchanges, and never cuts one', () => {
  const at = (second: number) => `${String(second).padStart(13, '0')}:0000:a`;
  const windows = (name: string, count: number, size: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `${name}${i}`,
      archivedAt: i,
      ids: Array.from({ length: size }, (__, k) => `${name}${i}-${k}`),
    }));
  const gone = (second: number) => [{ node: 'x', hlc: at(second), deleted: true as const }];
  // Everything of one exchange, however large.
  const large = rememberPruned([], windows('a', 30, 1000), gone(1));
  expect(large).toHaveLength(30);
  // The next one takes the place of the older.
  const next = rememberPruned(large, windows('b', 2, 1000), gone(2));
  expect(next.filter(({ from }) => from === at(1))).toHaveLength(MAX_PRUNED_ENTRIES / 1000 - 2);
  expect(next.slice(-2).map(({ id }) => id)).toEqual(['b0', 'b1']);
});

it('the archive keeps its size: one that is back in it counts, the next closing deletes the oldest', async () => {
  const [a, b] = (await devices(1)) as [Device, Device];
  WAYS['opened and closed into the archive again']!(a);
  b.closeOne();
  await b.round();
  await settle(a, b);
  b.time = 20_000;
  b.closeOne('last');
  await settle(a, b);
  for (const device of [a, b]) {
    expect(archivedOn(device)).toEqual(['last']);
  }
});

describe('random runs: three devices, two storage locations that are away at times', () => {
  it.each(seeds([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))(
    'a window taken out stays whole everywhere, and all agree and rest (seed %i)',
    async (seed) => {
      const random = seeded(seed);
      const all = await devices(2, ['a', 'b', 'c']);
      /** Taken out, and in no one's archive or bin since. */
      const out = new Set<string>();
      /** Tabs moved out of the archive, and the window they went to. */
      const moved = new Map<NodeId, NodeId>();
      /** Tabs moved or deleted on their own: not in their window any more. */
      const touched = new Set<NodeId>();
      const steps: string[] = [];
      for (let step = 1; step <= 60; step++) {
        const device = random.pick(all);
        const name = device.record.member;
        const here = device.tree.childrenOf(ROOT_ID).filter((node) => node.type === 'window');
        const archived = here.filter((node) => node.archivedAt !== undefined);
        const what = random.int(10);
        if (what < 3) {
          const id = `x${step}`;
          device.time = Math.max(...all.map((each) => each.time));
          device.window(id, ++device.time, [`${id}-1`, `${id}-2`]);
          device.sync.pruneArchive([LIST]);
          steps.push(`${name} closes ${id}`);
        } else if (what < 5 && archived.length > 0) {
          const { id } = random.pick(archived);
          if (random.chance(0.5)) device.sync.takeFromArchive([id]);
          else device.sync.rename(id, `name ${step}`);
          // Not one that is empty already: a window deleted everywhere can come back as a shell
          // when its neighbour goes.
          if (id !== 'w' && device.tree.require(id).children.length === 2) out.add(id);
          steps.push(`${name} takes out ${id}`);
        } else if (what === 9 && here.length > 1) {
          // Also single tabs go, out of the archive and within it.
          const from = random.pick(here);
          const [first] = from.children.filter((id) => device.tree.get(id)?.type === 'tab');
          const to = here.find((node) => node.archivedAt === undefined && node.id !== from.id);
          out.delete(from.id);
          if (first === undefined) continue;
          touched.add(first);
          if (to && random.chance(0.7)) {
            device.tree.move(first, to.id);
            out.delete(to.id);
            steps.push(`${name} moves ${first} to ${to.id}`);
            if (from.archivedAt !== undefined || moved.has(first)) moved.set(first, to.id);
          } else {
            device.tree.remove(first);
            moved.delete(first);
            steps.push(`${name} deletes ${first}`);
            await settleAll(all);
          }
        } else if (what === 5 && here.length > archived.length) {
          const { id } = random.pick(here.filter((node) => node.archivedAt === undefined));
          // With what it still has here, also what another one moved out of it meanwhile.
          for (const tabId of device.tree.require(id).children) moved.delete(tabId);
          device.tree.remove(id);
          out.delete(id);
          for (const [tabId, to] of moved) if (to === id) moved.delete(tabId);
          steps.push(`${name} deletes ${id}`);
          await settleAll(all);
        } else {
          device.away = new Set(['one', 'two'].filter(() => random.chance(0.35)));
          await device.round();
          steps.push(`${name} syncs, away: ${[...device.away].join()}`);
        }
      }
      await settleAll(all);
      const why = steps.join('\n');
      for (const device of all) {
        for (const id of out) {
          const tabs = [`${id}-1`, `${id}-2`].filter((each) => !touched.has(each));
          const here = device.tree.childrenOf(id).map((node) => node.id);
          expect(here, `${id} on ${device.record.member}\n${why}`).toEqual(
            expect.arrayContaining(tabs),
          );
        }
        for (const id of moved.keys()) {
          expect(device.tree.get(id), `${id} on ${device.record.member}\n${why}`).toBeDefined();
        }
        // Without the order of the windows: devices can sort those differently that several of
        // them added after the same one, once that is deleted.
        const windows = (of: Device) =>
          of.tree.childrenOf(ROOT_ID).map(({ id }) => JSON.stringify(of.outline(id)));
        expect(windows(device).sort(), why).toEqual(windows(all[0]!).sort());
      }
      for (const device of all) expect(await device.round(), why).toBe(0);
    },
    TIMEOUT,
  );
  const settleAll = async (all: Device[]) => {
    for (const device of all) device.away = new Set();
    await settle(...all);
  };
});
