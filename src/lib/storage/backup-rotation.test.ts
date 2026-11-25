import { describe, expect, it } from 'vitest';
import { backupsToDrop, PIN_LATER, PIN_MS, type BackupStub } from './backup-rotation';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Hourly backups over some days, as they would pile up, with rotation after each. */
function hourly(
  days: number,
  nodes: (hour: number) => number = () => 100,
  keep = 20,
  pin?: number,
) {
  let backups: BackupStub[] = [];
  let id = 0;
  const start = Date.UTC(2026, 0, 1);
  for (let hour = 0; hour < days * 24; hour++) {
    const createdAt = start + hour * HOUR;
    backups.push({
      id: ++id,
      createdAt,
      nodes: nodes(hour),
      ...(pin === hour ? { pinnedUntil: createdAt + PIN_MS } : {}),
    });
    const drop = new Set(backupsToDrop(backups, createdAt, keep));
    backups = backups.filter((b) => !drop.has(b.id));
  }
  return { backups, now: start + days * 24 * HOUR };
}

describe('thinning backups by age', () => {
  it('after 30 days of hourly backups, days and weeks back are still there', () => {
    const { backups, now } = hourly(30);
    const ages = backups.map((b) => (now - b.createdAt) / DAY);
    expect(ages.filter((age) => age < 1).length).toBeGreaterThanOrEqual(20);
    expect(ages.some((age) => age > 10 && age < 14)).toBe(true);
    expect(ages.some((age) => age > 20)).toBe(true);
    expect(backups.length).toBeLessThan(20 + 14 + 8 + 2);
  });

  it('a pinned backup outlasts a hundred more', () => {
    const { backups } = hourly(6, () => 100, 20, 3);
    expect(backups.some((b) => b.pinnedUntil !== undefined)).toBe(true);
  });

  it('a shrunken tree does not push out the biggest backup', () => {
    // Big for a day, then a fraction of it for a week.
    const { backups } = hourly(30, (hour) => (hour < 24 ? 1000 : 10), 5);
    expect(Math.max(...backups.map((b) => b.nodes))).toBe(1000);
  });

  it('one backup dated a year ahead empties neither the history nor the pins', () => {
    const { backups, now } = hourly(30, () => 100, 20, 30 * 24 - 5);
    const before = new Set(backups.map((b) => b.id));
    const ahead = { id: 100_000, createdAt: now + 365 * DAY, nodes: 100 };
    // The clock is ahead while it is stored.
    const drop = backupsToDrop([...backups, ahead], ahead.createdAt, 20);
    // At most the usual turnover goes.
    expect(drop.length).toBeLessThanOrEqual(1);
    expect(drop).not.toContain(ahead.id);
    const left = backups.filter((b) => !drop.includes(b.id));
    expect(left.some((b) => b.pinnedUntil !== undefined)).toBe(true);
    expect(left.some((b) => (now - b.createdAt) / DAY > 20)).toBe(true);
    // The clock right again: the next ones thin out as before, the one ahead stays.
    const next = { id: 100_001, createdAt: now + HOUR, nodes: 100 };
    const after = backupsToDrop([...left, ahead, next], next.createdAt, 20);
    expect(after).not.toContain(ahead.id);
    expect(after).not.toContain(next.id);
    // The history from before is still there.
    expect([...before].filter((id) => !after.includes(id)).length).toBeGreaterThan(30);
  });

  it('a backup made while the clock is set back stays, and so does the history', () => {
    const { backups, now } = hourly(30);
    const back = { id: 100_000, createdAt: now - 365 * DAY, nodes: 100 };
    const drop = backupsToDrop([...backups, back], back.createdAt, 20);
    expect(drop).toEqual([]);
  });

  it('a pin ends only once enough backups were stored after it, whatever the dates', () => {
    const pinned = { id: 1, createdAt: 0, nodes: 100, pinnedUntil: PIN_MS };
    // Its time is up by the dates, but only a few backups came after it.
    const few = Array.from({ length: PIN_LATER - 1 }, (_, i) => ({
      id: i + 2,
      createdAt: 100 * DAY + i * HOUR,
      nodes: 100,
    }));
    expect(backupsToDrop([pinned, ...few], 101 * DAY, 5)).not.toContain(1);
    const more = [...few, { id: 1000, createdAt: 102 * DAY, nodes: 100 }];
    expect(backupsToDrop([pinned, ...more], 102 * DAY, 5)).toContain(1);
  });

  it('keeps at least the newest one', () => {
    expect(backupsToDrop([{ id: 1, createdAt: 0, nodes: 1 }], 10 * DAY, 0)).toEqual([]);
  });
});
