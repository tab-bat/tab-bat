/**
 * Where the backups are: one line per kind of copy, with the time of its last backup.
 * Built only from what Tab-Bat already notes (the backups in this browser, the download
 * backup's last time and error, the sync status per storage location); nothing is asked
 * for anew. A proposal for the settings page (layout preview).
 */
import type { SyncStatus, SyncTarget } from './settings';

export type BackupKind = 'browser' | 'download' | SyncTarget | 'server';

export interface BackupLine {
  kind: BackupKind;
  /** The storage location's name: the WebDAV or server host, the local folder's name. */
  name?: string;
  /** The last backup there, if known. */
  last?: number;
  /** How many are kept there now (the browser), or at most (the download folder). */
  kept?: number;
  /** `kept` is the most that is kept, not a count. */
  keptAtMost?: boolean;
  /** The last try failed. */
  failed: boolean;
}

export interface BackupSources {
  /** The automatic backups in this browser; undefined when they could not be read. */
  browserBackups: readonly { createdAt: number }[] | undefined;
  download: {
    mode: 'off' | 'daily' | 'weekly';
    last: number | null;
    error: string | null;
    keep: number;
  };
  /** The storage locations in use (`syncTargets`). */
  targets: readonly SyncTarget[];
  webdavUrl?: string;
  folderName?: string;
  /** The Tab-Bat server's address, when it is set up and switched on. */
  serverUrl?: string;
  status: SyncStatus;
}

/** The host of an address, or the address itself if it cannot be read. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    // ignore: not an address: shown as it is.
    return url;
  }
}

export function backupLines(sources: BackupSources): BackupLine[] {
  const lines: BackupLine[] = [];
  const browser = sources.browserBackups;
  lines.push({
    kind: 'browser',
    ...(browser && browser.length > 0
      ? { last: Math.max(...browser.map((backup) => backup.createdAt)) }
      : {}),
    ...(browser ? { kept: browser.length } : {}),
    failed: false,
  });
  if (sources.download.mode !== 'off') {
    lines.push({
      kind: 'download',
      ...(sources.download.last ? { last: sources.download.last } : {}),
      kept: sources.download.keep,
      keptAtMost: true,
      failed: sources.download.error !== null,
    });
  }
  const { status } = sources;
  const place = (kind: SyncTarget | 'server', name: string | undefined): BackupLine => {
    // As the sync round reads it: the older status had one time for all but the server.
    const last =
      status.places?.[kind]?.lastBackup ?? (kind === 'server' ? undefined : status.lastBackup);
    return {
      kind,
      ...(name ? { name } : {}),
      ...(last ? { last } : {}),
      failed: Boolean(status.errors?.[kind]),
    };
  };
  if (sources.targets.includes('webdav')) {
    lines.push(place('webdav', sources.webdavUrl ? hostOf(sources.webdavUrl) : undefined));
  }
  if (sources.targets.includes('local')) lines.push(place('local', sources.folderName));
  if (sources.serverUrl) lines.push(place('server', hostOf(sources.serverUrl)));
  return lines;
}

/** Whether a storage location reports a problem (the red dot in the preview's navigation). */
export function storageProblem(status: SyncStatus): boolean {
  return Boolean(status.error) || Object.values(status.errors ?? {}).some(Boolean);
}

/** How a time is said in a line: minutes ago, today, yesterday, or a date. */
export type BackupAge =
  | { unit: 'minutes'; minutes: number }
  | { unit: 'today' }
  | { unit: 'yesterday' }
  | { unit: 'date' };

/** Within the hour in minutes, else by calendar day in the local time zone. */
export function backupAge(at: number, now: number): BackupAge {
  const minutes = Math.round((now - at) / 60_000);
  if (minutes >= 0 && minutes < 60) return { unit: 'minutes', minutes };
  const day = (time: number) => {
    const date = new Date(time);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return { unit: 'today' };
  if (days === 1) return { unit: 'yesterday' };
  return { unit: 'date' };
}
