import { describe, expect, it } from 'vitest';
import { Reopened } from '../tree/reopened';
import { keepReopened } from './keep-reopened';

/** Lets what waits for the store run. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('the windows closed lately, kept in the session', () => {
  it('are read again after a sleep, and what closes meanwhile does not lose them', async () => {
    const stored: Record<string, unknown> = { closedLately: [['a', 5]] };
    const reopened = new Reopened(() => 10);
    keepReopened(reopened, {
      get: (key) => Promise.resolve({ [key]: stored[key] }),
      set: (items) => Promise.resolve(void Object.assign(stored, items)),
    });
    reopened.windowClosed('b', 10);
    await settled();
    expect(reopened.closedAt('a')).toBe(5);
    expect(stored.closedLately).toEqual([
      ['a', 5],
      ['b', 10],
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
      reopened.windowClosed('b', 10);
      await settled();
      expect(reopened.closedAt('b')).toBe(10);
    }
  });
});
