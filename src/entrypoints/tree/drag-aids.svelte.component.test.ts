/**
 * What a drag needs in the tree view: the settings read and followed, the row under the
 * pointer with the wait before a collapsed entry opens, the label's pointer and the even
 * scrolling at the edge, and nothing left after the drag.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { dropBlockSetting, dropPreviewSetting } from '@/lib/settings';
import { BLOCK_SETTLE_MS, OPEN_ON_REST_MS } from '@/lib/tree/drop-place';
import { newEntriesType } from '@/lib/tree/entry-drag';
import type { ListId } from '@/lib/tree/types';
import { DragAids } from './drag-aids.svelte';

/** A window that keeps its listeners and frames for the test to run by hand. */
function fakeWindow() {
  const listeners = new Map<string, (event: DragEvent) => void>();
  const frames: FrameRequestCallback[] = [];
  const scrolled: number[] = [];
  const target = {
    addEventListener: (type: string, listener: (event: DragEvent) => void) =>
      listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
    requestAnimationFrame: (frame: FrameRequestCallback) => frames.push(frame),
    scrollBy: (_x: number, y: number) => scrolled.push(y),
  } as unknown as Window;
  const fire = (type: string, y = 0, x = 10, keys: Partial<DragEvent> = {}) =>
    listeners.get(type)?.({ clientX: x, clientY: y, ...keys } as DragEvent);
  const runFrames = () => {
    for (const frame of frames.splice(0)) frame(0);
  };
  return { target, listeners, frames, scrolled, fire, runFrames };
}

const edges = () => ({ top: 0, bottom: 500 });

describe('dragging in the view', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.useRealTimers());

  it('reads the settings, then is ready, and follows changes', async () => {
    await dropPreviewSetting.setValue('placeholder');
    await dropBlockSetting.setValue('bar');
    const aids = new DragAids();
    expect(aids.ready).toBe(false);
    expect([aids.preview, aids.blockShown, aids.previewing]).toEqual(['off', 'off', false]);
    aids.watch();
    await vi.waitFor(() => expect(aids.ready).toBe(true));
    expect([aids.preview, aids.blockShown, aids.previewing]).toEqual(['placeholder', 'bar', true]);
    await dropPreviewSetting.setValue('off');
    await dropBlockSetting.setValue('barTint');
    await vi.waitFor(() => expect(aids.blockShown).toBe('barTint'));
    expect([aids.preview, aids.previewing]).toEqual(['off', false]);
    await dropPreviewSetting.setValue('preview');
    await vi.waitFor(() => expect(aids.previewing).toBe(true));
  });

  it('is ready with the defaults when the settings cannot be read', async () => {
    vi.spyOn(dropPreviewSetting, 'getValue').mockRejectedValueOnce(new Error('gone'));
    vi.spyOn(dropBlockSetting, 'getValue').mockRejectedValueOnce(new Error('gone'));
    const aids = new DragAids();
    aids.watch();
    await vi.waitFor(() => expect(aids.ready).toBe(true));
    expect([aids.preview, aids.blockShown]).toEqual(['off', 'off']);
  });

  it('takes a choice this version does not have as the default', async () => {
    await dropPreviewSetting.setValue('copy' as never);
    await dropBlockSetting.setValue('glow' as never);
    const aids = new DragAids();
    aids.watch();
    await vi.waitFor(() => expect(aids.ready).toBe(true));
    expect([aids.preview, aids.blockShown, aids.previewing]).toEqual(['off', 'off', false]);
    await dropBlockSetting.setValue('tint');
    await vi.waitFor(() => expect(aids.blockShown).toBe('tint'));
    await dropBlockSetting.setValue('glow' as never);
    await vi.waitFor(() => expect(aids.blockShown).toBe('off'));
  });

  it('opens a collapsed entry after a rest, not when the pointer moved on', () => {
    vi.useFakeTimers();
    const aids = new DragAids();
    const open = vi.fn();
    aids.hover('b', open);
    // The same row again changes nothing.
    aids.hover('b', open);
    vi.advanceTimersByTime(OPEN_ON_REST_MS - 1);
    expect(open).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(open).toHaveBeenCalledTimes(1);
    // Moved on before the wait was over.
    aids.hover('c', open);
    aids.hover('d');
    vi.advanceTimersByTime(1000);
    expect(open).toHaveBeenCalledTimes(1);
    // Left the row.
    aids.hover('e', open);
    aids.leave('other');
    expect(aids.hoverId).toBe('e');
    aids.leave('e');
    expect(aids.hoverId).toBeUndefined();
    vi.advanceTimersByTime(1000);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('knows why nothing lands, and a list head takes that back', () => {
    const aids = new DragAids();
    aids.refuse('archive');
    expect(aids.refusal).toBe('archive');
    aids.overHead('list' as ListId);
    expect(aids.overList).toBe('list');
    expect(aids.refusal).toBeUndefined();
    aids.refuse('readOnly');
    aids.hover('a');
    expect(aids.refusal).toBeUndefined();
    expect(aids.overList).toBeUndefined();
    aids.overHead(undefined);
    expect(aids.overList).toBeUndefined();
  });

  it('follows the pointer for the label only while dragging', () => {
    const aids = new DragAids();
    const win = fakeWindow();
    let dragging = false;
    const stop = aids.follow(win.target, {
      dragging: () => dragging,
      holds: () => dragging,
      edges,
    });
    win.fire('dragover', 100);
    expect(aids.point).toBeUndefined();
    dragging = true;
    win.fire('dragover', 100, 20);
    expect(aids.point).toEqual({ x: 20, y: 100 });
    dragging = false;
    win.fire('dragover', 200, 20);
    expect(aids.point).toEqual({ x: 20, y: 100 });
    dragging = true;
    aids.hover('a');
    win.fire('drop');
    expect(aids.point).toBeUndefined();
    expect(aids.hoverId).toBeUndefined();
    win.fire('dragover', 100, 20);
    win.fire('dragend');
    expect(aids.point).toBeUndefined();
    stop();
    expect(win.listeners.size).toBe(0);
  });

  it('takes a drop of entries from another view, or of entries gone here, and no other', () => {
    const aids = new DragAids();
    const win = fakeWindow();
    let known = true;
    aids.follow(win.target, { dragging: () => false, holds: () => known, edges });
    /** Whether a drop with these types is kept from the places of the view. */
    const taken = (...types: string[]) => {
      const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
      win.fire('drop', 100, 20, {
        ...event,
        type: 'drop',
        dataTransfer: { types, dropEffect: 'copy' } as unknown as DataTransfer,
      });
      const calls = [event.preventDefault, event.stopPropagation].map((fn) => fn.mock.calls.length);
      expect(calls[0]).toBe(calls[1]);
      return calls[0] === 1;
    };
    expect(taken('text/plain', newEntriesType())).toBe(true);
    expect(taken('text/plain', aids.entriesType)).toBe(false);
    expect(taken('text/uri-list', 'text/html')).toBe(false);
    known = false;
    expect(taken('text/plain', aids.entriesType)).toBe(true);
  });

  it('scrolls evenly near an edge, and stops away from it', () => {
    const aids = new DragAids();
    const win = fakeWindow();
    let dragging = true;
    aids.follow(win.target, { dragging: () => dragging, holds: () => dragging, edges });
    // In the middle: nothing.
    win.fire('dragover', 250);
    expect(win.frames).toHaveLength(0);
    win.fire('dragover', 495);
    win.runFrames();
    win.runFrames();
    expect(win.scrolled.length).toBe(2);
    expect(win.scrolled.every((step) => step > 0)).toBe(true);
    // Near the top: upwards, with the one loop already running.
    win.fire('dragover', 5);
    win.runFrames();
    expect(win.scrolled.at(-1)).toBeLessThan(0);
    // Away from the edges: it stops.
    win.fire('dragover', 250);
    win.runFrames();
    expect(win.frames).toHaveLength(0);
    // The drag ended while scrolling.
    win.fire('dragover', 495);
    win.runFrames();
    dragging = false;
    const count = win.scrolled.length;
    win.runFrames();
    expect(win.scrolled.length).toBe(count);
    expect(win.frames).toHaveLength(0);
    // Reset stops a loop on its next frame.
    dragging = true;
    win.fire('dragover', 495);
    aids.reset();
    win.runFrames();
    expect(win.scrolled.length).toBe(count);
    // A reset and a new drag within one frame: one loop, not two.
    win.fire('dragover', 495);
    aids.reset();
    win.fire('dragover', 495);
    win.runFrames();
    expect(win.scrolled.length).toBe(count + 1);
    expect(win.frames).toHaveLength(1);
  });

  it('keeps the pointer of the last dragover, for the check before opening on rest', () => {
    const aids = new DragAids();
    const win = fakeWindow();
    aids.follow(win.target, { dragging: () => true, holds: () => true, edges });
    win.fire('dragover', 120, 30);
    expect(aids.pointer()).toEqual({ x: 30, y: 120 });
  });

  it('shows a new target block only after the pointer stayed on it for a moment', () => {
    vi.useFakeTimers();
    const aids = new DragAids();
    aids.aimBlock('w1');
    expect(aids.block).toBeUndefined();
    vi.advanceTimersByTime(BLOCK_SETTLE_MS);
    expect(aids.block).toBe('w1');
    // A quick pass over another block and back: no change at all.
    aids.aimBlock('t1');
    vi.advanceTimersByTime(BLOCK_SETTLE_MS - 50);
    aids.aimBlock('w1');
    vi.advanceTimersByTime(BLOCK_SETTLE_MS * 3);
    expect(aids.block).toBe('w1');
    // The same block again and again does not put the change off.
    aids.aimBlock('t1');
    vi.advanceTimersByTime(BLOCK_SETTLE_MS - 50);
    aids.aimBlock('t1');
    vi.advanceTimersByTime(50);
    expect(aids.block).toBe('t1');
    // Out of every block: gone after the same moment; at the end of the drag at once.
    aids.aimBlock(undefined);
    expect(aids.block).toBe('t1');
    vi.advanceTimersByTime(BLOCK_SETTLE_MS);
    expect(aids.block).toBeUndefined();
    aids.aimBlock('w2');
    vi.advanceTimersByTime(BLOCK_SETTLE_MS);
    aids.reset();
    expect(aids.block).toBeUndefined();
    vi.advanceTimersByTime(BLOCK_SETTLE_MS * 2);
    expect(aids.block).toBeUndefined();
  });
});
