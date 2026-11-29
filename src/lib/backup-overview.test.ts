import { describe, expect, it } from 'vitest';
import {
  backupAge,
  backupLines,
  hostOf,
  storageProblem,
  type BackupSources,
} from './backup-overview';

const none: BackupSources = {
  browserBackups: [],
  download: { mode: 'off', last: null, error: null, keep: 10 },
  targets: [],
  status: {},
};

describe('backup lines', () => {
  it('always has this browser, with its newest backup and how many there are', () => {
    expect(backupLines({ ...none, browserBackups: [{ createdAt: 5 }, { createdAt: 9 }] })).toEqual([
      { kind: 'browser', last: 9, kept: 2, failed: false },
    ]);
    expect(backupLines(none)).toEqual([{ kind: 'browser', kept: 0, failed: false }]);
  });

  it('says nothing about the count when the backups could not be read', () => {
    expect(backupLines({ ...none, browserBackups: undefined })).toEqual([
      { kind: 'browser', failed: false },
    ]);
  });

  it('adds the download folder only when it is on, with its error', () => {
    const lines = backupLines({
      ...none,
      download: { mode: 'daily', last: 7, error: 'disk full', keep: 5 },
    });
    expect(lines[1]).toEqual({
      kind: 'download',
      last: 7,
      kept: 5,
      keptAtMost: true,
      failed: true,
    });
    const never = backupLines({
      ...none,
      download: { mode: 'weekly', last: null, error: null, keep: 3 },
    });
    expect(never[1]).toEqual({ kind: 'download', kept: 3, keptAtMost: true, failed: false });
  });

  it('has one line per storage location in use, named and timed from the status', () => {
    const lines = backupLines({
      ...none,
      targets: ['webdav', 'local'],
      webdavUrl: 'https://cloud.example.org/remote.php/dav',
      folderName: 'Sync',
      serverUrl: 'wss://tb.example.net',
      status: {
        lastBackup: 3,
        places: { webdav: { lastBackup: 4 }, server: { lastSync: 8 } },
        errors: { server: 'unreachable' },
      },
    });
    expect(lines.slice(1)).toEqual([
      { kind: 'webdav', name: 'cloud.example.org', last: 4, failed: false },
      // The older single time stands for a place without its own.
      { kind: 'local', name: 'Sync', last: 3, failed: false },
      // The server never takes the older single time.
      { kind: 'server', name: 'tb.example.net', failed: true },
    ]);
  });

  it('leaves out the name when it is not known', () => {
    expect(backupLines({ ...none, targets: ['webdav', 'local'] }).slice(1)).toEqual([
      { kind: 'webdav', failed: false },
      { kind: 'local', failed: false },
    ]);
  });
});

describe('host of an address', () => {
  it('is the host, or the text itself when it is no address', () => {
    expect(hostOf('https://nas.local:8443/dav')).toBe('nas.local:8443');
    expect(hostOf('not an address')).toBe('not an address');
  });
});

describe('storage problem', () => {
  it('is any error of the status', () => {
    expect(storageProblem({})).toBe(false);
    expect(storageProblem({ errors: {} })).toBe(false);
    expect(storageProblem({ error: 'offline' })).toBe(true);
    expect(storageProblem({ errors: { local: 'no-access' } })).toBe(true);
  });
});

describe('backup age', () => {
  const now = new Date(2026, 10, 27, 15, 0).getTime();
  it('counts minutes within the hour', () => {
    expect(backupAge(now - 12 * 60_000, now)).toEqual({ unit: 'minutes', minutes: 12 });
    expect(backupAge(now, now)).toEqual({ unit: 'minutes', minutes: 0 });
  });

  it('says today, yesterday, or a date by calendar day', () => {
    expect(backupAge(new Date(2026, 10, 27, 9, 14).getTime(), now)).toEqual({ unit: 'today' });
    expect(backupAge(new Date(2026, 10, 26, 23, 50).getTime(), now)).toEqual({
      unit: 'yesterday',
    });
    expect(backupAge(new Date(2026, 10, 20, 9, 0).getTime(), now)).toEqual({ unit: 'date' });
    // A time ahead of this clock is no "minutes ago".
    expect(backupAge(now + 2 * 3_600_000, now)).toEqual({ unit: 'today' });
  });
});
