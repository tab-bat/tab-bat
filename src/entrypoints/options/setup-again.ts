import { setupPendingSetting } from '@/lib/settings';
import { showTreeWindow } from '@/lib/tree-window';

/**
 * The setup again, from the settings and the developer menu: it shows at the top of Tab-Bat,
 * with what is set now. Asked for first, then the window that shows it.
 */
export async function setupAgain(): Promise<void> {
  await setupPendingSetting.setValue(true);
  await showTreeWindow();
}
