/**
 * The quick list's shortcut (out of the tracker, so that what it opens and closes can be
 * tested): in the popup if so set and possible, else in the tree window.
 */
import type { ToViewMessage } from '../messages';

export interface QuickListParts {
  /** The quick lists open in the popup now. */
  popups(): { postMessage(message: ToViewMessage): void }[];
  /** Whether the quick list opens in the popup (the setting). */
  inPopup: boolean;
  /** Opens the popup; refused where the browser cannot. */
  openPopup(): Promise<void>;
  /** Whether the tree window is open and in front. */
  treeInFront(): Promise<boolean>;
  showTreeWindow(): Promise<unknown>;
  toTreeWindow(message: ToViewMessage): void;
}

/**
 * Shows the quick list, or closes it when it is open: the popup always, the list in the tree
 * window only if that window is in front (else it only comes to the front). The popup is asked
 * for at once: Firefox opens it only right within the handler of the shortcut.
 */
export function toggleQuickList(parts: QuickListParts): void {
  const popups = parts.popups();
  if (popups.length > 0) {
    for (const port of popups) port.postMessage({ type: 'close-quick-list' });
    return;
  }
  const inTree = async () => {
    const inFront = await parts.treeInFront();
    await parts.showTreeWindow();
    parts.toTreeWindow({ type: 'quick-list', toggle: inFront });
  };
  if (parts.inPopup) parts.openPopup().catch(() => void inTree());
  else void inTree();
}
