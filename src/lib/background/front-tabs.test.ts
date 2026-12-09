import { describe, expect, it } from 'vitest';
import { createFrontTabs } from './front-tabs';
import type { SessionStore } from './private-windows-controller';

/** A session store holding `items`, answering when `ready` resolves. */
function sessionOf(items: Record<string, unknown>, ready: Promise<void> = Promise.resolve()) {
  const written: Record<string, unknown>[] = [];
  const store: SessionStore = {
    get: (key) => ready.then(() => (Object.hasOwn(items, key) ? { [key]: items[key] } : {})),
    set: (next) => {
      written.push(next);
      Object.assign(items, next);
      return Promise.resolve();
    },
  };
  return { store, written };
}

describe('the tab in front of each window', () => {
  it('as the events since waking say, once one named the tab in front of the window', () => {
    const fronts = createFrontTabs(sessionOf({ tabsInFront: [[1, 10]] }).store);
    fronts.activated(1);
    expect(fronts.wasInFront(1, 10, 10)).toBe(true);
    expect(fronts.wasInFront(1, 10, 11)).toBe(false);
  });

  it('a close that woke the background: as kept before it slept, once read', async () => {
    let answer!: () => void;
    const ready = new Promise<void>((resolve) => (answer = resolve));
    const fronts = createFrontTabs(sessionOf({ tabsInFront: [[1, 10]] }, ready).store);
    // The browser, asked at the start, already names the tab it brought to the front.
    const before = fronts.wasInFront(1, 10, 11);
    const other = fronts.wasInFront(1, 11, 11);
    expect(before).toBeInstanceOf(Promise);
    answer();
    expect(await before).toBe(true);
    expect(await other).toBe(false);
    // Read: answered at once from then on; a window not kept as the background has it.
    expect(fronts.wasInFront(1, 10, 11)).toBe(true);
    expect(fronts.wasInFront(2, 20, 20)).toBe(true);
    expect(fronts.wasInFront(2, 20, undefined)).toBe(false);
    // A window that closed is forgotten.
    fronts.windowGone(1);
    expect(fronts.wasInFront(1, 10, 11)).toBe(false);
  });

  it('keeps the tabs in front of the windows that are not private', async () => {
    const { store, written } = sessionOf({});
    const fronts = createFrontTabs(store);
    fronts.keep(
      new Map([
        [1, 10],
        [2, 20],
      ]),
      (windowId) => windowId === 2,
    );
    await fronts.wasInFront(9, 9, undefined);
    expect(written).toEqual([{ tabsInFront: [[1, 10]] }]);
  });

  it('keeping before the browser answered at the start: the other windows stay as kept', async () => {
    const items: Record<string, unknown> = {
      tabsInFront: [
        [1, 10],
        [2, 20],
      ],
    };
    const fronts = createFrontTabs(sessionOf(items).store);
    // A tab chosen in window 1 woke the background; the start's query has not answered.
    fronts.activated(1);
    fronts.keep(new Map([[1, 11]]), () => false);
    await fronts.wasInFront(9, 9, undefined);
    expect(items.tabsInFront).toEqual([
      [1, 11],
      [2, 20],
    ]);
    // The next life: the front tab of window 2 closes, the browser already names its successor.
    const next = createFrontTabs(sessionOf(items).store);
    expect(await next.wasInFront(2, 20, 21)).toBe(true);
  });

  it('the start query answered with a successor: kept as before, not as answered', async () => {
    const items: Record<string, unknown> = { tabsInFront: [[2, 20]] };
    const fronts = createFrontTabs(sessionOf(items).store);
    fronts.activated(1);
    fronts.keep(
      new Map([
        [1, 11],
        [2, 21],
        [3, 30],
      ]),
      () => false,
    );
    await fronts.wasInFront(9, 9, undefined);
    expect(new Map(items.tabsInFront as [number, number][])).toEqual(
      new Map([
        [1, 11],
        [2, 20],
        [3, 30],
      ]),
    );
  });

  it('what the session holds is checked: anything else counts as not known', async () => {
    const fronts = createFrontTabs(
      sessionOf({ tabsInFront: [[1, 'x'], [2], 'y', [3.5, 1], [4, 40]] }).store,
    );
    await fronts.wasInFront(9, 9, undefined);
    expect(fronts.wasInFront(1, 10, undefined)).toBe(false);
    expect(fronts.wasInFront(4, 40, undefined)).toBe(true);
    const broken = createFrontTabs(sessionOf({ tabsInFront: { 1: 10 } }).store);
    expect(await broken.wasInFront(1, 10, undefined)).toBe(false);
  });

  it('a session that cannot be read, or none: only the events count', async () => {
    const failing: SessionStore = {
      get: () => Promise.reject(new Error('gone')),
      set: () => Promise.reject(new Error('gone')),
    };
    const fronts = createFrontTabs(failing);
    expect(await fronts.wasInFront(1, 10, undefined)).toBe(false);
    fronts.keep(new Map([[1, 10]]), () => false);
    const none = createFrontTabs(undefined);
    expect(await none.wasInFront(1, 10, undefined)).toBe(false);
    none.keep(new Map([[1, 10]]), () => false);
  });
});
