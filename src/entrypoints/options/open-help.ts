import { helpRequestSetting, type HelpPart } from '@/lib/help-links';
import { showTreeWindow } from '@/lib/tree-window';

/**
 * The help at a part, from the settings: the help is a dialog in the Tab-Bat window, so the
 * request goes through storage first, then that window comes to the front and opens it.
 */
export async function openHelp(part: HelpPart): Promise<void> {
  await helpRequestSetting.setValue({ part, at: Date.now() });
  await showTreeWindow();
}
