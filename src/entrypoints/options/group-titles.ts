import { t } from '@/lib/i18n';
import type { PortableGroup } from '@/lib/portable-settings';

/** The name of a group of settings: the heading of its section on the settings page. */
export function groupTitle(group: PortableGroup): string {
  const titles: Record<PortableGroup, string> = {
    usage: t.options.usage,
    appearance: t.options.appearance,
    startup: t.options.startup,
    dock: t.options.dockHeading,
    search: t.options.searchHeading,
    cleanup: t.options.cleanup,
    private: t.options.privateHeading,
    backups: t.options.backupHeading,
  };
  return titles[group];
}
