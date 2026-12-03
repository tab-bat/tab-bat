import { describe, expect, it, vi } from 'vitest';
import {
  accessKeeper,
  consentAccess,
  grantedAccess,
  holdsQuietly,
  joinAccess,
  keysWithAccess,
  neededAccess,
  neededOrigins,
  originsToDrop,
  removalOf,
  pageTextAccess,
  requestQuietly,
  sendingAccess,
  type AccessRequest,
} from './permissions';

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

describe('Firefox: the consent to send browsing activity', () => {
  const DAV = 'https://dav.example.com/x';
  const CONSENT = 'data_collection:browsingActivity';

  it('connecting a WebDAV or server location asks for it with the address, in Firefox only', () => {
    expect(sendingAccess('https://dav.example.com/*', true)).toEqual({
      origins: ['https://dav.example.com/*'],
      data_collection: ['browsingActivity'],
    });
    expect(sendingAccess('https://dav.example.com/*', false)).toEqual({
      origins: ['https://dav.example.com/*'],
    });
    expect(consentAccess()).toEqual({ data_collection: ['browsingActivity'] });
    // Two places of a setup code in one prompt; the same address once.
    expect(
      sendingAccess(['https://a.example/*', 'https://b.example/*', 'https://a.example/*'], true),
    ).toEqual({
      origins: ['https://a.example/*', 'https://b.example/*'],
      data_collection: ['browsingActivity'],
    });
  });

  it('is needed while a WebDAV or server location is in use, in Firefox only', () => {
    expect(neededAccess(DAV, undefined, false, true)).toEqual([
      'https://dav.example.com/*',
      CONSENT,
    ]);
    expect(neededAccess(undefined, 'http://nas:8787', true, true)).toEqual([
      'http://nas:8787/*',
      '<all_urls>',
      'permission:scripting',
      CONSENT,
    ]);
    // The page search sends nothing out.
    expect(neededAccess(undefined, undefined, true, true)).toEqual([
      '<all_urls>',
      'permission:scripting',
    ]);
    expect(neededAccess(DAV, undefined, false, false)).toEqual(['https://dav.example.com/*']);
  });

  it('is counted and given back like an origin', () => {
    expect(
      grantedAccess({ origins: ['https://a.example/*'], data_collection: ['browsingActivity'] }),
    ).toEqual(['https://a.example/*', CONSENT]);
    expect(grantedAccess({})).toEqual([]);
    expect(removalOf(CONSENT)).toEqual({ data_collection: ['browsingActivity'] });
    expect(removalOf('https://a.example/*')).toEqual({ origins: ['https://a.example/*'] });
  });

  it('goes when the last location that sends goes, stays while one is left', async () => {
    let needed = neededAccess(DAV, 'http://nas:8787', false, true);
    let granted = grantedAccess({
      origins: ['https://dav.example.com/*', 'http://nas:8787/*'],
      data_collection: ['browsingActivity'],
    });
    const removed: unknown[] = [];
    const keeper = accessKeeper({
      needed: () => Promise.resolve(needed),
      granted: () => Promise.resolve(granted),
      remove: (entry) => {
        removed.push(removalOf(entry));
        granted = granted.filter((g) => g !== entry);
        return Promise.resolve(true);
      },
      fixed: [],
    });
    await keeper.started(true);
    expect(removed).toEqual([]);
    // The WebDAV location goes, the server stays.
    needed = neededAccess(undefined, 'http://nas:8787', false, true);
    await keeper.changed();
    expect(removed).toEqual([{ origins: ['https://dav.example.com/*'] }]);
    // The server goes too: its address and the consent.
    needed = neededAccess(undefined, undefined, false, true);
    await keeper.changed();
    expect(removed.slice(1)).toEqual([
      { origins: ['http://nas:8787/*'] },
      { data_collection: ['browsingActivity'] },
    ]);
  });
});

describe('asking quietly for access that is wanted, not required', () => {
  it('gives the browser plain copies of the lists, never the caller’s own', async () => {
    const origins = new Proxy(['https://dav.example/*'], {});
    const asked: AccessRequest[] = [];
    const granted = await requestQuietly(
      (access) => {
        asked.push(access);
        expect(access.origins).not.toBe(origins);
        return Promise.resolve(true);
      },
      { origins, data_collection: [] },
    );
    expect(granted).toBe(true);
    expect(asked).toEqual([{ origins: ['https://dav.example/*'] }]);
  });

  it('nothing to ask for: no call', async () => {
    let calls = 0;
    const request = () => {
      calls++;
      return Promise.resolve(false);
    };
    expect(await requestQuietly(request, { origins: [] })).toBe(true);
    expect(calls).toBe(0);
  });

  it('a call that throws at once, or is rejected, counts as not granted', async () => {
    const access = { origins: ['https://dav.example/*'], permissions: ['scripting' as const] };
    expect(
      await requestQuietly(() => {
        throw new TypeError('Invalid type: expected array, found object.');
      }, access),
    ).toBe(false);
    expect(await requestQuietly(() => Promise.reject(new Error('no')), access)).toBe(false);
    expect(await requestQuietly(() => Promise.resolve(false), access)).toBe(false);
  });
});

describe('the page search: access to all pages and scripting', () => {
  it('asks for both in one prompt', () => {
    expect(pageTextAccess()).toEqual({ origins: ['<all_urls>'], permissions: ['scripting'] });
  });

  it('needs scripting only while the page search is on, in both browsers', () => {
    expect(neededAccess(undefined, undefined, true, false)).toEqual([
      '<all_urls>',
      'permission:scripting',
    ]);
    expect(neededAccess(undefined, undefined, false, false)).toEqual([]);
  });

  it('counts scripting, never the fixed or other optional permissions', () => {
    expect(
      grantedAccess({ origins: [], permissions: ['tabs', 'storage', 'scripting', 'downloads'] }),
    ).toEqual(['permission:scripting']);
    expect(removalOf('permission:scripting')).toEqual({ permissions: ['scripting'] });
  });

  // An install from before scripting was optional still holds it: with the page search off,
  // the first new browser session gives it back; with it on, it stays.
  it('a new browser session gives back scripting the page search does not need', async () => {
    for (const on of [false, true]) {
      let granted = grantedAccess({ origins: [], permissions: ['tabs', 'scripting'] });
      const removed: unknown[] = [];
      const keeper = accessKeeper({
        needed: () => Promise.resolve(neededAccess(undefined, undefined, on, false)),
        granted: () => Promise.resolve(granted),
        remove: (entry) => {
          removed.push(removalOf(entry));
          granted = granted.filter((g) => g !== entry);
          return Promise.resolve(true);
        },
        fixed: [],
      });
      await keeper.started(true);
      expect(removed).toEqual(on ? [] : [{ permissions: ['scripting'] }]);
    }
  });
});

describe('one prompt for several requests', () => {
  it('joins origins, permissions and the consent, each once, in their order', () => {
    expect(
      joinAccess([
        sendingAccess(['https://dav.example/*', 'https://server.example/*'], true),
        pageTextAccess(),
        { origins: ['https://dav.example/*'], permissions: ['scripting'] },
      ]),
    ).toEqual({
      origins: ['https://dav.example/*', 'https://server.example/*', '<all_urls>'],
      permissions: ['scripting'],
      data_collection: ['browsingActivity'],
    });
  });

  it('leaves out what none of them names; nothing at all is nothing to ask', () => {
    expect(joinAccess([sendingAccess('https://dav.example/*', false)])).toEqual({
      origins: ['https://dav.example/*'],
    });
    expect(joinAccess([pageTextAccess()])).toEqual(pageTextAccess());
    expect(joinAccess([])).toEqual({});
  });
});

describe('what the browser holds after one joint request', () => {
  const page = { key: 'searchPageText', access: pageTextAccess() };

  it('a key asked for in a granted request has its access without looking it up', async () => {
    const contains = vi.fn(() => Promise.resolve(false));
    expect(await keysWithAccess([page], true, ['searchPageText'], contains)).toEqual(
      new Set(['searchPageText']),
    );
    expect(contains).not.toHaveBeenCalled();
  });

  it('refused: a key has its access only when the browser holds it from before', async () => {
    expect(
      await keysWithAccess([page], false, ['searchPageText'], () => Promise.resolve(true)),
    ).toEqual(new Set(['searchPageText']));
    expect(
      await keysWithAccess([page], false, ['searchPageText'], () => Promise.resolve(false)),
    ).toEqual(new Set());
  });

  it('a key not asked for is looked up, also when the request was granted', async () => {
    const contains = vi.fn(() => Promise.resolve(false));
    expect(await keysWithAccess([page], true, [], contains)).toEqual(new Set());
    expect(contains).toHaveBeenCalledWith(pageTextAccess());
  });

  it('a lookup that fails counts as not held', async () => {
    expect(await holdsQuietly(() => Promise.reject(new Error('no')), pageTextAccess())).toBe(false);
    expect(
      await holdsQuietly(() => {
        throw new TypeError('Invalid type');
      }, pageTextAccess()),
    ).toBe(false);
    expect(await holdsQuietly(() => Promise.resolve(true), pageTextAccess())).toBe(true);
    expect(await keysWithAccess([page], false, [], () => Promise.reject(new Error('no')))).toEqual(
      new Set(),
    );
  });
});
