/**
 * What Tab-Bat does with the browser's windows once a browser start is matched: it opens
 * the windows marked "Open at start" that the browser did not bring back itself, then
 * closes the browser's empty start window, each only where its setting is on. The rules
 * are pure (`tree/start-windows.ts`); this applies them, with the browser and the tree
 * injected so that the order can be tested.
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

/** How long after the start's matching Tab-Bat turns to the start's windows. */
export const BROWSER_START_DELAY_MS = 1000;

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

/** How often, and how long at most, the start waits for the browser's windows to settle. */
export const SETTLE_EVERY_MS = 1000;
export const SETTLE_MAX_MS = 10_000;

/**
 * Waits until the browser's windows stop changing: two readings in a row with the same
 * windows and the same number of tabs in each, at most `SETTLE_MAX_MS`. The browser brings
 * back the last session window by window; a window that comes late would otherwise be
 * opened a second time. Gives the last reading.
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
  /** The two settings and whether the hint was shown, as stored now. */
  settings(): Promise<{ openMarked: boolean; closeEmpty: boolean; hintShown: boolean }>;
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
  /** The browser's windows with their kind and their tabs' addresses. */
  windows(): Promise<WindowAtStart[]>;
  /** Closes a browser window. */
  closeWindow(windowId: number): Promise<void>;
  /** Forgets the entry of a window Tab-Bat closed at start: it held only the new tab. */
  forgetWindow(windowId: number): void;
  /** Tells the tree window that the start window was closed; it notes the hint as shown. */
  tellClosed(): void;
  sleep(ms: number): Promise<void>;
  log(kind: string, data?: Record<string, unknown>): void;
}

/**
 * After a matched browser start: the marked windows first, then the empty start window,
 * which may close only while another window of Tab-Bat's is open (the tree window, or a
 * window it just opened).
 */
export async function atBrowserStart(deps: BrowserStartDeps): Promise<void> {
  const { openMarked, closeEmpty, hintShown } = await deps.settings();
  if (!openMarked && !closeEmpty) return;
  // What the browser brings back is in the tree by then (the tracker follows its windows).
  const windows = await settledWindows(() => deps.windows(), deps.sleep);
  // Asked only now, a few seconds in: the start events come first thing in a worker's run.
  // Re-enabled or updated while the browser runs: the windows open now are the user's.
  if (!deps.browserStarted()) {
    deps.log('start-not-browser-start', {});
    return;
  }
  const opened = new Set<number>();
  if (openMarked) await openMarkedWindows(deps, windows, opened);
  if (closeEmpty) await closeStartWindow(deps, opened, hintShown);
}

/** Opens the marked windows, one after the other; one that fails does not stop the rest. */
async function openMarkedWindows(
  deps: BrowserStartDeps,
  windows: WindowAtStart[],
  opened: Set<number>,
): Promise<void> {
  await deps.inQueue(async () => {
    // A window the browser brought back after the start's matching takes its saved entry.
    const saved = markedAtStart(deps.nodes()).filter((n) => n.chromeWindowId === null);
    if (saved.length > 0) deps.adopt(saved.map((n) => n.id));
    // A marked entry linked to a window with only a new tab was not brought back.
    for (const windowId of linkedToEmptyWindow(deps.nodes(), windows)) {
      deps.log('start-unlinked', {});
      await deps.detach(windowId);
    }
    // Decided on the tree as it is in this step: what the start matched is open by now.
    const chosen = windowsToOpenAtStart(deps.nodes());
    if (chosen.length > 0) deps.log('start-open-marked', { windows: chosen.length });
    for (const id of chosen) {
      try {
        await deps.open(id);
      } catch (error) {
        // Said in the log; the window stays saved, and the next one opens.
        deps.log('start-open-error', { node: id, message: errorForLog(error) });
      }
      const node = deps.nodes().get(id);
      if (node?.type === 'window' && node.chromeWindowId !== null) opened.add(node.chromeWindowId);
    }
  });
}

/** Closes the empty start window, if there is exactly one, and says so the first time. */
async function closeStartWindow(
  deps: BrowserStartDeps,
  opened: Set<number>,
  hintShown: boolean,
): Promise<void> {
  const tree = await deps.treeWindow();
  if (tree !== null) opened.add(tree);
  // Read anew just before closing: the user may have started typing in the new tab.
  const candidate = emptyStartWindow(await deps.windows(), opened);
  if (candidate === undefined) return;
  try {
    await deps.closeWindow(candidate);
  } catch (error) {
    // Not closed (gone already, or refused): nothing else to do, and nothing to say.
    deps.log('start-window-error', { message: errorForLog(error) });
    return;
  }
  deps.log('start-window-closed', {});
  // Its entry held only the new tab: it goes instead of into the archive.
  await deps.inQueue(async () => deps.forgetWindow(candidate));
  // The tree notes the hint once it showed it; without a tree view it is said next time.
  if (!hintShown) deps.tellClosed();
}
