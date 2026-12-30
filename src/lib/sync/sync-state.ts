/**
 * What a storage location's status says, as one state: synced (with when), syncing right
 * now, failed (with when and what), or trying again after a failure. One function of the
 * stored status for the settings and the tree, and the words for each. Pure.
 */
import { t } from '../i18n';
import { clockText } from '../relative-time';
import {
  connectedTargets,
  syncTargets,
  type ServerConfig,
  type SyncSettings,
  type SyncStatus,
  type SyncTarget,
} from '../settings';
import { KEY_INCOMPLETE, LIST_LOCKED, syncErrorText } from './badge';

/** A storage location as the status keeps it. */
export type PlaceKey = SyncTarget | 'server';

/**
 * A round marked as running longer than this is not believed: the background stopped in the
 * middle of it (a round's requests time out after 30 seconds each).
 */
export const SYNCING_STALE_MS = 10 * 60_000;

export type SyncState =
  | { kind: 'idle'; lastSync?: number }
  | { kind: 'syncing'; lastSync?: number }
  | { kind: 'failed'; error: string; failedAt?: number; lastSync?: number }
  | { kind: 'retrying'; error: string; failedAt?: number; lastSync?: number };

/**
 * Problems that only the user can solve: their words already name the step. A round still
 * runs every few minutes, but saying "tries again" would promise what it cannot do alone.
 */
const NEEDS_THE_USER = new Set([
  'no-access',
  'no-access-port',
  'no-consent',
  'no-key',
  'folder-access',
  'no-folder',
  'key-changed',
  'place-encrypted',
  'listing-too-large',
  KEY_INCOMPLETE,
  LIST_LOCKED,
]);

/**
 * HTTP statuses only the user gets past, read from an error's text as `explainError` reads
 * them ("PUT x: 401 Unauthorized", "GET /v1/list: 403"): the login or token, no right to
 * the folder, no space left.
 */
const STATUS_NEEDS_THE_USER = new Set([401, 403, 507]);

/** Whether Tab-Bat may get past this problem by itself, by trying again. */
export function triesAgain(error: string): boolean {
  if (NEEDS_THE_USER.has(error)) return false;
  const status = Number(/:\s(\d{3})\b/.exec(error)?.[1] ?? NaN);
  return !STATUS_NEEDS_THE_USER.has(status);
}

/** The latest of some times, or none. */
function latest(times: (number | undefined)[]): number | undefined {
  const known = times.filter((at): at is number => at !== undefined && at > 0);
  return known.length > 0 ? Math.max(...known) : undefined;
}

/**
 * What a state is asked for: a storage location, the lists in all of them (a list locked
 * here, or their other problems), the key on this device, or everything.
 */
export type StateOf = PlaceKey | NoPlace | 'all';
type NoPlace = 'lists' | 'locked' | 'key';
const isNoPlace = (of: StateOf): of is NoPlace => of === 'lists' || of === 'locked' || of === 'key';

/** Whether a round runs now that goes to `place` (any place for the lists and for all). */
function running(status: SyncStatus, place: StateOf, now: number): boolean {
  const syncing = status.syncing;
  if (!syncing || now - syncing.since >= SYNCING_STALE_MS || now < syncing.since - 60_000) {
    return false;
  }
  return place === 'all' || isNoPlace(place)
    ? syncing.places.length > 0
    : syncing.places.includes(place);
}

/**
 * The state of one storage location, of the lists (their problems, which no one place has),
 * or of all together (`'all'`: the first problem, the latest success). `now` decides whether
 * a round marked as running still counts.
 */
export function syncState(status: SyncStatus, place: StateOf, now: number): SyncState {
  const places = status.places ?? {};
  const all = place === 'all';
  const own = all || isNoPlace(place) ? undefined : places[place];
  const error = all
    ? (status.error ?? Object.values(status.errors ?? {}).find(Boolean))
    : status.errors?.[place];
  const lastSync = all
    ? latest([...Object.values(places).map((p) => p?.lastSync), status.lastFetch])
    : own?.lastSync;
  const failedAt = own?.failedAt ?? status.failedAt;
  const busy = running(status, place, now);
  const withLast = <T extends object>(state: T) => ({
    ...state,
    ...(lastSync !== undefined ? { lastSync } : {}),
  });
  if (error) {
    const problem = { error, ...(failedAt !== undefined ? { failedAt } : {}) };
    return withLast({ kind: busy ? 'retrying' : 'failed', ...problem } as const);
  }
  return withLast({ kind: busy ? 'syncing' : 'idle' } as const);
}

/** Whether a storage location is set up: a file location, or a Tab-Bat server switched on. */
export function hasPlaces(settings: SyncSettings, server: ServerConfig): boolean {
  return (
    syncTargets(settings).length > 0 ||
    (server.server !== undefined && server.server.enabled !== false)
  );
}

/**
 * Whether what goes here goes on other devices too: a storage location is set up, also one
 * switched off, which gets it once it is on again.
 */
export function sharesLists(settings: SyncSettings, server: ServerConfig): boolean {
  return connectedTargets(settings).length > 0 || server.server !== undefined;
}

/**
 * Whether the sync needs attention: a storage location is set up and the state of all of
 * them shows a problem (also while it is tried again). The tree window's sync badge shows a
 * "!" then, and so does the toolbar icon.
 */
export function syncNeedsAttention(
  status: SyncStatus,
  settings: SyncSettings,
  server: ServerConfig,
  now: number,
): boolean {
  if (!hasPlaces(settings, server)) return false;
  const kind = syncState(status, 'all', now).kind;
  return kind === 'failed' || kind === 'retrying';
}

/**
 * Where a problem of the sync can be: a storage location, or the lists in all of them, where
 * a list locked here is a problem of its own beside the others, or the key on this device.
 */
export type ProblemPlace = PlaceKey | NoPlace;

/**
 * The storage locations set up that have a problem now, and the lists if they have one of
 * their own, in the order the settings show them. Empty when the problem is named by no
 * place (or there is none): ask `syncNeedsAttention` whether there is one.
 */
export function syncProblemPlaces(
  status: SyncStatus,
  settings: SyncSettings,
  server: ServerConfig,
): ProblemPlace[] {
  const errors = status.errors ?? {};
  const targets = syncTargets(settings);
  const serverOn = server.server !== undefined && server.server.enabled !== false;
  const order: ProblemPlace[] = ['webdav', 'local', 'server', 'key', 'locked', 'lists'];
  return order.filter(
    (place) =>
      Boolean(errors[place]) &&
      (isNoPlace(place) || (place === 'server' ? serverOn : targets.includes(place))),
  );
}

/** A text as a sentence: ends with a full stop unless it ends with one of its own. */
function sentence(text: string): string {
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

/** "Last attempt failed at 10:42: …", with "tries again" where it does. */
function failedLine(
  state: { error: string; failedAt?: number },
  now: number,
  locale: string,
  again: boolean,
): string {
  const what = sentence(syncErrorText(state.error) ?? state.error);
  const time = state.failedAt === undefined ? undefined : clockText(state.failedAt, now, locale);
  return t.options.syncFailedAt(time, what, again && triesAgain(state.error));
}

/**
 * The state as a line: "Last synced 10:45", "Syncing …", the problem with its time. A locked
 * list, or a key here without its key information, is no attempt that failed and is not tried
 * again: its words alone, also while a round runs.
 */
export function syncStateLine(state: SyncState, now: number, locale: string): string {
  if (
    (state.kind === 'failed' || state.kind === 'retrying') &&
    (state.error === LIST_LOCKED || state.error === KEY_INCOMPLETE)
  ) {
    return sentence(syncErrorText(state.error) ?? state.error);
  }
  switch (state.kind) {
    case 'idle':
      return state.lastSync === undefined
        ? t.options.syncNotYet
        : t.options.syncSyncedAt(clockText(state.lastSync, now, locale));
    case 'syncing':
      return t.options.syncRunning;
    case 'retrying':
      return `${t.options.syncRetrying} ${failedLine(state, now, locale, false)}`;
    case 'failed':
      return failedLine(state, now, locale, true);
  }
}

/** A place with a problem as the settings call it: its kind, never its address. */
export function problemPlaceName(place: ProblemPlace): string {
  switch (place) {
    case 'webdav':
      return 'WebDAV';
    case 'local':
      return t.options.syncLocalShort;
    case 'server':
      return t.options.server;
    case 'lists':
    case 'locked':
      return t.options.storageListsShort;
    case 'key':
      return t.options.serverKeyLabel;
  }
}

/**
 * The sync's problem as lines: one per storage location with a problem, with its kind
 * ("WebDAV: Last attempt failed at 10:42: …"), and before them a problem of the whole round
 * that no place has. Without any place named, the state of all of them. The tree window's
 * sync badge and the toolbar icon's tooltip both show these, so they say the same. Ask
 * `syncNeedsAttention` first whether there is a problem.
 */
export function syncProblemLines(
  status: SyncStatus,
  settings: SyncSettings,
  server: ServerConfig,
  now: number,
  locale: string,
): string[] {
  const places = syncProblemPlaces(status, settings, server);
  const lines = places.map(
    (place) =>
      `${problemPlaceName(place)}: ${syncStateLine(syncState(status, place, now), now, locale)}`,
  );
  const ownError = places.some((place) => status.errors?.[place] === status.error);
  if (lines.length === 0 || (status.error && !ownError)) {
    lines.unshift(syncStateLine(syncState(status, 'all', now), now, locale));
  }
  return lines;
}

/**
 * Which problems there are, as one key: each storage location with a problem and what it is,
 * and the round's own. It changes when a place starts or stops failing or fails otherwise,
 * not when only a time changes or a round is tried again: what a screen reader is told anew
 * (`syncAnnouncement` looks only at the first problem of all).
 */
export function syncProblemKey(
  status: SyncStatus,
  settings: SyncSettings,
  server: ServerConfig,
): string {
  const errors = status.errors ?? {};
  const places = syncProblemPlaces(status, settings, server);
  return JSON.stringify([status.error ?? '', places.map((place) => [place, errors[place] ?? ''])]);
}

/** The state in a few words, for a section's heading; `error` marks a problem. */
export function syncStateShort(
  state: SyncState,
  now: number,
  locale: string,
): { text: string; error?: boolean } {
  switch (state.kind) {
    case 'idle':
      return {
        text:
          state.lastSync === undefined
            ? t.options.syncStateConnected
            : t.options.syncStateLastSynced(clockText(state.lastSync, now, locale)),
      };
    case 'syncing':
      return { text: t.options.syncStateSyncing };
    case 'retrying':
      return { text: t.options.syncStateRetrying, error: true };
    case 'failed':
      return { text: t.options.syncStateError, error: true };
  }
}

const problemOf = (state: SyncState | undefined) =>
  state?.kind === 'failed' || state?.kind === 'retrying' ? state.error : undefined;

/**
 * What a live region says when the state changes from `before` to `after`, or nothing: a
 * problem that is new or another, and a problem that went away. Rounds that run and end
 * without news say nothing, so that a screen reader does not hear the same every few
 * minutes. `asked`: the user just started a round here ("Sync now"); its start and its end
 * are said too. Nothing on the first look (`before` unknown).
 *
 * A round writes its result before its running mark goes, so a problem can come or go
 * while the state still says the round runs: that is said as the round's end.
 */
export function syncAnnouncement(
  before: SyncState | undefined,
  after: SyncState,
  asked = false,
): SyncState | undefined {
  if (before === undefined) return undefined;
  const was = problemOf(before);
  const is = problemOf(after);
  if (after.kind === 'failed' || after.kind === 'retrying') {
    if (is !== was) return { ...after, kind: 'failed' };
  } else if (was !== undefined) {
    return after.lastSync === undefined
      ? { kind: 'idle' }
      : { kind: 'idle', lastSync: after.lastSync };
  }
  if (!asked) return undefined;
  const busy = (state: SyncState) => state.kind === 'syncing' || state.kind === 'retrying';
  if (busy(after) !== busy(before)) return after;
  return undefined;
}
