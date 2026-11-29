/**
 * Which automatic backups go: not simply the oldest beyond a number, but thinned by
 * age, so that a loss noticed only days later still finds a backup from before it.
 *
 * Kept: the newest `keep`; the newest of each of the last 14 days and of each of the last
 * 8 weeks; pinned ones (made before something that deletes) until their time is up; and,
 * when the newest has much fewer entries than the biggest, the biggest.
 *
 * The clock can be wrong (a flat battery, a virtual machine resumed, a date set by hand),
 * and one wrong date must not empty the history: "newest" is the order in which backups
 * were stored (their ids), not their dates, so the backup just stored always stays; ages
 * count from the middle date of the newest backups rather than from one of them alone (and
 * never from after the clock); a backup dated after that is kept and takes no part in the
 * days and weeks; and a pin ends only once enough backups were stored after it as well.
 * The cost is that the oldest end thins out a little later than the dates alone would say.
 */
export interface BackupStub {
  /** Rises with every backup stored (the database counts up). */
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
/**
 * And until this many backups were stored after them: a month of daily backups. A clock
 * that jumps ahead does not end a pin with one backup.
 */
export const PIN_LATER = 30;
/** The newest backup holds less than this share of the biggest: the biggest stays. */
const SHRUNK = 0.5;

/**
 * When "now" is for thinning: the clock, unless the newest backups say it is ahead. The
 * middle date of the newest `keep` backups (by when they were stored) moves only once
 * half of them carry the new dates.
 */
function referenceTime(newestFirst: readonly BackupStub[], now: number, keep: number): number {
  const dates = newestFirst
    .slice(0, Math.max(1, keep))
    .map((b) => b.createdAt)
    .sort((a, b) => a - b);
  const middle = dates[Math.floor((dates.length - 1) / 2)];
  return middle === undefined ? now : Math.min(now, middle);
}

export function backupsToDrop(backups: readonly BackupStub[], now: number, keep: number): number[] {
  // Newest first by when they were stored.
  const stored = [...backups].sort((a, b) => b.id - a.id);
  const kept = new Set<number>(stored.slice(0, Math.max(1, keep)).map((b) => b.id));
  const ref = referenceTime(stored, now, keep);
  // By date for the days and weeks. One dated after the reference takes no part, and is
  // kept: its date says nothing about how old it is.
  const dated: BackupStub[] = [];
  for (const backup of backups) {
    if (backup.createdAt > ref) kept.add(backup.id);
    else dated.push(backup);
  }
  dated.sort((a, b) => b.createdAt - a.createdAt);
  const newestPer = (span: number, count: number) => {
    const seen = new Set<number>();
    for (const backup of dated) {
      if (ref - backup.createdAt > span * count) break;
      const bucket = Math.floor(backup.createdAt / span);
      if (seen.has(bucket)) continue;
      seen.add(bucket);
      kept.add(backup.id);
    }
  };
  newestPer(DAY, DAILY_DAYS);
  newestPer(7 * DAY, WEEKLY_WEEKS);
  stored.forEach((backup, later) => {
    if (backup.pinnedUntil === undefined) return;
    if (backup.pinnedUntil > ref || later < PIN_LATER) kept.add(backup.id);
  });
  const newest = stored[0];
  const biggest = [...backups].sort((a, b) => b.nodes - a.nodes)[0];
  if (newest && biggest && newest.nodes < biggest.nodes * SHRUNK) kept.add(biggest.id);
  return backups.filter((b) => !kept.has(b.id)).map((b) => b.id);
}
