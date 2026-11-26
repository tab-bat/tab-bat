import { describe, expect, it } from 'vitest';
import {
  picked,
  picksOf,
  refusedOf,
  stillWaiting,
  waitingChanges,
  waitingNotice,
  waitingOf,
  withHeld,
  withoutDone,
  withRefused,
  type Waiting,
} from './settings-waiting';

const ASKS_LESS = { v: 'discard', t: 200, d: 'Laptop' };

describe('settings from another device that wait', () => {
  it('a held change waits with its time and device; a newer one replaces it, an older one not', () => {
    const waiting = withHeld({}, {}, { privateClose: ASKS_LESS });
    expect(waiting).toEqual({ privateClose: { v: 'discard', t: 200, from: 'Laptop' } });
    const newer = withHeld(waiting, {}, { privateClose: { v: 'discard', t: 300 } });
    expect(newer).toEqual({ privateClose: { v: 'discard', t: 300 } });
    expect(withHeld(newer, {}, { privateClose: ASKS_LESS })).toBe(newer);
    // The same change again (every round brings it): nothing to write.
    expect(withHeld(waiting, {}, { privateClose: ASKS_LESS })).toBe(waiting);
    // Same time, another value (two devices at once): the one read last waits.
    expect(withHeld(waiting, {}, { privateClose: { v: 'keep', t: 200 } })).toEqual({
      privateClose: { v: 'keep', t: 200 },
    });
  });

  it('a refused change, or an older one, is not offered again; a newer one is', () => {
    const refused = { privateClose: 200 };
    expect(withHeld({}, refused, { privateClose: ASKS_LESS })).toEqual({});
    expect(withHeld({}, refused, { privateClose: { v: 'discard', t: 150 } })).toEqual({});
    expect(withHeld({}, refused, { privateClose: { v: 'discard', t: 201 } })).toEqual({
      privateClose: { v: 'discard', t: 201 },
    });
  });

  it('only settings that travel wait, with a time', () => {
    const held = Object.fromEntries([
      ['__proto__', { v: 1, t: 5 }],
      ['syncKey', { v: 'x', t: 5 }],
      ['backupsKept', { v: 1, t: -1 }],
    ]);
    expect(withHeld({}, {}, held)).toEqual({});
  });

  it('what is in effect here, changed here since, or refused, no longer waits', () => {
    const waiting: Waiting = {
      privateClose: { v: 'discard', t: 200 },
      backupsKept: { v: 3, t: 200 },
      openWarningTabs: { v: 0, t: 200 },
      searchPageText: { v: true, t: 200 },
    };
    const effective = {
      privateClose: 'discard',
      backupsKept: 20,
      openWarningTabs: 15,
      searchPageText: false,
    };
    const next = stillWaiting(waiting, effective, { backupsKept: 200 }, { openWarningTabs: 200 });
    expect(next).toEqual({ searchPageText: { v: true, t: 200 } });
    // A change here before the one from elsewhere: it still waits.
    expect(stillWaiting(next, effective, { searchPageText: 199 }, {})).toBe(next);
  });

  it('a pick takes only the value the user saw, not one that came meanwhile', () => {
    const waiting: Waiting = {
      privateClose: { v: 'discard', t: 300 },
      backupsKept: { v: 3, t: 200 },
    };
    const chosen = picked(waiting, [
      { key: 'privateClose', t: 200 },
      { key: 'backupsKept', t: 200 },
      { key: 'toString', t: 200 },
    ]);
    expect(chosen).toEqual({ backupsKept: { v: 3, t: 200 } });
    // Done: it goes, unless a newer one came since.
    expect(withoutDone(waiting, chosen)).toEqual({ privateClose: { v: 'discard', t: 300 } });
    const replaced = { ...waiting, backupsKept: { v: 2, t: 400 } };
    expect(withoutDone(replaced, chosen)).toBe(replaced);
  });

  it('a refusal keeps the later time', () => {
    const done: Waiting = { privateClose: { v: 'discard', t: 200 } };
    expect(withRefused({}, done)).toEqual({ privateClose: 200 });
    const later = { privateClose: 300 };
    expect(withRefused(later, done)).toBe(later);
  });

  it('as stored, only what fits is read', () => {
    expect(waitingOf(undefined)).toEqual({});
    expect(
      waitingOf({
        privateClose: { v: 'discard', t: 5, from: 'Laptop' },
        backupsKept: { v: 'many', t: 5 },
        openWarningTabs: { v: 0, t: 'soon' },
        searchPageText: { v: true, t: 5, from: 'x'.repeat(500) },
        syncKey: { v: 'x', t: 5 },
        cleanupAge: 'old',
      }),
    ).toEqual({
      privateClose: { v: 'discard', t: 5, from: 'Laptop' },
      searchPageText: { v: true, t: 5 },
    });
    expect(refusedOf(null)).toEqual({});
    expect(refusedOf({ privateClose: 5, backupsKept: 'x', syncKey: 5 })).toEqual({
      privateClose: 5,
    });
    expect(picksOf('all')).toEqual([]);
    expect(
      picksOf([{ key: 'privateClose', t: 5 }, { key: 'syncKey', t: 5 }, { key: 'backupsKept' }, 3]),
    ).toEqual([{ key: 'privateClose', t: 5 }]);
  });

  it('shows each change against the value in effect, with its device, oldest first', () => {
    const waiting: Waiting = {
      privateClose: { v: 'discard', t: 300, from: 'Laptop' },
      backupsKept: { v: 3, t: 200 },
      motion: { v: 'off', t: 100 },
    };
    expect(
      waitingChanges(waiting, { privateClose: 'ask', backupsKept: 20, motion: 'off' }),
    ).toEqual([
      { key: 'backupsKept', group: 'backups', from: 20, to: 3, at: 200 },
      {
        key: 'privateClose',
        group: 'private',
        from: 'ask',
        to: 'discard',
        at: 300,
        device: 'Laptop',
      },
    ]);
  });
});

describe('the notice in the tree', () => {
  it('says how many wait, once for each newer change', () => {
    const stored = { privateClose: { v: 'discard', t: 200 }, backupsKept: { v: 3, t: 100 } };
    expect(waitingNotice(stored, 0)).toEqual({ count: 2, newest: 200 });
    expect(waitingNotice(stored, 200)).toBeUndefined();
    expect(waitingNotice({}, 0)).toBeUndefined();
    expect(waitingNotice('damaged', 0)).toBeUndefined();
  });
});
