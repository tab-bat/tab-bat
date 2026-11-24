import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordStore } from '../lists/record-store';
import type { ListStatus } from '../settings';
import { generateKey, openText } from '../sync/format';
import { keyStore } from '../sync/keystore';
import type { ListInfo } from '../tree/lists';
import { Tree } from '../tree/tree';
import { ROOT_ID, type WindowNode } from '../tree/types';
import { createListSync, type ListPlace } from './list-sync';

const LIST = 'list-shared';
let run = 0;

/** A device with its own tree, lists and databases, on a place shared with others. */
function device(name: string, place: ListPlace, lists: ListInfo[], namespace: string) {
  const tree = Tree.empty();
  let known = lists;
  const status = new Map<string, ListStatus>();
  const sync = createListSync({
    inQueue: (step) => Promise.resolve(step(tree)),
    inQueueSaved: (step) => Promise.resolve({ value: step(tree), saved: true }),
    follow: () => undefined,
    lists: () => known,
    editLists: (change) => {
      known = change(known);
      return Promise.resolve();
    },
    statusOf: (id) => status.get(id) ?? 'active',
    setStatus: (id, to) => {
      status.set(id, to);
      return Promise.resolve();
    },
    deleteHere: (id) => {
      known = known.filter((l) => l.id !== id);
      return Promise.resolve();
    },
    rekeyed: () => Promise.resolve([]),
    rekeyDone: () => Promise.resolve(),
    renameList: () => Promise.resolve(),
    log: () => undefined,
    onDevices: () => undefined,
    onJoinRequest: () => undefined,
    onSharedId: () => undefined,
    namespace,
  });
  const self = { id: `dev-${name}`, name, browser: 'Chrome', app: '' };
  return {
    tree,
    sync,
    lists: () => known,
    round: () => sync.round([place], undefined, self),
    records: recordStore(namespace),
    keys: keyStore(namespace),
    status,
  };
}

function setup({ secret = false } = {}) {
  const store = new MemoryStore();
  const place: ListPlace = { id: 'folder', store, log: new FileLog(store) };
  run++;
  const a = device(
    'A',
    place,
    [{ id: LIST, name: 'Holiday', ...(secret ? { private: true } : {}) }],
    `a${run}`,
  );
  const b = device('B', place, [], `b${run}`);
  a.tree.insert(
    { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'Holiday' },
    ROOT_ID,
  );
  a.tree.insert(
    {
      id: 't',
      type: 'tab',
      chromeTabId: null,
      url: 'https://example.com',
      title: 'Hotel',
      pinned: false,
      active: false,
    },
    'w',
  );
  return { a, b, store };
}

describe('several devices in one test, each with its own databases', () => {
  it('a list goes from one device to the other; each keeps its own record', async () => {
    const { a, b } = setup();
    await a.round();
    expect(await a.records.load(LIST)).toBeDefined();
    expect(await b.records.load(LIST)).toBeUndefined();
    await b.round();
    expect(b.lists().map((l) => l.id)).toContain(LIST);
    expect(await b.records.load(LIST)).toBeDefined();
    // New here: read only, until loaded (as in the settings).
    expect(JSON.stringify(b.sync.passive())).toContain('Hotel');
    b.status.set(LIST, 'active');
    await b.round();
    expect([...b.tree.all()].some((n) => n.type === 'tab' && n.title === 'Hotel')).toBe(true);
  });

  it("a private list's key stays on its device; the other cannot read the list", async () => {
    const { a, b } = setup({ secret: true });
    await a.keys.saveListKey(LIST, (await generateKey()).key);
    await a.round();
    await b.round();
    expect(await b.keys.loadListKey(LIST)).toBeUndefined();
    expect(b.tree.get('t')).toBeUndefined();
    // With the key, the same device can.
    await b.keys.saveListKey(LIST, (await a.keys.loadListKey(LIST))!);
    await b.round();
    expect(b.lists().map((l) => l.id)).toContain(LIST);
    b.status.set(LIST, 'active');
    await b.round();
    expect([...b.tree.all()].some((n) => n.type === 'tab' && n.title === 'Hotel')).toBe(true);
  });

  it("the device's note does not name the open windows of a private list", async () => {
    for (const secret of [false, true]) {
      const { a, store } = setup({ secret });
      if (secret) await a.keys.saveListKey(LIST, (await generateKey()).key);
      a.tree.update<WindowNode>('w', { chromeWindowId: 5 });
      await a.round();
      // What anyone with the storage key reads (here there is none).
      const note = JSON.parse(
        await openText(undefined, store.files.get('devices/dev-A.json')!, {
          context: 'presence|dev-A',
        }),
      );
      expect(note.open, String(secret)).toEqual(secret ? [] : ['w']);
    }
  });
});
