/**
 * A window taken out of the archive on one device while another deletes it from its archive:
 * it stays, whole, whichever device syncs first and wherever their changes meet.
 */
import { describe, expect, it } from 'vitest';
import { closeInBrowser, seeded, seeds, TIMEOUT } from '../test/nothing-lost';
import { deviceId, listId, placeId } from '../tree/test-tree';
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
  async round() {
    const places = this.places.filter((place) => !this.away.has(place.id));
    const clock = clockFor(this.record);
    const pulled = await pull(this.record, places, plain, clock);
    const { applied, events } = exchange(this.record, this.tree, clock, pulled, false, this.agreed);
    this.agreed = undefined;
    if (applied) closeInBrowser(this.tree, applied.close);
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
    const archived = device.tree
      .childrenOf(ROOT_ID)
      .filter((node) => node.type === 'window' && node.archivedAt !== undefined);
    expect(archived.map((node) => node.id)).toEqual(['last']);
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
        } else if (what === 5 && here.length > archived.length) {
          const { id } = random.pick(here.filter((node) => node.archivedAt === undefined));
          device.tree.remove(id);
          out.delete(id);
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
          expect(device.outline(id), `${id} on ${device.record.member}\n${why}`).toEqual([
            id,
            [
              [`${id}-1`, []],
              [`${id}-2`, []],
            ],
          ]);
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
