import { downloadJson, fileTimestamp } from '@/lib/download';
import { exportFromBackground, leftOutOfExport } from '@/lib/export';

/**
 * The export of all lists as a file, shared by the button under Backup and the one under
 * "Start over": whichever was used, the note shows under the export button.
 */
export const exportState = $state({
  /** The export got no answer from the background. */
  failed: false,
  /** Private lists the export left out, as their key is not here. */
  leftOut: 0,
});

/** Saves the whole tree as a file, like "Export" in the tree window's menu. */
export async function exportAll(): Promise<void> {
  // From the background: with the lists not loaded here, private ones sealed. No
  // answer: no file, never one from the database's plain nodes.
  const backup = await exportFromBackground();
  exportState.failed = !backup;
  if (!backup) return;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- only for the file name
  downloadJson(backup, `tab-bat-${fileTimestamp(new Date(backup.createdAt))}.json`);
  exportState.leftOut = leftOutOfExport(backup);
}
