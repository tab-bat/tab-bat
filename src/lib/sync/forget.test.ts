import { describe, expect, it } from 'vitest';
import { syncSetting, type ServerConfig, type SyncSettings, type SyncStatus } from '../settings';
import {
  forgetInServer,
  forgetInStatus,
  forgetInSync,
  forgottenOrigins,
  isForgetPlace,
  knownPlaces,
  placesSetUp,
  withoutPlaces,
} from './forget';

const BASE: SyncSettings = { ...syncSetting.fallback, machineName: 'Laptop', encryption: 'key' };

/** WebDAV and a local folder set up, WebDAV connected last; a folder name of their own. */
const BOTH: SyncSettings = {
  ...BASE,
  target: 'webdav',
  connected: ['local', 'webdav'],
  webdav: true,
  local: false,
  url: 'https://dav.example/remote.php/dav/files/anna/',
  user: 'anna',
  password: 'dav-secret',
  folder: 'Tabs',
  keyChangedAt: 5,
};

const SERVER: ServerConfig = {
  server: { url: 'https://tabbat.example:8443/', token: 'server-test-token', enabled: true },
};

describe('which storage locations this device knows', () => {
  it('those set up, switched on or off, and those with something kept for them', () => {
    expect(knownPlaces(BOTH, SERVER, true)).toEqual(['webdav', 'local', 'server']);
    expect(knownPlaces(BASE, {}, false)).toEqual([]);
    // An address typed and saved, never connected; a folder chosen, its connecting failed.
    expect(knownPlaces({ ...BASE, url: 'https://dav.example/' }, {}, false)).toEqual(['webdav']);
    expect(knownPlaces({ ...BASE, user: 'anna' }, {}, false)).toEqual(['webdav']);
    expect(knownPlaces({ ...BASE, password: 'x' }, {}, false)).toEqual(['webdav']);
    expect(knownPlaces({ ...BASE, webdav: true }, {}, false)).toEqual(['webdav']);
    expect(knownPlaces(BASE, {}, true)).toEqual(['local']);
    expect(knownPlaces({ ...BASE, local: true }, {}, false)).toEqual(['local']);
    // Before 0.28.1 only the target said it.
    expect(knownPlaces({ ...BASE, target: 'local' }, {}, false)).toEqual(['local']);
    // The server switched off is still known.
    expect(knownPlaces(BASE, { server: { ...SERVER.server!, enabled: false } }, false)).toEqual([
      'server',
    ]);
  });

  it('set up: connected, the server with its address', () => {
    expect(placesSetUp(BOTH, SERVER)).toEqual(['local', 'webdav', 'server']);
    expect(placesSetUp({ ...BASE, url: 'https://dav.example/' }, {})).toEqual([]);
  });

  it('only the three kinds count as a storage location to forget', () => {
    expect(['webdav', 'local', 'server'].every(isForgetPlace)).toBe(true);
    for (const value of ['lists', 'constructor', '', 'WEBDAV', 1, null, undefined, {}]) {
      expect(isForgetPlace(value)).toBe(false);
    }
  });
});

describe('what is removed from the settings', () => {
  it('WebDAV: its address, login and switch, and it from those set up; the folder stays for the other', () => {
    const next = forgetInSync(BOTH, ['webdav']);
    expect(next).toEqual({
      ...BASE,
      target: 'local',
      connected: ['local'],
      local: false,
      url: '',
      user: '',
      password: '',
      folder: 'Tabs',
      keyChangedAt: 5,
    });
    expect('webdav' in next).toBe(false);
    // The settings given in are not changed.
    expect(BOTH.url).not.toBe('');
  });

  it('the local folder: its switch, and it from those set up; WebDAV as it is', () => {
    const next = forgetInSync(BOTH, ['local']);
    expect(next.connected).toEqual(['webdav']);
    expect(next.target).toBe('webdav');
    expect('local' in next).toBe(false);
    expect(next.url).toBe(BOTH.url);
    expect(next.webdav).toBe(true);
    expect(next.folder).toBe('Tabs');
  });

  it('the last file location: the folder name back to its default; name, key kind and key time stay', () => {
    const next = forgetInSync(BOTH, ['webdav', 'local']);
    expect(next).toEqual({
      ...BASE,
      target: 'off',
      connected: [],
      url: '',
      user: '',
      password: '',
      folder: 'Tab-Bat',
      keyChangedAt: 5,
    });
    expect(next.machineName).toBe('Laptop');
    expect(next.encryption).toBe('key');
  });

  it('set up before 0.28.1 (only the target): forgotten as well', () => {
    const old: SyncSettings = { ...BASE, target: 'webdav', url: 'https://dav.example/' };
    expect(forgetInSync(old, ['webdav'])).toMatchObject({ target: 'off', connected: [], url: '' });
  });

  it('the server alone leaves the settings of the others as they are', () => {
    expect(forgetInSync(BOTH, ['server'])).toBe(BOTH);
    expect(forgetInServer(SERVER, ['server'])).toEqual({});
    expect(forgetInServer(SERVER, ['webdav', 'local'])).toBe(SERVER);
    expect(forgetInServer({}, ['server'])).toEqual({});
  });
});

/** A status with all three storage locations, WebDAV failing. */
const STATUS: SyncStatus = {
  lastUpload: 1,
  lastFetch: 2,
  lastBackup: 3,
  error: 'HTTP 503',
  errors: { webdav: 'HTTP 503', lists: 'waiting' },
  failedAt: 4,
  syncing: { since: 5, places: ['webdav', 'server'] },
  places: {
    webdav: { lastSync: 10, lastBackup: 11, failedAt: 4 },
    local: { lastSync: 12 },
    server: { lastSync: 13, liveRefused: true },
  },
};

describe('what is removed from the status', () => {
  it('the forgotten one: its times, its problem, it in the round running; the heading says the next problem', () => {
    const next = forgetInStatus(STATUS, ['webdav'], false);
    expect(next.places).toEqual({ local: { lastSync: 12 }, server: STATUS.places!.server });
    expect(next.errors).toEqual({ lists: 'waiting' });
    expect(next.error).toBe('waiting');
    expect(next.failedAt).toBe(4);
    expect(next.syncing).toEqual({ since: 5, places: ['server'] });
    expect(next.lastBackup).toBe(3);
  });

  it('its problem gone and none left: no problem in the heading, no time of one', () => {
    const status: SyncStatus = { ...STATUS, errors: { webdav: 'HTTP 503' } };
    const next = forgetInStatus(status, ['webdav'], false);
    expect(next.error).toBeUndefined();
    expect(next.failedAt).toBeUndefined();
    expect(next.errors).toEqual({});
  });

  it('a problem in the heading of another kind (no key) stays', () => {
    const status: SyncStatus = { ...STATUS, error: 'no-key' };
    expect(forgetInStatus(status, ['webdav'], false).error).toBe('no-key');
  });

  it('nothing of it in the status: the status itself', () => {
    const status: SyncStatus = { lastUpload: 1, places: { local: { lastSync: 2 } } };
    expect(forgetInStatus(status, ['webdav', 'server'], false)).toBe(status);
  });

  it('the round running went only there: no longer marked as running', () => {
    const status: SyncStatus = { syncing: { since: 1, places: ['server'] } };
    expect(forgetInStatus(status, ['server'], false).syncing).toBeUndefined();
  });

  it('none left: the whole status goes', () => {
    expect(forgetInStatus(STATUS, ['webdav', 'local', 'server'], true)).toEqual({});
    const empty: SyncStatus = {};
    expect(forgetInStatus(empty, ['server'], true)).toBe(empty);
  });
});

describe('what a round running meanwhile writes', () => {
  it('leaves out the forgotten storage locations; the rest as it is', () => {
    const change: Partial<SyncStatus> = {
      lastUpload: 20,
      error: 'HTTP 503',
      errors: { webdav: 'HTTP 503', server: 'timeout' },
      failedAt: 21,
      places: { webdav: { lastSync: 22 }, server: { lastSync: 23 } },
    };
    expect(withoutPlaces(change, new Set(['webdav']))).toEqual({
      lastUpload: 20,
      error: 'timeout',
      errors: { server: 'timeout' },
      failedAt: 21,
      places: { server: { lastSync: 23 } },
    });
  });

  it('its only problem was there: the change says there is none, laid over the status', () => {
    const change: Partial<SyncStatus> = {
      error: 'HTTP 503',
      errors: { webdav: 'HTTP 503' },
      failedAt: 21,
    };
    const next = withoutPlaces(change, new Set(['webdav']));
    // Present, as undefined: laid over the status as it is, it takes the old problem away.
    expect('error' in next && next.error === undefined).toBe(true);
    expect('failedAt' in next && next.failedAt === undefined).toBe(true);
    expect({ ...STATUS, ...next }.error).toBeUndefined();
  });

  it('nothing forgotten, or nothing of them in it: the change itself', () => {
    const change: Partial<SyncStatus> = { places: { webdav: { lastSync: 1 } } };
    expect(withoutPlaces(change, new Set())).toBe(change);
    expect(withoutPlaces(change, new Set(['server']))).toBe(change);
    const marked: Partial<SyncStatus> = { syncing: { since: 1, places: ['local'] } };
    expect(withoutPlaces(marked, new Set(['server']))).toBe(marked);
  });

  it('the mark of a round running, to the forgotten storage location only: gone', () => {
    const next = withoutPlaces(
      { syncing: { since: 1, places: ['webdav'] } },
      new Set(['webdav', 'local'] as const),
    );
    expect('syncing' in next && next.syncing === undefined).toBe(true);
  });
});

describe('the addresses whose access goes back', () => {
  it('of WebDAV and the server, as the access is asked for and was by earlier versions', () => {
    expect(forgottenOrigins(BOTH, SERVER, ['webdav', 'local', 'server'])).toEqual([
      'https://dav.example/*',
      'https://tabbat.example/*',
      'https://tabbat.example:8443/*',
    ]);
    expect(forgottenOrigins(BOTH, SERVER, ['local'])).toEqual([]);
    expect(forgottenOrigins(BOTH, SERVER, ['server'])).toEqual([
      'https://tabbat.example/*',
      'https://tabbat.example:8443/*',
    ]);
  });

  it('none for an address that is none, or not there', () => {
    expect(forgottenOrigins({ ...BASE, url: 'not an address' }, {}, ['webdav', 'server'])).toEqual(
      [],
    );
  });
});
