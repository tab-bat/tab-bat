/**
 * The part of a list the virtual tree draws: the rows near the view, the rows in view
 * first after a jump, heights measured once and forgotten when the width changes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RowHeights } from '@/lib/tree/virtual-rows';
import { VirtualView } from './virtual-view.svelte';

interface Row {
  key: string;
  kind: string;
}

const ROW = 20;
const rows: Row[] = Array.from({ length: 1000 }, (_, i) => ({ key: `r${i}`, kind: 'row' }));

/** What the fake ResizeObserver was given: its callback, and the elements it observes. */
let report: ResizeObserverCallback | undefined;
const observing = new Set<Element>();

/** The list element, at a place and width the test sets. */
function fakeList() {
  const place = { top: 0, width: 500 };
  const list = document.createElement('ul');
  list.getBoundingClientRect = () => ({ top: place.top, width: place.width }) as DOMRect;
  document.body.append(list);
  return { list, place };
}

/** Runs the frames and timers waiting. */
const settle = () => vi.runAllTimersAsync();

/** A row measured, and the frame after it, in which the row positions follow. */
function measured(element: Element, height: number) {
  report?.(
    [{ target: element, borderBoxSize: [{ blockSize: height }] } as unknown as ResizeObserverEntry],
    {} as ResizeObserver,
  );
  vi.advanceTimersByTime(16);
}

describe('the drawn part of a virtual list', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) =>
      setTimeout(() => run(0), 16),
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          report = callback;
        }
        observe(element: Element) {
          observing.add(element);
        }
        unobserve(element: Element) {
          observing.delete(element);
        }
        disconnect() {
          observing.clear();
        }
      },
    );
    vi.stubGlobal('innerHeight', 600);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  const view = (list: HTMLElement | undefined) =>
    new VirtualView<Row>({
      rows: () => rows,
      list: () => list,
      heights: new RowHeights<Row>(
        (row) => row.kind,
        () => ROW,
      ),
    });

  it('draws the rows near the view, with the margin around it', async () => {
    const { list } = fakeList();
    const virtual = view(list);
    const stop = virtual.start();
    await settle();
    // The view (600) with 800 above (none here) and below.
    expect(virtual.range).toEqual({ from: 0, to: (600 + 800) / ROW + 1 });
    const items = virtual.items([999]);
    expect(items.at(-1)).toEqual({ gap: false, key: 'r999', index: 999 });
    stop();
  });

  it('after a jump, the rows in view first, the margin after the frame', async () => {
    const { list, place } = fakeList();
    const virtual = view(list);
    const stop = virtual.start();
    await settle();
    place.top = -10_000;
    window.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(16);
    // Only a little beyond the view.
    expect(virtual.range.from).toBe((10_000 - 100) / ROW);
    expect(virtual.range.to).toBe((10_000 + 600 + 100) / ROW + 1);
    await settle();
    expect(virtual.range.from).toBe((10_000 - 800) / ROW);
    expect(virtual.range.to).toBe((10_000 + 600 + 800) / ROW + 1);
    // A small step within what is drawn: the whole margin at once.
    place.top = -10_100;
    window.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(16);
    expect(virtual.range.from).toBe((10_100 - 800) / ROW);
    stop();
    // Stopped: scrolling changes nothing any more.
    place.top = -20_000;
    window.dispatchEvent(new Event('scroll'));
    await settle();
    expect(virtual.range.from).toBe((10_100 - 800) / ROW);
  });

  it('keeps measured heights, and forgets those of rows not drawn when the width changes', async () => {
    const { list, place } = fakeList();
    const virtual = view(list);
    const stop = virtual.start();
    await settle();
    const drawn = document.createElement('li');
    const gone = document.createElement('li');
    list.append(drawn);
    const cleanDrawn = virtual.measure(rows[0]!)(drawn);
    const cleanGone = virtual.measure(rows[1]!)(gone);
    expect(observing.size).toBe(2);
    measured(drawn, 30);
    // A row that wrapped: tall. It is no longer in the list.
    measured(gone, 90);
    expect(virtual.starts[2]).toBe(120);
    expect(virtual.rowTop(2)).toBe(120);
    expect(virtual.rowTop(5000)).toBeUndefined();
    // The same width again: nothing forgotten.
    window.dispatchEvent(new Event('resize'));
    await settle();
    expect(virtual.starts[2]).toBe(120);
    // Wider: the row not drawn counts as its kind (from the row drawn) again.
    place.width = 900;
    window.dispatchEvent(new Event('resize'));
    await settle();
    expect(virtual.starts[2]).toBe(60);
    expect(virtual.starts[3]).toBe(90);
    if (typeof cleanDrawn === 'function') cleanDrawn();
    if (typeof cleanGone === 'function') cleanGone();
    expect(observing.size).toBe(0);
    stop();
  });

  it('keeps the list’s height while the scrollbar is dragged, until the button is let go', async () => {
    const { list } = fakeList();
    const virtual = view(list);
    const stop = virtual.start();
    await settle();
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 485,
      configurable: true,
    });
    const press = (x: number, button = 0) =>
      window.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, button }));
    const row = document.createElement('li');
    list.append(row);
    virtual.measure(rows[0]!)(row);
    // The first row measured sets the estimate of its kind: as guessed.
    measured(row, ROW);
    /** The list's height as drawn: the gaps, and the rows at their heights. */
    const drawn = () =>
      virtual
        .items([])
        .reduce(
          (sum, item) =>
            sum +
            (item.gap
              ? item.height
              : virtual.starts[item.index + 1]! - virtual.starts[item.index]!),
          0,
        );
    const rowsTotal = () => virtual.starts[rows.length]!;
    expect(drawn()).toBe(ROW * rows.length);

    // A press in the list, or with another button: the list follows its rows.
    press(100);
    measured(row, 30);
    expect(drawn()).toBe(rowsTotal());
    press(490, 2);
    measured(row, 40);
    expect(drawn()).toBe(ROW * rows.length + 20);

    // On the scrollbar: a row measured taller takes its height from the gap at the end.
    press(490);
    measured(row, 55);
    expect(rowsTotal()).toBe(ROW * rows.length + 35);
    expect(drawn()).toBe(ROW * rows.length + 20);
    // Let go: the list is as tall as its rows again.
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(drawn()).toBe(rowsTotal());
    // The wheel ends a hold as well (a release the page did not see).
    press(490);
    measured(row, 20);
    expect(drawn()).toBe(ROW * rows.length + 35);
    window.dispatchEvent(new WheelEvent('wheel'));
    expect(drawn()).toBe(ROW * rows.length);
    // Stopped: a press on the scrollbar holds nothing any more.
    stop();
    press(490);
    measured(row, 60);
    expect(drawn()).toBe(rowsTotal());
  });

  it('moves the rows for a measured height in the next frame, not inside the observer', async () => {
    const { list } = fakeList();
    const virtual = view(list);
    const stop = virtual.start();
    await settle();
    const row = document.createElement('li');
    list.append(row);
    virtual.measure(rows[0]!)(row);
    measured(row, ROW);
    const before = virtual.starts[rows.length]!;
    // Changed inside the callback, the rows drawn anew would be left undelivered by the
    // browser ("ResizeObserver loop completed with undelivered notifications").
    report?.(
      [{ target: row, borderBoxSize: [{ blockSize: ROW + 25 }] } as unknown as ResizeObserverEntry],
      {} as ResizeObserver,
    );
    expect(virtual.starts[rows.length]).toBe(before);
    vi.advanceTimersByTime(16);
    expect(virtual.starts[rows.length]).toBe(before + 25);
    stop();
  });

  it('without its list, follows nothing and knows no place', async () => {
    const virtual = view(undefined);
    const stop = virtual.start();
    await settle();
    expect(virtual.rowTop(0)).toBeUndefined();
    expect(virtual.range.from).toBe(0);
    // A measurement of an element it does not know changes nothing.
    measured(document.createElement('li'), 50);
    expect(virtual.starts[1]).toBe(ROW);
    stop();
  });
});
