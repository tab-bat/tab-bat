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
