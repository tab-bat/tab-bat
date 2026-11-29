import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { watchLocalBuild } from './local-build';

/** What the build file in the folder says now; a function to make it fail. */
let buildFile: unknown;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      typeof buildFile === 'function'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve({ json: () => Promise.resolve(buildFile) }),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fakeBrowser.reset();
});

describe('the local build updating itself', () => {
  it('a new build in the folder: the backup before the update, with its version', async () => {
    const updates: unknown[] = [];
    buildFile = { version: '0.48.20', builtAt: 'first' };
    watchLocalBuild((version) => {
      updates.push(version);
      return Promise.resolve();
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(updates).toEqual([]);
    buildFile = { version: '0.48.21', builtAt: 'second' };
    await vi.advanceTimersByTimeAsync(3000);
    expect(updates).toEqual(['0.48.21']);
    // The tree window was not open: it does not come back by itself.
    expect(await fakeBrowser.storage.local.get('reopenTreeWindowAfterUpdate')).toEqual({
      reopenTreeWindowAfterUpdate: false,
    });
  });

  it('no build file, or one that is not one: no local build, nothing happens', async () => {
    const updates: unknown[] = [];
    buildFile = () => undefined;
    watchLocalBuild((version) => {
      updates.push(version);
      return Promise.resolve();
    });
    await vi.advanceTimersByTimeAsync(3000);
    for (const file of [null, { builtAt: 3 }, ['x'], { version: '1.0.0' }]) {
      buildFile = file;
      await vi.advanceTimersByTimeAsync(3000);
    }
    expect(updates).toEqual([]);
  });
});
