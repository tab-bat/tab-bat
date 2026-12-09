/**
 * A failed save, marked where it outlasts the background and is seen without an open view:
 * a mark in local storage and the toolbar button's badge. A background that stops while
 * saving fails loses what was not saved; the next start finds the mark and says so.
 */
import { errorKind } from '../diagnostics';

export interface SaveMarkDeps {
  /** The stored mark: when saving started failing, or null. */
  read(): Promise<number | null>;
  write(at: number | null): Promise<void>;
  /** Shows or clears the badge on the toolbar button. */
  badge(on: boolean): Promise<void>;
  now(): number;
  log(kind: string, data?: Record<string, unknown>): void;
}

export interface SaveMark {
  /**
   * At the start: whether the last run stopped while saving failed (its latest changes may
   * be lost). The mark stays until a view has said so (`shown`).
   */
  atStart(): Promise<boolean>;
  /** From the queue: saving failed (with the reason), or works again (undefined). */
  failing(reason: string | undefined): void;
  /** A view was told of the run before: its mark may go, unless saving fails now. */
  shown(): void;
}

export function saveMark(deps: SaveMarkDeps): SaveMark {
  let failingNow = false;
  let fromBefore = false;
  /** Writes one after another, so that a later state never lands before an earlier one. */
  let writes: Promise<void> = Promise.resolve();
  const set = (on: boolean) => {
    const at = on ? deps.now() : null;
    writes = writes.then(async () => {
      await deps.badge(on).catch((error: unknown) => fail('badge', error));
      await deps.write(at).catch((error: unknown) => fail('write', error));
    });
  };
  // The mark is a hint on top of the notices in the views: a failure is logged, no more.
  const fail = (what: string, error: unknown) =>
    deps.log('save-mark-error', { what, message: errorKind(error) });
  return {
    async atStart() {
      // ignore: not readable is no mark: the notices of this run still reach the views.
      const at = await deps.read().catch(() => null);
      if (at === null) return false;
      fromBefore = true;
      await deps.badge(true).catch((error: unknown) => fail('badge', error));
      return true;
    },
    failing(reason) {
      const now = reason !== undefined;
      if (now === failingNow) return;
      failingNow = now;
      if (now) set(true);
      else if (!fromBefore) set(false);
    },
    shown() {
      if (!fromBefore) return;
      fromBefore = false;
      if (!failingNow) set(false);
    },
  };
}
