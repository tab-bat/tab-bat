import { describe, expect, it } from 'vitest';
import { backupsToDrop, PIN_MS, type BackupStub } from './backup-rotation';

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

  it('keeps at least the newest one', () => {
    expect(backupsToDrop([{ id: 1, createdAt: 0, nodes: 1 }], 10 * DAY, 0)).toEqual([]);
  });
});
