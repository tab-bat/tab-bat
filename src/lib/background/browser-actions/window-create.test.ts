import { describe, expect, it } from 'vitest';
import type { WindowBounds } from '../../screen';
import { createWindowAt, type WindowIo } from './window-create';

const PLACE = { left: 10, top: 20, width: 800, height: 600 };

/** A browser that records the calls; `refuse` makes it refuse every window with a place. */
function fakeIo({
  place,
  refuse = false,
  maximizeFails = false,
}: {
  place?: WindowBounds & { maximized: boolean };
  refuse?: boolean;
  maximizeFails?: boolean;
} = {}) {
  const calls: unknown[][] = [];
  const io: WindowIo<{ id?: number }> = {
    place: () => {
      calls.push(['place']);
      return Promise.resolve(place);
    },
    create: (data) => {
      calls.push(['create', data]);
      if (refuse && 'left' in data) return Promise.reject(new Error('Invalid bounds'));
      return Promise.resolve({ id: 7 });
    },
    maximize: (id) => {
      calls.push(['maximize', id]);
      return maximizeFails ? Promise.reject(new Error('gone')) : Promise.resolve();
    },
    refused: (bounds) => calls.push(['refused', bounds]),
  };
  return { io, calls };
}

describe('opening a window at a place', () => {
  it('size and position in the one call that creates it', async () => {
    const { io, calls } = fakeIo();
    const created = await createWindowAt(PLACE, { tabId: 3 }, io);
    expect(created).toEqual({ id: 7 });
    expect(calls).toEqual([['create', { focused: true, tabId: 3, ...PLACE }]]);
  });

  it('a place the browser refuses: the window opens all the same, where the browser likes', async () => {
    const { io, calls } = fakeIo({ refuse: true });
    const created = await createWindowAt(PLACE, { incognito: true }, io);
    expect(created).toEqual({ id: 7 });
    expect(calls).toEqual([
      ['create', { focused: true, incognito: true, ...PLACE }],
      ['refused', PLACE],
      ['create', { focused: true, incognito: true }],
    ]);
  });

  it("without a place: on Tab-Bat's screen, maximized afterwards if it was there", async () => {
    const { io, calls } = fakeIo({ place: { ...PLACE, maximized: true } });
    await createWindowAt(undefined, {}, io);
    expect(calls).toEqual([['place'], ['create', { focused: true, ...PLACE }], ['maximize', 7]]);
  });

  it('a window that is gone before it is maximized is no failure', async () => {
    const { io } = fakeIo({ place: { ...PLACE, maximized: true }, maximizeFails: true });
    await expect(createWindowAt(undefined, {}, io)).resolves.toEqual({ id: 7 });
  });

  it('without a place and with the screens unknown, the browser chooses', async () => {
    const { io, calls } = fakeIo();
    await createWindowAt(undefined, { url: ['https://example.com/'] }, io);
    expect(calls).toEqual([
      ['place'],
      ['create', { focused: true, url: ['https://example.com/'] }],
    ]);
  });

  it('a window the browser gives no id is not maximized', async () => {
    const { io, calls } = fakeIo({ place: { ...PLACE, maximized: true } });
    io.create = (data) => {
      calls.push(['create', data]);
      return Promise.resolve({});
    };
    await createWindowAt(undefined, {}, io);
    expect(calls.map(([name]) => name)).toEqual(['place', 'create']);
  });
});
