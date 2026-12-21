/**
 * What a drag in the tree view needs besides the place: the settings for the preview at the
 * landing spot and the landing block, the row under the pointer, the pointer itself (for the
 * label), why nothing may land where it is, the wait before a collapsed entry opens and the
 * scrolling at the edge. The rules for the places are in `src/lib/tree/drop-place.ts`. Also
 * the choices in Labs, which the tree reads here.
 *
 * Nothing here is stored or logged: the row under the pointer is only an id, and the label's
 * text (which may name a private entry) is made where it is shown.
 */
import { labsOf, type Labs } from '@/lib/labs';
import {
  dropBlockSetting,
  dropPreviewSetting,
  labsSetting,
  type DropBlockMode,
  type DropPreviewMode,
} from '@/lib/settings';
import { BLOCK_SETTLE_MS, edgeScrollStep, OPEN_ON_REST_MS } from '@/lib/tree/drop-place';
import type { ListId, NodeId } from '@/lib/tree/types';

/** Why nothing may land where the pointer is (said by the label). */
export type Refusal = 'here' | 'archive' | 'readOnly';

/**
 * How long without a "dragover" before the scrolling at the edge stops (the pointer left the
 * page): a pointer held still gets one only every few hundred milliseconds.
 */
const QUIET_MS = 1000;

export class DragAids {
  /** Each experiment's value in Labs; every one off until the choices are read. */
  labs = $state<Labs>(labsOf(undefined));
  /** What shows where the entries would land (Settings → Appearance). */
  preview = $state<DropPreviewMode>(dropPreviewSetting.fallback);
  /** How the block the entries would land in shows (Settings → Appearance). */
  blockShown = $state<DropBlockMode>(dropBlockSetting.fallback);
  /** Whether these were read: the tree waits for them, so it is not drawn twice. */
  ready = $state(false);
  /** The row under the pointer during a drag (for opening on rest). */
  hoverId = $state<NodeId | undefined>();
  /** The pointer during a drag, in the view's pixels (for the label). */
  point = $state<{ x: number; y: number } | undefined>();
  /** Over something that takes nothing, and what it is. */
  refusal = $state<Refusal | undefined>();
  /** Over a list's head: the entries would go to the end of that list. */
  overList = $state<ListId | undefined>();
  /** Over the archive with windows that go there. */
  overArchive = $state(false);
  /**
   * The block shown as the one the entries would land in (`blockShown`): it follows the
   * target only after the pointer stayed on a new one for a moment (`aimBlock`).
   */
  block = $state<NodeId | undefined>();

  /** Whether a row stands where the entries would land: a faint copy or a placeholder. */
  get previewing(): boolean {
    return this.preview !== 'off';
  }

  #restTimer: ReturnType<typeof setTimeout> | undefined;
  #blockTimer: ReturnType<typeof setTimeout> | undefined;
  /** The block the target is in now, waiting to be shown. */
  #blockNext: NodeId | undefined;
  /** The running loop of the scrolling at the edge: a new loop or a reset ends the old one. */
  #scrolling: object | undefined;
  #lastOver = 0;
  /** The pointer at the last "dragover", not reactive (see `pointer`). */
  #x = 0;
  #y = 0;

  /** Reads the settings and Labs and follows changes made on the settings page. */
  watch(): void {
    void Promise.all([
      labsSetting
        .getValue()
        .then((value) => (this.labs = labsOf(value)))
        // ignore: not readable: every experiment stays off.
        .catch(() => undefined),
      dropPreviewSetting
        .getValue()
        .then((mode) => (this.preview = mode))
        // ignore: not readable: the default, only the mark.
        .catch(() => undefined),
      dropBlockSetting
        .getValue()
        .then((mode) => (this.blockShown = mode))
        // ignore: not readable: the default, no block shown.
        .catch(() => undefined),
    ]).finally(() => (this.ready = true));
    labsSetting.watch((value) => (this.labs = labsOf(value)));
    dropPreviewSetting.watch((mode) => (this.preview = mode));
    dropBlockSetting.watch((mode) => (this.blockShown = mode));
  }

  /**
   * The pointer is over a row during a drag. `open` is given for a collapsed entry with
   * something inside: it opens after a rest (`OPEN_ON_REST_MS`), unless the pointer moved on before;
   * `open` checks itself that the row is still under the pointer (the list may have
   * scrolled away below a pointer held still).
   */
  hover(id: NodeId, open?: () => void): void {
    if (this.hoverId === id) return;
    this.hoverId = id;
    this.refusal = undefined;
    this.overList = undefined;
    this.overArchive = false;
    clearTimeout(this.#restTimer);
    this.#restTimer = undefined;
    if (open) {
      this.#restTimer = setTimeout(() => {
        this.#restTimer = undefined;
        if (this.hoverId === id) open();
      }, OPEN_ON_REST_MS);
    }
  }

  /** The pointer at the last "dragover" in the page, in the view's pixels. */
  pointer(): { x: number; y: number } {
    return { x: this.#x, y: this.#y };
  }

  /** The pointer left a row (not for another one yet). */
  leave(id: NodeId): void {
    if (this.hoverId !== id) return;
    this.hoverId = undefined;
    clearTimeout(this.#restTimer);
    this.#restTimer = undefined;
  }

  /** Over something that takes nothing (or, with undefined, no longer). */
  refuse(why: Refusal | undefined): void {
    if (this.refusal !== why) this.refusal = why;
  }

  /** Over a list's head (or, with undefined, no longer). */
  overHead(listId: ListId | undefined): void {
    if (this.overList !== listId) this.overList = listId;
    if (listId !== undefined) this.refuse(undefined);
  }

  /**
   * The block the target is in now (or none). It is shown once the target stayed in it for
   * a moment, so that a quick pass over other blocks changes nothing.
   */
  aimBlock(id: NodeId | undefined): void {
    if (id === this.#blockNext && (this.#blockTimer !== undefined || id === this.block)) return;
    this.#blockNext = id;
    clearTimeout(this.#blockTimer);
    this.#blockTimer = undefined;
    if (id === this.block) return;
    this.#blockTimer = setTimeout(() => {
      this.#blockTimer = undefined;
      this.block = this.#blockNext;
    }, BLOCK_SETTLE_MS);
  }

  /** The drag ended: nothing of it is left. */
  reset(): void {
    clearTimeout(this.#restTimer);
    this.#restTimer = undefined;
    clearTimeout(this.#blockTimer);
    this.#blockTimer = undefined;
    this.#blockNext = undefined;
    this.block = undefined;
    this.hoverId = undefined;
    this.point = undefined;
    this.refusal = undefined;
    this.overList = undefined;
    this.overArchive = false;
    this.#scrolling = undefined;
  }

  /**
   * Follows the pointer during a drag of entries of the tree, for the label and for the
   * scrolling at the edge, which runs once per frame at an even pace while the pointer is
   * near the top or bottom of the visible part of the list (`edges`). Returns the stop.
   */
  follow(
    target: Window,
    { dragging, edges }: { dragging: () => boolean; edges: () => { top: number; bottom: number } },
  ): () => void {
    const onOver = (event: DragEvent) => {
      if (!dragging()) return;
      this.#lastOver = performance.now();
      const point = this.point;
      if (point?.x !== event.clientX || point.y !== event.clientY) {
        this.point = { x: event.clientX, y: event.clientY };
      }
      if (this.#scrolling === undefined) {
        const { top, bottom } = edges();
        if (edgeScrollStep(event.clientY, top, bottom) !== 0) this.#scroll(target, edges, dragging);
      }
      // The latest pointer place for the scrolling and the rest, not reactive.
      this.#x = event.clientX;
      this.#y = event.clientY;
    };
    const onEnd = () => this.reset();
    target.addEventListener('dragover', onOver, true);
    target.addEventListener('drop', onEnd, true);
    target.addEventListener('dragend', onEnd, true);
    return () => {
      target.removeEventListener('dragover', onOver, true);
      target.removeEventListener('drop', onEnd, true);
      target.removeEventListener('dragend', onEnd, true);
      this.reset();
    };
  }

  #scroll(
    target: Window,
    edges: () => { top: number; bottom: number },
    dragging: () => boolean,
  ): void {
    const loop = {};
    this.#scrolling = loop;
    const frame = () => {
      if (this.#scrolling !== loop) return;
      const { top, bottom } = edges();
      const step = edgeScrollStep(this.#y, top, bottom);
      if (step === 0 || !dragging() || performance.now() - this.#lastOver > QUIET_MS) {
        this.#scrolling = undefined;
        return;
      }
      target.scrollBy(0, step);
      target.requestAnimationFrame(frame);
    };
    target.requestAnimationFrame(frame);
  }
}
