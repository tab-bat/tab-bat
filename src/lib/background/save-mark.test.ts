import { describe, expect, it } from 'vitest';
import { saveMark, type SaveMarkDeps } from './save-mark';

function fakes(stored: number | null = null, { failWrites = false } = {}) {
  const state = { stored, badge: false, logged: [] as string[] };
  const deps: SaveMarkDeps = {
    read: () => Promise.resolve(state.stored),
    write: (at) => {
      if (failWrites) return Promise.reject(new Error('full'));
      state.stored = at;
      return Promise.resolve();
    },
    badge: (on) => {
      state.badge = on;
      return Promise.resolve();
    },
    now: () => 42,
    log: (kind) => void state.logged.push(kind),
  };
  return { state, deps };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('the mark of a failed save', () => {
  it('is set while saving fails, and goes when it works again', async () => {
    const { state, deps } = fakes();
    const mark = saveMark(deps);
    expect(await mark.atStart()).toBe(false);
    mark.failing('full');
    await settle();
    expect(state).toMatchObject({ stored: 42, badge: true });
    mark.failing(undefined);
    await settle();
    expect(state).toMatchObject({ stored: null, badge: false });
  });

  it('found at the start, it stays until a view said so', async () => {
    const { state, deps } = fakes(7);
    const mark = saveMark(deps);
    expect(await mark.atStart()).toBe(true);
    expect(state.badge).toBe(true);
    // Saving fails and works again in this run: the mark of the run before stays.
    mark.failing('full');
    mark.failing(undefined);
    await settle();
    expect(state.stored).not.toBeNull();
    expect(state.badge).toBe(true);
    mark.shown();
    await settle();
    expect(state).toMatchObject({ stored: null, badge: false });
    // Shown once is enough.
    mark.shown();
    expect(state.stored).toBeNull();
  });

  it('shown while saving fails now, the mark stays for this run', async () => {
    const { state, deps } = fakes(7);
    const mark = saveMark(deps);
    await mark.atStart();
    mark.failing('full');
    mark.shown();
    await settle();
    expect(state).toMatchObject({ stored: 42, badge: true });
  });

  it('a mark that cannot be written or read is logged, nothing thrown', async () => {
    const { state, deps } = fakes(null, { failWrites: true });
    const mark = saveMark({ ...deps, read: () => Promise.reject(new Error('gone')) });
    expect(await mark.atStart()).toBe(false);
    mark.failing('full');
    await settle();
    expect(state.badge).toBe(true);
    expect(state.logged).toEqual(['save-mark-error']);
  });
});
