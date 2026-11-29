/**
 * Leaving a private list with a copy taken along: the copy as a file first, and the list
 * goes only once the user says the file is saved. A page cannot see whether the browser
 * saved a download (the user may cancel "Save as", the disk may be full), and once the key
 * is forgotten here, nothing brings the list back without that file or another device.
 */
import { fileTimestamp } from '../download';

/** How a passphrase must be at least, so that the sealed copy is not guessed easily. */
export const LEAVE_PASSPHRASE_MIN = 8;

/** The copy taken along: sealed with a passphrase, in the clear (asked for), or none. */
export type LeaveCopy = { mode: 'passphrase'; passphrase: string } | { mode: 'plain' | 'none' };

/** A copy that is made: never "none". */
export type LeaveCopyMade = Exclude<LeaveCopy, { mode: 'none' }>;

/** Whether a passphrase is long enough for the copy. */
export function passphraseFits(passphrase: string): boolean {
  return [...passphrase].length >= LEAVE_PASSPHRASE_MIN;
}

/**
 * The copy's file name: neutral, since the download folder and the browser's download
 * history keep it in the clear, unlike the list's name inside the sealed file.
 */
export function leaveCopyFileName(date: Date): string {
  return `tab-bat-private-list-${fileTimestamp(date)}.json`;
}

export interface LeaveSteps<T> {
  /** The copy as the background makes it. */
  exportCopy: (copy: LeaveCopyMade) => Promise<T>;
  /** Offers it as a file. */
  save: (data: T) => void | Promise<void>;
  /** Asks whether the file is saved; false keeps the list. */
  confirmSaved: () => Promise<boolean>;
  /** Forgets the key and removes the list here. */
  leave: () => Promise<void>;
}

/**
 * Leaves the list, with the copy first if one was chosen. "kept": the user did not confirm
 * that the copy is saved, and the list stays. An error in any step leaves the list too.
 */
export async function leaveWithCopy<T>(
  copy: LeaveCopy,
  steps: LeaveSteps<T>,
): Promise<'left' | 'kept'> {
  if (copy.mode !== 'none') {
    await steps.save(await steps.exportCopy(copy));
    if (!(await steps.confirmSaved())) return 'kept';
  }
  await steps.leave();
  return 'left';
}
