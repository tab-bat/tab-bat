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
  sync: Pick<TreeSync, 'tree' | 'reconcile'>;
  /** Whether this browser session was seen (and matched) before; empty after a browser start. */
  sessionSeen: { get(): Promise<boolean>; set(seen: true): Promise<unknown> };
  allWindows(): Promise<BrowserWindow[]>;
  log(kind: string, data?: Record<string, unknown>): void;
  /** The backup at a browser start failed: said, the start goes on. */
  backupFailed(error: unknown): void;
}

export interface SessionStart {
  newSession: boolean;
  windows: BrowserWindow[];
  /** The browser windows the tree was linked to before matching. */
  linkedBefore: Set<number>;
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
  const newSession = !(await deps.sessionSeen.get());
  // A browser start is when the most can go wrong, so keep the state from before it. A
  // failed backup is said, and does not stop the start.
  if (newSession) {
    await commit.backup().catch((error: unknown) => {
      deps.log('backup-error', { message: errorForLog(error) });
      deps.backupFailed(error);
    });
  }
  const windows = await deps.allWindows();
  const linkedBefore = new Set(
    sync.tree
      .childrenOf(ROOT_ID)
      .flatMap((n) => (n.type === 'window' && n.chromeWindowId !== null ? [n.chromeWindowId] : [])),
  );
  // Woken in the same session: the events that woke it come next and are taken as they
  // are; links they do not settle go a moment later.
  sync.reconcile(windows, { newSession, waking: !newSession });
  // A failed save keeps it unseen until a later save works.
  if (newSession) {
    commit.enqueue(() => commit.whenSaved(() => deps.sessionSeen.set(true).then(() => undefined)));
  }
  return { newSession, windows, linkedBefore };
}
