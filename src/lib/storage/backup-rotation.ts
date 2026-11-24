/**
 * Which automatic backups go: not simply the oldest beyond a number, but thinned by
 * age, so that a loss noticed only days later still finds a backup from before it.
 *
 * Kept: the newest `keep`; the newest of each of the last 14 days and of each of the last
 * 8 weeks; pinned ones (made before something that deletes) until their time is up; and,
 * when the newest has much fewer entries than the biggest, the biggest.
 */
export interface BackupStub {
  id: number;
  createdAt: number;
  /** How many entries it holds. */
  nodes: number;
  /** Kept until then, whatever else (before deleting a list, clearing all …). */
  pinnedUntil?: number;
}

const DAY = 24 * 60 * 60 * 1000;
export const DAILY_DAYS = 14;
export const WEEKLY_WEEKS = 8;
/** Pinned backups are kept this long. */
export const PIN_MS = 30 * DAY;
/** The newest backup holds less than this share of the biggest: the biggest stays. */
const SHRUNK = 0.5;

export function backupsToDrop(backups: readonly BackupStub[], now: number, keep: number): number[] {
  const newestFirst = [...backups].sort((a, b) => b.createdAt - a.createdAt);
  const kept = new Set<number>(newestFirst.slice(0, Math.max(1, keep)).map((b) => b.id));
  const newestPer = (span: number, count: number) => {
    const seen = new Set<number>();
    for (const backup of newestFirst) {
      if (now - backup.createdAt > span * count) break;
      const bucket = Math.floor(backup.createdAt / span);
      if (seen.has(bucket)) continue;
      seen.add(bucket);
      kept.add(backup.id);
    }
  };
  newestPer(DAY, DAILY_DAYS);
  newestPer(7 * DAY, WEEKLY_WEEKS);
  for (const backup of backups) {
    if ((backup.pinnedUntil ?? 0) > now) kept.add(backup.id);
  }
  const newest = newestFirst[0];
  const biggest = [...backups].sort((a, b) => b.nodes - a.nodes)[0];
  if (newest && biggest && newest.nodes < biggest.nodes * SHRUNK) kept.add(biggest.id);
  return backups.filter((b) => !kept.has(b.id)).map((b) => b.id);
}
