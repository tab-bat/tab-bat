/**
 * Small trees for tests: nodes are added below a parent, children in order. Not
 * used outside tests.
 */
import type { DeviceId } from '../guards';
import type { PlaceId } from '../lists/replica';
import {
  ROOT_ID,
  type GroupNode,
  type ListId,
  type NodeId,
  type NoteNode,
  type SeparatorNode,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from './types';

/**
 * A list id for a test, as it is: fixtures need ids the code would refuse from outside too
 * (the private windows', made-up ones), so this does not check.
 */
export const listId = (id: string): ListId => id as ListId;

/** A place id for a test, as it is (see `listId`). */
export const placeId = (id: string): PlaceId => id as PlaceId;

/** A device id for a test, as it is (see `listId`). */
export const deviceId = (id: string): DeviceId => id as DeviceId;

export class TestTree {
  readonly nodes = new Map<NodeId, TreeNode>([
    [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: [] }],
  ]);

  private add<T extends TreeNode>(node: T): T {
    this.nodes.set(node.id, node);
    this.nodes.get(node.parentId!)?.children.push(node.id);
    return node;
  }

  window(id: NodeId, extra: Partial<WindowNode> = {}, parentId: NodeId = ROOT_ID): WindowNode {
    return this.add<WindowNode>({
      id,
      type: 'window',
      parentId,
      children: [],
      chromeWindowId: null,
      createdAt: 0,
      ...extra,
    });
  }

  tab(id: NodeId, parentId: NodeId, extra: Partial<TabNode> = {}): TabNode {
    return this.add<TabNode>({
      id,
      type: 'tab',
      parentId,
      children: [],
      chromeTabId: null,
      url: `https://example.com/${id}`,
      title: id,
      pinned: false,
      active: false,
      ...extra,
    });
  }

  group(id: NodeId, parentId: NodeId, extra: Partial<GroupNode> = {}): GroupNode {
    return this.add<GroupNode>({
      id,
      type: 'group',
      parentId,
      children: [],
      chromeGroupId: null,
      color: 'blue',
      ...extra,
    });
  }

  note(id: NodeId, parentId: NodeId, extra: Partial<NoteNode> = {}): NoteNode {
    return this.add<NoteNode>({ id, type: 'note', parentId, children: [], text: id, ...extra });
  }

  separator(id: NodeId, parentId: NodeId = ROOT_ID, extra: Partial<SeparatorNode> = {}) {
    return this.add<SeparatorNode>({ id, type: 'separator', parentId, children: [], ...extra });
  }
}
