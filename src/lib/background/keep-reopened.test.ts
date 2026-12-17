import { describe, expect, it } from 'vitest';
import { Reopened, type Closing } from '../tree/reopened';
import { keepReopened } from './keep-reopened';

const closing = (nodeId: string, at: number): Closing => ({ nodeId, at, count: 1 });

/** Lets what waits for the store run. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('the windows closed lately, kept in the session', () => {
  it('are read again after a sleep, and what closes meanwhile does not lose them', async () => {
    const stored: Record<string, unknown> = { closedLately: [[1, closing('a', 5)]] };
    const reopened = new Reopened(() => 10);
    keepReopened(reopened, {
      get: (key) => Promise.resolve({ [key]: stored[key] }),
      set: (items) => Promise.resolve(void Object.assign(stored, items)),
    });
    const tabs = [{ url: 'https://example.com/b', title: 'Page b', pinned: false }];
    reopened.windowClosed(2, { ...closing('b', 10), tabs });
    await settled();
    expect(reopened.closings().map((c) => c.nodeId)).toEqual(['a', 'b']);
    // No address and no title is kept.
    expect(stored.closedLately).toEqual([
      [1, closing('a', 5)],
      [2, closing('b', 10)],
    ]);
  });

  it('a store that fails, or none, leaves them in memory', async () => {
    const failing = {
      get: () => Promise.reject(new Error('no store')),
      set: () => Promise.reject(new Error('no store')),
    };
    for (const session of [failing, undefined]) {
      const reopened = new Reopened(() => 10);
      keepReopened(reopened, session);
      reopened.windowClosed(2, closing('b', 10));
      await settled();
      expect(reopened.closings()).toEqual([closing('b', 10)]);
    }
  });
});
