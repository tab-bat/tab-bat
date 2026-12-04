/**
 * The start of the background, the part that matches the loaded tree with the browser's
 * windows (out of the tracker, so that its order can be tested).
 */
import { errorForLog } from '../diagnostics';
import type { BrowserWindow, TreeSync } from '../tree/sync';
import { ROOT_ID } from '../tree/types';
import type { Commit } from './commit';

export interface SessionStartDeps {
  commit: Pick<Commit, 'backup' | 'enqueue' | 'whenSaved'>;
  sync: Pick<TreeSync, 'tree' | 'reconcile' | 'unlinkAll'>;
  /** Whether this browser session was seen (and matched) before; empty after a browser start. */
  sessionSeen: { get(): Promise<boolean>; set(seen: true): Promise<unknown> };
  allWindows(): Promise<BrowserWindow[]>;
  log(kind: string, data?: Record<string, unknown>): void;
  /** The backup at a browser start failed: said, the start goes on. */
  backupFailed(error: unknown): void;
  /**
   * The browser's windows (or whether the session was seen) could not be read, or matching
   * them threw: said, and the start goes on.
   */
  matchFailed(error: unknown): void;
}

export interface SessionStart {
  newSession: boolean;
  windows: BrowserWindow[];
  /** The browser windows the tree was linked to before matching. */
  linkedBefore: Set<number>;
  /**
   * The browser windows matched with a window the tree had before the start: those the
   * browser brought back (or, woken in the same session, those it kept). A window that got
   * a new entry at this start is not among them.
   */
  recognized: Set<number>;
  /** False when the browser could not be read: the tree is not matched with it. */
  matched: boolean;
}

/**
 * Matches the tree with the browser's windows. After a browser start (a new session) the
 * browser's ids mean nothing any more: it backs up first and matches by address.
 *
 * The session counts as seen only once the matching is saved: the marker is set in a task
 * of its own, which runs after this task's changes are written. A start that fails before
 * leaves it unset, so the next start matches anew instead of trusting ids of the last
 * session (the browser hands out small ids again, which would hit other entries).
 */
export async function matchSession(deps: SessionStartDeps): Promise<SessionStart> {
  const { commit, sync } = deps;
  const linkedBefore = linked(sync);
  const windowsBefore = new Set(
    sync.tree.childrenOf(ROOT_ID).flatMap((n) => (n.type === 'window' ? [n.id] : [])),
  );
  let newSession: boolean | undefined;
  let windows: BrowserWindow[];
  try {
    newSession = !(await deps.sessionSeen.get());
    windows = await backupThenRead(deps, newSession);
    // Woken in the same session: the events that woke it come next and are taken as they
    // are; links they do not settle go a moment later.
    sync.reconcile(windows, { newSession, waking: !newSession });
  } catch (error) {
    // The tree is in use from here on. Unless this is known to be the same session, its
    // links are ids of the last one, which the browser hands out again for other tabs:
    // they go, as at the start of a new session. The marker stays unset, so the next start
    // matches by address.
    deps.log('start-match-error', { message: errorForLog(error) });
    if (newSession !== false) sync.unlinkAll();
    deps.matchFailed(error);
    return {
      newSession: newSession ?? true,
      windows: [],
      linkedBefore,
      recognized: new Set(),
      matched: false,
    };
  }
  // A failed save keeps it unseen until a later save works.
  if (newSession) {
    commit.enqueue(() => commit.whenSaved(() => deps.sessionSeen.set(true).then(() => undefined)));
  }
  const recognized = linked(sync, windowsBefore);
  return { newSession, windows, linkedBefore, recognized, matched: true };
}

/** The browser windows the tree's windows (or only some of them) are linked to. */
function linked(sync: Pick<TreeSync, 'tree'>, among?: ReadonlySet<string>): Set<number> {
  return new Set(
    sync.tree
      .childrenOf(ROOT_ID)
      .flatMap((n) =>
        n.type === 'window' && n.chromeWindowId !== null && (!among || among.has(n.id))
          ? [n.chromeWindowId]
          : [],
      ),
  );
}

/** At a browser start, a backup first; then the browser's windows. */
async function backupThenRead(
  deps: SessionStartDeps,
  newSession: boolean,
): Promise<BrowserWindow[]> {
  // A browser start is when the most can go wrong, so keep the state from before it. A
  // failed backup is said, and does not stop the start.
  if (newSession) {
    await deps.commit.backup().catch((error: unknown) => {
      deps.log('backup-error', { message: errorForLog(error) });
      deps.backupFailed(error);
    });
  }
  return deps.allWindows();
}
