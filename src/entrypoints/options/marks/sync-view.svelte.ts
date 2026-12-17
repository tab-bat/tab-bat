import { settingsSyncConfig } from '@/lib/background/settings-sync';
import { serverSetting, syncSetting, syncTargets } from '@/lib/settings';
import type { SyncView } from './marks';
import { follow } from '../follow';

/**
 * The storage locations and the settings sync as the marks need them, kept up to date:
 * without a storage location nothing can be synced, and no sync or device marks show.
 */
export function syncView(): SyncView {
  const view = $state<SyncView>({ storage: false, own: false, groups: [] });
  const readStorage = () =>
    void Promise.all([syncSetting.getValue(), serverSetting.getValue()]).then(([sync, rooms]) => {
      const server = Boolean(rooms.server && rooms.server.enabled !== false);
      view.storage = server || syncTargets(sync).length > 0;
    });
  readStorage();
  follow(syncSetting, readStorage);
  follow(serverSetting, readStorage);
  const readChoice = (config: { own?: boolean; groups: SyncView['groups'] }) => {
    view.own = config.own ?? false;
    view.groups = [...config.groups];
  };
  void settingsSyncConfig.getValue().then(readChoice);
  follow(settingsSyncConfig, readChoice);
  return view;
}
