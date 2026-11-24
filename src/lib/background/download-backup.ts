/**
 * A backup into the download folder now and then: `Downloads/Tab-Bat/…json`, without
 * the browser asking where to save it; the oldest go beyond a number. Above all for Firefox,
 * which has no local folder to sync with. Needs the optional `downloads` permission.
 */
import { browser, type Browser } from 'wxt/browser';
import type { BackupData } from '../backup';

export type DownloadBackupInterval = 'off' | 'daily' | 'weekly';

const DAY_MS = 24 * 60 * 60 * 1000;
const FOLDER = 'Tab-Bat';
const PREFIX = 'tab-bat-backup-';

/** Whether one is due, by the interval and the last one. */
export function downloadBackupDue(
  interval: DownloadBackupInterval,
  last: number | undefined,
  now: number,
): boolean {
  if (interval === 'off') return false;
  if (!last) return true;
  return now - last >= (interval === 'daily' ? DAY_MS : 7 * DAY_MS);
}

/** The file name, sortable by time. */
export function downloadBackupName(at: number): string {
  return `${FOLDER}/${PREFIX}${new Date(at).toISOString().replace(/[:.]/g, '-')}.json`;
}

/** A download as the browser lists it (only what the choice below needs). */
export interface FoundDownload {
  id: number;
  filename: string;
}

/**
 * Which backups in the download folder go: of Tab-Bat's own (in its folder, with its
 * name), all beyond the newest `keep`. Files of others with a similar name stay.
 */
export function pickOld(found: readonly FoundDownload[], keep: number): number[] {
  const ours = found.filter((item) => {
    const path = item.filename.replace(/\\/g, '/');
    const name = path.slice(path.lastIndexOf('/') + 1);
    return path.includes(`/${FOLDER}/`) && new RegExp(`^${PREFIX}[0-9T-]+Z?\\.json$`).test(name);
  });
  return ours
    .sort((a, b) => b.filename.localeCompare(a.filename))
    .slice(Math.max(1, keep))
    .map((item) => item.id);
}

/**
 * Waits until a download is through: complete, interrupted (with why), or no word within
 * the time limit. Only a complete one counts.
 */
function finished(id: number, limitMs: number): Promise<'complete' | string> {
  return new Promise((resolve) => {
    const done = (result: 'complete' | string) => {
      clearTimeout(timer);
      browser.downloads.onChanged.removeListener(listen);
      resolve(result);
    };
    const listen = (delta: Browser.downloads.DownloadDelta) => {
      if (delta.id !== id) return;
      if (delta.state?.current === 'complete') done('complete');
      if (delta.state?.current === 'interrupted') done(delta.error?.current ?? 'interrupted');
    };
    const timer = setTimeout(() => done('timeout'), limitMs);
    browser.downloads.onChanged.addListener(listen);
    // Through already, before the listener was there.
    void browser.downloads
      .search({ id })
      .then(([item]) => {
        if (item?.state === 'complete') done('complete');
        if (item?.state === 'interrupted') done(item.error ?? 'interrupted');
      })
      // ignore: state unknown: the listener or the time limit decides.
      .catch(() => undefined);
  });
}

/**
 * Writes the backup; once the file is complete, the oldest of its kind beyond `keep` go.
 * A download that does not complete deletes nothing and throws.
 */
export async function writeDownloadBackup(data: BackupData, keep: number): Promise<void> {
  const text = JSON.stringify(data);
  // A blob where the background has a document (Firefox), else the text as a data address.
  const url =
    typeof URL.createObjectURL === 'function' && typeof document !== 'undefined'
      ? URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      : `data:application/json;base64,${toBase64(text)}`;
  let newId: number;
  try {
    newId = await browser.downloads.download({
      url,
      filename: downloadBackupName(data.createdAt),
      saveAs: false,
      conflictAction: 'uniquify',
    });
  } finally {
    if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  }
  const result = await finished(newId, 2 * 60_000);
  if (result !== 'complete') throw new Error(result);
  const found = await browser.downloads
    .search({ filenameRegex: `${PREFIX}[0-9T-]+Z?\\.json$`, exists: true })
    // ignore: old backups unknown: none is removed this time.
    .catch(() => []);
  for (const id of pickOld(found, keep)) {
    if (id === newId) continue;
    // ignore: the file stays in the download folder; nothing else depends on it.
    await browser.downloads.removeFile(id).catch(() => undefined);
    // ignore: the entry stays in the browser's download list.
    await browser.downloads.erase({ id }).catch(() => undefined);
  }
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
