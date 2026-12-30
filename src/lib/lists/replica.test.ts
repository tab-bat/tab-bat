import { MAX_AHEAD_MS, MAX_HELD_AHEAD, MAX_PACK_CHARS } from '../limits';
import { describe, expect, it } from 'vitest';
import {
  FileLog,
  MemoryStore,
  PackTaken,
  ServerLog,
  type EventLog,
  type LogCursor,
} from './event-log';
import { listView, mergeList } from './list-tree';
import {
  changedHere,
  clockFor,
  EventsLeftOut,
  exchange,
  neverRead,
  newListRecord,
  pull,
  pruneCovered,
  push,
  rekeyCanGo,
  startedOver,
  restart,
  snapshotDue,
  snapshotPlaces,
  WAIT_AT_MOST_MS,
  withoutPlaceState,
  writeSnapshots,
  type ListRecord,
  type Place,
  type Seal,
} from './replica';
import { applyEvents, Clock, type RoomEvent } from '../shared/crdt';
import { closingOutcome } from '../tree/closing';
import { tabsInOrder, waitingTabs } from '../tree/next-tab';
import { queueChanges, type QueueMove } from '../tree/queue';
import { TreeSync } from '../tree/sync';
import { Tree } from '../tree/tree';
import {
  closeInBrowser,
  report,
  runNothingLost,
  seeds,
  showingFirstTitles,
  takingBack,
  SHARED_LIST,
  TIMEOUT,
  type Layer,
} from '../test/nothing-lost';
import {
  PRIVATE_LIST,
  ROOT_ID,
  type NodeId,
  type TabNode,
  type TreeNode,
  type WindowNode,
  type ListId,
} from '../tree/types';
import { listId, deviceId, placeId } from '../tree/test-tree';
import type { DeviceId } from '../guards';

const plain: Seal = {
  seal: async (events: RoomEvent[]) => JSON.stringify(events),
  open: async (data: string) => JSON.parse(data) as RoomEvent[],
};

const tab = (id: string, title = id) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://${id}`,
  title,
  pinned: false,
  active: false,
});

/** A device: its tree with its own other list, and its record of the shared list "s". */
class Device {
  tree = Tree.empty();
  record: ListRecord;
  /** Devices removed here. */
  gone = new Set<string>();
  constructor(
    name: string,
    readonly places: Place[],
    public seal: Seal = plain,
  ) {
    this.record = newListRecord(listId('s'), deviceId(name));
    this.tree.insert(
      {
        id: `own-${name}`,
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: listId('own'),
      },
      ROOT_ID,
    );
  }
  async round() {
    const clock = clockFor(this.record);
    const pulled = await pull(
      this.record,
      this.places,
      this.seal,
      clock,
      undefined,
      undefined,
      this.gone,
    );
    const { applied, events } = exchange(this.record, this.tree, clock, pulled);
    // The browser closes what was deleted elsewhere, a window with what is in it.
    if (applied) closeInBrowser(this.tree, applied.close);
    await push(this.record, this.places, this.seal, events);
    // As the sync does: a snapshot when one is due, so in the same round as a pack that
    // jumps over numbers (a place emptied, a new key).
    if (snapshotDue(this.record, 0)) {
      await writeSnapshots(this.record, this.places, this.seal, this.record.seq);
    }
  }
}

function shape(nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId = ROOT_ID): unknown[] {
  return (nodes.get(id)?.children ?? []).map((child) => {
    const node = nodes.get(child)!;
    const label = node.type === 'tab' ? `${child}:${(node as TabNode).title}` : child;
    return node.children.length > 0 ? [label, shape(nodes, child)] : label;
  });
}

describe('a field an older version did not know', () => {
  /** Takes the field off what a device last agreed, as an older version stored it. */
  const asOlder = (record: ListRecord) => {
    for (const [id, { fields, place }] of record.known) {
      const { startTab, ...rest } = fields;
      void startTab;
      record.known.set(id, { fields: rest, place });
    }
  };

  /** Two devices with window w and tabs t1, t2; b on an older version, a marked t1 since. */
  async function olderDevice() {
    const places = [{ id: placeId('folder'), log: new FileLog(new MemoryStore()) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t1'), 'w');
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    await b.round();
    a.tree.update<TabNode>('t1', { startTab: true });
    await a.round();
    await b.round();
    // What b has of it: in the state of the list, not in its tree nor in what it agreed.
    b.tree.update<TabNode>('t1', { startTab: undefined });
    asOlder(b.record);
    return { a, b };
  }

  it('is taken in when that device is updated, not sent as cleared, also without news', async () => {
    const { a, b } = await olderDevice();
    b.tree.update<TabNode>('t1', { title: 'renamed on b' });
    expect(changedHere(b.record, b.tree)).toBe(true);
    await b.round();
    expect(b.tree.get('t1')).toMatchObject({ startTab: true, title: 'renamed on b' });
    await a.round();
    expect(a.tree.get('t1')).toMatchObject({ startTab: true, title: 'renamed on b' });
  });

  it('does not make every entry look changed here: a tab deleted elsewhere goes', async () => {
    const { a, b } = await olderDevice();
    expect(changedHere(b.record, b.tree)).toBe(false);
    a.tree.remove('t2');
    await a.round();
    await b.round();
    expect(b.tree.get('t2')).toBeUndefined();
    await a.round();
    expect(a.tree.get('t2')).toBeUndefined();
  });

  it('both change the tab at once, one the mark and the other its note: both stay', async () => {
    const { a, b } = await olderDevice();
    await b.round();
    a.tree.update<TabNode>('t2', { startTab: true });
    b.tree.update<TabNode>('t2', { note: 'from b' });
    for (const device of [a, b, a]) await device.round();
    for (const device of [a, b]) {
      expect(device.tree.get('t2')).toMatchObject({ startTab: true, note: 'from b' });
    }
  });
});

describe('a window taken back from the archive on one device', () => {
  /** Two devices with window w (tabs t1, t2) in the archive, taken back on the first one. */
  async function archived(takenBack = true) {
    const places = [{ id: placeId('folder'), log: new FileLog(new MemoryStore()) }];
    const [a, b] = [new Device('a', places), new Device('b', places)];
    const w = { id: 'w', type: 'window' as const, chromeWindowId: null, createdAt: 0 };
    a.tree.insert({ ...w, listId: listId('s'), archivedAt: 5 }, ROOT_ID);
    for (const id of ['t1', 't2']) a.tree.insert(tab(id), 'w');
    await a.round();
    await b.round();
    if (takenBack) new TreeSync(a.tree).takeFromArchive(['w']);
    return { a, b };
  }
  const theWindow = (device: Device) => device.tree.require('w') as WindowNode;

  it('stays in the list of the other one too when it is closed there', async () => {
    const { a, b } = await archived();
    await a.round();
    await b.round();
    expect(theWindow(b)).toMatchObject({ archivedAt: undefined, keepInList: true });
    expect(closingOutcome(b.tree.map, 'w', 20, false)).toBe('keep');
  });

  it('so does one opened from the archive with “Keep in the list”, also where it is open too', async () => {
    const { a, b } = await archived(false);
    const [onA, onB] = [new TreeSync(a.tree), new TreeSync(b.tree)];
    onA.linkWindow('w', 5, { fromArchive: true });
    onB.linkWindow('w', 7, { fromArchive: true });
    expect(onB.isGhost('w')).toBe(true);
    onA.keepFromArchive(['w']);
    for (const device of [a, b, a, b]) await device.round();
    expect(theWindow(b)).toMatchObject({ archivedAt: undefined, keepInList: true });
    expect(onB.isGhost('w')).toBe(false);
    expect(closingOutcome(b.tree.map, 'w', 20, false)).toBe('keep');
  });
});

describe('the queue of a window worked tab by tab, changed on several devices', () => {
  const waits = (device: Device) =>
    waitingTabs(tabsInOrder(device.tree.map, 'w'), device.tree.require('w') as WindowNode).map(
      (t) => t.id,
    );
  const queue = (device: Device, ids: NodeId[], move: QueueMove) => {
    for (const { id, ...fields } of queueChanges(device.tree.map, ids, move)) {
      device.tree.update<TabNode>(id, fields);
    }
  };

  /** Two devices with the window w, tab by tab, and a to f saved in it. */
  async function two() {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: listId('s'),
        nextOnClose: 'order',
      },
      ROOT_ID,
    );
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) a.tree.insert(tab(id), 'w');
    await a.round();
    await b.round();
    const meet = async () => {
      for (const device of [a, b, a, b]) await device.round();
    };
    return { a, b, meet, folder };
  }

  it('both add and move at once: both have the same queue with every tab of it, and rest', async () => {
    const { a, b, meet, folder } = await two();
    queue(a, ['a', 'b'], 'end');
    await meet();
    expect(waits(b)).toEqual(['a', 'b']);
    queue(a, ['c', 'd'], 'end');
    queue(b, ['e'], 'next');
    queue(b, ['f'], 'end');
    await meet();
    expect(waits(a)).toEqual(waits(b));
    expect(waits(a).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(waits(a)[0]).toBe('e');
    // Nothing goes back and forth: no more packs.
    const files = folder.files.size;
    await meet();
    expect(folder.files.size).toBe(files);
    // One takes a tab out while the other counts all anew.
    queue(a, ['a'], 'remove');
    for (const id of ['c', 'd', 'f', 'b']) queue(b, [id], 2);
    await meet();
    expect(waits(a)).toEqual(waits(b));
    expect(waits(a)).not.toContain('a');
    expect(waits(a)).toHaveLength(5);
  });

  it('one deletes a queued tab while the other moves it: it comes back as any changed entry, once', async () => {
    const { a, b, meet } = await two();
    queue(a, ['a', 'b', 'c'], 'end');
    await meet();
    a.tree.remove('b');
    queue(b, ['b'], 'end');
    await meet();
    expect(waits(a)).toEqual(waits(b));
    expect(waits(a)).toEqual(['a', 'c', 'b']);
  });

  it('a device on a version without the queue: what it writes of the tab leaves its place', async () => {
    const { a, b, meet } = await two();
    queue(a, ['c', 'a', 'e'], 'end');
    await meet();
    // What it has of the places: in the state of the list, not in its tree or what it agreed.
    const older = () => {
      for (const node of b.tree.all()) {
        if (node.type === 'tab') b.tree.update<TabNode>(node.id, { queueOrder: undefined });
      }
      for (const [id, { fields, place }] of b.record.known) {
        const { queueOrder, ...rest } = fields;
        void queueOrder;
        b.record.known.set(id, { fields: rest, place });
      }
    };
    older();
    b.tree.update<TabNode>('a', { title: 'renamed on b' });
    // Its single mark, on another tab.
    b.tree.update<TabNode>('a', { readingMark: undefined });
    b.tree.update<TabNode>('d', { readingMark: true });
    await meet();
    expect(a.tree.get('a')).toMatchObject({ title: 'renamed on b' });
    expect(waits(a)).toEqual(['d', 'a', 'c', 'e']);
    expect(waits(b)).toEqual(waits(a));
  });
});

describe('a key change made here', () => {
  // It empties every storage location of the list and sends it anew from the record.
  it('goes out only from a record something was read into, or a list active here without one', () => {
    const empty = newListRecord(listId('l'), deviceId('dev-a'));
    expect(rekeyCanGo(empty, true)).toBe(false);
    expect(rekeyCanGo({ ...empty, cursors: { [placeId('p')]: {} } }, false)).toBe(true);
    const state = new Map(empty.state);
    state.set('w', { id: 'w', fields: {}, deleted: false } as never);
    expect(rekeyCanGo({ ...empty, state }, false)).toBe(true);
    expect(rekeyCanGo(undefined, true)).toBe(true);
    expect(rekeyCanGo(undefined, false)).toBe(false);
  });
});

describe('a list shared through a folder', () => {
  it('reaches the other device and comes back the same, other lists untouched', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: listId('s'),
        name: 'Holiday',
      },
      ROOT_ID,
    );
    a.tree.insert(tab('t1', 'Hotel'), 'w');
    await a.round();
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
    expect(b.tree.get('own-a')).toBeUndefined();
    expect(b.tree.require('w').listId).toBe('s');
    // Both change at once: both changes arrive on both.
    a.tree.update<TabNode>('t1', { title: 'Hotel by the lake' });
    b.tree.insert(tab('t2', 'Train'), 'w');
    await a.round();
    await b.round();
    await a.round();
    expect(shape(listView(a.tree, listId('s')))).toEqual([
      ['w', ['t1:Hotel by the lake', 't2:Train']],
    ]);
    expect(shape(listView(b.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
    // Nothing more to send once they agree.
    const files = folder.files.size;
    await a.round();
    await b.round();
    expect(folder.files.size).toBe(files);
  });

  it('a new device reads everything; two places side by side do not double anything', async () => {
    const one = new MemoryStore();
    const two = new MemoryStore();
    const both = [
      { id: placeId('one'), log: new FileLog(one) },
      { id: placeId('two'), log: new FileLog(two) },
    ];
    const a = new Device('a', both);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    for (let i = 0; i < 5; i++) {
      a.tree.insert(tab(`t${i}`), 'w');
      await a.round();
    }
    a.tree.remove('t2');
    await a.round();
    const late = new Device('c', [{ id: placeId('two'), log: new FileLog(two) }]);
    await late.round();
    expect(shape(listView(late.tree, listId('s')))).toEqual([
      ['w', ['t0:t0', 't1:t1', 't3:t3', 't4:t4']],
    ]);
    const mixed = new Device('d', both);
    await mixed.round();
    expect(shape(listView(mixed.tree, listId('s')))).toEqual(
      shape(listView(late.tree, listId('s'))),
    );
    expect(a.record.packs).toEqual([]);
  });
});

describe('a pack is written once', () => {
  it('not known whether a pack is there: it is not written, and the push fails', async () => {
    const store = new MemoryStore();
    const log = new FileLog(store);
    const list = listId('11111111-2222-3333-4444-555555555555');
    await log.append(list, deviceId('a'), [{ seq: 1, data: '["first"]' }]);
    const path = `lists/${list}/events/a/0000000001.json`;
    const offline = Object.assign(Object.create(store) as MemoryStore, {
      stat: () => Promise.reject(new Error('offline')),
    });
    await expect(
      new FileLog(offline).append(list, deviceId('a'), [{ seq: 1, data: '["other"]' }]),
    ).rejects.toThrow('offline');
    expect(store.files.get(path)).toBe('["first"]');
    // Known to be there, the same pack: nothing to do.
    await log.append(list, deviceId('a'), [{ seq: 1, data: '["first"]' }]);
    // Known to be there with other content: left as it is, and the number is taken.
    await expect(
      log.append(list, deviceId('a'), [{ seq: 1, data: '["other"]' }]),
    ).rejects.toBeInstanceOf(PackTaken);
    expect(store.files.get(path)).toBe('["first"]');
  });

  it('an upload of its own that was cut off goes there again; a whole pack is left', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await b.round();
    // The next pack arrives in part, and the upload fails.
    const put = folder.put.bind(folder);
    folder.put = async (path, text) => {
      await put(path, text.slice(0, Math.floor(text.length / 2)));
      throw new Error('connection reset');
    };
    a.tree.insert(tab('t1', 'Hotel'), 'w');
    await expect(a.round()).rejects.toThrow('connection reset');
    expect(a.record.packs.map((pack) => pack.seq)).toEqual([2]);
    folder.put = put;
    await a.round();
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:Hotel']]]);
    // A whole pack of that number (written before a stop) is never written over.
    const path = `lists/s/events/a/0000000003.json`;
    folder.files.set(path, '[]');
    await expect(
      places[0]!.log.append(listId('s'), deviceId('a'), [{ seq: 3, data: '[{"x":1}]' }]),
    ).rejects.toBeInstanceOf(PackTaken);
    expect(folder.files.get(path)).toBe('[]');
    // Not known whether it is cut off (it cannot be read): nothing is written.
    folder.files.set(path, '[{');
    const offline = Object.assign(Object.create(folder) as MemoryStore, {
      get: () => Promise.reject(new Error('offline')),
    });
    await expect(
      new FileLog(offline).append(listId('s'), deviceId('a'), [{ seq: 3, data: '[]' }]),
    ).rejects.toThrow('offline');
    expect(folder.files.get(path)).toBe('[{');
  });
});

describe('a pack number taken there by another pack', () => {
  // Two installations under one device id (a copy of a profile, a record from before a stop):
  // both write pack 1. The second finds it taken: nothing is written over, the first one's
  // pack is read like another device's, and its own go there under new numbers.
  for (const kind of ['folder', 'server'] as const) {
    it(`in a ${kind}: nothing of either is lost`, async () => {
      const log =
        kind === 'folder' ? new FileLog(new MemoryStore()) : new ServerLog(memoryServer());
      let offline = false;
      const flaky: EventLog = Object.assign(Object.create(log) as EventLog, {
        append: (...args: Parameters<EventLog['append']>) =>
          offline ? Promise.reject(new Error('offline')) : log.append(...args),
      });
      const places = [{ id: placeId(kind), log: flaky }];
      const first = new Device('a', places);
      const second = new Device('a', places);
      first.tree.insert(
        { id: 'w1', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
        ROOT_ID,
      );
      second.tree.insert(
        { id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
        ROOT_ID,
      );
      // The second seals its pack 1, but cannot send it now.
      offline = true;
      await second.round().catch(() => undefined);
      expect(second.record.packs.map((pack) => pack.seq)).toEqual([1]);
      offline = false;
      await first.round();
      // Pack 1 there is the first one's: the second's goes under a new number.
      await second.round();
      expect(second.record.seq).toBeGreaterThan(1);
      for (let i = 0; i < 3; i++) {
        await first.round();
        await second.round();
      }
      expect(shape(listView(first.tree, listId('s')))).toEqual(['w1', 'w2']);
      expect(shape(listView(second.tree, listId('s')))).toEqual(['w1', 'w2']);
    });
  }
});

describe('a record gone back to before a pack only one place got (a crash)', () => {
  it('the number missing in the other place is passed over; its readers do not wait', async () => {
    const one = { id: placeId('one'), log: new FileLog(new MemoryStore()) };
    const two = { id: placeId('two'), log: new FileLog(new MemoryStore()) };
    const a = new Device('a', [one, two]);
    const reader = new Device('b', [two]);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await reader.round();
    const before = structuredClone(a.record);
    const nodes = structuredClone([...a.tree.all()]);
    // A round with the first place only, then the crash: the pack is in no record.
    a.tree.insert(tab('t'), 'w');
    const clock = clockFor(a.record);
    await push(a.record, [one], plain, exchange(a.record, a.tree, clock, false).events, [
      one.id,
      two.id,
    ]);
    const lost = a.record.seq;
    expect(lost).toBe(before.seq + 1);
    a.record = before;
    a.tree = Tree.fromNodes(nodes);
    for (let i = 0; i < 3; i++) await a.round();
    expect(shape(listView(a.tree, listId('s')))).toEqual([['w', ['t:t']]]);
    // Read everywhere: nothing held back any more, also not in its snapshots.
    expect(a.record.ownBefore).toBeUndefined();
    expect(a.record.cursors[two.id]?.[deviceId('a')]).toBeGreaterThanOrEqual(lost);
    await reader.round();
    expect(shape(listView(reader.tree, listId('s')))).toEqual([['w', ['t:t']]]);
    expect(reader.record.waitingSince).toBeUndefined();
  });

  /** A round with some of the places only; `snap`: with a snapshot, tidying up after it. */
  async function partly(
    device: Device,
    reach: Place[],
    all: Place[],
    snap = false,
    now = Date.now(),
  ) {
    const { record } = device;
    const clock = clockFor(record);
    const failed = () => undefined;
    const pulled = await pull(record, reach, plain, clock, failed, failed, device.gone, now);
    const { events } = exchange(record, device.tree, clock, pulled);
    const ids = all.map((place) => place.id);
    await push(record, reach, plain, events, ids, failed);
    if (!snap && !snapshotDue(record, 0)) return;
    if (snap) record.packsSince = 99;
    const written = await writeSnapshots(record, reach, plain, record.seq);
    if (snap) await pruneCovered(listId('s'), written, [deviceId('a'), deviceId('b')]);
  }
  const twoPlaces = () => {
    const q = new MemoryStore();
    const one = { id: placeId('one'), log: new FileLog(new MemoryStore()) };
    const two = { id: placeId('two'), log: new FileLog(q) };
    const a = new Device('a', [one, two]);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    const disk = () => structuredClone({ record: a.record, nodes: [...a.tree.all()] });
    const crash = (to: ReturnType<typeof disk>) => {
      a.record = to.record;
      a.tree = Tree.fromNodes(to.nodes);
    };
    return { q, one, two, both: [one, two], a, disk, crash };
  };
  const titles = (device: Device) => device.tree.childrenOf('w').map((node) => node.id);

  it('a number tidied away there held something else: taken from the snapshot, not passed over', async () => {
    const { q, one, two, both, a, disk, crash } = twoPlaces();
    const b = new Device('b', both);
    await a.round();
    await b.round();
    await a.round();
    const before = disk();
    // Only the second place: two packs, then everyone's snapshot, and the first pack goes.
    a.tree.insert(tab('gone'), 'w');
    await partly(a, [two], both);
    const number = a.record.seq;
    a.tree.insert(tab('next'), 'w');
    await partly(a, [two], both, true);
    await partly(b, both, both, true);
    const pack = (seq: number) => `lists/s/events/a/${String(seq).padStart(10, '0')}.json`;
    expect(q.files.has(pack(number))).toBe(false);
    expect(q.files.has(pack(number + 1))).toBe(true);
    crash(before);
    // Only the first place: the same number with something else.
    a.tree.insert(tab('other'), 'w');
    await partly(a, [one], both);
    expect(a.record.seq).toBe(number);
    // Its snapshots not readable for some rounds: nothing is concluded from that.
    const list = q.list.bind(q);
    q.list = (path) =>
      path.endsWith('/snapshots') ? Promise.reject(new Error('503')) : list(path);
    for (let i = 0; i < 3; i++) await partly(a, both, both);
    q.list = list;
    for (let i = 0; i < 3; i++) {
      await a.round();
      await b.round();
    }
    const late = new Device('c', both);
    await late.round();
    for (const device of [a, b, late]) {
      expect(titles(device).sort()).toEqual(['gone', 'next', 'other']);
    }
  });

  it('a covering snapshot cut off: waited for, up to the bound of any wait, then passed over', async () => {
    const { q, one, two, both, a, disk, crash } = twoPlaces();
    const b = new Device('b', both);
    await a.round();
    await b.round();
    await a.round();
    const before = disk();
    a.tree.insert(tab('gone'), 'w');
    await partly(a, [two], both);
    const number = a.record.seq;
    a.tree.insert(tab('next'), 'w');
    await partly(a, [two], both, true);
    await partly(b, both, both, true);
    crash(before);
    a.tree.insert(tab('other'), 'w');
    await partly(a, [one], both);
    for (const [path, text] of q.files) {
      if (path.includes('/snapshots/')) q.files.set(path, text.slice(0, text.length / 2));
    }
    const whole = q.put.bind(q);
    // Its own would be written anew; here every one in this place stays cut off.
    q.put = (path, text) =>
      path.includes('/snapshots/') ? Promise.reject(new Error('507')) : whole(path, text);
    const start = 1_000_000;
    const read = () => a.record.cursors[two.id]?.[deviceId('a')] ?? 0;
    const round = async (now: number) => {
      const clock = clockFor(a.record);
      const none = () => undefined;
      const pulled = await pull(a.record, both, plain, clock, none, none, new Set(), now);
      await push(a.record, both, plain, exchange(a.record, a.tree, clock, pulled).events);
    };
    for (let i = 0; i < 3; i++) await round(start + i);
    expect(read()).toBeLessThan(number);
    await round(start + WAIT_AT_MOST_MS - 1);
    expect(read()).toBeLessThan(number);
    await round(start + WAIT_AT_MOST_MS);
    await round(start + WAIT_AT_MOST_MS + 1);
    expect(read()).toBeGreaterThan(number);
    expect(a.record.ownBefore).toBeUndefined();
    expect(titles(a)).toContain('next');
  });

  it('a place that can be read but not written: one whole state waits for it, not one per round', async () => {
    const { one, two, both, a, disk, crash } = twoPlaces();
    await a.round();
    await a.round();
    const before = disk();
    for (const name of ['x1', 'x2', 'x3']) {
      a.tree.insert(tab(name), 'w');
      await partly(a, [two], both);
    }
    crash(before);
    const append = one.log.append.bind(one.log);
    one.log.append = () => Promise.reject(new Error('507'));
    a.tree.insert(tab('y'), 'w');
    for (let i = 0; i < 3; i++) await partly(a, both, both);
    const seq = a.record.seq;
    for (let i = 0; i < 5; i++) await partly(a, both, both);
    expect(a.record.seq).toBe(seq);
    one.log.append = append;
    for (let i = 0; i < 2; i++) await partly(a, both, both);
    const reader = new Device('b', [one]);
    await reader.round();
    expect(titles(reader).sort()).toEqual(['x1', 'x2', 'x3', 'y']);
  });

  it('a place emptied meanwhile still gets everything', async () => {
    for (const writable of [true, false]) {
      const { one, two, both, a, disk, crash } = twoPlaces();
      await a.round();
      await a.round();
      const before = disk();
      a.tree.insert(tab('x'), 'w');
      await partly(a, [two], both);
      crash(before);
      const append = one.log.append.bind(one.log);
      if (!writable) one.log.append = () => Promise.reject(new Error('507'));
      a.tree.insert(tab('y'), 'w');
      for (let i = 0; i < 3; i++) await partly(a, both, both);
      await one.log.clear(listId('s'));
      one.log.append = append;
      for (let i = 0; i < 3; i++) await partly(a, both, both);
      const reader = new Device('b', [one]);
      await reader.round();
      expect(titles(reader).sort(), String(writable)).toEqual(['x', 'y']);
    }
  });

  it('what only one place got before the crash reaches a reader of the other', async () => {
    const { one, two, both, a, disk, crash } = twoPlaces();
    const reader = new Device('b', [two]);
    await a.round();
    await reader.round();
    const before = disk();
    a.tree.insert(tab('first'), 'w');
    await partly(a, [one], both);
    crash(before);
    // The other place gets another pack under that number, and the reader takes it.
    a.tree.insert(tab('second'), 'w');
    await partly(a, [two], both);
    await reader.round();
    expect(titles(reader)).toEqual(['second']);
    for (let i = 0; i < 3; i++) await a.round();
    await reader.round();
    expect(titles(reader).sort()).toEqual(['first', 'second']);
    // Once: nothing more goes out after that.
    const seq = a.record.seq;
    await a.round();
    expect(a.record.seq).toBe(seq);
  });

  it('a number missing in every place still waits', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('one'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const pack = (seq: number) =>
      folder.files.set(`lists/s/events/a/${String(seq).padStart(10, '0')}.json`, '[]');
    pack(1);
    pack(3);
    await a.round();
    expect(a.record.cursors[placeId('one')]?.[deviceId('a')]).toBe(1);
    expect(a.record.ownBefore).toBe(3);
  });
});

describe('packs small enough for every place', () => {
  it('many changes at once go out as several packs in a row, and arrive whole', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    // Some 3 MiB of titles: more than one pack holds.
    const ids = Array.from({ length: 300 }, (_, i) => `t${i}`);
    for (const id of ids) a.tree.insert(tab(id, `${id} ${'x'.repeat(10_000)}`), 'w');
    await a.round();
    const packs = [...folder.files].filter(([path]) => path.includes('/events/a/'));
    expect(packs.length).toBeGreaterThan(2);
    for (const [, data] of packs) expect(data.length).toBeLessThanOrEqual(MAX_PACK_CHARS);
    await b.round();
    expect(listView(b.tree, listId('s')).get('w')?.children).toEqual(ids);
    // The whole state for a place that lost everything goes in parts too.
    folder.files.clear();
    await a.round();
    await a.round();
    const again = [...folder.files].filter(([path]) => path.includes('/events/a/'));
    expect(again.length).toBeGreaterThan(2);
    const c = new Device('c', places);
    await c.round();
    expect(listView(c.tree, listId('s')).get('w')?.children).toEqual(ids);
  });

  it('a single event larger than a pack holds is a pack of its own', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('big', 'x'.repeat(MAX_PACK_CHARS + 10)), 'w');
    a.tree.insert(tab('small'), 'w');
    await a.round();
    const sizes = [...folder.files]
      .filter(([path]) => path.includes('/events/a/'))
      .map(([, data]) => data.length);
    expect(sizes.some((size) => size > MAX_PACK_CHARS)).toBe(true);
    expect(sizes.length).toBeGreaterThan(1);
  });
});

describe('a pack with events this version leaves out', () => {
  /** Opens like `plain`, but leaves out tabs titled "future" (as an older version would). */
  const picky: Seal = {
    seal: plain.seal,
    open: async (data: string) => {
      const events = JSON.parse(data) as RoomEvent[];
      const fit = events.filter((event) => event.fields?.title !== 'future');
      if (fit.length < events.length) throw new EventsLeftOut(fit, events.length - fit.length);
      return fit;
    },
  };

  it('takes in what fits, but is not counted as read, also not through a snapshot', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places, picky);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await b.round();
    expect(b.record.cursors[placeId('folder')]?.[deviceId('a')]).toBe(1);
    a.tree.insert(tab('t1', 'future'), 'w');
    a.tree.insert(tab('t2', 'Hotel'), 'w');
    await a.round();
    const waits: string[] = [];
    await pull(b.record, places, picky, clockFor(b.record), (_place, why) =>
      waits.push(`${why.member}@${why.at}:${why.reason}`),
    );
    expect(waits).toEqual(['a@2:left-out']);
    exchange(b.record, b.tree, clockFor(b.record), true);
    // What fits came in; the pack is not claimed.
    expect(listView(b.tree, listId('s')).has('t2')).toBe(true);
    expect(b.record.cursors[placeId('folder')]?.[deviceId('a')]).toBe(1);
    // A's snapshot reaches past it, but leaves the same out here: it covers nothing.
    a.record.packsSince = 50;
    await a.round();
    await b.round();
    expect(b.record.cursors[placeId('folder')]?.[deviceId('a')]).toBe(1);
    // B's own snapshot claims only what it read; tidying up keeps the pack for a reader that
    // can read it, though A's snapshot opens (in part) and counts.
    b.record.packsSince = 50;
    await b.round();
    await pruneCovered(listId('s'), places, [deviceId('a'), deviceId('b')], picky);
    const left = [...folder.files.keys()].filter((path) => path.includes('/events/a/'));
    expect(left.some((path) => path.endsWith('0000000002.json'))).toBe(true);
    expect(left.some((path) => path.endsWith('0000000001.json'))).toBe(false);
  });

  it('a snapshot with events left out is no start: a new device reads the packs instead', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t1', 'future'), 'w');
    a.tree.insert(tab('t2', 'Hotel'), 'w');
    a.record.packsSince = 50;
    await a.round();
    const c = new Device('c', places, picky);
    await c.round();
    expect(listView(c.tree, listId('s')).has('t2')).toBe(true);
    expect(c.record.cursors[placeId('folder')]?.[deviceId('a')] ?? 0).toBe(0);
  });
});

describe('a device that stopped before noting its pack', () => {
  it('takes a new number next time; the change still reaches the other device', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    const saved = structuredClone(a.record);
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    await b.round();
    const second = [...folder.files].find(([p]) => p.endsWith('/events/a/0000000002.json'))![1];
    // The background stopped before writing the record: back with the older one.
    a.record = saved;
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2']]]);
    // Pack 2 is still the one B read: nothing written over.
    expect([...folder.files].find(([p]) => p.endsWith('/events/a/0000000002.json'))![1]).toBe(
      second,
    );
  });
});

describe('a place left out of a round', () => {
  it('still gets what a quick round with the server alone sent', async () => {
    const server = new MemoryStore();
    const folder = new MemoryStore();
    const serverPlace = { id: placeId('server'), log: new FileLog(server) };
    const folderPlace = { id: placeId('folder'), log: new FileLog(folder) };
    const a = new Device('a', [serverPlace, folderPlace]);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    // A quick round: only the server, the folder is set up but not in it.
    a.tree.insert(tab('t1', 'New'), 'w');
    const clock = clockFor(a.record);
    const pulled = await pull(a.record, [serverPlace], plain, clock);
    const { events } = exchange(a.record, a.tree, clock, pulled);
    await push(a.record, [serverPlace], plain, events, [placeId('server'), placeId('folder')]);
    expect(a.record.packs.length).toBeGreaterThan(0);
    // The next full round: the folder gets it, and a device that only has the folder too.
    await a.round();
    const c = new Device('c', [{ id: placeId('folder'), log: new FileLog(folder) }]);
    await c.round();
    expect(shape(listView(c.tree, listId('s')))).toEqual([['w', ['t1:New']]]);
    expect(a.record.packs).toEqual([]);
  });

  it('a place behind a gap gets the whole state', async () => {
    const one = new MemoryStore();
    const two = new MemoryStore();
    const a = new Device('a', [{ id: placeId('one'), log: new FileLog(one) }]);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    expect(a.record.packs).toEqual([]);
    // A second place comes along later: its packs are gone here, the state goes out instead.
    a.places.push({ id: placeId('two'), log: new FileLog(two) });
    await a.round();
    const c = new Device('c', [{ id: placeId('two'), log: new FileLog(two) }]);
    await c.round();
    expect(shape(listView(c.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2']]]);
  });
});

describe('a place that lost everything', () => {
  it('gets the whole state again, and a new device reads it from there', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    a.tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: listId('s'),
        name: 'Holiday',
      },
      ROOT_ID,
    );
    a.tree.insert(tab('t1', 'Hotel'), 'w');
    await a.round();
    a.tree.insert(tab('t2', 'Train'), 'w');
    await a.round();
    folder.files.clear();
    // Emptied for a new key, maybe: the round that finds it so writes nothing, neither what
    // was there nor what is new, and the next one sends all of it.
    a.tree.insert(tab('t3', 'Museum'), 'w');
    await a.round();
    expect([...folder.files.keys()]).toEqual([]);
    // Stopped in between: the record as it is stored says what the next round does.
    a.record = structuredClone(a.record);
    await a.round();
    expect(a.record.emptied?.[placeId('folder')]).not.toBe('new');
    const late = new Device('c', places);
    await late.round();
    expect(shape(listView(late.tree, listId('s')))).toEqual([
      ['w', ['t1:Hotel', 't2:Train', 't3:Museum']],
    ]);
    // Emptied once more, later: the same again.
    await a.round();
    expect(a.record.emptied).toBeUndefined();
    folder.files.clear();
    await a.round();
    expect([...folder.files.keys()]).toEqual([]);
    await a.round();
    expect(folder.files.size).toBeGreaterThan(0);
  });

  it('its packs back before the next round (a sync program still at work): nothing goes twice', async () => {
    const folder = new MemoryStore();
    const a = new Device('a', [{ id: placeId('folder'), log: new FileLog(folder) }]);
    a.tree.insert(tab('t1', 'Hotel'), ROOT_ID);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t2', 'Train'), 'w');
    await a.round();
    const kept = new Map(folder.files);
    folder.files.clear();
    await a.round();
    for (const [path, text] of kept) folder.files.set(path, text);
    await a.round();
    expect([...folder.files]).toEqual([...kept]);
    expect(a.record.emptied).toBeUndefined();
  });

  it('a place that may not be written to now gets it later, packs and snapshot', async () => {
    const folder = new MemoryStore();
    const place = { id: placeId('folder'), log: new FileLog(folder) };
    const a = new Device('a', [place]);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    const clock = clockFor(a.record);
    const { events } = exchange(a.record, a.tree, clock, false);
    const no = () => Promise.resolve(false);
    await push(a.record, [place], plain, events, undefined, undefined, no);
    expect(await writeSnapshots(a.record, [place], plain, 5, undefined, no)).toEqual([]);
    expect(folder.files.size).toBe(0);
    expect(a.record.snapshotOwed).toEqual([place.id]);
    await push(a.record, [place], plain, []);
    expect([...folder.files.keys()]).toEqual(['lists/s/events/a/0000000001.json']);
  });

  it('a server that starts counting again is read from the start', async () => {
    let events: { pos: number; member: DeviceId; seq: number; data: string }[] = [];
    const files = new MemoryStore();
    const fake = {
      events: async (_room: string, after: number) => ({
        events: events.filter((e) => e.pos > after),
        last: events.at(-1)?.pos ?? 0,
      }),
      postEvents: async (
        _room: string,
        member: DeviceId,
        batch: { seq: number; data: string }[],
      ) => {
        for (const b of batch) {
          if (!events.some((e) => e.member === member && e.seq === b.seq)) {
            events.push({ pos: (events.at(-1)?.pos ?? 0) + 1, member, ...b });
          }
        }
        return events.at(-1)?.pos ?? 0;
      },
      deleteRoom: async () => {
        events = [];
      },
      get: (path: string) => files.get(path),
      put: (path: string, text: string) => files.put(path, text),
      delete: (path: string) => files.delete(path),
      list: (path: string) => files.list(path),
      pruneEvents: async () => undefined,
      lastSeq: async (_room: string, member: DeviceId) =>
        Math.max(0, ...events.filter((e) => e.member === member).map((e) => e.seq)),
    };
    const places = [{ id: placeId('server'), log: new ServerLog(fake) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    for (let i = 0; i < 3; i++) {
      a.tree.insert(tab(`t${i}`), 'w');
      await a.round();
    }
    await b.round();
    // The server's database is gone.
    events = [];
    await b.round();
    await a.round();
    a.tree.insert(tab('new'), 'w');
    await a.round();
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
    const fresh = new Device('c', places);
    await fresh.round();
    expect(shape(listView(fresh.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
  });
});

describe('the record of a list that arrives again after its deletion here', () => {
  it('goes on with the numbers, owes the emptying after a new key, and holds nothing read', async () => {
    const a = new Device('a', [{ id: placeId('dav'), log: new FileLog(new MemoryStore()) }]);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    a.record.clearPending = [placeId('away')];
    a.record.keyAt = 7;
    const made = startedOver(a.record);
    expect(neverRead(made)).toBe(true);
    expect(made).toMatchObject({ seq: 1, ownBefore: 1, clearPending: ['away'], keyAt: 7 });
    expect([made.known.size, made.packs.length, made.sent]).toEqual([0, 0, {}]);
    // Nothing was sent from here before: nothing to read of its own.
    const none = startedOver(newListRecord(listId('s'), deviceId('a')));
    expect(none).toEqual(newListRecord(listId('s'), deviceId('a')));
  });
});

describe('the same field changed on both devices', () => {
  /** A and B share a window with two tabs. */
  async function shared() {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: listId('s'),
        name: 'Trip',
      },
      ROOT_ID,
    );
    a.tree.insert(tab('t1', 'Hotel'), 'w');
    a.tree.insert(tab('t2', 'Train'), 'w');
    await a.round();
    await b.round();
    return { a, b };
  }

  it('a change made here and not sent yet is not lost to an older one from elsewhere', async () => {
    const { a, b } = await shared();
    // B changes the title and the note and sends them; A changes both later, not sent yet.
    b.tree.update<TabNode>('t1', { title: 'Hotel B', note: 'from B' });
    await b.round();
    a.tree.update<TabNode>('t1', { title: 'Hotel A', note: 'typed on A' });
    await a.round();
    await b.round();
    for (const device of [a, b]) {
      expect(device.tree.get('t1')).toMatchObject({ title: 'Hotel A', note: 'typed on A' });
    }
  });

  it('a field changed only elsewhere still comes in next to one changed here', async () => {
    const { a, b } = await shared();
    b.tree.update<TabNode>('t1', { title: 'Hotel B' });
    await b.round();
    a.tree.update<TabNode>('t1', { note: 'typed on A' });
    await a.round();
    await b.round();
    for (const device of [a, b]) {
      expect(device.tree.get('t1')).toMatchObject({ title: 'Hotel B', note: 'typed on A' });
    }
  });

  it('the same entry moved on both: the move made here later counts', async () => {
    const { a, b } = await shared();
    b.tree.move('t1', 'w', 2);
    await b.round();
    a.tree.move('t1', 't2');
    await a.round();
    await b.round();
    for (const device of [a, b]) {
      expect(shape(listView(device.tree, listId('s')), 'w')).toEqual([['t2:Train', ['t1:Hotel']]]);
    }
  });

  it('a tab put below the one that was below it: both moves arrive elsewhere', async () => {
    const { a, b } = await shared();
    a.tree.move('t2', 't1');
    await a.round();
    await b.round();
    // A turns the two around.
    a.tree.move('t2', 'w');
    a.tree.move('t1', 't2');
    await a.round();
    await b.round();
    await a.round();
    for (const device of [a, b]) {
      expect(shape(listView(device.tree, listId('s')), 'w')).toEqual([['t2:Train', ['t1:Hotel']]]);
    }
  });

  /** Rounds in turns; gives how many events each device sent of its own in the last turn. */
  async function settle(devices: readonly Device[], turns = 3): Promise<number[]> {
    let sent: number[] = [];
    for (let turn = 0; turn < turns; turn++) {
      sent = [];
      for (const device of devices) {
        const before = device.record.seq;
        await device.round();
        sent.push(device.record.seq - before);
      }
    }
    return sent;
  }

  it('a chain turned around arrives elsewhere, and nothing is sent back', async () => {
    const { a, b } = await shared();
    for (const id of ['t3', 't4', 't5']) a.tree.insert(tab(id), 'w');
    const chain = ['t1', 't2', 't3', 't4', 't5'];
    for (const [i, id] of chain.entries()) if (i > 0) a.tree.move(id, chain[i - 1]!);
    await a.round();
    await b.round();
    // The last one first, each of the others below the one that was below it.
    a.tree.move('t5', 'w');
    for (let i = chain.length - 2; i >= 0; i--) a.tree.move(chain[i]!, chain[i + 1]!);
    const here = shape(listView(a.tree, listId('s')));
    await a.round();
    const before = b.record.seq;
    await b.round();
    expect(b.record.seq).toBe(before);
    await a.round();
    for (const device of [a, b]) {
      expect(shape(listView(device.tree, listId('s')))).toEqual(here);
    }
  });

  it('each put below the other on two devices at once: both end the same, and it ends', async () => {
    for (const first of ['a', 'b']) {
      const { a, b } = await shared();
      const c = new Device('c', a.places);
      await c.round();
      a.tree.move('t1', 't2');
      b.tree.move('t2', 't1');
      const sent = await settle(first === 'a' ? [a, b, c] : [b, a, c]);
      expect(sent).toEqual([0, 0, 0]);
      const [one, ...others] = [a, b, c].map((d) => shape(listView(d.tree, listId('s'))));
      for (const other of others) expect(other).toEqual(one);
      for (const id of ['t1', 't2']) expect(listView(c.tree, listId('s')).has(id)).toBe(true);
      // One of the two moves holds; the entry moved last is on the top level.
      const nested = [a.tree.get('t1')!.parentId, a.tree.get('t2')!.parentId];
      expect(nested.sort()).toEqual([ROOT_ID, nested.includes('t1') ? 't1' : 't2'].sort());
    }
  });

  it('three moves that run in a circle over three devices end the same everywhere', async () => {
    const { a, b } = await shared();
    const c = new Device('c', a.places);
    a.tree.insert(tab('t3'), 'w');
    await settle([a, b, c]);
    a.tree.move('t1', 't2');
    b.tree.move('t2', 't3');
    c.tree.move('t3', 't1');
    expect(await settle([a, b, c], 4)).toEqual([0, 0, 0]);
    const [one, ...others] = [a, b, c].map((d) => shape(listView(d.tree, listId('s'))));
    for (const other of others) expect(other).toEqual(one);
    for (const id of ['t1', 't2', 't3']) expect(listView(a.tree, listId('s')).has(id)).toBe(true);
  });

  it('two turned around while the upper one is deleted elsewhere: the move counts', async () => {
    const { a, b } = await shared();
    a.tree.move('t2', 't1');
    await settle([a, b]);
    b.tree.remove('t1');
    await b.round();
    a.tree.move('t2', 'w');
    a.tree.move('t1', 't2');
    expect(await settle([a, b])).toEqual([0, 0]);
    expect(shape(listView(b.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
    expect(listView(a.tree, listId('s')).has('t2')).toBe(true);
  });

  it('an older version that puts the entry back is followed, and it ends there', async () => {
    const { a, b } = await shared();
    a.tree.move('t2', 't1');
    await settle([a, b]);
    a.tree.move('t2', 'w');
    a.tree.move('t1', 't2');
    await a.round();
    await b.round();
    // What 1.6 does on B: the move of t1 not taken in, its old place sent as newer.
    b.tree.move('t1', 'w', 0);
    expect(await settle([b, a])).toEqual([0, 0]);
    for (const device of [a, b]) {
      expect(shape(listView(device.tree, listId('s')), 'w')).toEqual(['t1:Hotel', 't2:Train']);
    }
  });
});

describe('a new key for a list', () => {
  /** Packs marked with their key; opening with another one fails. */
  const keyed = (key: string): Seal => ({
    seal: async (events) => JSON.stringify({ key, events }),
    open: async (data) => {
      const box = JSON.parse(data) as { key: string; events: RoomEvent[] };
      if (box.key !== key) throw new Error('other key');
      return box.events;
    },
  });

  it('only devices with the new key read on, and they get everything', async () => {
    const store = new MemoryStore();
    const places = [{ id: placeId('dav'), log: new FileLog(store) }];
    const a = new Device('a', places, keyed('old'));
    const old = new Device('old', places, keyed('old'));
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    await old.round();
    expect(listView(old.tree, listId('s')).has('t1')).toBe(true);

    await places[0]!.log.clear(listId('s'));
    a.seal = keyed('new');
    await restart(a.record, a.seal);
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    expect([...store.files.keys()].some((k) => k.includes('/old/'))).toBe(false);

    await old.round();
    expect(listView(old.tree, listId('s')).has('t2')).toBe(false);
    const fresh = new Device('b', places, keyed('new'));
    await fresh.round();
    expect(listView(fresh.tree, listId('s')).has('t1')).toBe(true);
    expect(listView(fresh.tree, listId('s')).has('t2')).toBe(true);
  });

  it('a place emptied after the change gets nothing sealed with the old key', async () => {
    const one = new MemoryStore();
    const two = new MemoryStore();
    const placeOne = { id: placeId('one'), log: new FileLog(one) };
    const placeTwo = { id: placeId('two'), log: new FileLog(two) };
    const a = new Device('a', [placeOne, placeTwo], keyed('old'));
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    // Place two is away for a while: packs sealed with the old key wait for it here.
    a.places.pop();
    for (const id of ['t1', 't2']) {
      a.tree.insert(tab(id), 'w');
      const clock = clockFor(a.record);
      const pulled = await pull(a.record, a.places, a.seal, clock);
      const { events } = exchange(a.record, a.tree, clock, pulled);
      await push(a.record, a.places, a.seal, events, [placeId('one'), placeId('two')]);
    }
    expect(a.record.packs.length).toBeGreaterThan(0);
    // The new key: the place in the round is emptied; two is emptied when it is back.
    await placeOne.log.clear(listId('s'));
    a.seal = keyed('new');
    await restart(a.record, a.seal);
    await a.round();
    await placeTwo.log.clear(listId('s'));
    a.places.push(placeTwo);
    a.tree.insert(tab('t3'), 'w');
    await a.round();
    // Everything in both places opens with the new key, and a new device gets it all.
    for (const store of [one, two]) {
      const packs = [...store.files].filter(([path]) => path.includes('/events/'));
      expect(packs.length).toBeGreaterThan(0);
      for (const [, data] of packs) await expect(keyed('new').open(data)).resolves.toBeDefined();
    }
    const fresh = new Device('b', [placeTwo], keyed('new'));
    await fresh.round();
    expect(shape(listView(fresh.tree, listId('s')), 'w')).toEqual(['t1:t1', 't2:t2', 't3:t3']);
  });
});

/**
 * A list's record on each device in the "nothing lost" harness: a folder that a sync program
 * copies between the devices and a shared place that fails now and then, rounds as the sync
 * runs them, snapshots when due (and now and then besides), and tidying up after them.
 */
const records: Layer = {
  name: 'record',
  list: SHARED_LIST,
  ownLists: true,
  open: true,
  places: true,
  create(name, world) {
    let tree = Tree.empty();
    let record = newListRecord(SHARED_LIST, deviceId(name));
    const gone = new Set<string>();
    const places: Place[] = [
      { id: placeId('folder'), log: new FileLog(world.folder.copy(name)) },
      { id: placeId('dav'), log: new FileLog(world.dav) },
    ];
    // A place that fails is left out of the round; the others go on.
    const skip = () => undefined;
    return Promise.resolve({
      name,
      get tree() {
        return tree;
      },
      async round() {
        const clock = clockFor(record);
        const pulled = await pull(record, places, plain, clock, undefined, skip, gone);
        const { applied, events } = exchange(record, tree, clock, pulled);
        if (applied) closeInBrowser(tree, applied.close);
        await push(record, places, plain, events, undefined, skip);
        // As the sync does: each place on its own, in any order (a place that is down may come
        // first), tidying up only where the snapshot was written.
        const due = world.rng.chance(0.15) ? places : snapshotPlaces(record, places, Date.now());
        if (due.length > 0) {
          const written = await writeSnapshots(
            record,
            world.rng.shuffle(due),
            plain,
            Date.now(),
            skip,
          );
          await pruneCovered(SHARED_LIST, written, [...world.members].map(deviceId), plain);
        }
      },
      record: () => Promise.resolve(record),
      save: () => Promise.resolve(structuredClone({ nodes: [...tree.all()], record })),
      restore(saved) {
        const old = structuredClone(saved as { nodes: TreeNode[]; record: ListRecord });
        tree = Tree.fromNodes(old.nodes);
        record = old.record;
        return Promise.resolve();
      },
      removed(member) {
        gone.add(member);
        return Promise.resolve();
      },
    });
  },
  openPack: (data) => plain.open(data),
};

describe('nothing lost', () => {
  for (const seed of seeds([1, 7, 42, 99, 123, 512, 2026, 31337])) {
    it(
      `devices agree and lack nothing, whatever the places do (seed ${seed})`,
      async () => {
        const outcome = await runNothingLost(records, { seed });
        expect(outcome.problems, report(outcome)).toEqual([]);
      },
      TIMEOUT,
    );
  }
});

describe('the "nothing lost" harness itself', () => {
  // Each of these passed while the harness looked at the entries only: all devices agree, and
  // every entry is there.
  for (const [what, seed] of [
    ['title', 1],
    ['name', 7],
    ['parent', 42],
  ] as const) {
    it(
      `notices when every new ${what} is taken back before a round`,
      async () => {
        const { problems } = await runNothingLost(takingBack(records, what), { seed });
        const about = (text: string) =>
          problems.filter((p) => p.startsWith(`${what} of `) && p.includes(text));
        expect(about('is back, replaced on').length).toBeGreaterThan(0);
        expect(about('never went out').length).toBeGreaterThan(0);
        // Nothing else is wrong with such a run.
        expect(problems.filter((p) => !p.startsWith(`${what} of `))).toEqual([]);
      },
      TIMEOUT,
    );
  }

  it(
    'notices when a title that is not the newest one holds, on all devices',
    async () => {
      const { problems } = await runNothingLost(showingFirstTitles(records), { seed: 1 });
      expect(problems.some((p) => /^title of .* holds, the newest is /.test(p))).toBe(true);
    },
    TIMEOUT,
  );
});

describe('snapshots', () => {
  it('a device without a snapshot keeps every event', async () => {
    const store = new MemoryStore();
    const places = [{ id: placeId('dav'), log: new FileLog(store) }];
    const a = new Device('a', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    for (let i = 0; i < 5; i++) {
      a.tree.insert(tab(`k${i}`), 'w');
      await a.round();
    }
    await writeSnapshots(a.record, places, a.seal, 1);
    const count = () => [...store.files.keys()].filter((k) => k.includes('/events/')).length;
    const before = count();
    await pruneCovered(listId('s'), places, [deviceId('a'), deviceId('old-device')]);
    expect(count()).toBe(before);
    await pruneCovered(listId('s'), places, [deviceId('a')]);
    expect(count()).toBe(1);
  });
});

describe('packs are read without gaps', () => {
  const setup = () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    return { folder, places, a, b };
  };
  const packOf = (folder: MemoryStore, member: string, seq: number) =>
    `lists/s/events/${member}/${String(seq).padStart(10, '0')}.json`;

  it('a pack only half there is read once it is whole', async () => {
    const { folder, a, b } = setup();
    await a.round();
    await b.round();
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    const path = packOf(folder, 'a', 2);
    const whole = folder.files.get(path)!;
    folder.files.set(path, whole.slice(0, whole.length / 2));
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual(['w']);
    folder.files.set(path, whole);
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1']]]);
  });

  it('a pack that arrives after a later one is not skipped', async () => {
    const { folder, a, b } = setup();
    await a.round();
    await b.round();
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    const path = packOf(folder, 'a', 2);
    const late = folder.files.get(path)!;
    folder.files.delete(path);
    await b.round();
    folder.files.set(path, late);
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2']]]);
  });

  it('a device back after events were tidied away gets them from the snapshots', async () => {
    const { places, a, b } = setup();
    const x = new Device('x', places);
    await a.round();
    await b.round();
    await x.round();
    // x is away; a and b go on, write snapshots, and the place is tidied up.
    for (let i = 0; i < 5; i++) {
      a.tree.insert(tab(`t${i}`), 'w');
      await a.round();
      await b.round();
    }
    await writeSnapshots(a.record, places, plain, 10);
    await writeSnapshots(b.record, places, plain, 11);
    await pruneCovered(listId('s'), places, [deviceId('a'), deviceId('b')]);
    await x.round();
    expect(shape(listView(x.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
  });
});

describe('snapshots too large for a place', () => {
  /** A place that refuses a snapshot file above a few hundred characters (413). */
  function smallSnapshots() {
    const store = new MemoryStore();
    const put = store.put.bind(store);
    store.put = (path, text) =>
      /\/snapshots\/[^/]+\.json$/.test(path) && text.length > 300
        ? Promise.reject(Object.assign(new Error('PUT: 413'), { status: 413 }))
        : put(path, text);
    return store;
  }

  it('in parts: tidying up follows them, and a device back after it gets everything', async () => {
    const store = smallSnapshots();
    const places = [{ id: placeId('dav'), log: new FileLog(store) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    const x = new Device('x', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await b.round();
    await x.round();
    for (let i = 0; i < 5; i++) {
      a.tree.insert(tab(`t${i}`, `A tab with a somewhat longer title ${i}`), 'w');
      await a.round();
      await b.round();
    }
    expect(await writeSnapshots(a.record, places, plain, 10)).toHaveLength(1);
    expect(await writeSnapshots(b.record, places, plain, 11)).toHaveLength(1);
    expect([...store.files.keys()].some((path) => path.endsWith('.part'))).toBe(true);
    const events = () => [...store.files.keys()].filter((k) => k.includes('/events/')).length;
    const before = events();
    await pruneCovered(listId('s'), places, [deviceId('a'), deviceId('b')]);
    expect(events()).toBeLessThan(before);
    await x.round();
    expect(shape(listView(x.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
  });

  it('a part missing: nothing is tidied by it, and a device back waits instead of taking half', async () => {
    const store = smallSnapshots();
    const places = [{ id: placeId('dav'), log: new FileLog(store) }];
    const a = new Device('a', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    for (let i = 0; i < 5; i++) {
      a.tree.insert(tab(`t${i}`, `A tab with a somewhat longer title ${i}`), 'w');
      await a.round();
    }
    await writeSnapshots(a.record, places, plain, 10);
    const part = [...store.files.keys()].find((path) => path.endsWith('.part'))!;
    store.files.delete(part);
    const before = [...store.files.keys()].filter((k) => k.includes('/events/')).length;
    await pruneCovered(listId('s'), places, [deviceId('a')], plain);
    expect([...store.files.keys()].filter((k) => k.includes('/events/'))).toHaveLength(before);
    // A new device does not start from it: it reads the events, all of them.
    const c = new Device('c', places);
    await c.round();
    expect(shape(listView(c.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
  });
});

describe('snapshots bound to their reach', () => {
  it('a snapshot whose cursor was changed is not used, nor counted for tidying up', async () => {
    const { generateKey, openText, sealText } = await import('../sync/format');
    const { key } = await generateKey();
    const sealed: Seal = {
      seal: (events, context) => sealText(key, JSON.stringify(events), context),
      open: async (data, context) => JSON.parse(await openText(key, data, { context })),
    };
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places, sealed);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    for (let i = 0; i < 3; i++) {
      a.tree.insert(tab(`t${i}`), 'w');
      await a.round();
    }
    await writeSnapshots(a.record, places, sealed, 5);
    const path = 'lists/s/snapshots/a.json';
    const file = JSON.parse(folder.files.get(path)!);
    // A place claims the snapshot reaches further than it does.
    folder.files.set(path, JSON.stringify({ ...file, cursor: { ...file.cursor, a: 999 } }));
    await pruneCovered(listId('s'), places, [deviceId('a')], sealed);
    const events = [...folder.files.keys()].filter((p) => p.includes('/events/a/'));
    expect(events.length).toBe(3);
    // A new device does not start from it either, but reads all events.
    const c = new Device('c', places, sealed);
    await c.round();
    expect(shape(listView(c.tree, listId('s')))).toEqual([['w', ['t0:t0', 't1:t1', 't2:t2']]]);
  });

  it('a snapshot of the old form (no device, its cursor bound to nothing) counts for no tidying', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    for (let i = 0; i < 3; i++) {
      a.tree.insert(tab(`t${i}`), 'w');
      await a.round();
    }
    const path = 'lists/s/snapshots/a.json';
    // Whoever can write to the place puts one there, claiming everything is covered.
    folder.files.set(path, JSON.stringify({ v: 1, at: 5, cursor: { a: 999 }, data: '[]' }));
    await pruneCovered(listId('s'), places, [deviceId('a')], plain);
    await pruneCovered(listId('s'), places, [deviceId('a')]);
    expect([...folder.files.keys()].filter((p) => p.includes('/events/a/'))).toHaveLength(3);
  });
});

describe('a place that fails stops only itself', () => {
  it('the other place is read and written; the failing one gets its packs later', async () => {
    const good = new MemoryStore();
    const bad = new MemoryStore();
    let failing = true;
    const badLog = new FileLog(bad);
    const flaky = {
      ...badLog,
      read: (...args: Parameters<FileLog['read']>) =>
        failing ? Promise.reject(new Error('503')) : badLog.read(...args),
      append: (...args: Parameters<FileLog['append']>) =>
        failing ? Promise.reject(new Error('507')) : badLog.append(...args),
      lastSeq: (...args: Parameters<FileLog['lastSeq']>) =>
        failing ? Promise.reject(new Error('503')) : badLog.lastSeq(...args),
      readSnapshots: (...args: Parameters<FileLog['readSnapshots']>) =>
        badLog.readSnapshots(...args),
    } as unknown as FileLog;
    const places = [
      { id: placeId('good'), log: new FileLog(good) },
      { id: placeId('bad'), log: flaky },
    ];
    const a = new Device('a', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    const errors: string[] = [];
    const clock = clockFor(a.record);
    const pulled = await pull(a.record, places, plain, clock, undefined, (p) => errors.push(p));
    const { events } = exchange(a.record, a.tree, clock, pulled);
    await push(a.record, places, plain, events, undefined, (p) => errors.push(p));
    expect(errors).toEqual(['bad', 'bad']);
    expect([...good.files.keys()].some((p) => p.includes('/events/a/'))).toBe(true);
    expect(a.record.packs.length).toBeGreaterThan(0);
    failing = false;
    await a.round();
    const c = new Device('c', [{ id: placeId('bad'), log: new FileLog(bad) }]);
    await c.round();
    expect(shape(listView(c.tree, listId('s')))).toEqual(['w']);
  });
});

describe('a whole-state pack after a gap brings its snapshot along (0.42.1)', () => {
  it('a device that read before does not wait at the gap', async () => {
    const one = new MemoryStore();
    const two = new MemoryStore();
    const placeOne = { id: placeId('one'), log: new FileLog(one) };
    const placeTwo = { id: placeId('two'), log: new FileLog(two) };
    const a = new Device('a', [placeOne, placeTwo]);
    const b = new Device('b', [{ id: placeId('two'), log: new FileLog(two) }]);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await b.round();
    // As 0.40 did: a round with place one only, whose packs were then dropped.
    a.tree.insert(tab('t1'), 'w');
    const clock = clockFor(a.record);
    const pulled = await pull(a.record, [placeOne], plain, clock);
    const { events } = exchange(a.record, a.tree, clock, pulled);
    await push(a.record, [placeOne], plain, events, [placeId('one')]);
    expect(a.record.packs).toEqual([]);
    // The next full round: place two gets the whole state, past the gap.
    await a.round();
    // The snapshot came in the same round.
    expect(snapshotDue(a.record, 0)).toBe(false);
    expect(two.files.has('lists/s/snapshots/a.json')).toBe(true);
    const waiting: string[] = [];
    const bClock = clockFor(b.record);
    const bPulled = await pull(b.record, b.places, plain, bClock, (_p, why) =>
      waiting.push(why.why),
    );
    exchange(b.record, b.tree, bClock, bPulled);
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1']]]);
    // The gap was there, and the snapshot covered it at once.
    expect(waiting).toEqual(['gap']);
    const again: string[] = [];
    await pull(b.record, b.places, plain, clockFor(b.record), (_p, why) => again.push(why.why));
    expect(again).toEqual([]);
  });
});

describe('a removed device is not waited for', () => {
  const setup = () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    return { folder, places, a, b };
  };
  const packOf = (member: string, seq: number) =>
    `lists/s/events/${member}/${String(seq).padStart(10, '0')}.json`;
  const read = async (b: Device, gone: Set<string>) => {
    const waits: string[] = [];
    const clock = clockFor(b.record);
    const pulled = await pull(
      b.record,
      b.places,
      plain,
      clock,
      (_p, why) => waits.push(why.why),
      undefined,
      gone,
    );
    exchange(b.record, b.tree, clock, pulled);
    return waits;
  };

  it('a gap that never fills: waited at, read past once the device is removed', async () => {
    const { folder, a, b } = setup();
    await a.round();
    await b.round();
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    // Pack 2 never arrives (the device dropped it), and the device writes no snapshot.
    folder.files.delete(packOf('a', 2));
    expect(await read(b, new Set())).toEqual(['gap']);
    expect(shape(listView(b.tree, listId('s')))).toEqual(['w']);
    expect(await read(b, new Set(['a']))).toEqual([]);
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t2:t2']]]);
    // Taken in, not claimed as read: the cursor stays at the hole.
    expect(b.record.cursors[placeId('folder')]![deviceId('a')]).toBe(1);
  });

  it('a pack that does not open: left out once the device is removed', async () => {
    const { folder, a, b } = setup();
    await a.round();
    await b.round();
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    folder.files.set(packOf('a', 2), 'not a pack');
    expect(await read(b, new Set())).toEqual(['unreadable']);
    expect(await read(b, new Set(['a']))).toEqual([]);
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t2:t2']]]);
  });

  it('a reader behind a removed device fills the gap from a snapshot first', async () => {
    const { folder, places, a, b } = setup();
    const c = new Device('c', places);
    await a.round();
    await b.round();
    await c.round();
    for (const id of ['t1', 't2', 't3', 't4']) {
      a.tree.insert(tab(id), 'w');
      await a.round();
      await c.round();
    }
    // C has read everything and tidies up on its own snapshot; B is behind (pack 1 only).
    await writeSnapshots(c.record, places, plain, 1);
    await pruneCovered(listId('s'), places, [deviceId('c')]);
    expect(folder.files.has(packOf('a', 2))).toBe(false);
    expect(folder.files.has(packOf('a', 5))).toBe(true);
    // A is removed: B still takes what the snapshot covers, not only the newest pack.
    expect(await read(b, new Set(['a']))).toEqual([]);
    expect(shape(listView(b.tree, listId('s')))).toEqual([
      ['w', ['t1:t1', 't2:t2', 't3:t3', 't4:t4']],
    ]);
    expect(b.record.cursors[placeId('folder')]![deviceId('a')]).toBe(5);
  });

  it('packs of a removed device that arrive late are still read, and not claimed before', async () => {
    const { folder, places, a, b } = setup();
    await a.round();
    await b.round();
    for (const id of ['t1', 't2', 't3']) {
      a.tree.insert(tab(id), 'w');
      await a.round();
    }
    // Packs 2 and 3 come late (a cloud folder); pack 4 is there first.
    const late = [2, 3].map((seq) => [packOf('a', seq), folder.files.get(packOf('a', seq))!]);
    for (const [path] of late) folder.files.delete(path!);
    expect(await read(b, new Set(['a']))).toEqual([]);
    // What came after the hole is in; the cursor waits at it, and so does the snapshot.
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t3:t3']]]);
    expect(b.record.cursors[placeId('folder')]![deviceId('a')]).toBe(1);
    await writeSnapshots(b.record, places, plain, 1);
    expect(JSON.parse(folder.files.get('lists/s/snapshots/b.json')!).cursor.a).toBe(1);
    for (const [path, data] of late) folder.files.set(path!, data!);
    expect(await read(b, new Set(['a']))).toEqual([]);
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2', 't3:t3']]]);
    expect(b.record.cursors[placeId('folder')]![deviceId('a')]).toBe(4);
  });
});

// --- Gaps found by mutations -------------------------------------------------------

/** The Tab-Bat server's events in memory; a test can change what it hands out. */
function memoryServer() {
  const stored: { pos: number; member: DeviceId; seq: number; data: string }[] = [];
  const files = new MemoryStore();
  return {
    stored,
    events: async (_room: string, after: number) => ({
      events: stored.filter((e) => e.pos > after).map((e) => ({ ...e })),
      last: stored.at(-1)?.pos ?? 0,
    }),
    postEvents: async (_room: string, member: DeviceId, batch: { seq: number; data: string }[]) => {
      // As the server: a number there with other content takes nothing of the batch.
      const taken = batch.some((b) =>
        stored.some((e) => e.member === member && e.seq === b.seq && e.data !== b.data),
      );
      if (taken) throw Object.assign(new Error('409'), { status: 409 });
      for (const b of batch) {
        if (!stored.some((e) => e.member === member && e.seq === b.seq)) {
          stored.push({ pos: (stored.at(-1)?.pos ?? 0) + 1, member, ...b });
        }
      }
      return stored.at(-1)?.pos ?? 0;
    },
    deleteRoom: async () => {
      stored.length = 0;
    },
    get: (path: string) => files.get(path),
    put: (path: string, text: string) => files.put(path, text),
    delete: (path: string) => files.delete(path),
    list: (path: string) => files.list(path),
    pruneEvents: async () => undefined,
    lastSeq: async (_room: string, member: DeviceId) =>
      Math.max(0, ...stored.filter((e) => e.member === member).map((e) => e.seq)),
  };
}

describe('tidying up keeps what not every device has read', () => {
  it('a device that read only the first packs still finds the rest', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    const c = new Device('c', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    for (let i = 1; i <= 2; i++) {
      a.tree.insert(tab(`t${i}`), 'w');
      await a.round();
    }
    // C reads up to pack 3 and is away then.
    await c.round();
    expect(c.record.cursors[placeId('folder')]?.[deviceId('a')]).toBe(3);
    for (let i = 3; i <= 5; i++) {
      a.tree.insert(tab(`t${i}`), 'w');
      await a.round();
    }
    await b.round();
    for (const device of [a, b, c]) {
      await writeSnapshots(device.record, places, device.seal, 1);
    }
    await pruneCovered(listId('s'), places, [deviceId('a'), deviceId('b'), deviceId('c')]);
    const left = [...folder.files.keys()]
      .filter((p) => p.includes('/events/a/'))
      .map((p) => Number(p.slice(-15, -5)))
      .sort((x, y) => x - y);
    // Packs 1 to 3 every device has; from 4 on C has not read them yet.
    expect(left).toEqual([4, 5, 6]);
    await c.round();
    expect(shape(listView(c.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
  });
});

describe('a pack stays until every place has it', () => {
  it('one place fails at writing: the pack is kept and arrives there later', async () => {
    const good = new MemoryStore();
    const bad = new MemoryStore();
    const badLog = new FileLog(bad);
    let failing = true;
    const flaky = {
      read: (...args: Parameters<FileLog['read']>) => badLog.read(...args),
      lastSeq: (...args: Parameters<FileLog['lastSeq']>) => badLog.lastSeq(...args),
      readSnapshots: (...args: Parameters<FileLog['readSnapshots']>) =>
        badLog.readSnapshots(...args),
      append: (...args: Parameters<FileLog['append']>) =>
        failing ? Promise.reject(new Error('507')) : badLog.append(...args),
    } as unknown as FileLog;
    const places = [
      { id: placeId('good'), log: new FileLog(good) },
      { id: placeId('bad'), log: flaky },
    ];
    const a = new Device('a', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    const errors: string[] = [];
    const clock = clockFor(a.record);
    const pulled = await pull(a.record, places, plain, clock);
    const { events } = exchange(a.record, a.tree, clock, pulled);
    await push(a.record, places, plain, events, undefined, (p) => errors.push(p));
    expect(errors).toEqual(['bad']);
    expect(a.record.sent).toEqual({ good: 1 });
    expect(a.record.packs.map((p) => p.seq)).toEqual([1]);
    // A round without anything new, the place still failing: still kept.
    await push(a.record, places, plain, [], undefined, () => undefined);
    expect(a.record.packs.map((p) => p.seq)).toEqual([1]);
    failing = false;
    await push(a.record, places, plain, []);
    expect(a.record.packs).toEqual([]);
    expect([...bad.files.keys()]).toEqual(['lists/s/events/a/0000000001.json']);
  });
});

describe('a pack that waits is read again next time', () => {
  it('on the server: the position does not run past a pack that does not open', async () => {
    const server = memoryServer();
    const places = [{ id: placeId('server'), log: new ServerLog(server) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await b.round();
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    // Pack 2 cannot be opened for now (damaged on the way, or a key not here yet).
    const second = server.stored.find((e) => e.member === 'a' && e.seq === 2)!;
    const whole = second.data;
    second.data = 'not yet';
    const waits: string[] = [];
    const clock = clockFor(b.record);
    const pulled = await pull(b.record, b.places, plain, clock, (_p, why) => waits.push(why.why));
    exchange(b.record, b.tree, clock, pulled);
    expect(waits).toEqual(['unreadable']);
    expect(shape(listView(b.tree, listId('s')))).toEqual(['w']);
    expect(b.record.cursors[placeId('server')]?.['@pos']).toBe(second.pos - 1);
    second.data = whole;
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2']]]);
  });

  it('on the server: the pack of a removed device does not hold the position back', async () => {
    const server = memoryServer();
    const places = [{ id: placeId('server'), log: new ServerLog(server) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await b.round();
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    const second = server.stored.find((e) => e.member === 'a' && e.seq === 2)!;
    const third = server.stored.find((e) => e.member === 'a' && e.seq === 3)!;
    second.data = 'never';
    const read = async (gone: Set<string>) => {
      const clock = clockFor(b.record);
      const before = { ...b.record.cursors };
      await pull(b.record, b.places, plain, clock, undefined, undefined, gone);
      const pos = b.record.cursors[placeId('server')]?.['@pos'];
      b.record.cursors = before;
      return pos;
    };
    // Waited for, the server is read from that pack again every round ...
    expect(await read(new Set())).toBe(second.pos - 1);
    // ... but a removed device writes nothing more: the server is read on from the end.
    expect(third.pos).toBeGreaterThan(second.pos);
    expect(await read(new Set(['a']))).toBe(third.pos);
    // What the device itself has read of the removed one stays at the pack before.
    expect(b.record.cursors[placeId('server')]?.[deviceId('a')] ?? 0).toBeLessThan(2);
  });

  it('in a folder: the device does not count as read past it', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    await a.round();
    await b.round();
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    const path = 'lists/s/events/a/0000000002.json';
    const whole = folder.files.get(path)!;
    folder.files.set(path, 'not yet');
    await b.round();
    expect(b.record.cursors[placeId('folder')]?.[deviceId('a')]).toBe(1);
    folder.files.set(path, whole);
    await b.round();
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1']]]);
  });
});

describe('deleted there, still open here', () => {
  it('stays in the tree and waits until the browser closed it, and is not sent back', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    await b.round();
    // Open in B's browser.
    b.tree.update('w', { chromeWindowId: 5 } as never);
    b.tree.update('t1', { chromeTabId: 50 } as never);
    await b.round();
    a.tree.remove('w');
    await a.round();

    const clock = clockFor(b.record);
    const pulled = await pull(b.record, b.places, plain, clock);
    const { applied, events } = exchange(b.record, b.tree, clock, pulled);
    expect(applied?.close.windows).toEqual([5]);
    expect(b.tree.get('w')).toBeDefined();
    expect(b.tree.get('t1')).toBeDefined();
    expect([...b.record.pending].sort()).toEqual(['t1', 'w']);
    await push(b.record, b.places, plain, events);
    // A round while it is still open: it stays.
    await b.round();
    expect(b.tree.get('w')).toBeDefined();
    expect([...b.record.pending].sort()).toEqual(['t1', 'w']);
    // The browser closed it: now it goes here, too.
    b.tree.update('w', { chromeWindowId: null } as never);
    b.tree.update('t1', { chromeTabId: null } as never);
    await b.round();
    expect(b.tree.get('w')).toBeUndefined();
    expect(b.record.pending).toEqual([]);
    await a.round();
    expect(shape(listView(a.tree, listId('s')))).toEqual([]);
  });

  it('brought back elsewhere while it waited: it stays, and no deletion goes out', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const [a, b, c] = ['a', 'b', 'c'].map((name) => new Device(name, places)) as [
      Device,
      Device,
      Device,
    ];
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t1'), 'w');
    for (const device of [a, b, c]) await device.round();
    b.tree.update('w', { chromeWindowId: 5 } as never);
    await b.round();
    a.tree.remove('w');
    await a.round();
    // B takes the deletion in, and the browser closes the window.
    await b.round();
    expect(b.record.pending).toContain('w');
    b.tree.update('w', { chromeWindowId: null } as never);
    // C has not seen the deletion and names the window: a later change brings it back.
    c.tree.update('w', { name: 'Kept' } as never);
    await c.round();
    await b.round();
    for (const device of [a, c, b, a, c]) await device.round();
    for (const device of [a, b, c]) {
      expect(device.tree.get('w'), device.record.member).toBeDefined();
    }
  });

  it('what was put into it meanwhile is not removed with it', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(
      { id: 'v', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
    a.tree.insert(tab('t1'), 'w');
    a.tree.insert(tab('kept'), 'v');
    await a.round();
    await b.round();
    b.tree.update('w', { chromeWindowId: 5 } as never);
    await b.round();
    a.tree.remove('w');
    await a.round();
    // B takes the deletion in: W waits until the browser closed it, and the browser does.
    await b.round();
    expect(b.record.pending).toContain('w');
    b.tree.update('w', { chromeWindowId: null } as never);
    // Meanwhile the user puts a new tab and one from elsewhere into the closed window.
    b.tree.insert(tab('new'), 'w');
    b.tree.move('kept', 'w');
    await b.round();
    await a.round();
    for (const device of [a, b]) {
      expect(device.tree.get('new')?.parentId).toBe('w');
      expect(device.tree.get('kept')?.parentId).toBe('w');
    }
    expect(shape(listView(a.tree, listId('s')))).toEqual(shape(listView(b.tree, listId('s'))));
  });
});

describe('no pack is passed over', () => {
  const packOf = (member: string, seq: number) =>
    `lists/s/events/${member}/${String(seq).padStart(10, '0')}.json`;
  const withWindow = (device: Device) =>
    device.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('s') },
      ROOT_ID,
    );
  /** One reading step at a given time, with what waits as `why:device@number`. */
  const read = async (device: Device, now = 0) => {
    const waits: string[] = [];
    const clock = clockFor(device.record);
    const pulled = await pull(
      device.record,
      device.places,
      device.seal,
      clock,
      (_p, why) => waits.push(`${why.why}:${why.member}@${why.at}`),
      undefined,
      undefined,
      now,
    );
    exchange(device.record, device.tree, clock, pulled);
    return waits;
  };
  const snapshotCursor = (store: MemoryStore, member: string) =>
    (JSON.parse(store.files.get(`lists/s/snapshots/${member}.json`)!) as { cursor: LogCursor })
      .cursor;

  it('the first packs of a device new to the reader, arriving after a later one, are waited for', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    withWindow(b);
    b.tree.insert(tab('t1'), 'w');
    await b.round();
    b.tree.insert(tab('t2'), 'w');
    await b.round();
    // A folder sync program delivers the small pack 2 before pack 1.
    const first = folder.files.get(packOf('b', 1))!;
    folder.files.delete(packOf('b', 1));
    expect(await read(a)).toEqual(['gap:b@1']);
    expect(shape(listView(a.tree, listId('s')))).toEqual([]);
    // A snapshot of A meanwhile does not claim B's packs.
    await writeSnapshots(a.record, places, plain, 1);
    expect(snapshotCursor(folder, 'a')[deviceId('b')] ?? 0).toBe(0);
    folder.files.set(packOf('b', 1), first);
    expect(await read(a)).toEqual([]);
    expect(shape(listView(a.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2']]]);
    expect(a.record.cursors[placeId('folder')]?.[deviceId('b')]).toBe(2);
  });

  it('a device back after the first packs of a newer device were tidied away gets them', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    withWindow(a);
    await a.round();
    const x = new Device('x', places);
    await x.round();
    // X is away (removed meanwhile: it is not waited for in tidying up). A new device writes.
    const n = new Device('n', places);
    await n.round();
    for (let i = 1; i <= 3; i++) {
      n.tree.insert(tab(`n${i}`), 'w');
      await n.round();
    }
    await a.round();
    await writeSnapshots(a.record, places, plain, 10);
    await writeSnapshots(n.record, places, plain, 11);
    await pruneCovered(listId('s'), places, [deviceId('a'), deviceId('n')]);
    expect([...folder.files.keys()].filter((p) => p.includes('/events/n/'))).toEqual([
      packOf('n', 3),
    ]);
    await x.round();
    expect(shape(listView(x.tree, listId('s')))).toEqual(shape(listView(a.tree, listId('s'))));
    expect(x.record.cursors[placeId('folder')]?.[deviceId('n')]).toBe(3);
  });

  it('a record made anew reads what this device wrote before, and claims it only once read', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    withWindow(a);
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    await writeSnapshots(a.record, places, plain, 1);
    // A change after the last snapshot.
    a.tree.insert(tab('t3'), 'w');
    await a.round();
    // The record is gone (the list deleted here and kept elsewhere): a new one goes on with
    // the numbers, as the sync makes it.
    const again = new Device('a', places);
    again.record.seq = await places[0]!.log.lastSeq(listId('s'), deviceId('a'));
    again.record.ownBefore = again.record.seq;
    // Pack 3 cannot be read for now: it waits, and is not claimed by a snapshot.
    const third = folder.files.get(packOf('a', 3))!;
    folder.files.set(packOf('a', 3), 'not yet');
    await again.round();
    expect(shape(listView(again.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2']]]);
    expect(snapshotCursor(folder, 'a')[deviceId('a')]).toBe(2);
    folder.files.set(packOf('a', 3), third);
    await again.round();
    expect(shape(listView(again.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2', 't3:t3']]]);
    expect(again.record.ownBefore).toBeUndefined();
  });

  it('on the server: packs after a gap a snapshot filled are read in the same round', async () => {
    const server = memoryServer();
    const places = [{ id: placeId('server'), log: new ServerLog(server) }];
    const x = new Device('x', places);
    const r = new Device('r', places);
    withWindow(x);
    await x.round();
    await r.round();
    expect(r.record.cursors[placeId('server')]?.[deviceId('x')]).toBe(1);
    for (let i = 2; i <= 3; i++) {
      x.tree.insert(tab(`t${i}`), 'w');
      await x.round();
    }
    await writeSnapshots(x.record, places, plain, 1);
    for (let i = 4; i <= 5; i++) {
      x.tree.insert(tab(`t${i}`), 'w');
      await x.round();
    }
    // Pack 2 was tidied away; the snapshot covers X up to 3.
    server.stored.splice(
      server.stored.findIndex((e) => e.member === 'x' && e.seq === 2),
      1,
    );
    await r.round();
    expect(shape(listView(r.tree, listId('s')))).toEqual(shape(listView(x.tree, listId('s'))));
    expect(r.record.cursors[placeId('server')]?.[deviceId('x')]).toBe(5);
  });

  it('a gap that never fills: after a while what comes after it is taken in, the cursor waits', async () => {
    const folder = new MemoryStore();
    const places = [{ id: placeId('folder'), log: new FileLog(folder) }];
    const a = new Device('a', places);
    const b = new Device('b', places);
    withWindow(a);
    await a.round();
    await read(b);
    a.tree.insert(tab('t1'), 'w');
    await a.round();
    a.tree.insert(tab('t2'), 'w');
    await a.round();
    const lost = folder.files.get(packOf('a', 2))!;
    folder.files.delete(packOf('a', 2));
    expect(await read(b, 0)).toEqual(['gap:a@2']);
    expect(await read(b, WAIT_AT_MOST_MS - 1)).toEqual(['gap:a@2']);
    expect(shape(listView(b.tree, listId('s')))).toEqual(['w']);
    // Waited long enough: pack 3 is taken in, still reported, the cursor stays at the gap.
    expect(await read(b, WAIT_AT_MOST_MS)).toEqual(['gap:a@2']);
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t2:t2']]]);
    expect(b.record.cursors[placeId('folder')]?.[deviceId('a')]).toBe(1);
    await writeSnapshots(b.record, places, plain, 5);
    expect(snapshotCursor(folder, 'b')[deviceId('a')]).toBe(1);
    // The pack shows up after all: read, and nothing waits any more.
    folder.files.set(packOf('a', 2), lost);
    expect(await read(b, WAIT_AT_MOST_MS + 1)).toEqual([]);
    expect(shape(listView(b.tree, listId('s')))).toEqual([['w', ['t1:t1', 't2:t2']]]);
    expect(b.record.cursors[placeId('folder')]?.[deviceId('a')]).toBe(3);
    expect(b.record.waitingSince).toBeUndefined();
  });
});

describe('an event naming an entry of another list', () => {
  /** A tree with a window and a tab in `list`, and a record of list "A" with `events`. */
  const setupForeign = (list: ListId, events: RoomEvent[]) => {
    const tree = Tree.empty();
    tree.insert(
      { id: 'mine', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('A') },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 'secretwin',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: list,
        name: 'Mine',
      },
      ROOT_ID,
    );
    tree.insert(tab('secrettab', 'secret'), 'secretwin');
    const record = newListRecord(listId('A'), deviceId('me'));
    const clock = clockFor(record);
    // What list A agreed on so far: its own window.
    exchange(record, tree, clock, false);
    expect(record.known.has('mine')).toBe(true);
    applyEvents(record.state, events);
    record.fresh = true;
    const before = structuredClone([...tree.map.values()]);
    const result = exchange(record, tree, clock, true);
    return { tree, record, before, result };
  };
  const hlc = `${Date.now()}:0000:x`;

  for (const list of [listId('L'), PRIVATE_LIST]) {
    it(`leaves an entry of ${list === PRIVATE_LIST ? 'the private windows' : 'another list'} where it is and sends nothing of it`, () => {
      const { tree, record, before, result } = setupForeign(list, [
        {
          node: 'secretwin',
          hlc,
          fields: { type: 'window', createdAt: 0 },
          place: { parent: ROOT_ID, after: null },
        },
        // Below an entry of the list: an entry of the other list is not taken either.
        {
          node: 'secrettab',
          hlc,
          fields: { type: 'tab', url: 'https://x' },
          place: { parent: 'mine', after: null },
        },
      ]);
      expect([...tree.map.values()]).toEqual(before);
      expect(tree.require('secretwin').listId).toBe(list);
      expect((tree.require('secretwin') as { name?: string }).name).toBe('Mine');
      expect(tree.require('secrettab').parentId).toBe('secretwin');
      expect(result.events.map((event) => event.node)).not.toContain('secrettab');
      expect(result.events.map((event) => event.node)).not.toContain('secretwin');
      expect(record.known.has('secretwin')).toBe(false);
      expect(record.known.has('secrettab')).toBe(false);
      expect(result.foreign).toBe(2);
    });
  }

  it('merging a list touches nothing outside it', () => {
    const tree = Tree.empty();
    tree.insert(
      { id: 'other', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('L') },
      ROOT_ID,
    );
    tree.insert(tab('t'), 'other');
    const sub = Tree.empty();
    sub.insert({ id: 'other', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    sub.insert(tab('t', 'changed'), 'other');
    const before = structuredClone([...tree.map.values()]);
    mergeList(tree, listId('A'), sub);
    expect([...tree.map.values()]).toEqual(before);
  });
});

describe('a time stamp far ahead of this device', () => {
  const windowAt = (node: string, hlc: string, name: string): RoomEvent => ({
    node,
    hlc,
    fields: { type: 'window', name },
    place: { parent: ROOT_ID, after: null },
  });

  it('is held, does not move the clock, and is taken in once its time comes', async () => {
    const folder = new MemoryStore();
    const log = new FileLog(folder);
    const places = [{ id: placeId('folder'), log }];
    const now = Date.now();
    const later = `${now + 2 * MAX_AHEAD_MS}:0000:x`;
    await log.append(listId('s'), deviceId('x'), [
      {
        seq: 1,
        data: JSON.stringify([
          windowAt('later', later, 'Later'),
          windowAt('now', `${now}:0000:x`, 'Now'),
        ]),
      },
    ]);
    const b = new Device('b', places);
    await b.round();
    expect(b.tree.get('later')).toBeUndefined();
    expect(b.tree.get('now')).toBeDefined();
    expect(b.record.ahead?.map((event) => event.node)).toEqual(['later']);
    // Its next change is stamped as now, not after the far time.
    expect(clockFor(b.record).tick() < `${now + MAX_AHEAD_MS}`).toBe(true);
    // Held, it is in this device's snapshot: a device starting from it holds it too.
    await writeSnapshots(b.record, places, plain, 1);
    const snapshot = (await log.readSnapshots(listId('s'))).find((file) => file.member === 'b')!;
    const inSnapshot = JSON.parse((JSON.parse(snapshot.data) as { data: string }).data);
    expect((inSnapshot as RoomEvent[]).some((event) => event.hlc === later)).toBe(true);
    // Its time comes: in the tree.
    const clock = new Clock('b', () => now + MAX_AHEAD_MS + 1);
    const pulled = await pull(b.record, places, plain, clock);
    expect(pulled).toBe(true);
    exchange(b.record, b.tree, clock, pulled);
    expect(b.tree.get('later')).toBeDefined();
    expect(b.record.ahead).toBeUndefined();
  });

  it('holds only so many; the rest is left out', async () => {
    const folder = new MemoryStore();
    const log = new FileLog(folder);
    const places = [{ id: placeId('folder'), log }];
    const far = Date.now() + 2 * MAX_AHEAD_MS;
    const events = Array.from({ length: MAX_HELD_AHEAD + 5 }, (_, i) =>
      windowAt(`w${i}`, `${far + i}:0000:x`, 'Later'),
    );
    await log.append(listId('s'), deviceId('x'), [{ seq: 1, data: JSON.stringify(events) }]);
    const b = new Device('b', places);
    await b.round();
    expect(b.record.ahead).toHaveLength(MAX_HELD_AHEAD);
  });
});

describe('the first exchange and a list loaded again', () => {
  const window = (id: string) => ({
    id,
    type: 'window' as const,
    chromeWindowId: null,
    createdAt: 0,
    listId: listId('s'),
  });

  it('ends the fresh state of a record, and what changes here afterwards is sent', () => {
    const tree = Tree.empty();
    tree.insert(window('w'), ROOT_ID);
    const record = newListRecord(listId('s'), deviceId('a'));
    const clock = clockFor(record);
    expect(record.fresh).toBe(true);
    exchange(record, tree, clock, false);
    expect(record.fresh).toBe(false);
    tree.update<WindowNode>('w', { name: 'Renamed' });
    const { events } = exchange(record, tree, clock, false);
    expect(events.some((event) => event.node === 'w' && event.fields?.name === 'Renamed')).toBe(
      true,
    );
  });

  const emptiedTree = () => {
    const tree = Tree.empty();
    tree.insert(window('w'), ROOT_ID);
    const record = newListRecord(listId('s'), deviceId('a'));
    const clock = clockFor(record);
    exchange(record, tree, clock, false);
    // The list left this device (its entries gone), the record stayed in memory.
    tree.remove('w');
    return { tree, record, clock };
  };

  it('a list switched on again is taken in whole, not sent as emptied here', () => {
    const { tree, record, clock } = emptiedTree();
    const { events } = exchange(record, tree, clock, false, true);
    expect(events.filter((event) => event.deleted)).toEqual([]);
    expect(tree.get('w')).toBeDefined();
  });

  it('without that, an empty tree beside a record that knows entries is a deletion', () => {
    const { tree, record, clock } = emptiedTree();
    const { events } = exchange(record, tree, clock, false, false);
    expect(events.some((event) => event.node === 'w' && event.deleted)).toBe(true);
  });
});

describe('a storage location forgotten on this device (#172)', () => {
  it('the record forgets how far it read and sent there, what waits and the snapshot it owes it', () => {
    const record: ListRecord = {
      ...newListRecord(listId('s'), deviceId('a')),
      seq: 7,
      cursors: { [placeId('webdav')]: { '@pos': 3 }, [placeId('server')]: { '@pos': 5 } },
      sent: { [placeId('webdav')]: 6, [placeId('server')]: 7 },
      packs: [{ seq: 7, data: 'sealed' }],
      waitingSince: { [placeId('webdav')]: { [deviceId('b')]: 1 } },
      snapshotOwed: [placeId('webdav'), placeId('server')],
      clearPending: [placeId('webdav')],
    };
    const next = withoutPlaceState(record, [placeId('webdav')]);
    expect(next).toEqual({
      ...record,
      cursors: { [placeId('server')]: { '@pos': 5 } },
      sent: { [placeId('server')]: 7 },
      waitingSince: {},
      snapshotOwed: [placeId('server')],
      // The clearing it is owed after a key change stays: connected again, it is emptied
      // before anything is read there (#180).
      clearPending: [placeId('webdav')],
    });
    // The numbers, the packs and the state stay; the record given in is not changed.
    expect(next.seq).toBe(7);
    expect(next.packs).toBe(record.packs);
    expect(next.state).toBe(record.state);
    expect(record.sent[placeId('webdav')]).toBe(6);
  });

  it('knows nothing of it: the record itself', () => {
    const record: ListRecord = {
      ...newListRecord(listId('s'), deviceId('a')),
      cursors: { [placeId('server')]: {} },
      sent: { [placeId('server')]: 1 },
      snapshotOwed: [placeId('server')],
      clearPending: [placeId('server')],
      waitingSince: { [placeId('server')]: {} },
    };
    expect(withoutPlaceState(record, [placeId('webdav')])).toBe(record);
    const bare = newListRecord(listId('s'), deviceId('a'));
    expect(withoutPlaceState(bare, [placeId('webdav')])).toBe(bare);
    // Only a clearing owed to it: nothing to forget.
    const owed: ListRecord = { ...bare, clearPending: [placeId('webdav')] };
    expect(withoutPlaceState(owed, [placeId('webdav')])).toBe(owed);
  });
});
