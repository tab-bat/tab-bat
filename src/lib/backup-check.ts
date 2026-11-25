/**
 * Makes the nodes of a backup (a file, a sealed list, another device's tree) sound before
 * anything is done with them: exactly one root, every id once, every node a
 * child of at most one other, no cycles; per kind of node only the fields Tab-Bat knows,
 * each of the right type (a wrong one is left out); what hangs nowhere is kept instead of
 * dropped, with what hangs below it: windows and sections on the top level, anything else
 * in a window "found again"; a kind of node from a newer version becomes a tab
 * (if it has an address) or a note; texts longer than `MAX_TEXT_LENGTH` are cut, entries
 * deeper than `MAX_DEPTH` lifted. Throws "damaged" for what cannot be read at all.
 */
import { isNodeId, setOwn } from './guards';
import { MAX_BACKUP_NODES, MAX_DEPTH, MAX_TEXT_LENGTH } from './limits';
import { t } from './i18n';
import { COMMON, FIELDS, isString } from './tree/field-checks';
import { ROOT_ID, type NodeId, type TreeNode } from './tree/types';

const KINDS = new Set(Object.keys(FIELDS));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A text cut to `MAX_TEXT_LENGTH` (anything else as it is): kept, not left out. */
const cut = (value: unknown) =>
  typeof value === 'string' && value.length > MAX_TEXT_LENGTH
    ? value.slice(0, MAX_TEXT_LENGTH)
    : value;

/**
 * One node as Tab-Bat keeps it: known kind, known fields of the right type, not linked.
 * `counts.cut` counts the texts that were too long and are cut.
 */
function cleanNode(raw: Record<string, unknown>, counts: { cut: number }): TreeNode {
  let type = raw.type as string;
  // A kind of a newer version (or of another program): kept as a tab or a note.
  if (!KINDS.has(type) || type === 'root') {
    type = isString(raw.url) ? 'tab' : 'note';
  }
  const node: Record<string, unknown> = { id: raw.id, type, parentId: null, children: [] };
  for (const [field, check] of Object.entries({ ...COMMON, ...FIELDS[type as TreeNode['type']] })) {
    if (!Object.hasOwn(raw, field)) continue;
    const value = cut(raw[field]);
    if (value !== raw[field]) counts.cut++;
    if (check(value)) setOwn(node, field, value);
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
      node.text ??= cut([raw.text, raw.name, raw.title, raw.type].find(isString) ?? '');
      break;
  }
  return node as unknown as TreeNode;
}

export interface Normalized {
  nodes: TreeNode[];
  /** How many nodes had to be moved, made new or left out (for a hint, and the log). */
  fixed: number;
  /**
   * The windows that were open in the browser that wrote the file. Their browser ids are
   * cleared above (they mean nothing here); this keeps the fact for choosing and linking.
   */
  wasOpen: Set<NodeId>;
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
  const wasOpen = new Set<NodeId>();
  const counts = { cut: 0 };
  for (const item of raw) {
    if (!isRecord(item) || !isNodeId(item.id) || !isString(item.type)) {
      fixed++;
      continue;
    }
    const id = item.id as string;
    if (byId.has(id)) {
      fixed++;
      continue;
    }
    const isRoot = id === ROOT_ID;
    const clean: TreeNode = isRoot
      ? { id: ROOT_ID, type: 'root', parentId: null, children: [] }
      : cleanNode(item, counts);
    byId.set(id, clean);
    // Tab-Bat writes the browser's id of an open window, Tabs Outliner's converter a 0.
    if (clean.type === 'window' && typeof item.chromeWindowId === 'number') wasOpen.add(id);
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
  const placed = new Set<NodeId>([ROOT_ID]);
  /** Nodes inside a window: only there may tabs be. */
  const inWindow = new Set<NodeId>();
  /** Each node once, as the child of the first placed node that names it, from `start` down. */
  /** How deep each placed node is (the root 0): deeper than `MAX_DEPTH` is lifted. */
  const depth = new Map<NodeId, number>([[ROOT_ID, 0]]);
  const placeBelow = (start: NodeId) => {
    const queue: NodeId[] = [start];
    // An index instead of `shift`, which copies the whole queue each time.
    for (let next = 0; next < queue.length; next++) {
      const parentId = queue[next]!;
      const parent = byId.get(parentId)!;
      const insideWindow = parent.type === 'window' || inWindow.has(parentId);
      const childDepth = depth.get(parentId)! + 1;
      for (const childId of listed.get(parentId) ?? []) {
        const child = byId.get(childId);
        if (
          !child ||
          placed.has(childId) ||
          !fits(parent, child, insideWindow) ||
          // Too deep: hangs nowhere, so it is lifted below (with what hangs below it).
          childDepth > MAX_DEPTH
        ) {
          fixed++;
          continue;
        }
        depth.set(childId, childDepth);
        placed.add(childId);
        if (insideWindow) inWindow.add(childId);
        parent.children.push(childId);
        child.parentId = parentId;
        queue.push(childId);
      }
    }
  };
  placeBelow(ROOT_ID);
  // What hangs nowhere (left out of every list, in a cycle, or in the wrong place).
  const strays = [...byId.values()].filter((node) => !placed.has(node.id));
  if (strays.length > 0) {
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
        depth.set(rescue.id, 1);
        root.children.push(rescue.id);
      }
      return rescue;
    };
    // Strays no other stray names first: they head what hangs below them (a window the root
    // does not list, with its tabs). The rest (in a cycle, or named where they do not fit)
    // after them.
    const named = new Set(strays.flatMap((stray) => listed.get(stray.id) ?? []));
    const heads = [
      ...strays.filter((stray) => !named.has(stray.id)),
      ...strays.filter((stray) => named.has(stray.id)),
    ];
    for (const stray of heads) {
      if (placed.has(stray.id)) continue;
      fixed++;
      const onTop = stray.type === 'window' || stray.type === 'separator';
      // Anything that is not a window or a section, groups too, goes into the rescue window.
      const parent = onTop ? root : rescueWindow();
      parent.children.push(stray.id);
      stray.parentId = parent.id;
      depth.set(stray.id, depth.get(parent.id)! + 1);
      placed.add(stray.id);
      if (!onTop) inWindow.add(stray.id);
      // Its own children that hang nowhere either stay below it, as far as they fit there.
      placeBelow(stray.id);
    }
  }
  return { nodes: [...byId.values()], fixed: fixed + counts.cut, wasOpen };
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
