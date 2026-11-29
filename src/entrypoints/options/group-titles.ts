import { t } from '@/lib/i18n';
import type { PortableGroup } from '@/lib/portable-settings';

/** The name of a group of settings: the heading of its section on the settings page. */
export function groupTitle(group: PortableGroup): string {
  const titles: Record<PortableGroup, string> = {
    clicking: t.options.clicking,
    newTabs: t.options.newTabs,
    window: t.options.tabBatWindow,
    appearance: t.options.appearance,
    search: t.options.searchHeading,
    cleanup: t.options.cleanupOld,
    private: t.options.privateHeading,
    backups: t.options.backupHeading,
  };
  // An unknown group (an older or newer choice) is named by its id, never left out silently.
  return titles[group] ?? group;
}
