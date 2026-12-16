/**
 * Notices of work whose window is closed already: Tab-Bat's small window closes as soon as a
 * target is picked, and the move comes after it. Pure; the tracker says which views are open.
 */
import type { Notice } from '../messages';

export interface UnseenNoticesParts {
  /** Whether a view that shows notices is open now. */
  seen(): boolean;
  /** Shows these notices in the Tab-Bat window, which opens for them. */
  show(notices: readonly Notice[]): void;
}

export function createUnseenNotices({ seen, show }: UnseenNoticesParts) {
  let held: Notice[] | undefined;
  return {
    /** A notice was sent to the open views. One that only confirms something may go unseen. */
    said(notice: Notice): void {
      if (held && !notice.transient && !seen()) held.push(notice);
    },
    /**
     * Runs work in the queue, so one at a time; what it said and no open view showed is shown
     * once it has ended, also when it failed.
     */
    async during<T>(work: () => Promise<T>): Promise<T> {
      held = [];
      try {
        return await work();
      } finally {
        const unseen = held;
        held = undefined;
        if (unseen.length > 0) show(unseen);
      }
    },
  };
}
