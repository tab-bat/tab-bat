/**
 * What an import says when it is done (out of the browser actions, so that every part of the
 * message can be tested).
 */
import type { ImportResult } from '../../backup';
import { t } from '../../i18n';
import type { ListId } from '../../tree/types';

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
  /** Normal lists whose entries stayed out as they are not active here, with their names. */
  notActive: ReadonlyMap<ListId, string>;
  /** The same for lists still being loaded. */
  loading: ReadonlyMap<ListId, string>;
}

/** The notice after an import: what was added, then each thing worth knowing, in one line. */
export function importNotice(
  added: Pick<ImportResult, 'windows' | 'tabs' | 'merged' | 'differed' | 'filled' | 'left'>,
  { linked, locked, keptSaved, repaired, notActive, loading }: ImportCounts,
): string {
  /** Never the name of a private list: those are only counted. */
  const nameOf = (id: ListId) => notActive.get(id) ?? loading.get(id);
  const named = [...added.left].filter(([id]) => nameOf(id) !== undefined);
  const unnamed = [...added.left].filter(([id]) => nameOf(id) === undefined);
  const privateLeft = unnamed.reduce((sum, [, count]) => sum + count, 0);
  const parts = [
    added.windows === 0
      ? t.background.noNewWindows
      : t.background.windowsAdded(added.windows, added.tabs),
    ...(linked > 0 ? [t.background.ofThemLinked(linked)] : []),
    ...(added.merged > 0 ? [t.background.alreadyPresent(added.merged)] : []),
    ...(added.differed > 0 ? [t.background.twinsDiffer(added.differed)] : []),
    ...(added.filled > 0 ? [t.background.tabsFilledIn(added.filled)] : []),
    ...(locked > 0 ? [t.background.privateListsLocked(locked)] : []),
    ...(privateLeft > 0 ? [t.background.privateEntriesLeft(privateLeft)] : []),
    ...named.map(([id, count]) => t.background.entriesNotActive(count, nameOf(id)!)),
    ...(keptSaved > 0 ? [t.background.archivedKeptSaved(keptSaved)] : []),
    ...(repaired > 0 ? [t.background.entriesRepaired(repaired)] : []),
  ];
  const inactive = named.flatMap(([id]) => notActive.get(id) ?? []);
  const awaited = named.flatMap(([id]) => (notActive.has(id) ? [] : (loading.get(id) ?? [])));
  return [
    `${parts.join(', ')}.`,
    ...(inactive.length > 0 ? [t.background.notActiveNext(inactive)] : []),
    ...(awaited.length > 0 ? [t.background.stillLoadingNext(awaited)] : []),
  ].join(' ');
}
