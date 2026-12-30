import { browser } from 'wxt/browser';
import { own } from '../guards';
import { isFirefox } from '../platform';
import type { TreeSync } from '../tree/sync';
import type { BackgroundState } from './context';

/** A browser window as far as the questions below look at it. */
interface WindowLook {
  tabs?: { id?: number; url?: string; pendingUrl?: string; status?: string }[];
}

type TabLook = NonNullable<WindowLook['tabs']>[number];

/** Why an update waits, as the log names it. */
export type WaitReason = 'no-window-would-stay' | 'windows-not-settled';

/** How long no tab may have come, gone or changed its page before the reload. */
export const QUIET_MS = 3000;

/**
 * How long one tab, or what Tab-Bat itself has going on, holds an update back. Longer than
 * Firefox waits for a page's answer (5 minutes), after which the tab shows its address with an
 * error page: so only a tab that will never have an address is passed over.
 */
export const UNSETTLED_MAX_MS = 6 * 60_000;

/** How long until the alarm looks again, in case the background sleeps before its timer. */
const ALARM_MS = 60_000;
const LOOK_ALARM = 'waiting-update';

const addressOf = (tab: TabLook) => tab.url || tab.pendingUrl || '';
const isBlank = (tab: TabLook) => ['', 'about:blank'].includes(addressOf(tab));

/**
 * Whether at least one of these windows stays open when the extension reloads: one with a tab
 * that shows something else than a page of Tab-Bat. Firefox closes the extension's own pages
 * on a reload, and with the last of them their window; without any window it ends.
 *
 * A tab without an address yet (empty or `about:blank`) says nothing: a window of Tab-Bat's own
 * looks like that while it opens. It counts once it shows its page.
 */
export function aWindowStays(windows: readonly WindowLook[], ownPages: string): boolean {
  return windows.some((window) =>
    (window.tabs ?? []).some((tab) => !isBlank(tab) && !addressOf(tab).startsWith(ownPages)),
  );
}

/** Since when each thing holds an update back: tabs by their browser id, and `OWN_WORK`. */
export type HeldSince = Record<string, number>;

/** What Tab-Bat itself has going on (see `updateHold`), among the tabs of `HeldSince`. */
const OWN_WORK = 'own';

/**
 * What still holds the reload back though a window stays, with the time each began: after the
 * reload the start finds the open tabs of a window by their addresses, so a tab without one
 * would be there twice, or its window would come in as a new one. These are the tabs that load
 * or show no address yet, and `ownWork`. `before`: the same at the last look.
 */
export function heldSince(
  windows: readonly WindowLook[],
  ownPages: string,
  ownWork: boolean,
  before: HeldSince,
  now: number,
): HeldSince {
  const keys = windows
    .flatMap((window) => window.tabs ?? [])
    .filter((tab) => isBlank(tab) || tab.status === 'loading')
    .filter((tab) => !addressOf(tab).startsWith(ownPages))
    .map((tab) => String(tab.id));
  if (ownWork) keys.push(OWN_WORK);
  // A clock set back starts the time anew.
  return Object.fromEntries(keys.map((key) => [key, Math.min(own(before, key) ?? now, now)]));
}

/** Whether one of them has not used up its time (`UNSETTLED_MAX_MS`). */
export function stillHolds(held: HeldSince, now: number): boolean {
  return Object.values(held).some((since) => now - since < UNSETTLED_MAX_MS);
}

/**
 * The tabs that came, went or changed their page a moment ago. In memory only: a background
 * that was asleep had no such event. A tab that never comes to rest (a page that changes its
 * address every second) counts no more after `UNSETTLED_MAX_MS`.
 */
export class RecentTabs {
  private readonly tabs = new Map<number, { since: number; last: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  note(tabId: number): void {
    const now = this.now();
    for (const [id, { last }] of this.tabs) if (!this.isRecent(last)) this.tabs.delete(id);
    this.tabs.set(tabId, { since: this.tabs.get(tabId)?.since ?? now, last: now });
  }

  quiet(): boolean {
    return ![...this.tabs.values()].some(
      ({ since, last }) => this.isRecent(last) && this.now() - since < UNSETTLED_MAX_MS,
    );
  }

  private isRecent(last: number): boolean {
    return Math.abs(this.now() - last) < QUIET_MS;
  }
}

/** What holds an update back while the reload would do harm. */
export interface UpdateHold {
  /** Why the reload must not come now; undefined if it can. */
  reason: () => Promise<WaitReason | undefined>;
  /** Sees to a look after a moment, also if the background sleeps by then. */
  lookLater: () => void;
  /** The version that waits, kept while the background sleeps; null for none. */
  waiting: { getValue: () => Promise<string | null>; setValue: (value: string) => Promise<void> };
}

/**
 * The version of an update that waits ('' for one without a proper version). In the session:
 * it outlasts a background that is put to sleep, and is gone with the reload that lets the
 * update in and with the browser, which installs a waiting update at its next start.
 */
const waitingUpdateItem = storage.defineItem<string | null>('session:waitingUpdate', {
  fallback: null,
});

/** `HeldSince`, in the session for the same reason: tab ids and times, no addresses. */
const updateHeldItem = storage.defineItem<HeldSince>('session:updateHeld', { fallback: {} });

export interface HoldDeps {
  /**
   * Whether Tab-Bat is opening a window or tab right now, or one of these it closes is still
   * there, as its page may ask first.
   */
  ownWork: (windowIds: number[], tabIds: number[]) => Promise<boolean>;
  recent: RecentTabs;
  /** Looks again whether the update can come in. */
  look: () => void;
  now?: () => number;
}

/**
 * What Tab-Bat itself has going on (`HoldDeps.ownWork`), whatever asked for it: a saved window
 * or tab opening, the next tab of a window worked tab by tab, a window or tab closing.
 * `opensWindow`: whether the session has the record of a window being opened.
 */
export function ownWorkOf(
  state: Pick<BackgroundState, 'openingSaved' | 'nextOpening' | 'sync'>,
  opensWindow: () => Promise<boolean>,
): HoldDeps['ownWork'] {
  return async (windowIds, tabIds) =>
    (await opensWindow()) ||
    state.openingSaved > 0 ||
    state.nextOpening.size > 0 ||
    // Not there before the start loaded it: nothing was closed by then.
    (state.sync as TreeSync | undefined)?.mayBeAsked(windowIds, tabIds) === true;
}

/** The hold as the background gives it: only in Firefox, as Chrome keeps the window. */
export function updateHold(
  { ownWork, recent, look, now = Date.now }: HoldDeps,
  firefox = isFirefox,
): UpdateHold | undefined {
  if (!firefox) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** As last written; read from the session after the background slept. */
  let held: HeldSince | undefined;
  return {
    reason: async () => {
      const ownPages = browser.runtime.getURL('/');
      // ignore: not readable: the times begin anew.
      held ??= await updateHeldItem.getValue().catch(() => ({}));
      const windows = await browser.windows.getAll({ populate: true });
      if (!aWindowStays(windows, ownPages)) return 'no-window-would-stay';
      const ids = (of: { id?: number }[]) => of.flatMap(({ id }) => (id === undefined ? [] : [id]));
      const tabs = windows.flatMap((window) => window.tabs ?? []);
      const working = await ownWork(ids(windows), ids(tabs));
      const before = JSON.stringify(held);
      held = heldSince(windows, ownPages, working, held, now());
      if (JSON.stringify(held) !== before) {
        // ignore: not noted: this run still knows the times.
        await updateHeldItem.setValue(held).catch(() => undefined);
      }
      return stillHolds(held, now()) || !recent.quiet() ? 'windows-not-settled' : undefined;
    },
    lookLater: () => {
      clearTimeout(timer);
      timer = setTimeout(look, QUIET_MS + 100);
      // The background may sleep before that: then the alarm wakes it (`onWindowsChange`).
      void browser.alarms?.create(LOOK_ALARM, { when: Date.now() + ALARM_MS });
    },
    waiting: waitingUpdateItem,
  };
}

/**
 * Calls back whenever the answer of `updateHold` may be another one: a window or tab opened,
 * closed or moved, a tab shows another page or is done loading, or its alarm came. Notes the
 * tab in `recent`.
 */
export function onWindowsChange(recent: RecentTabs, look: () => void): void {
  const changed = (tabId: number | undefined) => {
    if (tabId !== undefined) recent.note(tabId);
    look();
  };
  browser.windows.onCreated.addListener(() => look());
  browser.tabs.onCreated.addListener((tab) => changed(tab.id));
  browser.tabs.onAttached.addListener((tabId) => changed(tabId));
  browser.tabs.onRemoved.addListener((tabId) => changed(tabId));
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.url !== undefined || change.status !== undefined) changed(tabId);
  });
  browser.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === LOOK_ALARM) look();
  });
}
