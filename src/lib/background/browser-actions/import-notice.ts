/**
 * What an import says when it is done (out of the browser actions, so that every part of the
 * message can be tested).
 */
import type { ImportResult } from '../../backup';
import { t } from '../../i18n';

/** What an import did, beyond what `importBackup` counts. */
export interface ImportCounts {
  /** Imported windows that took over open windows with the same tabs. */
  linked: number;
  /** Private lists no key or passphrase opened. */
  locked: number;
  /** Archived windows beyond what the archive keeps, kept as saved windows. */
  keptSaved: number;
  /** Entries the file had damaged, repaired on the way in. */
  repaired: number;
}

/** The notice after an import: what was added, then each thing worth knowing, in one line. */
export function importNotice(
  added: Pick<ImportResult, 'windows' | 'tabs' | 'merged' | 'differed' | 'filled' | 'left'>,
  { linked, locked, keptSaved, repaired }: ImportCounts,
): string {
  const parts = [
    added.windows === 0
      ? t.background.noNewWindows
      : t.background.windowsAdded(added.windows, added.tabs),
    ...(linked > 0 ? [t.background.ofThemLinked(linked)] : []),
    ...(added.merged > 0 ? [t.background.alreadyPresent(added.merged)] : []),
    ...(added.differed > 0 ? [t.background.twinsDiffer(added.differed)] : []),
    ...(added.filled > 0 ? [t.background.tabsFilledIn(added.filled)] : []),
    ...(locked > 0 ? [t.background.privateListsLocked(locked)] : []),
    ...(added.left > 0 ? [t.background.privateEntriesLeft(added.left)] : []),
    ...(keptSaved > 0 ? [t.background.archivedKeptSaved(keptSaved)] : []),
    ...(repaired > 0 ? [t.background.entriesRepaired(repaired)] : []),
  ];
  return `${parts.join(', ')}.`;
}
