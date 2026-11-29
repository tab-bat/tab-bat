import { isVersion } from '../guards';
import { t } from '../i18n';
import type { BackupInfo } from './db';

/**
 * What the backups list says about a backup besides its time and size: "before the update
 * to …" for one made before an update. The field is read as stored data from outside: a
 * version `isVersion` does not take is not shown.
 */
export function backupLabel(info: Pick<BackupInfo, 'beforeUpdate'>): string | undefined {
  const version: unknown = info.beforeUpdate;
  if (version === undefined) return undefined;
  return t.dialogs.backupBeforeUpdate(isVersion(version) ? version : undefined);
}
