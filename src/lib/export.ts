/**
 * The export of everything, always from the background: with the lists not loaded
 * here, and private lists sealed. Undefined when the background does not answer; then there
 * is no file at all, never one made from what a page has.
 */
import type { BackupData } from './backup';
import { privateListsLeftOut } from './lists/sealed-backup';
import type { SettingsAnswer } from './messages';
import { listsSetting } from './settings';

export async function exportFromBackground(tries = 3): Promise<BackupData | undefined> {
  for (let attempt = 0; attempt < tries; attempt++) {
    const reply = (await browser.runtime
      .sendMessage({ type: 'export-all' })
      // ignore: no answer: tried again below, then the caller says so.
      .catch(() => undefined)) as SettingsAnswer<BackupData> | undefined;
    if (reply?.ok) return reply.value;
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  return undefined;
}

/** How many private lists the export leaves out, as their key is not here. */
export async function leftOutOfExport(backup: BackupData): Promise<number> {
  return privateListsLeftOut(backup, await listsSetting.getValue()).length;
}
