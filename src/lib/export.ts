/**
 * The export of everything, always from the background: with the lists not loaded
 * here, and private lists sealed. Undefined when the background does not answer; then there
 * is no file at all, never one made from what a page has.
 */
import type { BackupData } from './backup';
import type { SettingsAnswer } from './messages';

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

/**
 * How many private lists the export leaves out, as their key is not here: as the background
 * named them when it sealed the others (`missing`), never guessed from the settings here.
 */
export function leftOutOfExport(backup: BackupData): number {
  return backup.missing?.length ?? 0;
}
