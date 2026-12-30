import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../i18n';
import { clockText } from '../relative-time';
import { syncSetting, type SyncSettings, type SyncStatus } from '../settings';
import {
  hasPlaces,
  sharesLists,
  SYNCING_STALE_MS,
  syncAnnouncement,
  syncState,
  syncStateLine,
  syncStateShort,
  syncNeedsAttention,
  problemPlaceName,
  syncProblemKey,
  syncProblemLines,
  syncProblemPlaces,
  triesAgain,
  type SyncState,
} from './sync-state';
import { KEY_INCOMPLETE, LIST_LOCKED, PLACE_UNKNOWN } from './badge';

/** 10:45 on a day, local time; 10:42 the same day. */
const NOW = new Date(2026, 11, 2, 10, 45).getTime();
const AT_1042 = new Date(2026, 11, 2, 10, 42).getTime();
const YESTERDAY = new Date(2026, 11, 1, 18, 5).getTime();

afterEach(() => setLocale('en'));

describe('the states, as a function of the stored status', () => {
  it('idle: with the last success of the place, or of any place for all', () => {
    const status: SyncStatus = {
      lastFetch: 3,
      places: { webdav: { lastSync: 5 }, server: { lastSync: 9 } },
    };
    expect(syncState(status, 'webdav', NOW)).toEqual({ kind: 'idle', lastSync: 5 });
    expect(syncState(status, 'local', NOW)).toEqual({ kind: 'idle' });
    expect(syncState(status, 'all', NOW)).toEqual({ kind: 'idle', lastSync: 9 });
    expect(syncState({ lastFetch: 3 }, 'all', NOW)).toEqual({ kind: 'idle', lastSync: 3 });
    expect(syncState({}, 'all', NOW)).toEqual({ kind: 'idle' });
  });

  it('syncing: only the places the running round goes to', () => {
    const status: SyncStatus = {
      syncing: { since: NOW - 1000, places: ['webdav'] },
      places: { webdav: { lastSync: 5 } },
    };
    expect(syncState(status, 'webdav', NOW)).toEqual({ kind: 'syncing', lastSync: 5 });
    expect(syncState(status, 'server', NOW)).toEqual({ kind: 'idle' });
    expect(syncState(status, 'all', NOW).kind).toBe('syncing');
    expect(syncState(status, 'lists', NOW).kind).toBe('syncing');
    // A round with no place is not shown as one.
    expect(syncState({ syncing: { since: NOW, places: [] } }, 'all', NOW).kind).toBe('idle');
  });

  it('a mark left behind by a background that stopped is not believed after a while', () => {
    const status: SyncStatus = { syncing: { since: NOW, places: ['local'] } };
    expect(syncState(status, 'local', NOW + SYNCING_STALE_MS - 1).kind).toBe('syncing');
    expect(syncState(status, 'local', NOW + SYNCING_STALE_MS).kind).toBe('idle');
    // Nor one dated far ahead of this clock; a little ahead is a clock read a moment before.
    expect(syncState(status, 'local', NOW - 30_000).kind).toBe('syncing');
    expect(syncState(status, 'local', NOW - 120_000).kind).toBe('idle');
  });

  it('failed: the problem of the place with its own time, else the round’s', () => {
    const status: SyncStatus = {
      error: 'offline',
      errors: { server: 'offline', lists: 'damaged' },
      failedAt: 7,
      places: { server: { lastSync: 4, failedAt: 6 } },
    };
    expect(syncState(status, 'server', NOW)).toEqual({
      kind: 'failed',
      error: 'offline',
      failedAt: 6,
      lastSync: 4,
    });
    expect(syncState(status, 'lists', NOW)).toEqual({
      kind: 'failed',
      error: 'damaged',
      failedAt: 7,
    });
    expect(syncState(status, 'webdav', NOW)).toEqual({ kind: 'idle' });
    expect(syncState(status, 'all', NOW)).toMatchObject({ kind: 'failed', error: 'offline' });
    // Only the map: its first problem; no time known (stored by an older version).
    expect(syncState({ errors: { local: 'no-folder' } }, 'all', NOW)).toEqual({
      kind: 'failed',
      error: 'no-folder',
    });
  });

  it('retrying: a problem while a round goes there again', () => {
    const status: SyncStatus = {
      errors: { webdav: '507' },
      syncing: { since: NOW, places: ['webdav', 'local'] },
      places: { webdav: { failedAt: AT_1042 } },
    };
    expect(syncState(status, 'webdav', NOW)).toEqual({
      kind: 'retrying',
      error: '507',
      failedAt: AT_1042,
    });
    expect(syncState(status, 'local', NOW).kind).toBe('syncing');
  });

  it('the problems only the user can solve are not said to be tried again', () => {
    for (const code of [
      'no-access',
      'no-access-port',
      'no-consent',
      'no-key',
      'folder-access',
      'no-folder',
    ]) {
      expect(triesAgain(code)).toBe(false);
    }
    expect(triesAgain('key-changed')).toBe(false);
    expect(triesAgain('place-encrypted')).toBe(false);
    expect(triesAgain('listing-too-large')).toBe(false);
    expect(triesAgain(LIST_LOCKED)).toBe(false);
    expect(triesAgain('offline')).toBe(true);
  });

  // Was a bug (#191): a wrong login, a missing right or a full storage location came as an
  // error's text and was said to be tried again, which cannot help.
  it('a wrong login or token, no right, no space left: not said to be tried again', () => {
    expect(triesAgain('PROPFIND Tab-Bat/: 401 Unauthorized')).toBe(false);
    expect(triesAgain('GET /v1/list: 401')).toBe(false);
    expect(triesAgain('PUT Tab-Bat/x.json: 403 Forbidden')).toBe(false);
    expect(triesAgain('PUT Tab-Bat/backups/x.json: 507 Insufficient Storage')).toBe(false);
    expect(triesAgain('GET /v1/list: 503')).toBe(true);
    expect(triesAgain('PUT x: 404 Not Found')).toBe(true);
    const line = syncStateLine(
      { kind: 'failed', error: 'GET /v1/list: 401', failedAt: AT_1042 },
      AT_1042,
      'en',
    );
    expect(line).not.toContain('tries again');
  });
});

describe('the states in words', () => {
  const failed: SyncState = { kind: 'failed', error: 'timeout', failedAt: AT_1042 };

  it('a line for each state, with the time of today, or the date before', () => {
    const at = (time: number) => clockText(time, NOW, 'en');
    expect(syncStateLine({ kind: 'idle', lastSync: NOW }, NOW, 'en')).toBe(
      `Last synced ${at(NOW)}`,
    );
    expect(at(AT_1042)).not.toMatch(/2026|26/);
    expect(at(YESTERDAY)).toMatch(/26/);
    expect(syncStateLine({ kind: 'idle' }, NOW, 'en')).toBe('Not synced yet');
    expect(syncStateLine({ kind: 'syncing' }, NOW, 'en')).toBe('Syncing …');
    expect(syncStateLine(failed, NOW, 'en')).toBe(
      `Last attempt failed at ${at(AT_1042)}: ${t.errors.timeout} Tab-Bat tries again on its own.`,
    );
    expect(syncStateLine({ ...failed, kind: 'retrying' }, NOW, 'en')).toBe(
      `Trying again … Last attempt failed at ${at(AT_1042)}: ${t.errors.timeout}`,
    );
  });

  it('a problem that needs the user names its step, without promising to try again', () => {
    expect(syncStateLine({ kind: 'failed', error: 'no-key' }, NOW, 'en')).toBe(
      `Last attempt failed: ${t.options.syncNoKey}`,
    );
    // A text from elsewhere ends as a sentence.
    expect(syncStateLine({ kind: 'failed', error: 'lists: boom' }, NOW, 'en')).toMatch(
      /: .+\. Tab-Bat tries again on its own\.$/,
    );
  });

  it('in German', () => {
    setLocale('de');
    const at = clockText(AT_1042, NOW, 'de');
    expect(at).toMatch(/^10:42/);
    expect(syncStateLine(failed, NOW, 'de')).toBe(
      `Letzter Versuch um ${at} fehlgeschlagen: ${t.errors.timeout} Tab-Bat versucht es von selbst erneut.`,
    );
    expect(syncStateLine({ kind: 'syncing' }, NOW, 'de')).toBe('Wird abgeglichen …');
    expect(syncStateLine({ ...failed, kind: 'retrying' }, NOW, 'de')).toMatch(/^Neuer Versuch … /);
    expect(syncStateLine({ kind: 'idle', lastSync: AT_1042 }, NOW, 'de')).toBe(
      `Zuletzt abgeglichen ${at}`,
    );
    expect(syncStateShort({ kind: 'syncing' }, NOW, 'de').text).toBe('wird abgeglichen …');
  });

  it('a few words for a heading; problems marked', () => {
    expect(syncStateShort({ kind: 'idle' }, NOW, 'en')).toEqual({
      text: t.options.syncStateConnected,
    });
    expect(syncStateShort({ kind: 'idle', lastSync: AT_1042 }, NOW, 'en')).toEqual({
      text: `last synced ${clockText(AT_1042, NOW, 'en')}`,
    });
    expect(syncStateShort({ kind: 'syncing' }, NOW, 'en')).toEqual({ text: 'syncing …' });
    expect(syncStateShort({ ...failed, kind: 'retrying' }, NOW, 'en')).toEqual({
      text: 'trying again …',
      error: true,
    });
    expect(syncStateShort(failed, NOW, 'en')).toEqual({
      text: t.options.syncStateError,
      error: true,
    });
  });
});

describe('what a screen reader hears', () => {
  const idle: SyncState = { kind: 'idle', lastSync: 1 };
  const syncing: SyncState = { kind: 'syncing', lastSync: 1 };
  const failed: SyncState = { kind: 'failed', error: 'offline', failedAt: 2 };
  const retrying: SyncState = { ...failed, kind: 'retrying' };

  it('nothing on the first look, nor for rounds that run and end as before', () => {
    expect(syncAnnouncement(undefined, failed)).toBeUndefined();
    expect(syncAnnouncement(idle, syncing)).toBeUndefined();
    expect(syncAnnouncement(syncing, idle)).toBeUndefined();
    // The same problem again, every few minutes: said once.
    expect(syncAnnouncement(failed, retrying)).toBeUndefined();
    expect(syncAnnouncement(retrying, failed)).toBeUndefined();
  });

  it('a problem that comes or changes, and one that goes', () => {
    expect(syncAnnouncement(syncing, failed)).toEqual(failed);
    const other: SyncState = { ...failed, error: 'timeout' };
    expect(syncAnnouncement(retrying, other)).toEqual(other);
    expect(syncAnnouncement(retrying, idle)).toEqual(idle);
    expect(syncAnnouncement(failed, { kind: 'idle' })).toEqual({ kind: 'idle' });
  });

  it('a result written while the round is still marked as running is said as its end', () => {
    // Gone: said as synced, not as "Syncing …"; the mark going later says nothing more.
    expect(syncAnnouncement(retrying, syncing)).toEqual(idle);
    expect(syncAnnouncement(syncing, idle)).toBeUndefined();
    // Come: said as failed, not as tried again; the mark going later says nothing more.
    expect(syncAnnouncement(syncing, retrying)).toEqual(failed);
    expect(syncAnnouncement(retrying, failed)).toBeUndefined();
  });

  it('after "Sync now": that it runs, and how it ended', () => {
    expect(syncAnnouncement(idle, syncing, true)).toBe(syncing);
    expect(syncAnnouncement(syncing, idle, true)).toBe(idle);
    expect(syncAnnouncement(failed, retrying, true)).toBe(retrying);
    expect(syncAnnouncement(retrying, failed, true)).toEqual(failed);
    expect(syncAnnouncement(idle, idle, true)).toBeUndefined();
  });
});

describe('whether the sync needs attention (the "!" in the tree window and on the toolbar icon)', () => {
  const none = syncSetting.fallback;
  const webdav: SyncSettings = { ...none, target: 'webdav', url: 'https://dav.example.com/' };
  const server = { server: { url: 'https://tb.example.com', token: 't' } };
  const failed: SyncStatus = { error: 'no-access', errors: { webdav: 'no-access' }, failedAt: 5 };

  it('needs a storage location set up: a file location, or a server switched on', () => {
    expect(hasPlaces(none, {})).toBe(false);
    expect(hasPlaces(webdav, {})).toBe(true);
    expect(hasPlaces({ ...webdav, webdav: false }, {})).toBe(false);
    expect(hasPlaces(none, server)).toBe(true);
    expect(hasPlaces(none, { server: { ...server.server, enabled: false } })).toBe(false);
  });

  it('what goes here goes on other devices: also with the storage location switched off', () => {
    expect(sharesLists(none, {})).toBe(false);
    expect(sharesLists({ ...webdav, webdav: false }, {})).toBe(true);
    expect(sharesLists(none, { server: { ...server.server, enabled: false } })).toBe(true);
  });

  it('a missing key check is tried again (it may still arrive), a key without its own is not: both with what to do', () => {
    for (const [error, place, text] of [
      [PLACE_UNKNOWN, 'webdav', t.options.placeCheckMissing],
      [KEY_INCOMPLETE, 'key', t.options.syncKeyIncomplete],
    ] as const) {
      expect(triesAgain(error)).toBe(error === PLACE_UNKNOWN);
      const status: SyncStatus = { error, errors: { [place]: error }, failedAt: 5 };
      expect(syncNeedsAttention(status, webdav, {}, NOW)).toBe(true);
      const lines = syncProblemLines(status, webdav, {}, NOW, 'en');
      expect(lines.join(' ')).toContain(text);
      expect(lines.join(' ')).toContain(problemPlaceName(place));
    }
  });

  it('a problem, also while tried again; not a round that only runs or went through', () => {
    expect(syncNeedsAttention(failed, webdav, {}, NOW)).toBe(true);
    const retrying: SyncStatus = { ...failed, syncing: { since: NOW - 1000, places: ['webdav'] } };
    expect(syncNeedsAttention(retrying, webdav, {}, NOW)).toBe(true);
    const running: SyncStatus = { syncing: { since: NOW - 1000, places: ['webdav'] } };
    expect(syncNeedsAttention(running, webdav, {}, NOW)).toBe(false);
    expect(syncNeedsAttention({ lastFetch: NOW }, webdav, {}, NOW)).toBe(false);
    // A problem left from a location no longer set up is no reason for a "!".
    expect(syncNeedsAttention(failed, none, {}, NOW)).toBe(false);
  });

  it('names the places set up that have a problem, in the settings’ order', () => {
    const all: SyncStatus = {
      error: 'x',
      errors: { lists: 'l', server: 's', local: 'f', webdav: 'w' },
    };
    const both: SyncSettings = { ...webdav, connected: ['local', 'webdav'] };
    expect(syncProblemPlaces(all, both, server)).toEqual(['webdav', 'local', 'server', 'lists']);
    // Places not set up (any more) are not named; the lists always are.
    expect(syncProblemPlaces(all, none, {})).toEqual(['lists']);
    expect(syncProblemPlaces(all, { ...both, webdav: false }, {})).toEqual(['local', 'lists']);
    expect(
      syncProblemPlaces(failed, webdav, { server: { ...server.server, enabled: false } }),
    ).toEqual(['webdav']);
    expect(syncProblemPlaces({ error: 'x' }, webdav, server)).toEqual([]);
    expect(syncProblemPlaces({}, webdav, server)).toEqual([]);
  });

  it('says the problem of each place on a line: its kind, what failed, since when', () => {
    const at = clockText(AT_1042, NOW, 'en');
    const both: SyncSettings = { ...webdav, connected: ['local', 'webdav'] };
    const two: SyncStatus = {
      error: 'timeout',
      errors: { webdav: 'timeout', server: 'no-key' },
      failedAt: AT_1042,
      places: { webdav: { failedAt: AT_1042 } },
      syncing: { since: NOW - 1000, places: ['server'] },
    };
    expect(syncProblemLines(two, both, server, NOW, 'en')).toEqual([
      `WebDAV: Last attempt failed at ${at}: ${t.errors.timeout} Tab-Bat tries again on its own.`,
      `Tab-Bat server: Trying again … Last attempt failed at ${at}: ${t.options.syncNoKey}`,
    ]);
    // Never the address of a place, only its kind.
    expect(syncProblemLines(two, both, server, NOW, 'en').join('\n')).not.toMatch(/example/);
  });

  it('the key of the problems: a second place failing changes it, a time or a retry does not', () => {
    const one: SyncStatus = {
      error: 'timeout',
      errors: { webdav: 'timeout' },
      failedAt: AT_1042,
      places: { webdav: { failedAt: AT_1042 } },
    };
    const key = syncProblemKey(one, webdav, server);
    expect(syncProblemKey({ ...one, failedAt: NOW, places: {} }, webdav, server)).toBe(key);
    expect(
      syncProblemKey({ ...one, syncing: { since: NOW, places: ['webdav'] } }, webdav, server),
    ).toBe(key);
    // The server starts failing too, while WebDAV keeps failing: news.
    const two = { ...one, errors: { webdav: 'timeout', server: 'no-key' } };
    expect(syncProblemKey(two, webdav, server)).not.toBe(key);
    // WebDAV fails otherwise: news as well.
    expect(syncProblemKey({ ...one, errors: { webdav: 'no-access' } }, webdav, server)).not.toBe(
      key,
    );
  });

  it('a problem of the round no place has comes first; none named: the state of all', () => {
    const round: SyncStatus = { ...failed, error: 'lists: boom' };
    const lines = syncProblemLines(round, webdav, {}, NOW, 'en');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^Last attempt failed at .*boom/);
    expect(lines[1]).toMatch(/^WebDAV: /);
    expect(
      syncProblemLines({ error: 'timeout', failedAt: AT_1042 }, webdav, {}, NOW, 'en'),
    ).toEqual([syncStateLine({ kind: 'failed', error: 'timeout', failedAt: AT_1042 }, NOW, 'en')]);
  });

  it('without a problem and without a place named, the state of all is still said', () => {
    expect(syncProblemLines({}, webdav, {}, NOW, 'en')).toEqual([
      syncStateLine(syncState({}, 'all', NOW), NOW, 'en'),
    ]);
  });

  // Was a bug (#262): a locked list was said nowhere but in Settings → Lists.
  it('a locked list needs attention, said as what to do, not as an attempt that failed', () => {
    const locked: SyncStatus = {
      error: LIST_LOCKED,
      errors: { locked: LIST_LOCKED },
      failedAt: AT_1042,
      places: { webdav: { lastSync: AT_1042 } },
    };
    expect(syncNeedsAttention(locked, webdav, {}, NOW)).toBe(true);
    expect(syncProblemLines(locked, webdav, {}, NOW, 'en')).toEqual([
      `Lists: ${t.options.syncListLocked}`,
    ]);
    // Also while a round runs: it is not tried again.
    const running = { ...locked, syncing: { since: NOW - 1000, places: ['webdav' as const] } };
    expect(syncProblemLines(running, webdav, {}, NOW, 'en')).toEqual([
      `Lists: ${t.options.syncListLocked}`,
    ]);
    setLocale('de');
    expect(syncProblemLines(locked, webdav, {}, NOW, 'de')).toEqual([
      `Listen: ${t.options.syncListLocked}`,
    ]);
  });

  // Was a bug: a locked list took the lists' one problem, and another list's failure in the
  // same round was said nowhere.
  it('a locked list and another problem of the lists: a line each, the lock first', () => {
    const both: SyncStatus = {
      error: LIST_LOCKED,
      errors: { lists: 'cannot be read', locked: LIST_LOCKED },
      failedAt: AT_1042,
      places: { webdav: { lastSync: AT_1042 } },
    };
    expect(syncNeedsAttention(both, webdav, {}, NOW)).toBe(true);
    const lines = syncProblemLines(both, webdav, {}, NOW, 'en');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(`Lists: ${t.options.syncListLocked}`);
    expect(lines[1]).toMatch(/^Lists: Last attempt failed at .*cannot be read/);
    expect(syncState(both, 'lists', NOW)).toMatchObject({
      kind: 'failed',
      error: 'cannot be read',
    });
    expect(syncState(both, 'locked', NOW)).toMatchObject({ kind: 'failed', error: LIST_LOCKED });
  });

  it('names the places as the settings do, in German too', () => {
    expect(['webdav', 'local', 'server', 'lists'].map((p) => problemPlaceName(p as never))).toEqual(
      ['WebDAV', 'Local folder', 'Tab-Bat server', 'Lists'],
    );
    setLocale('de');
    expect(syncProblemLines(failed, webdav, {}, NOW, 'de')[0]).toMatch(
      /^WebDAV: Letzter Versuch um .* fehlgeschlagen: /,
    );
    expect(problemPlaceName('local')).toBe('Lokaler Ordner');
  });
});
