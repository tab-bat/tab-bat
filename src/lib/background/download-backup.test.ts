import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup } from '../backup';
import {
  downloadBackupDue,
  downloadBackupName,
  pickOld,
  writeDownloadBackup,
} from './download-backup';

const DAY = 24 * 60 * 60 * 1000;

describe('backups into the download folder', () => {
  it('is due by the interval', () => {
    expect(downloadBackupDue('off', undefined, 0)).toBe(false);
    expect(downloadBackupDue('daily', undefined, 0)).toBe(true);
    expect(downloadBackupDue('daily', 10, 10 + DAY - 1)).toBe(false);
    expect(downloadBackupDue('daily', 10, 10 + DAY)).toBe(true);
    expect(downloadBackupDue('weekly', 10, 10 + 6 * DAY)).toBe(false);
    expect(downloadBackupDue('weekly', 10, 10 + 7 * DAY)).toBe(true);
  });

  it('names files in a folder of their own, sortable by time', () => {
    const a = downloadBackupName(Date.UTC(2026, 0, 2, 3, 4, 5));
    const b = downloadBackupName(Date.UTC(2026, 10, 20, 12, 0, 0));
    expect(a).toBe('Tab-Bat/tab-bat-backup-2026-01-02T03-04-05-000Z.json');
    expect(a < b).toBe(true);
  });
});

describe('which download backups go', () => {
  // As Windows lists them, with backslashes.
  const file = (id: number, name: string, folder = 'C:\\Users\\x\\Downloads\\Tab-Bat') => ({
    id,
    filename: `${folder}\\${name}`,
  });
  it('the oldest beyond keep, only ours, newest first by name', () => {
    const found = [
      file(1, 'tab-bat-backup-2026-01-01T10-00-00-000Z.json'),
      file(2, 'tab-bat-backup-2026-01-03T10-00-00-000Z.json'),
      file(3, 'tab-bat-backup-2026-01-02T10-00-00-000Z.json'),
      file(4, 'tab-bat-backup-2026-01-00T10-00-00-000Z.json', 'C:\\Users\\x\\Downloads'),
      file(5, 'tab-bat-backup-notes.json'),
    ];
    expect(pickOld(found, 2)).toEqual([1]);
    expect(pickOld(found, 1)).toEqual([3, 1]);
    expect(pickOld(found, 0)).toEqual([3, 1]);
  });
});

describe('writing a download backup', () => {
  const name = (day: number) =>
    `/home/x/Downloads/Tab-Bat/tab-bat-backup-2026-01-0${day}T10-00-00-000Z.json`;

  /**
   * The browser's downloads: files there already, and how a new one ends. The new one has
   * the oldest name (the clock was wrong before): it must stay all the same.
   */
  function downloads(ends: 'complete' | 'interrupted') {
    const removed: number[] = [];
    const erased: number[] = [];
    const found = [
      { id: 1, filename: name(1) },
      { id: 2, filename: name(2) },
      { id: 3, filename: name(3) },
    ];
    const fake = {
      download: vi.fn(async () => {
        found.push({ id: 9, filename: name(0) });
        return 9;
      }),
      search: vi.fn(async (query: { id?: number }) =>
        query.id !== undefined
          ? [
              {
                id: query.id,
                state: ends,
                ...(ends === 'interrupted' ? { error: 'FILE_FAILED' } : {}),
              },
            ]
          : found,
      ),
      removeFile: vi.fn(async (id: number) => void removed.push(id)),
      erase: vi.fn(async ({ id }: { id: number }) => (erased.push(id), [id])),
      onChanged: { addListener: () => undefined, removeListener: () => undefined },
    };
    Object.assign(fakeBrowser, { downloads: fake });
    return { removed, erased, fake };
  }

  afterEach(() => fakeBrowser.reset());

  it('once the new file is complete, the oldest beyond keep go, never the new one', async () => {
    const { removed, erased } = downloads('complete');
    await writeDownloadBackup(createBackup([], Date.UTC(2026, 0, 9)), 2);
    // Kept: the two newest by name (3, 2), and the new one.
    expect(removed).toEqual([1]);
    expect(erased).toEqual([1]);
  });

  it('a download that does not complete deletes nothing and throws', async () => {
    const { removed, fake } = downloads('interrupted');
    await expect(writeDownloadBackup(createBackup([], 1), 1)).rejects.toThrow('FILE_FAILED');
    expect(removed).toEqual([]);
    expect(fake.removeFile).not.toHaveBeenCalled();
  });
});
