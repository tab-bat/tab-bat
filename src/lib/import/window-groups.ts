/**
 * The import's choosing step: the windows of a file grouped by the list they come from, and
 * what a group's checkbox shows. Pure; the dialog holds the selection.
 */
import type { BackupData, ImportWindow } from '../backup';
import { MAIN_LIST, type ListId, type NodeId } from '../tree/types';

export interface ImportGroup {
  listId: ListId;
  /** What the group is called: the list's name, or a word for it where it has none to show. */
  name: string;
  /**
   * Still sealed in the file: only that it is there is known, nothing from inside (not its
   * name). Opened with its key, it becomes a group like the others.
   */
  locked: boolean;
  /** Its windows, in the order of the file. */
  windows: ImportWindow[];
}

/** The words for lists the file gives no name to show for. */
export interface GroupNames {
  /** The main list, when the file does not name it. */
  main: string;
  /** A private list whose key is not here yet. */
  locked: string;
}

/**
 * The windows by the list they come from: the lists in the order their first window has in
 * the file, then the private lists still sealed (no name, no windows: nothing from inside
 * shows before their key opens them). A private list's name is in the file only sealed, so
 * it shows once its key opened it here.
 *
 * Undefined when the file has no lists to tell apart (Tabs Outliner, OneTab, Session Buddy,
 * bookmarks, a backup of one list without names): then the windows stay one flat list, as a
 * group would only repeat the file's name.
 */
export function groupWindows(
  backup: Pick<BackupData, 'lists' | 'sealed'>,
  windows: readonly ImportWindow[],
  names: GroupNames,
): ImportGroup[] | undefined {
  const sealed = new Set((backup.sealed ?? []).map((entry) => entry.listId));
  const byList = new Map<ListId, ImportWindow[]>();
  for (const window of windows) {
    const group = byList.get(window.listId);
    if (group) group.push(window);
    else byList.set(window.listId, [window]);
  }
  if (!backup.lists && sealed.size === 0 && byList.size <= 1) return undefined;
  const named = new Map((backup.lists ?? []).map((list) => [list.id, list.name]));
  const nameOf = (id: ListId) =>
    sealed.has(id)
      ? names.locked
      : named.get(id) || (id === MAIN_LIST ? names.main : (id as string));
  const groups: ImportGroup[] = [...byList].map(([listId, listWindows]) => ({
    listId,
    name: nameOf(listId),
    locked: sealed.has(listId),
    windows: listWindows,
  }));
  for (const listId of sealed) {
    if (!byList.has(listId)) groups.push({ listId, name: names.locked, locked: true, windows: [] });
  }
  return groups;
}

/** What a group's checkbox shows for the windows chosen: all, none, or some (mixed). */
export function chosenState(
  windows: readonly { id: NodeId }[],
  chosen: ReadonlySet<NodeId>,
): 'all' | 'some' | 'none' {
  const count = windows.filter((window) => chosen.has(window.id)).length;
  if (count === 0) return 'none';
  return count === windows.length ? 'all' : 'some';
}
