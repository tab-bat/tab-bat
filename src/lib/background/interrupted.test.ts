/**
 * Interrupted at every write: each scenario runs once to count its writes (databases,
 * `storage.*`, lists' settings, the storage location), then again for every write k with
 * write k failing, and again with the background stopping right after write k and starting
 * anew from what was stored. Then both devices sync, and nothing may be lost: no entry gone,
 * none sent as deleted, no list's record ahead of the stored tree.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { recordStore } from '../lists/record-store';
import type { RoomEvent } from '../shared/crdt';
import { generateKey, openText } from '../sync/format';
import { keyStore } from '../sync/keystore';
import type { ListInfo } from '../tree/lists';
import {
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from '../tree/types';
import {
  countedPlace,
  countWrites,
  persisted,
  testBackground,
  writes,
  type Persisted,
} from './test-background';
import { listId, deviceId } from '../tree/test-tree';
import { atBrowserStart, windowAtStart, type BrowserStartDeps } from './browser-start';

type Bg = Awaited<ReturnType<typeof testBackground>>;

const HOME = listId('home');
const TRIP = listId('trip');
const SECRET = listId('secret');

/** Two devices sharing a storage location; A is the one interrupted. */
interface World {
  a: Bg;
  b: Bg;
  aKept: Persisted;
  bKept: Persisted;
  place: ReturnType<typeof countedPlace>;
  /** What A threw while interrupted. */
  errors: unknown[];
  /** Runs a step with this device's `storage.*` in the fake browser. */
  on<T>(device: 'a' | 'b', step: () => Promise<T>): Promise<T>;
  /** Starts A again from what it stored. */
  restartA(): Promise<void>;
}

interface Scenario {
  lists: ListInfo[];
  /** Before counting: the entries, the first rounds. */
  setup(w: World): Promise<void>;
  /** What is interrupted. A step that fails throws; the rest of it is then not done. */
  run(w: World): Promise<void>;
}

const DEVICE_A = { id: deviceId('dev-a'), name: 'A', browser: 'Chrome', app: '' };
const DEVICE_B = { id: deviceId('dev-b'), name: 'B', browser: 'Chrome', app: '' };

beforeEach(() => {
  fakeBrowser.reset();
  countWrites();
  Object.assign(writes, { counting: false, count: 0, failAt: 0, stopAfter: 0 });
});

vi.setConfig({ testTimeout: 120_000 });

/** A saved window with tabs, in a list. */
function addWindow(t: Bg, id: string, listId: ListId, tabs = 1): Promise<void> {
  return t.commit.inQueue((tree) => {
    tree.insert(
      { id, type: 'window', chromeWindowId: null, createdAt: 0, listId, name: id },
      ROOT_ID,
    );
    for (let i = 1; i <= tabs; i++) {
      tree.insert(
        {
          id: `${id}-tab${i}`,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${id}/${i}`,
          title: `${id} ${i}`,
          pinned: false,
          active: i === 1,
        },
        id,
      );
    }
  });
}

/** Loads a list on a device, as the settings page asks for it. */
async function activate(t: Bg, listId: ListId): Promise<void> {
  await t.lists.setStatus(listId, 'active');
  t.lists.statusChanged(t.lists.status);
  await t.settle();
}

/** The browser's windows and tabs as opening a saved window uses them, on A's browser. */
function fakeOpening(w: World): void {
  const model = w.aKept.browserModel;
  let nextWindowId = 50;
  let nextTabId = 500;
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data?: Browser.windows.CreateData) => {
    const id = nextWindowId++;
    model.open(id, Boolean(data?.incognito));
    // With the address it is created with, else the browser's new tab page.
    const url = typeof data?.url === 'string' ? data.url : 'chrome://newtab/';
    const tab = model.addTab(id, nextTabId++, url);
    return Promise.resolve({ id, incognito: Boolean(data?.incognito), tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) =>
    model.windows.has(id)
      ? Promise.resolve({ id, incognito: false })
      : Promise.reject(new Error('No window'))) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.windows, 'getAll').mockImplementation((() =>
    Promise.resolve([...model.windows.values()].map((window) => ({ id: window.id })))) as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) =>
    Promise.resolve(model.addTab(props.windowId!, nextTabId++, props.url ?? ''))) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
    for (const id of [ids].flat()) model.removeTab(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      (model.windows.get(query.windowId!)?.tabs ?? []).map((tab) => model.tab(tab.id)!),
    )) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = model.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
}

/**
 * The browser start on A, after a browser start: the tree's steps as the tracker wires
 * them, the browser's windows from A's fake browser, no start window to close. Once the
 * background stopped, no step of the queue begins any more, as none would after a real stop.
 */
function startedBrowser(t: Bg): BrowserStartDeps {
  const stopped = () => writes.stopAfter > 0 && writes.count >= writes.stopAfter;
  return {
    ...t.startDeps,
    inQueue: (step) =>
      stopped()
        ? Promise.reject(new DOMException('the background stopped', 'AbortError'))
        : t.startDeps.inQueue(step),
    settings: () => Promise.resolve({ closeEmpty: false, hintShown: true }),
    browserStarted: () => true,
    treeWindow: () => Promise.resolve(null),
    treeWindowNow: () => Promise.resolve(null),
    windows: () =>
      Promise.resolve(
        [...t.browserModel.windows.values()].flatMap((window) => {
          const atStart = windowAtStart({ ...window, incognito: window.incognito === true });
          return atStart ? [atStart] : [];
        }),
      ),
    closeWindow: () => Promise.reject(new Error('no start window to close')),
    tellClosed: () => undefined,
    sleep: () => Promise.resolve(),
    now: () => 0,
  };
}

/** A fresh pair of devices, set up as the scenario says, nothing counted yet. */
async function world(scenario: Scenario): Promise<World> {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  countWrites();
  writes.counting = false;
  const place = countedPlace();
  const aKept = persisted('interrupted-a', scenario.lists);
  aKept.defaultList = scenario.lists[0]!.id;
  const bKept = persisted('interrupted-b', [{ id: listId('b-own'), name: 'Own', archiveSize: 50 }]);
  bKept.defaultList = listId('b-own');
  const errors: unknown[] = [];
  const startA = () =>
    testBackground({
      persisted: aKept,
      place,
      device: DEVICE_A,
      backupIntervalMs: Number.MAX_SAFE_INTEGER,
      onError: (error) => errors.push(error),
    });
  /** Each device's `storage.*`, while the other one runs. */
  const away: Record<'a' | 'b', [Record<string, unknown>, Record<string, unknown>]> = {
    a: [{}, {}],
    b: [{}, {}],
  };
  let current: 'a' | 'b' = 'a';
  const on = async <T>(device: 'a' | 'b', step: () => Promise<T>): Promise<T> => {
    if (device !== current) {
      const counting = writes.counting;
      writes.counting = false;
      const { local, session } = fakeBrowser.storage;
      away[current] = [await local.get(), await session.get()];
      await local.clear();
      await session.clear();
      await local.set(away[device][0]);
      await session.set(away[device][1]);
      current = device;
      writes.counting = counting;
    }
    return step();
  };
  const w: World = {
    a: await startA(),
    b: await on('b', () =>
      testBackground({
        persisted: bKept,
        place,
        device: DEVICE_B,
        backupIntervalMs: Number.MAX_SAFE_INTEGER,
      }),
    ),
    aKept,
    bKept,
    place,
    errors,
    on,
    restartA: async () => {
      w.a = await on('a', startA);
    },
  };
  await on('a', () => scenario.setup(w));
  await on('a', () => w.a.settle());
  return w;
}

/** The ids A has stored: in the tree's database and in its parked lists. */
async function storedIds(t: Bg): Promise<Map<string, TreeNode>> {
  const nodes = [
    ...(await t.store.loadNodes()),
    ...(await t.store.loadParked()).flatMap((list) => list.nodes),
  ];
  return new Map(nodes.map((node) => [node.id, node]));
}

/** What a device sent as deleted into the place, for the lists it can open without a key. */
async function sentDeleted(w: World, device: string): Promise<string[]> {
  const deleted: string[] = [];
  for (const [path, text] of w.place.store.files) {
    if (!path.includes(`/events/${device}/`)) continue;
    const events = await openText(undefined, text)
      .then((plain) => JSON.parse(plain) as RoomEvent[])
      // Sealed with a list's key: read through the other device's tree instead.
      .catch(() => []);
    deleted.push(...events.filter((e) => e.deleted).map((e) => e.node));
  }
  return deleted;
}

/**
 * A's records of its lists claim nothing its stored tree never had: an id in `known` that
 * is not stored, and was not before the scenario (then the user may have deleted it), came
 * from a record stored ahead of its tree, and would go out as deleted with the next round.
 */
async function markersNotAhead(w: World, before: ReadonlySet<string>): Promise<void> {
  const records = recordStore(w.a.namespace);
  const stored = await storedIds(w.a);
  for (const listId of await records.ids()) {
    const record = await records.load(listId);
    const ahead = [...(record?.known.keys() ?? [])].filter(
      (id) => !stored.has(id) && !before.has(id),
    );
    expect(ahead, `the record of ${listId} knows entries never stored`).toEqual([]);
  }
}

/** Runs a step, but not for ever: a step that hangs is a finding as well. */
async function bounded(step: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    step,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('the step hangs')), 5000);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Both devices sync until they are quiet. */
async function syncBoth(w: World): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await w.on('a', () => w.a.round());
    await w.on('b', () => w.b.round());
  }
}

/**
 * `fail`: write k fails and the background goes on; `fail, stop`: write k fails and the
 * background stops right after the next write (what it did about the failure, or did not,
 * is then all a restart finds); `stop`: the background stops right after write k.
 */
const MODES = ['fail', 'fail, stop', 'stop'] as const;

/**
 * The whole matrix takes about three times as long, too long for every `npm test`: by default every write
 * k is interrupted in one of the modes, in turn (k = 1 stop, k = 2 fail and stop, k = 3
 * fail, …), the same ones every time. `INTERRUPTED=all npm test` runs every mode at
 * every write.
 */
const ALL = import.meta.env.INTERRUPTED === 'all';

/**
 * Runs `scenario` once to count its writes N, then for k = 1…N in the `MODES` (see `ALL`).
 * Each time, both devices sync and `check` runs, after the markers were checked against
 * the stored tree. Fails with every mode and k that lost something.
 */
async function runInterrupted(
  scenario: Scenario,
  check: (w: World) => Promise<void>,
  /** A mode run at every write also by default: where a loss was found and fixed. */
  { everyWrite }: { everyWrite?: (typeof MODES)[number] } = {},
) {
  const clean = await world(scenario);
  const cleanBefore = new Set((await storedIds(clean.a)).keys());
  writes.count = 0;
  writes.counting = true;
  await clean.on('a', () => bounded(scenario.run(clean)));
  await clean.a.settle();
  writes.counting = false;
  const n = writes.count;
  expect(clean.errors).toEqual([]);
  await markersNotAhead(clean, cleanBefore);
  await syncBoth(clean);
  await check(clean);
  const failures: string[] = [];
  /** Syncs both devices and checks; a finding is noted with where it came from. */
  const verify = async (w: World, before: ReadonlySet<string>, at: string) => {
    try {
      await markersNotAhead(w, before);
      await syncBoth(w);
      await markersNotAhead(w, before);
      await check(w);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${at}: ${message.split('\n')[0]}`);
    }
  };
  for (const [index, mode] of MODES.entries()) {
    for (let k = 1; k <= n; k++) {
      if (!ALL && mode !== everyWrite && (k + index) % MODES.length !== 0) continue;
      const w = await world(scenario);
      const before = new Set((await storedIds(w.a)).keys());
      writes.count = 0;
      writes.failAt = mode === 'stop' ? 0 : k;
      writes.stopAfter = { fail: 0, 'fail, stop': k + 1, stop: k }[mode];
      writes.counting = true;
      const ran = await w
        .on('a', () => bounded(scenario.run(w)))
        .then(
          () => undefined,
          (error: unknown) => error,
        );
      await w.a.settle();
      writes.counting = false;
      writes.failAt = 0;
      writes.stopAfter = 0;
      const at = `${mode} at write ${k} of ${n}`;
      if (ran instanceof Error && ran.message === 'the step hangs') {
        failures.push(`${at}: the scenario hangs`);
        continue;
      }
      if (mode !== 'fail') await w.restartA();
      await verify(w, before, at);
    }
  }
  expect(failures).toEqual([]);
}

/** Every id is stored on A and in B's tree. */
async function keptEverywhere(w: World, ids: string[]): Promise<void> {
  const stored = await storedIds(w.a);
  expect(
    ids.filter((id) => !stored.has(id)),
    'missing on A',
  ).toEqual([]);
  const onB = new Set(w.b.lists.nodesWithParked().map((node) => node.id));
  expect(
    ids.filter((id) => !onB.has(id)),
    'missing on B',
  ).toEqual([]);
}

/** A's lists and B's lists, shared; B holds A's lists loaded. */
const TWO_LISTS: ListInfo[] = [
  { id: HOME, name: 'Home', archiveSize: 50 },
  { id: TRIP, name: 'Trip', archiveSize: 50 },
];

async function shared(w: World): Promise<void> {
  await addWindow(w.a, 'h1', HOME);
  await addWindow(w.a, 't1', TRIP, 2);
  await w.on('a', () => w.a.round());
  await w.on('b', async () => {
    await w.b.round();
    await activate(w.b, HOME);
    await activate(w.b, TRIP);
    await w.b.round();
  });
}

const BASE = ['h1', 'h1-tab1', 't1', 't1-tab1', 't1-tab2'];

describe('interrupted at every write: nothing is lost', () => {
  it('a round that takes in what another device added', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: async (w) => {
          await shared(w);
          await w.on('b', async () => {
            await addWindow(w.b, 'b1', TRIP, 2);
            await w.b.commit.inQueue((tree) =>
              tree.update<TabNode>('t1-tab1', { title: 'renamed on B' }),
            );
            await w.b.round();
          });
        },
        run: (w) => w.a.round(),
      },
      async (w) => {
        await keptEverywhere(w, [...BASE, 'b1', 'b1-tab1', 'b1-tab2']);
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
        const tab = w.a.state.sync.tree.get('t1-tab1');
        expect(tab?.type === 'tab' && tab.title).toBe('renamed on B');
      },
    );
  });

  it('a round that sends what was changed here', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: shared,
        run: async (w) => {
          await addWindow(w.a, 'a2', TRIP);
          await w.a.commit.inQueue((tree) =>
            tree.update<TabNode>('t1-tab1', { title: 'renamed on A' }),
          );
          await w.a.round();
        },
      },
      async (w) => {
        // A stop before a change was saved here undoes it; one saved goes out, whatever stops.
        const stored = await storedIds(w.a);
        await keptEverywhere(w, [...BASE, ...['a2', 'a2-tab1'].filter((id) => stored.has(id))]);
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
        const title = (node: TreeNode | undefined) => node?.type === 'tab' && node.title;
        expect(title(w.b.state.sync.tree.get('t1-tab1'))).toBe(title(stored.get('t1-tab1')));
      },
      // A stop right after the list's record was stored: the change never went out.
      { everyWrite: 'stop' },
    );
  });

  it('the confirmed move of a saved window out of the private windows', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: async (w) => {
          await shared(w);
          await addWindow(w.a, 'p1', PRIVATE_LIST, 2);
        },
        run: async (w) => {
          await w.a.commit.inQueue((tree) => {
            w.a.commit.allowCrossing('confirmed-move');
            tree.update('p1', { listId: HOME });
          });
          await w.a.round();
        },
      },
      async (w) => {
        await keptEverywhere(w, BASE);
        // Where it came out, it is stored whole: also what below it did not change itself.
        const stored = await storedIds(w.a);
        const inTree = w.a.state.sync.tree.get('p1');
        if (stored.has('p1') || inTree?.listId === HOME) {
          await keptEverywhere(w, ['p1', 'p1-tab1', 'p1-tab2']);
        }
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
      },
      // The save of the move failing: what was below the window was never written.
      { everyWrite: 'fail' },
    );
  });

  it('the confirmed move of a saved window into the private windows', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: async (w) => {
          await shared(w);
          await addWindow(w.a, 'p1', HOME, 2);
        },
        run: async (w) => {
          await w.a.commit.inQueue((tree) => {
            w.a.commit.allowCrossing('confirmed-move');
            tree.update('p1', { listId: PRIVATE_LIST });
          });
          await w.a.commit.inQueue((tree) => tree.update<WindowNode>('h1', { name: 'renamed' }));
        },
      },
      async (w) => {
        // Gone into the private windows: nothing of it stays in the database.
        const stored = await storedIds(w.a);
        const inTree = w.a.state.sync.tree.get('p1');
        const ids = ['p1', 'p1-tab1', 'p1-tab2'];
        if (inTree?.listId === PRIVATE_LIST) {
          expect(ids.filter((id) => stored.has(id))).toEqual([]);
        } else {
          expect(ids.filter((id) => !stored.has(id))).toEqual([]);
        }
      },
      // The save of the move failing: the rows below the window stayed.
      { everyWrite: 'fail' },
    );
  });

  it('a round that takes in a list deleted elsewhere', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: async (w) => {
          await shared(w);
          await w.on('b', async () => {
            const answer = await w.b.lists.handleMessage({ type: 'lists-delete', listId: TRIP });
            if (!answer.ok) throw new Error(answer.error);
            await w.b.round();
          });
        },
        run: (w) => w.a.round(),
      },
      async (w) => {
        await keptEverywhere(w, ['h1', 'h1-tab1']);
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
        const top = (await storedIds(w.a)).get('t1');
        if (top?.type === 'window') expect(top.listId).toBe(TRIP);
      },
    );
  });

  it('parking a list and loading it again', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: shared,
        run: async (w) => {
          await w.a.lists.setStatus(TRIP, 'passive');
          w.a.lists.statusChanged(w.a.lists.status);
          await w.a.settle();
          await w.a.round();
          await activate(w.a, TRIP);
          await w.a.round();
        },
      },
      async (w) => {
        await keptEverywhere(w, BASE);
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
      },
    );
  });

  it('deleting a list', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: shared,
        run: async (w) => {
          const answer = await w.a.lists.handleMessage({ type: 'lists-delete', listId: TRIP });
          if (!answer.ok) throw new Error(answer.error);
          await w.a.round();
        },
      },
      async (w) => {
        await keptEverywhere(w, ['h1', 'h1-tab1']);
        // A list goes as a list, with a mark; its entries are never sent as deleted.
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
        // Where the list is still there, its entries are too, in it.
        const stored = await storedIds(w.a);
        if (w.a.lists.lists.some((list) => list.id === TRIP)) {
          expect(['t1', 't1-tab1', 't1-tab2'].filter((id) => !stored.has(id))).toEqual([]);
        }
        if (w.b.lists.lists.some((list) => list.id === TRIP)) {
          const onB = new Set(w.b.lists.nodesWithParked().map((node) => node.id));
          expect(['t1', 't1-tab1', 't1-tab2'].filter((id) => !onB.has(id))).toEqual([]);
        }
        // No entry of the deleted list turns up in another list.
        const top = stored.get('t1');
        if (top?.type === 'window') expect(top.listId).toBe(TRIP);
      },
    );
  });

  it('leaving a private list with a copy', async () => {
    const lists: ListInfo[] = [
      { id: HOME, name: 'Home', archiveSize: 50 },
      { id: SECRET, name: 'Secret', private: true, archiveSize: 50 },
    ];
    const { key } = await generateKey();
    await runInterrupted(
      {
        lists,
        setup: async (w) => {
          await keyStore(w.a.namespace).saveListKey(SECRET, key);
          await keyStore(w.b.namespace).saveListKey(SECRET, key);
          await addWindow(w.a, 'h1', HOME);
          await addWindow(w.a, 's1', SECRET, 2);
          await w.on('a', () => w.a.round());
          await w.on('b', async () => {
            await w.b.round();
            await activate(w.b, HOME);
            await activate(w.b, SECRET);
            await w.b.round();
          });
        },
        run: async (w) => {
          const copy = await w.a.lists.handleMessage({
            type: 'lists-export-leaving',
            listId: SECRET,
            // The copy writes nothing here; in the clear, as a passphrase only costs time.
            copy: { mode: 'plain' },
          });
          if (!copy.ok) throw new Error(copy.error);
          const left = await w.a.lists.handleMessage({ type: 'lists-leave', listId: SECRET });
          if (!left.ok) throw new Error(left.error);
          await w.a.round();
        },
      },
      async (w) => {
        await keptEverywhere(w, ['h1', 'h1-tab1']);
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
        // The other device keeps the list it did not leave, with everything in it.
        expect(w.b.lists.lists.map((list) => list.id)).toContain(SECRET);
        const onB = new Set(w.b.lists.nodesWithParked().map((node) => node.id));
        expect(['s1', 's1-tab1', 's1-tab2'].filter((id) => !onB.has(id))).toEqual([]);
        // Where A still has it, everything in it is there; nothing of it went elsewhere.
        const stored = await storedIds(w.a);
        if (w.a.lists.lists.some((list) => list.id === SECRET)) {
          expect(['s1', 's1-tab1', 's1-tab2'].filter((id) => !stored.has(id))).toEqual([]);
        }
        const top = stored.get('s1');
        if (top?.type === 'window') expect(top.listId).toBe(SECRET);
      },
    );
  });

  // Was a bug, fixed in 0.48.19: the new key was saved first and the mark that sends the
  // list anew last. A stop in between left the storage locations sealed with the old key
  // for good: the list was locked there for the device that owns it.
  it('changing the key of a private list', async () => {
    const lists: ListInfo[] = [
      { id: HOME, name: 'Home', archiveSize: 50 },
      { id: SECRET, name: 'Secret', private: true, archiveSize: 50 },
    ];
    const { key } = await generateKey();
    await runInterrupted(
      {
        lists,
        setup: async (w) => {
          await keyStore(w.a.namespace).saveListKey(SECRET, key);
          await addWindow(w.a, 'h1', HOME);
          await addWindow(w.a, 's1', SECRET, 2);
          await w.on('a', () => w.a.round());
        },
        run: async (w) => {
          const changed = await w.a.lists.handleMessage({
            type: 'lists-private',
            listId: SECRET,
            private: true,
          });
          if (!changed.ok) throw new Error(changed.error);
          await w.a.round();
        },
      },
      async (w) => {
        const stored = await storedIds(w.a);
        const all = ['h1', 'h1-tab1', 's1', 's1-tab1', 's1-tab2'];
        expect(all.filter((id) => !stored.has(id))).toEqual([]);
        // Whatever key the list has here now: everything this device has in the place for
        // it opens with that key, and nothing is left to send anew.
        const now = await keyStore(w.a.namespace).loadListKey(SECRET);
        const packs = [...w.place.store.files].filter(([path]) =>
          path.startsWith(`lists/${SECRET}/events/${DEVICE_A.id}/`),
        );
        expect(packs.length).toBeGreaterThan(0);
        const otherKey: string[] = [];
        for (const [path, text] of packs) {
          const number = Number(path.split('/').pop()!.slice(0, -5));
          const context = `pack|${SECRET}|${DEVICE_A.id}|${number}`;
          // ignore: a pack that does not open is the finding, noted by its path.
          await openText(now, text, { context }).catch(() => otherKey.push(path));
        }
        expect(otherKey, 'sealed with another key than the one here').toEqual([]);
        expect(w.aKept.rekeyed).toEqual([]);
      },
      { everyWrite: 'stop' },
    );
  });

  it('opening a saved window', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: async (w) => {
          fakeOpening(w);
          await shared(w);
        },
        run: async (w) => {
          await w.a.fromView({ type: 'restore', nodeId: 't1' });
          await w.a.round();
        },
      },
      async (w) => {
        await keptEverywhere(w, BASE);
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
        // Each saved tab once, not twice after a stop on the way.
        const tabs = [...w.a.state.sync.tree.all()].filter((node) => node.type === 'tab');
        for (const url of ['https://example.com/t1/1', 'https://example.com/t1/2']) {
          expect(tabs.filter((tab) => tab.type === 'tab' && tab.url === url)).toHaveLength(1);
        }
      },
      // The save of the opened window failing, then a stop: the opening was forgotten.
      { everyWrite: 'fail, stop' },
    );
  });

  it('opening the windows marked for the browser start', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: async (w) => {
          fakeOpening(w);
          await shared(w);
          await w.a.commit.inQueue((tree) => {
            tree.update<WindowNode>('h1', { openAtStart: true });
            tree.update<WindowNode>('t1', { openAtStart: true });
          });
        },
        run: async (w) => {
          await atBrowserStart(startedBrowser(w.a));
          await w.a.round();
        },
      },
      async (w) => {
        await keptEverywhere(w, BASE);
        expect(await sentDeleted(w, DEVICE_A.id)).toEqual([]);
        // Each saved tab once, also of a window opened before the stop.
        const tabs = [...w.a.state.sync.tree.all()].filter((node) => node.type === 'tab');
        for (const url of [
          'https://example.com/h1/1',
          'https://example.com/t1/1',
          'https://example.com/t1/2',
        ]) {
          expect(tabs.filter((tab) => tab.type === 'tab' && tab.url === url)).toHaveLength(1);
        }
      },
      // A stop while the second window opens: the first one was saved before.
      { everyWrite: 'stop' },
    );
  });

  it('import with Replace', async () => {
    await runInterrupted(
      {
        lists: TWO_LISTS,
        setup: shared,
        run: async (w) => {
          // A file of the tree as it is, and one window more.
          const data = await w.a.lists.backupData();
          const root = data.nodes.find((node) => node.id === ROOT_ID)!;
          if (root.type === 'root') root.children.push('imported');
          data.nodes.push({
            id: 'imported',
            type: 'window',
            chromeWindowId: null,
            createdAt: 0,
            listId: HOME,
            parentId: ROOT_ID,
            children: [],
          } as TreeNode);
          await w.a.commit.inQueueAsync(() =>
            w.a.actions.addFromBackup(() => data, 'keep', [], { replace: true }),
          );
          await w.a.round();
        },
      },
      async (w) => {
        // Replace may give entries new ids; what they hold stays, here and there.
        const urls = (nodes: Iterable<TreeNode>) =>
          [...nodes].flatMap((node) => (node.type === 'tab' ? [node.url] : []));
        const wanted = [
          'https://example.com/h1/1',
          'https://example.com/t1/1',
          'https://example.com/t1/2',
        ];
        const onA = urls((await storedIds(w.a)).values());
        const onB = urls(w.b.lists.nodesWithParked());
        expect(
          wanted.filter((url) => !onA.includes(url)),
          'missing on A',
        ).toEqual([]);
        expect(
          wanted.filter((url) => !onB.includes(url)),
          'missing on B',
        ).toEqual([]);
      },
    );
  });
});
