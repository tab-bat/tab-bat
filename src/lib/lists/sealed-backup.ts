/**
 * Private lists in backups: their entries and name are taken out of the backup and
 * put back in sealed with the list's own key. Importing one needs that key.
 */
import { t } from '../i18n';
import type { BackupData, SealedList } from '../backup';
import { normalizeNodes } from '../backup-check';
import {
  fromBase64,
  keyFromPassphrase,
  openText,
  PASSPHRASE_ROUNDS,
  sealText,
  SyncError,
  toBase64,
} from '../sync/format';
import type { ListInfo } from '../tree/lists';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId, type TreeNode } from '../tree/types';
import { isSealedContent, parseAs } from '../guards';

/** What a sealed list holds. */
export interface SealedContent {
  list: ListInfo;
  nodes: TreeNode[];
}

/**
 * The private lists that backups and exports made here leave out (see `sealPrivateLists`):
 * those whose key is not on this device. A key that cannot be read is unknown, not missing:
 * such a list is not named.
 */
export async function privateListsWithoutKey(
  lists: readonly ListInfo[],
  keyOf: (id: ListId) => Promise<CryptoKey | undefined>,
): Promise<ListId[]> {
  const without: ListId[] = [];
  for (const list of lists) {
    if (!list.private) continue;
    // ignore: not readable: unknown, so it is not said to be missing.
    const key = await keyOf(list.id).catch(() => null);
    if (key === undefined) without.push(list.id);
  }
  return without;
}

/**
 * The entries of one list in a backup, parents first: its windows (those the root lists, and
 * those that name the root as their parent without being listed: a damaged or half-written
 * backup) and everything below them, also entries no parent lists as a child, in whatever
 * order they are stored. Never the root, also when an entry names it as its child. An entry
 * marked with the list whose parent is none or not there hangs nowhere: it is taken too.
 * In such a backup an entry listed by a window of another list that names one of this list's
 * entries as its parent is taken as well: the private side, where sealing keeps it and only
 * a removal the user asked for takes it out.
 */
function entriesOfList(nodes: readonly TreeNode[], listId: ListId): TreeNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (!byId.has(ROOT_ID)) return [];
  // Entries by the parent they name: also those no parent lists as a child.
  const byParent = new Map<NodeId, NodeId[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const siblings = byParent.get(node.parentId);
    if (siblings) siblings.push(node.id);
    else byParent.set(node.parentId, [node.id]);
  }
  // What a parent lists first, in its order; then what names it without being listed (an
  // entry met twice is taken once).
  const below = (id: NodeId) => [...(byId.get(id)?.children ?? []), ...(byParent.get(id) ?? [])];
  const tops = below(ROOT_ID).filter((id) => (byId.get(id)?.listId ?? MAIN_LIST) === listId);
  for (const node of nodes) {
    const nowhere = !node.parentId || !byId.has(node.parentId);
    if (node.id !== ROOT_ID && node.listId === listId && nowhere) tops.push(node.id);
  }
  const found: TreeNode[] = [];
  const seen = new Set<NodeId>();
  // A loop, not recursion: a deep tree cannot overflow the stack. Reversed, so that the
  // entries come out in tree order.
  const stack = [...tops].reverse();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id) || id === ROOT_ID) continue;
    seen.add(id);
    const node = byId.get(id);
    if (!node) continue;
    found.push(node);
    stack.push(...below(id).reverse());
  }
  return found;
}

/**
 * The backup with every private list sealed with its key. A private list whose key is not
 * here is left out entirely, never in the clear, and named in `missing`: the backup says
 * that it is not complete.
 */
export async function sealPrivateLists(
  backup: BackupData,
  privateIds: readonly ListId[],
  keyOf: (id: ListId) => Promise<CryptoKey | undefined>,
): Promise<BackupData> {
  if (privateIds.length === 0) return backup;
  // Without a root its private lists cannot be told apart: never given back in the clear.
  if (!backup.nodes.some((node) => node.id === ROOT_ID)) throw new Error(t.background.damaged);
  const taken = new Set<NodeId>();
  const sealed: SealedList[] = [...(backup.sealed ?? [])];
  const missing: ListId[] = [];
  for (const listId of privateIds) {
    const nodes = entriesOfList(backup.nodes, listId);
    for (const node of nodes) taken.add(node.id);
    const list = backup.lists?.find((l) => l.id === listId) ?? { id: listId, name: '' };
    const key = await keyOf(listId);
    if (!key) {
      missing.push(listId);
      continue;
    }
    const content: SealedContent = { list: { ...list, private: true }, nodes };
    sealed.push({
      listId,
      data: await sealText(key, JSON.stringify(content), `backup|${listId}`),
    });
  }
  const privateSet = new Set(privateIds);
  const nodes = backup.nodes
    .filter((node) => !taken.has(node.id))
    .map((node) =>
      node.id === ROOT_ID
        ? { ...node, children: node.children.filter((id) => !taken.has(id)) }
        : node,
    );
  const result: BackupData = { ...backup, nodes };
  if (backup.lists) result.lists = backup.lists.filter((l) => !privateSet.has(l.id));
  if (sealed.length > 0) result.sealed = sealed;
  if (missing.length > 0) result.missing = missing;
  return result;
}

/**
 * The backup with one sealed list opened into it (its entries after the others, its list
 * as private). Throws if the key does not fit; a list sealed before 0.41 (format 1, bound to
 * nothing) with the key that fits throws `isOldBackup`, said as a backup no longer read.
 */
export async function openSealedList(
  backup: BackupData,
  listId: ListId,
  key: CryptoKey,
): Promise<BackupData> {
  const entry = backup.sealed?.find((s) => s.listId === listId);
  if (!entry) return backup;
  // Its shape checked; the nodes themselves are made sound below.
  const content = parseAs(await openSealed(key, entry.data, listId), isSealedContent);
  if (!content) throw new Error(t.background.damaged);
  // Made sound on its own, so that an entry whose parent is missing stays in this list (in
  // a "found again" window of it) and never falls into another one; every entry on its top
  // level is in the list it was sealed for.
  const { nodes: sound, wasOpen } = normalizeNodes([
    {
      id: ROOT_ID,
      type: 'root',
      parentId: null,
      children: content.nodes.filter((node) => node.parentId === ROOT_ID).map((node) => node.id),
    },
    ...content.nodes.filter((node) => node.id !== ROOT_ID),
  ]);
  const tops = sound.find((node) => node.id === ROOT_ID)?.children ?? [];
  const own = sound.flatMap((node) => {
    if (node.id === ROOT_ID) return [];
    return [node.parentId === ROOT_ID ? { ...node, listId } : node];
  });
  const nodes = backup.nodes.map((node) =>
    node.id === ROOT_ID ? { ...node, children: [...node.children, ...tops] } : node,
  );
  const rest = (backup.sealed ?? []).filter((s) => s.listId !== listId);
  const result: BackupData = {
    ...backup,
    nodes: [...nodes, ...own],
    lists: [...(backup.lists ?? []), { ...content.list, private: true }],
    // Its windows that were open, which making it sound took the browser ids of.
    ...(wasOpen.size > 0 ? { wasOpen: [...(backup.wasOpen ?? []), ...wasOpen] } : {}),
  };
  if (rest.length > 0) result.sealed = rest;
  else delete result.sealed;
  return result;
}

/** The text of a sealed list; format 1 says that the backup is too old (decision 0007). */
async function openSealed(key: CryptoKey, data: string, listId: ListId): Promise<string> {
  try {
    return await openText(key, data, { context: `backup|${listId}` });
  } catch (error) {
    if (error instanceof SyncError && error.reason === 'old-format') {
      throw new SyncError('old-format', t.background.oldBackup);
    }
    throw error;
  }
}

/** Whether an error says that a backup is too old to be read (see `openSealedList`). */
export function isOldBackup(error: unknown): boolean {
  return error instanceof SyncError && error.reason === 'old-format';
}

/**
 * One list of a backup alone, under a new id and marked private: the copy a device takes
 * along when it leaves the list. The new id keeps it apart from the list that goes on on
 * the other devices, when it is imported again.
 */
export function onlyList(backup: BackupData, listId: ListId, newId: ListId): BackupData {
  const byId = new Map(backup.nodes.map((node) => [node.id, node]));
  const root = byId.get(ROOT_ID);
  if (!root) return { ...backup, nodes: [], lists: [] };
  const tops = root.children.filter((id) => (byId.get(id)?.listId ?? MAIN_LIST) === listId);
  const nodes: TreeNode[] = [{ ...root, children: tops }];
  const take = (id: NodeId) => {
    const node = byId.get(id);
    if (!node) return;
    nodes.push(node.parentId === ROOT_ID ? { ...node, listId: newId } : node);
    node.children.forEach(take);
  };
  tops.forEach(take);
  const list = backup.lists?.find((l) => l.id === listId) ?? { id: listId, name: '' };
  const result: BackupData = { ...backup, nodes, lists: [{ ...list, id: newId, private: true }] };
  delete result.sealed;
  return result;
}

/**
 * The backup without what it holds of one list in the clear: its entries (everything below
 * its windows too) and its name. The rest stays as it was, and so does the list sealed with
 * a key (it is protected already). Undefined when the backup holds nothing of it in the
 * clear, so that it need not be written again. Throws for a backup without a root: its
 * lists cannot be told apart.
 */
export function withoutListInClear(backup: BackupData, listId: ListId): BackupData | undefined {
  if (!backup.nodes.some((node) => node.id === ROOT_ID)) throw new Error(t.background.damaged);
  const gone = new Set(entriesOfList(backup.nodes, listId).map((node) => node.id));
  const named = backup.lists?.some((list) => list.id === listId) ?? false;
  if (gone.size === 0 && !named) return undefined;
  const result: BackupData = {
    ...backup,
    nodes: backup.nodes.flatMap((node) => {
      if (gone.has(node.id)) return [];
      if (node.id !== ROOT_ID) return [node];
      return [{ ...node, children: node.children.filter((id) => !gone.has(id)) }];
    }),
  };
  if (backup.lists) result.lists = backup.lists.filter((list) => list.id !== listId);
  if (backup.wasOpen) {
    const open = backup.wasOpen.filter((id) => !gone.has(id));
    if (open.length > 0) result.wasOpen = open;
    else delete result.wasOpen;
  }
  return result;
}

/** A backup's private list sealed with a passphrase: opening it needs only that. */
export async function sealWithPassphrase(
  backup: BackupData,
  listId: ListId,
  passphrase: string,
  rounds = PASSPHRASE_ROUNDS,
): Promise<BackupData> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await keyFromPassphrase(passphrase, salt, rounds);
  const sealed = await sealPrivateLists(backup, [listId], () => Promise.resolve(key));
  return {
    ...sealed,
    sealed: (sealed.sealed ?? []).map((entry) =>
      entry.listId === listId ? { ...entry, passphrase: { salt: toBase64(salt), rounds } } : entry,
    ),
  };
}

/** The key a passphrase makes for a list sealed with one; undefined for other lists. */
export function keyForPassphrase(
  entry: SealedList,
  passphrase: string,
): Promise<CryptoKey> | undefined {
  if (!entry.passphrase) return undefined;
  return keyFromPassphrase(passphrase, fromBase64(entry.passphrase.salt), entry.passphrase.rounds);
}
