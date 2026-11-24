/**
 * Windows or tabs of another device's tree, as the nodes of a backup to import:
 * nothing linked to anything open, tabs on their own in a window of their own named after
 * the device. Pure (out of the tracker).
 */
import { ROOT_ID, type NodeId, type TreeNode } from './types';

export function remoteCopy(
  remote: readonly TreeNode[],
  nodeIds: readonly NodeId[],
  deviceName: string,
  now: number,
): TreeNode[] {
  const byId = new Map(remote.map((node) => [node.id, node]));
  const picked: TreeNode[] = [];
  const take = (id: NodeId) => {
    const node = byId.get(id);
    if (!node) return;
    picked.push(
      node.type === 'window'
        ? { ...node, chromeWindowId: null }
        : node.type === 'tab'
          ? { ...node, chromeTabId: null }
          : node.type === 'group'
            ? { ...node, chromeGroupId: null }
            : node,
    );
    node.children.forEach(take);
  };
  const windows = nodeIds.filter((id) => byId.get(id)?.type === 'window');
  const loose = nodeIds.filter((id) => byId.has(id) && byId.get(id)?.type !== 'window');
  windows.forEach(take);
  const rootChildren = [...windows];
  if (loose.length > 0) {
    const holder: TreeNode = {
      id: 'remote-loose',
      type: 'window',
      parentId: ROOT_ID,
      children: loose,
      chromeWindowId: null,
      createdAt: now,
      name: deviceName,
    };
    picked.push(holder);
    loose.forEach(take);
    rootChildren.push(holder.id);
  }
  return [{ id: ROOT_ID, type: 'root', parentId: null, children: rootChildren }, ...picked];
}
