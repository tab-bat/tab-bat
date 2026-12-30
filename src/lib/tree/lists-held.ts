/** Which lists entries are in, for a question that names them before all of them go. */
import { t } from '../i18n';
import { neverStored } from './private-list';
import type { ListInfo } from './lists';
import { MAIN_LIST, ROOT_ID, type TreeNode } from './types';

/**
 * The names of the lists with something of these entries in them, in the lists' order; the
 * private windows are none, as they reach no other device.
 */
export function listsHeld(nodes: Iterable<TreeNode>, lists: readonly ListInfo[]): string[] {
  const held = new Set<string>();
  for (const node of nodes) {
    if (node.parentId !== ROOT_ID || neverStored(node.listId)) continue;
    held.add(node.listId ?? MAIN_LIST);
  }
  return lists.filter((list) => held.has(list.id)).map((list) => list.name || t.tree.mainList);
}
