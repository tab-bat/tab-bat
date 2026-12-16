/**
 * What Tab-Bat does with the browser's windows once a browser start is matched: it opens
 * the windows marked "Open at start" that the browser did not bring back itself (the mark is
 * the choice), and closes the browser's empty start window where that setting is on, as soon
 * as a window of Tab-Bat's keeps the browser. The rules are pure (`tree/start-windows.ts`);
 * this applies them, with the browser and the tree injected so that the order can be tested.
 */
import { errorForLog } from '../diagnostics';
import {
  emptyStartWindow,
  linkedToEmptyWindow,
  markedAtStart,
  windowsToOpenAtStart,
  type WindowAtStart,
} from '../tree/start-windows';
import type { NodeId, TreeNode } from '../tree/types';
import type { createBrowserActions } from './browser-actions';
import type { Background } from './context';

/** The event of this worker's run that says how Tab-Bat started, if any. */
let startEvent: 'startup' | 'install' | undefined;

/**
 * Notes a start event, from listeners registered at the top of the background script:
 * `runtime.onStartup` (the browser started with Tab-Bat installed) or `runtime.onInstalled`
 * with "install". Re-enabling Tab-Bat sends neither, and neither does an update while the
 * browser runs ("update"); both also empty the session storage, so a new session alone
 * does not tell a browser start.
 */
export function noteStartEvent(event: 'startup' | 'install'): void {
  startEvent ??= event;
}

/**
 * Whether this run of Tab-Bat began with a browser start. An install counts: its settings
 * are new and off, so nothing happens then, except in the test browsers, which load Tab-Bat
 * anew (as an install) at each start and never send `onStartup`.
 */
export function browserStarted(): boolean {
  return startEvent !== undefined;
}

/** For tests: forgets the noted event. */
export function forgetStartEvent(): void {
  startEvent = undefined;
}

/** A browser window as the start's rules see it. */
export function windowAtStart(window: {
  id?: number;
  type?: string;
  incognito: boolean;
  tabs?: { url?: string; pendingUrl?: string }[];
}): WindowAtStart | undefined {
  if (window.id === undefined) return undefined;
  return {
    id: window.id,
    type: window.type,
    incognito: window.incognito,
    tabs: (window.tabs ?? []).map((tab) => tab.url || tab.pendingUrl || ''),
  };
}

/**
 * Waits until `ready` gives a value (asked every `everyMs`), at most `timeoutMs`; the last
 * answer (null) after that.
 */
export async function waitUntil<T>(
  ready: () => Promise<T | null>,
  { timeoutMs, everyMs }: { timeoutMs: number; everyMs: number },
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<T | null> {
  for (let waited = 0; ; waited += everyMs) {
    const value = await ready();
    if (value !== null || waited >= timeoutMs) return value;
    await sleep(everyMs);
  }
}

/**
 * How often, and how long at most, the start checks that the browser's windows settled. A
 * check, not the wait itself: both browsers hold Tab-Bat back until they brought the last
 * session back (Chrome answers its first reading of the windows only then, Firefox starts an
 * extension's background only after "sessionstore-windows-restored"), so the first reading is
 * already complete and the second, a moment later, confirms it.
 */
export const SETTLE_EVERY_MS = 250;
export const SETTLE_MAX_MS = 10_000;

/**
 * How long after the start the empty start window may still close. Later, its new tab may be
 * in use: the user may be typing an address into it, which still reads as only the new tab.
 * Not closed then; nothing is lost, the window just stays.
 */
export const START_WINDOW_CLOSE_MS = 5000;

/**
 * Waits until the browser's windows stop changing: two readings in a row with the same
 * windows and the same number of tabs in each, at most `SETTLE_MAX_MS`. A window the browser
 * brought back after the start's reading would otherwise be opened a second time. Gives the
 * last reading.
 */
export async function settledWindows(
  read: () => Promise<WindowAtStart[]>,
  sleep: (ms: number) => Promise<void>,
): Promise<WindowAtStart[]> {
  const shape = (all: WindowAtStart[]) =>
    all
      .map((w) => `${w.id}:${w.tabs.length}`)
      .sort()
      .join(',');
  let last = await read();
  for (let waited = 0; waited < SETTLE_MAX_MS; waited += SETTLE_EVERY_MS) {
    await sleep(SETTLE_EVERY_MS);
    const next = await read();
    if (shape(next) === shape(last)) return next;
    last = next;
  }
  return last;
}

export interface BrowserStartDeps {
  /** The setting to close the empty start window, and whether its hint was shown. */
  settings(): Promise<{ closeEmpty: boolean; hintShown: boolean }>;
  /** Whether this run began with a browser start (`browserStarted`); asked late, after the events. */
  browserStarted(): boolean;
  /** Runs a step in the queue, on the tree as it is then. */
  inQueue<T>(step: () => Promise<T>): Promise<T>;
  /** The tree as it is at the moment of asking. */
  nodes(): ReadonlyMap<NodeId, TreeNode>;
  /**
   * Lets the given saved windows take over plain open windows with (mostly) the same pages,
   * as the start's matching does, for windows the browser brought back late.
   */
  adopt(nodeIds: NodeId[]): void;
  /**
   * Unlinks a browser window from its entry (which stays saved) and gives it an entry of its
   * own.
   */
  detach(windowId: number): Promise<void>;
  /** Opens a saved window as the menu's "Open" does. */
  open(nodeId: NodeId): Promise<void>;
  /** The tree window, once it is open (waited for a while); null if it does not open. */
  treeWindow(): Promise<number | null>;
  /** The tree window as known now, open or opening, without waiting; null if there is none. */
  treeWindowNow(): Promise<number | null>;
  /** The browser's windows with their kind and their tabs' addresses. */
  windows(): Promise<WindowAtStart[]>;
  /** Closes a browser window. */
  closeWindow(windowId: number): Promise<void>;
  /** Forgets the entry of a window Tab-Bat closed at start: it held only the new tab. */
  forgetWindow(windowId: number): void;
  /** Tells the tree window that the start window was closed; it notes the hint as shown. */
  tellClosed(): void;
  sleep(ms: number): Promise<void>;
  /** The time, in milliseconds. */
  now(): number;
  log(kind: string, data?: Record<string, unknown>): void;
}

/** What the start does on the tree; the rest of `BrowserStartDeps` is the browser's. */
export type TreeStartDeps = Pick<
  BrowserStartDeps,
  'inQueue' | 'nodes' | 'adopt' | 'detach' | 'open' | 'forgetWindow' | 'log'
>;

/**
 * The start's steps on the tree, with the background's queue, tree and actions: one way of
 * wiring them, for the tracker and for the tests that stop the background in between.
 */
export function treeStartDeps(
  bg: Background,
  actions: Pick<
    ReturnType<typeof createBrowserActions>,
    'restore' | 'nextInPlaceOfBlankPages' | 'sayAdoptedPrivately'
  >,
): TreeStartDeps {
  const { state, commit, log } = bg;
  return {
    inQueue: (step) => commit.inQueueAsync(step),
    nodes: () => state.sync.tree.map,
    adopt: (ids) => {
      // Silent, as the start's own matching: the windows came back as they were. By its
      // rules, too: by the tabs open at close only with two pages in common at least, and
      // a window of only the pinned tabs of one of them (`pairByPinned`). Those of a private
      // list only by exactly their pages (`pairIntoPrivate`), and these are said. Windows
      // held back are decided first: the given windows open next if they are still closed.
      state.sync.decideHeldBack();
      const linked = state.sync.adoptOpenWindows(ids, new Set(), { lastOpenRule: 'two' }).linked;
      const intoPrivate = state.sync.adoptPrivate(ids);
      const byPinned = state.sync.adoptByPinned(ids);
      if (linked + intoPrivate + byPinned > 0) log('start-adopted', { nodes: ids });
      state.sync.takeAdopted();
      actions.sayAdoptedPrivately();
      // Its next tab in place of the new tab, in a step after this one.
      if (byPinned > 0) commit.enqueue(() => actions.nextInPlaceOfBlankPages());
    },
    detach: async (windowId) => {
      state.sync.forgetWindow(windowId);
      const window = await bg.read.window(windowId);
      if (window) state.sync.syncWindow(window);
    },
    // Nobody asked for a next tab: one by one with none left opens without saying so.
    open: (id) => actions.restore(id, { atStart: true }),
    forgetWindow: (id) => state.sync.forgetWindow(id),
    log,
  };
}

/**
 * After a matched browser start: the marked windows open, and the empty start window closes
 * as soon as a window of Tab-Bat's keeps the browser (the tree window, or the first window
 * opened at start), without waiting for the other marked windows.
 */
export async function atBrowserStart(deps: BrowserStartDeps): Promise<void> {
  const startedAt = deps.now();
  const { closeEmpty, hintShown } = await deps.settings();
  // Nothing marked and nothing to close: the windows are not even read.
  if (!closeEmpty && markedAtStart(deps.nodes()).length === 0) return;
  // What the browser brings back is in the tree by then (the tracker follows its windows).
  const atStart = await settledWindows(() => deps.windows(), deps.sleep);
  // Asked only now, after the readings: the start events come first thing in a worker's run.
  // Re-enabled or updated while the browser runs: the windows open now are the user's.
  if (!deps.browserStarted()) {
    deps.log('start-not-browser-start', {});
    return;
  }
  const ours = new Set<number>();
  let opening = (): void => undefined;
  const firstOpened = new Promise<void>((resolve) => (opening = resolve));
  const closing = closeEmpty
    ? closeStartWindow(deps, atStart, ours, firstOpened, { hintShown, startedAt })
    : Promise.resolve();
  try {
    await openMarkedWindows(deps, atStart, (windowId) => {
      ours.add(windowId);
      opening();
    });
  } finally {
    // None opened (or all failed): the close waits for the tree window alone.
    opening();
  }
  await closing;
}

/**
 * Opens the marked windows, one after the other; one that fails does not stop the rest.
 * `opened` hears of each window as soon as it is open. Each window opens in a step of the
 * queue of its own, as one opened by hand: it is saved, and its record for resuming
 * forgotten, before the next begins, and browser events and the tree view get their turn
 * in between.
 */
async function openMarkedWindows(
  deps: BrowserStartDeps,
  windows: WindowAtStart[],
  opened: (windowId: number) => void,
): Promise<void> {
  const chosen = await deps.inQueue(async () => {
    // A window the browser brought back after the start's matching takes its saved entry.
    const saved = markedAtStart(deps.nodes()).filter((n) => n.chromeWindowId === null);
    if (saved.length > 0) deps.adopt(saved.map((n) => n.id));
    // A marked entry linked to a window with only a new tab was not brought back.
    for (const windowId of linkedToEmptyWindow(deps.nodes(), windows)) {
      deps.log('start-unlinked', {});
      await deps.detach(windowId);
    }
    // Decided on the tree as it is in this step: what the start matched is open by now.
    const ids = windowsToOpenAtStart(deps.nodes());
    if (ids.length > 0) deps.log('start-open-marked', { windowCount: ids.length });
    return ids;
  });
  for (const id of chosen) {
    await deps.inQueue(async () => {
      // Asked again: since the choice the user may have opened, deleted or unmarked it.
      if (!windowsToOpenAtStart(deps.nodes()).includes(id)) return;
      try {
        await deps.open(id);
      } catch (error) {
        // Said in the log; the window stays saved, and the next one opens.
        deps.log('start-open-error', { node: id, message: errorForLog(error) });
      }
      const node = deps.nodes().get(id);
      if (node?.type === 'window' && node.chromeWindowId !== null) opened(node.chromeWindowId);
    });
  }
  // Through with the marked windows: what stays closed now was not opened.
  if (chosen.length > 0) deps.log('start-marked-done', { windowCount: chosen.length });
}

/**
 * Closes the empty start window, if there is exactly one, and says so the first time: as
 * soon as the tree window is open or the first marked window opened, whichever comes first.
 */
async function closeStartWindow(
  deps: BrowserStartDeps,
  atStart: WindowAtStart[],
  ours: Set<number>,
  firstOpened: Promise<void>,
  { hintShown, startedAt }: { hintShown: boolean; startedAt: number },
): Promise<void> {
  const tree = deps.treeWindow().then(
    (id) => {
      if (id !== null) ours.add(id);
    },
    // ignore: without the tree window a window opened at start may still keep the browser.
    () => undefined,
  );
  await Promise.race([tree, firstOpened]);
  if (ours.size === 0) await Promise.all([tree, firstOpened]);
  // Too late: the new tab may be in use by now.
  if (deps.now() - startedAt > START_WINDOW_CLOSE_MS) {
    deps.log('start-window-late', {});
    return;
  }
  let candidate: number | undefined;
  try {
    // The tree window may be there already, not yet shown: Tab-Bat's own all the same.
    const treeNow = await deps.treeWindowNow();
    const own = treeNow === null ? ours : new Set([...ours, treeNow]);
    // Read anew just before closing: the user may have started typing in the new tab.
    candidate = emptyStartWindow(atStart, await deps.windows(), own);
    if (candidate === undefined) return;
    await deps.closeWindow(candidate);
  } catch (error) {
    // Not closed (gone already, or refused): nothing else to do, and nothing to say.
    deps.log('start-window-error', { message: errorForLog(error) });
    return;
  }
  deps.log('start-window-closed', {});
  const closed = candidate;
  // Its entry held only the new tab: it goes instead of into the archive.
  await deps.inQueue(async () => deps.forgetWindow(closed));
  // The tree notes the hint once it showed it; without a tree view it is said next time.
  if (!hintShown) deps.tellClosed();
}
