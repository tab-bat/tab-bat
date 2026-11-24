/**
 * Makes the nodes of a backup (a file, a sealed list, another device's tree) sound before
 * anything is done with them: exactly one root, every id once, every node a
 * child of at most one other, no cycles; per kind of node only the fields Tab-Bat knows,
 * each of the right type (a wrong one is left out); what hangs nowhere goes into a window
 * "found again" instead of being dropped; a kind of node from a newer version becomes a tab
 * (if it has an address) or a note. Throws "damaged" for what cannot be read at all.
 */
import { t } from './i18n';
import { COMMON, FIELDS, isString } from './tree/field-checks';
import { ROOT_ID, type NodeId, type TreeNode } from './tree/types';

/** More than this is no backup Tab-Bat wrote (and would freeze the background). */
export const MAX_BACKUP_NODES = 200_000;

const KINDS = new Set(Object.keys(FIELDS));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One node as Tab-Bat keeps it: known kind, known fields of the right type, not linked. */
function cleanNode(raw: Record<string, unknown>): TreeNode {
  let type = raw.type as string;
  // A kind of a newer version (or of another program): kept as a tab or a note.
  if (!KINDS.has(type) || type === 'root') {
    type = isString(raw.url) ? 'tab' : 'note';
  }
  const node: Record<string, unknown> = { id: raw.id, type, parentId: null, children: [] };
  for (const [field, check] of Object.entries({ ...COMMON, ...FIELDS[type as TreeNode['type']] })) {
    if (field in raw && check(raw[field])) node[field] = raw[field];
  }
  switch (type) {
    case 'window':
      node.chromeWindowId = null;
      node.createdAt ??= 0;
      break;
    case 'tab':
      node.chromeTabId = null;
      node.url ??= '';
      node.title ??= node.url;
      node.pinned ??= false;
      node.active ??= false;
      break;
    case 'group':
      node.chromeGroupId = null;
      node.color ??= 'grey';
      break;
    case 'note':
      node.text ??= [raw.text, raw.name, raw.title, raw.type].find(isString) ?? '';
      break;
  }
  return node as unknown as TreeNode;
}

export interface Normalized {
  nodes: TreeNode[];
  /** How many nodes had to be moved, made new or left out (for a hint, and the log). */
  fixed: number;
}

/**
 * The nodes of a backup made sound (see above). `rescueName`: the name of the window that
 * takes what hangs nowhere.
 */
export function normalizeNodes(
  raw: unknown,
  rescueName = t.background.foundAgain,
  newId: () => NodeId = () => crypto.randomUUID(),
): Normalized {
  if (!Array.isArray(raw)) throw new Error(t.background.damaged);
  if (raw.length > MAX_BACKUP_NODES) throw new Error(t.background.damaged);
  let fixed = 0;
  const byId = new Map<NodeId, TreeNode>();
  const listed = new Map<NodeId, NodeId[]>();
  for (const item of raw) {
    if (!isRecord(item) || !isString(item.id) || !isString(item.type)) {
      fixed++;
      continue;
    }
    const id = item.id as string;
    if (byId.has(id)) {
      fixed++;
      continue;
    }
    const isRoot = id === ROOT_ID;
    byId.set(
      id,
      isRoot ? { id: ROOT_ID, type: 'root', parentId: null, children: [] } : cleanNode(item),
    );
    listed.set(
      id,
      Array.isArray(item.children) ? item.children.filter((c): c is string => isString(c)) : [],
    );
  }
  if (!byId.has(ROOT_ID)) {
    if (byId.size === 0) throw new Error(t.background.damaged);
    byId.set(ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: [] });
    listed.set(ROOT_ID, []);
    fixed++;
  }
  // From the root down: each node once, as the child of the first that names it.
  const placed = new Set<NodeId>([ROOT_ID]);
  /** Nodes inside a window: only there may tabs be. */
  const inWindow = new Set<NodeId>();
  const queue: NodeId[] = [ROOT_ID];
  while (queue.length > 0) {
    const parentId = queue.shift()!;
    const parent = byId.get(parentId)!;
    for (const childId of listed.get(parentId) ?? []) {
      const child = byId.get(childId);
      if (
        !child ||
        placed.has(childId) ||
        !fits(parent, child, parent.type === 'window' || inWindow.has(parentId))
      ) {
        fixed++;
        continue;
      }
      placed.add(childId);
      if (parent.type === 'window' || inWindow.has(parentId)) inWindow.add(childId);
      parent.children.push(childId);
      child.parentId = parentId;
      queue.push(childId);
    }
  }
  // What hangs nowhere (left out of every list, in a cycle, or in the wrong place).
  const strays = [...byId.values()].filter((node) => !placed.has(node.id));
  if (strays.length > 0) {
    fixed += strays.length;
    const root = byId.get(ROOT_ID)!;
    let rescue: TreeNode | undefined;
    const rescueWindow = () => {
      if (!rescue) {
        rescue = {
          id: newId(),
          type: 'window',
          parentId: ROOT_ID,
          children: [],
          chromeWindowId: null,
          createdAt: 0,
          name: rescueName,
        };
        byId.set(rescue.id, rescue);
        root.children.push(rescue.id);
      }
      return rescue;
    };
    for (const stray of strays) {
      // Its own children that are strays too stay below it, if they fit there.
      const parent = stray.type === 'window' || stray.type === 'separator' ? root : rescueWindow();
      if (!fits(parent, stray, parent.type === 'window')) continue;
      parent.children.push(stray.id);
      stray.parentId = parent.id;
      placed.add(stray.id);
    }
    for (const stray of strays) {
      if (placed.has(stray.id)) continue;
      // A group or a tab that fits nowhere on its own: into the rescue window as a tab or note.
      const window = rescueWindow();
      window.children.push(stray.id);
      stray.parentId = window.id;
    }
  }
  return { nodes: [...byId.values()], fixed };
}

/** Whether a node may hang below another (as `canContain`, without the browser parts). */
function fits(parent: TreeNode, child: TreeNode, insideWindow: boolean): boolean {
  if (parent.type === 'separator' || child.type === 'root') return false;
  if (child.type === 'window') return parent.type === 'root';
  if (child.type === 'separator') return parent.type === 'root';
  if (child.type === 'group') return parent.type === 'window';
  if (child.type === 'tab') return insideWindow;
  return true;
}
