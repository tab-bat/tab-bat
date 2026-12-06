import type { Attachment } from 'svelte/attachments';
import {
  rowsBetween,
  rowStarts,
  virtualItems,
  type RowHeights,
  type VirtualItem,
} from '@/lib/tree/virtual-rows';

/** How far beyond the view rows are drawn, so that scrolling a little draws nothing new. */
const OVERSCAN = 800;

/**
 * Beyond the view after a jump: the rows in view come first, in the frame of the jump, and
 * the rest of the margin in the frames after it. Drawing all of it at once kept the view
 * empty about twice as long (each row drawn costs about a millisecond).
 */
const NEAR = 100;

/**
 * The part of a list of rows that is drawn (the tree is a virtual list): which rows
 * are near the view, how tall the rows not drawn are taken to be, and the gaps standing for
 * them. Used by the tree, the archive and the other devices' trees, each for its own list.
 */
export class VirtualView<R extends { key: string }> {
  readonly #rows: () => readonly R[];
  readonly #list: () => HTMLElement | undefined;
  readonly #heights: RowHeights<R>;

  /** Counts measurements that changed a height, so that the row positions follow. */
  #measured = $state(0);
  /** The part of the list drawn (the view with the margin), in the list's own heights. */
  #view = $state({ top: 0, bottom: 2 * OVERSCAN + 1000 });
  /** While the scrollbar is dragged: the list's height then, which it keeps until the end. */
  #held = $state<number | undefined>();
  #pending = false;
  /** A change of the heights measured waits for the next frame (see `#remeasured`). */
  #measuring = false;
  #widen: ReturnType<typeof setTimeout> | undefined;
  #width: number | undefined;
  readonly #observed = new WeakMap<Element, R>();
  readonly #observer: ResizeObserver;

  /** Where each row starts in the list, and the total height at the end. */
  readonly starts = $derived.by(() => {
    void this.#measured;
    return rowStarts(this.#rows(), this.#heights);
  });

  /** The rows near the view, as indices `[from, to)`. */
  readonly range = $derived(rowsBetween(this.starts, this.#view.top, this.#view.bottom));

  constructor(options: {
    rows: () => readonly R[];
    /** The list element, whose place in the page the rows are measured from. */
    list: () => HTMLElement | undefined;
    heights: RowHeights<R>;
  }) {
    this.#rows = options.rows;
    this.#list = options.list;
    this.#heights = options.heights;
    this.#observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const row = this.#observed.get(entry.target);
        const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
        if (row && this.#heights.set(row, height)) changed = true;
      }
      if (changed) this.#remeasured();
    });
  }

  /**
   * The row positions follow the heights measured, in the next frame. Changed inside the
   * observer's callback, the rows drawn anew and the gaps resized there (Svelte draws them
   * right after it) were observed elements changing size within the same round of
   * observations: the browser leaves them for the next frame and reports "ResizeObserver
   * loop completed with undelivered notifications" as an error of the page.
   */
  #remeasured(): void {
    if (this.#measuring) return;
    this.#measuring = true;
    requestAnimationFrame(() => {
      this.#measuring = false;
      this.#measured++;
    });
  }

  /** What goes into the page: the rows near the view, those `kept`, gaps for the others. */
  items(kept: Iterable<number>): VirtualItem[] {
    const rows = this.#rows();
    this.#heights.forgetGone(rows);
    return virtualItems(this.starts, this.range, kept, (index) => rows[index]!.key, this.#held);
  }

  /** Measures a drawn row: its height is kept for when it is out of the page again. */
  measure(row: R): Attachment<HTMLElement> {
    return (element) => {
      this.#observed.set(element, row);
      this.#observer.observe(element);
      return () => this.#observer.unobserve(element);
    };
  }

  /** Where a row's top is, from the top of the view (estimated where it is not drawn). */
  rowTop(index: number): number | undefined {
    const list = this.#list();
    const start = this.starts[index];
    return list && start !== undefined ? list.getBoundingClientRect().top + start : undefined;
  }

  /**
   * Follows the view (scrolling, the window's size) until the returned function is called,
   * and keeps the list's height while the page's scrollbar is dragged.
   */
  start(): () => void {
    const update = () => this.update();
    update();
    const hold = (event: PointerEvent) => this.#hold(event);
    const release = () => {
      if (this.#held !== undefined) this.#held = undefined;
    };
    // Also a release the page did not see: the wheel, a key, the window losing the focus
    // (listened to on the window itself: an element's blur may come while rows are drawn).
    const ends = ['pointerup', 'pointercancel', 'wheel', 'keydown'] as const;
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    window.addEventListener('pointerdown', hold, { capture: true, passive: true });
    for (const type of ends)
      window.addEventListener(type, release, { capture: true, passive: true });
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('pointerdown', hold, { capture: true });
      for (const type of ends) window.removeEventListener(type, release, { capture: true });
      window.removeEventListener('blur', release);
      clearTimeout(this.#widen);
      this.#observer.disconnect();
    };
  }

  /**
   * A press on the page's scrollbar (right of the page's content): the list keeps its height until the button is let go. Chrome drags the thumb by
   * the pointer's steps, and a page that changed its height in between (a row measured
   * taller than its estimate, anywhere) moved the thumb away from the pointer: the more
   * rows were measured on the way, the further it fell behind. Rows go on being measured
   * and placed; the gap at the end of the list makes up for them until the release.
   */
  #hold(event: PointerEvent): void {
    const onScrollbar = event.button === 0 && event.clientX >= document.documentElement.clientWidth;
    const held = onScrollbar ? this.starts[this.starts.length - 1] : undefined;
    if (held !== this.#held) this.#held = held;
  }

  /** Looks where the view is now, in the next frame. */
  update(): void {
    if (this.#pending) return;
    this.#pending = true;
    requestAnimationFrame(() => {
      this.#pending = false;
      this.#follow();
    });
  }

  #follow(): void {
    const list = this.#list();
    if (!list) return;
    const box = list.getBoundingClientRect();
    if (this.#width !== undefined && box.width !== this.#width) this.#forgetHeights(list);
    this.#width = box.width;
    const top = -box.top;
    const bottom = top + window.innerHeight;
    const drawn = this.#view;
    // A jump past what is drawn: the rows in view first, the margin after the frame.
    const jumped = top < drawn.top || bottom > drawn.bottom;
    const margin = jumped ? NEAR : OVERSCAN;
    const next = { top: top - margin, bottom: bottom + margin };
    if (next.top !== drawn.top || next.bottom !== drawn.bottom) this.#view = next;
    clearTimeout(this.#widen);
    if (jumped) this.#widen = setTimeout(() => this.update());
  }

  /**
   * The list is of another width: a row that wrapped may be of another height now. The
   * rows drawn are measured again by themselves; the others count as their class again.
   */
  #forgetHeights(list: HTMLElement): void {
    // A plain lookup for this call: no reactivity needed.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const drawn = new Set<string>();
    for (const element of list.children) {
      const row = this.#observed.get(element);
      if (row) drawn.add(row.key);
    }
    if (this.#heights.forgetExcept(drawn)) this.#measured++;
  }
}
