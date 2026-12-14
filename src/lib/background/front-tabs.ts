/**
 * Which tab is in front of each browser window, kept where it outlives the background going
 * to sleep: the rule of a window worked through tab by tab (`frontAfterClosing`) asks whether
 * a closed tab was the one in front, and a close that wakes the background comes before
 * anything else is known (the browser, asked at the start, already names its successor).
 * Ids only; private windows are left out.
 */
import type { SessionStore } from './private-windows-controller';

const FRONT_SESSION_KEY = 'tabsInFront';

/** The tab in front per browser window, as kept in the session. */
function parseKept(value: unknown): Map<number, number> {
  const kept = new Map<number, number>();
  if (!Array.isArray(value)) return kept;
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [windowId, tabId] = pair as unknown[];
    if (Number.isSafeInteger(windowId) && Number.isSafeInteger(tabId)) {
      kept.set(windowId as number, tabId as number);
    }
  }
  return kept;
}

/**
 * What the start asked the browser: the tab in front of each window, into memory (`inFront`),
 * private windows too, as a new tab there goes below the tab in front; their windows are
 * noted as private first (`tabSeen`). Only the kept copy leaves them out (`keep`).
 */
export function frontsAtStart(
  tabs: readonly { id?: number; windowId: number; incognito: boolean }[],
  inFront: Map<number, number>,
  tabSeen: (tab: { windowId: number; incognito: boolean }) => void,
): void {
  for (const tab of tabs) {
    if (tab.id === undefined) continue;
    tabSeen(tab);
    inFront.set(tab.windowId, tab.id);
  }
}

export function createFrontTabs(session: SessionStore | undefined) {
  /** As kept before the background slept; the events since waking come first. */
  let before = new Map<number, number>();
  let loaded = false;
  const loading: Promise<void> = (
    session?.get(FRONT_SESSION_KEY) ?? Promise.resolve<Record<string, unknown>>({})
  )
    .then((stored) => {
      before = parseKept(stored[FRONT_SESSION_KEY]);
    })
    // ignore: not readable: only what the events say from now on is known.
    .catch(() => undefined)
    .finally(() => (loaded = true));

  /** Windows whose tab in front an event named since the background woke. */
  const named = new Set<number>();

  return {
    /** An event named the tab in front of a window (`state.inFront` holds it). */
    activated(windowId: number): void {
      named.add(windowId);
    },

    /**
     * Whether a closed tab was the one in front of its window (`current`: as the background
     * has it). As the events said, if one named the tab in front of the window since the
     * background woke; else as kept before it slept, which may still have to be read: what
     * the browser, asked at the start, answered may already name the tab it brought to the
     * front instead, as the close woke the background. A window not kept: as `current`.
     */
    wasInFront(
      windowId: number,
      tabId: number,
      current: number | undefined,
    ): boolean | Promise<boolean> {
      if (named.has(windowId)) return current === tabId;
      const asKept = () => (before.get(windowId) ?? current) === tabId;
      return loaded ? asKept() : loading.then(asKept);
    },

    /** A window closed: what is known of it goes. */
    windowGone(windowId: number): void {
      named.delete(windowId);
      before.delete(windowId);
    },

    /**
     * Keeps the tabs in front, of the windows that are not private, for after a sleep: as the
     * events named them since waking, else as kept before (what the browser answered at the
     * start may already name a successor), else as the background has them.
     */
    keep(inFront: ReadonlyMap<number, number>, isPrivate: (windowId: number) => boolean): void {
      const write = () => {
        const kept = new Map(inFront);
        for (const [windowId, tabId] of before) {
          if (!named.has(windowId)) kept.set(windowId, tabId);
        }
        const pairs = [...kept].filter(([windowId]) => !isPrivate(windowId));
        // ignore: in memory only: after a sleep the rule then waits for the browser's events.
        void session?.set({ [FRONT_SESSION_KEY]: pairs }).catch(() => undefined);
      };
      if (loaded) write();
      else void loading.then(write);
    },
  };
}
