import { t } from '@/lib/i18n';
import type { AccessSetting, PortableGroup } from '@/lib/portable-settings';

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

/** A setting that needs access, by the name its switch has on the settings page. */
export function accessSettingName(key: AccessSetting): string {
  const names: Record<AccessSetting, string> = { searchPageText: t.options.searchPageText };
  return names[key];
}
