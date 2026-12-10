/**
 * The quiet note on lists that arrived later (decision 0008): a notice in the Tab-Bat
 * window saying how many lists arrived not loaded, with the way to Settings → Lists. It
 * names no list. Closing it with its × is "seen": the background forgets those lists for the
 * note, on this device. "Show" only opens the settings, where the same note waits.
 */
import { t } from '@/lib/i18n';
import { arrivedHere } from '@/lib/lists/arrived';
import { openOptions } from '@/lib/options-link';
import {
  arrivedListsSetting,
  hiddenListsSetting,
  listsSetting,
  listStatusSetting,
  type ListStatus,
} from '@/lib/settings';
import type { ListInfo } from '@/lib/tree/lists';
import type { ListId } from '@/lib/tree/types';

/** A stored value, read and followed. */
interface Watched<T> {
  getValue: () => Promise<T>;
  watch: (callback: () => void) => () => void;
}

/** What the note reads and uses; the browser's and the stored ones in the tree window. */
export interface ArrivedNoteDeps {
  /** Written by the background; checked by `arrivedHere`. */
  arrived: Watched<unknown>;
  lists: Watched<ListInfo[]>;
  status: Watched<Record<string, ListStatus>>;
  hidden: Watched<ListId[]>;
  /** Tells the background which lists the note was seen for. */
  seen: (listIds: ListId[]) => Promise<unknown>;
  showLists: () => void;
}

/** The part of the view the note needs. */
export interface ArrivedNoteView {
  readonly notice: string | undefined;
  showNotice: (
    message: string,
    options: { action?: { label: string; run: () => void }; onClose?: () => void },
  ) => void;
}

const ARRIVED_NOTE_DEPS: ArrivedNoteDeps = {
  arrived: arrivedListsSetting,
  lists: listsSetting,
  status: listStatusSetting,
  hidden: hiddenListsSetting,
  seen: (listIds) => browser.runtime.sendMessage({ type: 'lists-arrived-seen', listIds }),
  showLists: () => void openOptions('lists'),
};

export class ArrivedNote {
  /** The lists a notice in this view has named already: not said again in this view. */
  private readonly said = new Set<ListId>();

  constructor(
    private readonly view: ArrivedNoteView,
    private readonly deps: ArrivedNoteDeps = ARRIVED_NOTE_DEPS,
  ) {}

  /** Checks now and whenever what it reads changes; gives the way to stop following. */
  watch(): () => void {
    const again = () => void this.check();
    const { arrived, lists, status, hidden } = this.deps;
    const stops = [arrived, lists, status, hidden].map((item) => item.watch(again));
    again();
    return () => {
      for (const stop of stops) stop();
    };
  }

  /** Shows the notice when lists arrived that it has not named in this view yet. */
  async check(): Promise<void> {
    let ids: ListId[];
    try {
      const [arrived, lists, status, hidden] = await Promise.all([
        this.deps.arrived.getValue(),
        this.deps.lists.getValue(),
        this.deps.status.getValue(),
        this.deps.hidden.getValue(),
      ]);
      ids = arrivedHere(arrived, lists, status, hidden);
    } catch {
      // ignore: not readable: no notice now; the settings still show the lists, and the next change checks again.
      return;
    }
    if (ids.length === 0 || ids.every((id) => this.said.has(id))) return;
    // Another notice showing is not covered: the note waits for the next change.
    if (this.view.notice !== undefined) return;
    for (const id of ids) this.said.add(id);
    this.view.showNotice(t.tree.listsArrived(ids.length), {
      action: { label: t.tree.listsArrivedShow, run: () => this.deps.showLists() },
      // ignore: not told: the notice comes again in the next view, which tries again.
      onClose: () => void this.deps.seen(ids).catch(() => undefined),
    });
  }
}
