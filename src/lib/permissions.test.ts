import { describe, expect, it } from 'vitest';
import { accessKeeper, neededOrigins, originsToDrop } from './permissions';

describe('access that nothing needs any more is given back', () => {
  it('what is needed', () => {
    expect(neededOrigins('https://dav.example.com/remote.php/x', undefined, false)).toEqual([
      'https://dav.example.com/*',
    ]);
    expect(neededOrigins(undefined, 'http://nas:8787', true)).toEqual([
      'http://nas:8787/*',
      '<all_urls>',
    ]);
    expect(neededOrigins('not an address', '', false)).toEqual([]);
  });

  it('an old address and the page search go, what is in use and in the manifest stays', () => {
    const granted = [
      'https://old.example.com/*',
      'https://dav.example.com/*',
      '<all_urls>',
      'http://localhost/*',
    ];
    expect(originsToDrop(granted, ['https://dav.example.com/*'], ['http://localhost/*'])).toEqual([
      'https://old.example.com/*',
      '<all_urls>',
    ]);
    expect(originsToDrop(granted, ['https://dav.example.com/*', '<all_urls>'], [])).toEqual([
      'https://old.example.com/*',
      'http://localhost/*',
    ]);
    expect(originsToDrop(['*://dav.example.com/*'], ['https://dav.example.com/*'])).toEqual([]);
  });
});

describe('when access is given back', () => {
  /** The browser's grants and the settings' needs, as a test changes them. */
  function browserWith(granted: string[], needed: string[]) {
    const state = { granted, needed };
    const keeper = accessKeeper({
      needed: () => Promise.resolve([...state.needed]),
      granted: () => Promise.resolve([...state.granted]),
      remove: (origin) => {
        state.granted = state.granted.filter((g) => g !== origin);
        return Promise.resolve(true);
      },
      fixed: ['http://localhost/*'],
    });
    return { state, keeper };
  }

  it('a new browser session gives back everything nothing needs', async () => {
    const { state, keeper } = browserWith(
      ['https://old.example.com/*', 'https://dav.example.com/*', 'http://localhost/*'],
      ['https://dav.example.com/*'],
    );
    await keeper.started(true);
    expect(state.granted).toEqual(['https://dav.example.com/*', 'http://localhost/*']);
  });

  // The settings page asked for access to a new address and checks the connection before
  // saving it; the background wakes up in between.
  it('waking within a session keeps access granted for an address not saved yet', async () => {
    const { state, keeper } = browserWith(
      ['https://dav.example.com/*', 'https://new.example.com/*'],
      ['https://dav.example.com/*'],
    );
    await keeper.started(false);
    expect(state.granted).toEqual(['https://dav.example.com/*', 'https://new.example.com/*']);
    // Saved: a change that makes nothing unneeded.
    state.needed = ['https://dav.example.com/*', 'https://new.example.com/*'];
    await keeper.changed();
    expect(state.granted).toHaveLength(2);
  });

  it('a change gives back what it made unneeded, nothing else', async () => {
    const { state, keeper } = browserWith(
      ['https://dav.example.com/*', 'https://pending.example.com/*', '<all_urls>'],
      ['https://dav.example.com/*', '<all_urls>'],
    );
    await keeper.started(false);
    // The page search switched off.
    state.needed = ['https://dav.example.com/*'];
    await keeper.changed();
    expect(state.granted).toEqual(['https://dav.example.com/*', 'https://pending.example.com/*']);
  });

  it('a change before the start looked gives back nothing', async () => {
    const { state, keeper } = browserWith(['https://dav.example.com/*'], []);
    await keeper.changed();
    expect(state.granted).toEqual(['https://dav.example.com/*']);
  });
});
