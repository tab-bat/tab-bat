import { describe, expect, it } from 'vitest';
import {
  editValue,
  MAX_ARCHIVE_SIZE,
  MAX_BACKUPS_KEPT,
  parseArchiveSize,
  parseBackupsKept,
  syncActive,
  syncSetting,
  syncTargets,
  UNLIMITED_ARCHIVE,
  type StoredValue,
} from './settings';

describe('parseArchiveSize', () => {
  it('accepts whole numbers within range', () => {
    expect(parseArchiveSize('20')).toBe(20);
    expect(parseArchiveSize(0)).toBe(0);
    expect(parseArchiveSize('7.9')).toBe(7);
  });

  it('clamps to the allowed range', () => {
    expect(parseArchiveSize(10_000)).toBe(MAX_ARCHIVE_SIZE);
  });

  it('treats negative numbers as unlimited', () => {
    expect(parseArchiveSize(-1)).toBe(UNLIMITED_ARCHIVE);
    expect(parseArchiveSize('-5')).toBe(UNLIMITED_ARCHIVE);
  });

  it('rejects anything that is not a number', () => {
    expect(parseArchiveSize('')).toBeUndefined();
    expect(parseArchiveSize('abc')).toBeUndefined();
    expect(parseArchiveSize(undefined)).toBeUndefined();
  });
});

describe('parseBackupsKept', () => {
  it('keeps at least one backup and at most the maximum', () => {
    expect(parseBackupsKept('30')).toBe(30);
    expect(parseBackupsKept(0)).toBe(1);
    expect(parseBackupsKept(-5)).toBe(1);
    expect(parseBackupsKept(99_999)).toBe(MAX_BACKUPS_KEPT);
    expect(parseBackupsKept('')).toBeUndefined();
    expect(parseBackupsKept('viele')).toBeUndefined();
  });
});

describe('syncActive', () => {
  const base = { ...syncSetting.fallback, url: 'https://dav.example/', target: 'webdav' as const };
  it('runs when connected and nothing is switched off', () => {
    expect(syncActive(base)).toBe(true);
    expect(syncActive({ ...base, webdav: true })).toBe(true);
  });
  it('stops with either switch off, keeping what was entered', () => {
    expect(syncActive({ ...base, webdav: false })).toBe(false);
  });
  it('does not run before connecting', () => {
    expect(syncActive({ ...base, target: 'off' })).toBe(false);
  });
  it('uses all connected targets that are switched on, side by side (0.28.1)', () => {
    const both = { ...base, connected: ['webdav', 'local'] as ('webdav' | 'local')[] };
    expect(syncTargets(both)).toEqual(['webdav', 'local']);
    expect(syncTargets({ ...both, webdav: false })).toEqual(['local']);
    expect(syncTargets({ ...both, local: false })).toEqual(['webdav']);
    expect(syncTargets({ ...both, url: '' })).toEqual(['local']);
    // Before 0.28.1: the one target.
    expect(syncTargets(base)).toEqual(['webdav']);
  });
  it('runs through a local folder with its own switch', () => {
    const local = { ...base, target: 'local' as const, url: '' };
    expect(syncActive(local)).toBe(true);
    expect(syncActive({ ...local, webdav: false })).toBe(true);
    expect(syncActive({ ...local, local: false })).toBe(false);
  });
});

describe('editValue', () => {
  /** A stored value whose reads take a moment, as the browser's storage does. */
  function slowValue<T>(start: T) {
    let value = start;
    let writes = 0;
    const item: StoredValue<T> = {
      getValue: async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return value;
      },
      setValue: async (next) => {
        writes++;
        value = next;
      },
    };
    return { item, value: () => value, writes: () => writes };
  }

  it('edits started together each see what the one before wrote: none is lost', async () => {
    const stored = slowValue<string[]>([]);
    await Promise.all([
      editValue(stored.item, (now) => [...now, 'a']),
      editValue(stored.item, (now) => [...now, 'b']),
      editValue(stored.item, (now) => [...now, 'c']),
    ]);
    expect(stored.value()).toEqual(['a', 'b', 'c']);
  });

  it('a change that gives the value back unchanged writes nothing', async () => {
    const stored = slowValue<string[]>(['a']);
    expect(await editValue(stored.item, (now) => now)).toEqual(['a']);
    expect(stored.writes()).toBe(0);
  });

  it('a change that throws fails its caller only; the next edit runs', async () => {
    const stored = slowValue<string[]>([]);
    const failing = editValue(stored.item, () => {
      throw new Error('not-ready');
    });
    const next = editValue(stored.item, (now) => [...now, 'b']);
    await expect(failing).rejects.toThrow('not-ready');
    await expect(next).resolves.toEqual(['b']);
  });
});
