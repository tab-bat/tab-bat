/**
 * What the view holds one or a few of (the selection, the focus, the tab stop, the context
 * menu's entry, the entries being dragged, the drop target, the current match, the entry
 * being renamed), told to each row by itself.
 *
 * A row that reads the view's own value (`focusId === id`, `selection.has(id)`) is told
 * about every change of it: with thousands of rows in the page, each arrow key then makes
 * every row ask again, about 100 ms at 11,700 rows, although the answer changes for two of
 * them. Here each row has its own marks, and a change writes only to the rows whose answer
 * changed. The view's values stay the truth; the marks follow them (see `followMarks`).
 */
import { untrack } from 'svelte';

/** Every mark of a row. */
export const MARKS = [
  'selected',
  'focused',
  'tabStop',
  'menuTarget',
  'dragged',
  'dropTarget',
  'currentHit',
  'renaming',
] as const;

export type Mark = (typeof MARKS)[number];

/** The marks of one row; each is reactive by itself. */
export class RowMarks implements Record<Mark, boolean> {
  selected = $state(false);
  /** The keyboard focus, when it is shown. */
  focused = $state(false);
  /** The one row Tab reaches. */
  tabStop = $state(false);
  /** The context menu is open for this row. */
  menuTarget = $state(false);
  dragged = $state(false);
  /** The dragged entries would land at this row. */
  dropTarget = $state(false);
  /** The match the search is at, shown in the whole tree. */
  currentHit = $state(false);
  renaming = $state(false);
}

const NONE: ReadonlySet<never> = new Set();

/** The marks of the rows in the page, by the key of their entry. */
export class RowIndex<K> {
  // Plain lookups: what is reactive are the marks of each row, not who has them.
  /* eslint-disable svelte/prefer-svelte-reactivity */
  /** The rows that are read, with the number of their readers. */
  readonly #rows = new Map<K, { marks: RowMarks; readers: number }>();
  /** The keys that have each mark now, also those without a row. */
  readonly #marked = new Map<Mark, ReadonlySet<K>>();
  /* eslint-enable svelte/prefer-svelte-reactivity */

  /**
   * The marks of a row, kept up to date until `stop` is called (once, when the reader goes
   * away): rows without a reader are forgotten, so that the index does not grow with every
   * entry that ever was in the page.
   */
  watch(key: K): { marks: RowMarks; stop: () => void } {
    let row = this.#rows.get(key);
    if (!row) {
      // Made outside the reader's own run, so that the reader depends on what it reads of it.
      const marks = untrack(() => new RowMarks());
      for (const mark of MARKS) marks[mark] = this.#keys(mark).has(key);
      row = { marks, readers: 0 };
      this.#rows.set(key, row);
    }
    row.readers++;
    const watched = row;
    let stopped = false;
    return {
      marks: watched.marks,
      stop: () => {
        if (stopped) return;
        stopped = true;
        watched.readers--;
        if (watched.readers === 0 && this.#rows.get(key) === watched) this.#rows.delete(key);
      },
    };
  }

  /** Sets which keys have a mark; only the rows whose answer changes are written to. */
  set(mark: Mark, keys: Iterable<K>): void {
    const before = this.#keys(mark);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a plain lookup, see above
    const now = new Set(keys);
    this.#marked.set(mark, now);
    for (const key of before) {
      if (!now.has(key)) this.#write(key, mark, false);
    }
    for (const key of now) {
      if (!before.has(key)) this.#write(key, mark, true);
    }
  }

  /** How many rows are read now. */
  get size(): number {
    return this.#rows.size;
  }

  #keys(mark: Mark): ReadonlySet<K> {
    return this.#marked.get(mark) ?? NONE;
  }

  #write(key: K, mark: Mark, on: boolean): void {
    const row = this.#rows.get(key);
    if (row) row.marks[mark] = on;
  }
}

/** One key or none, as the keys of a mark. */
export const oneKey = <K>(key: K | undefined): K[] => (key === undefined ? [] : [key]);

/**
 * Keeps the marks in step with the view: each function reads the view's value for one mark
 * and is run again when that value changes. Returns the function that ends it.
 */
export function followMarks<K>(
  index: RowIndex<K>,
  keysOf: Record<Mark, () => Iterable<K>>,
): () => void {
  return $effect.root(() => {
    for (const mark of MARKS) {
      $effect.pre(() => index.set(mark, keysOf[mark]()));
    }
  });
}
