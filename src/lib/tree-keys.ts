import { t } from './i18n';
import { isMac } from './platform';

/**
 * The keys that jump within a window, as the tooltips name them: on a Mac
 * ⌥⌘← and ⌥⌘→, elsewhere Alt+Home and Alt+End (see keyboard.ts).
 */
export const lastTabKeys = () => (isMac ? '⌥⌘→' : `Alt+${t.shortcuts.keys.end}`);
export const windowRowKeys = () => (isMac ? '⌥⌘←' : `Alt+${t.shortcuts.keys.home}`);
