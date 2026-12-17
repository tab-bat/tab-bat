/**
 * Notices of work whose window is closed already: Tab-Bat's small window closes as soon as a
 * target is picked, and the link, page or tab goes in after that. Pure; the tracker says which
 * views are open.
 */
import type { Notice } from '../messages';
import type { NoticeOptions } from './context';

export interface UnseenNoticesParts {
  /** Whether a view that shows notices is open now. */
  seen(): boolean;
  /**
   * Keeps these notices for the Tab-Bat window; `failed`: the work did not work out, and the
   * window opens for them now, else they wait until it opens the next time.
   */
  show(notices: readonly Notice[], failed: boolean): void;
}

export function createUnseenNotices({ seen, show }: UnseenNoticesParts) {
  let held: Notice[] | undefined;
  let failed = false;
  return {
    /**
     * A notice was sent to the open views. Only what is said of the work itself counts
     * (`outcome`): others can come from elsewhere while it runs (a backup, a list to join).
     */
    said(notice: Notice, outcome: NoticeOptions['outcome']): void {
      if (!held || !outcome || seen()) return;
      held.push(notice);
      if (outcome === 'failed') failed = true;
    },
    /**
     * Runs work in the queue, so one at a time; what it said and no open view showed is shown
     * once it has ended, also when it failed.
     */
    async during<T>(work: () => Promise<T>): Promise<T> {
      held = [];
      failed = false;
      try {
        return await work();
      } finally {
        const unseen = held;
        held = undefined;
        if (unseen.length > 0) show(unseen, failed);
      }
    },
  };
}
