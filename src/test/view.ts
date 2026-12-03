import { vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import type { NodeId, TreeNode } from '@/lib/tree/types';
import { TreeClient } from '@/entrypoints/tree/tree-client.svelte';

/**
 * A tree view's client connected to a fake background, which has sent it `nodes` as its
 * snapshot. `sent` holds what the view sent afterwards; `receive` sends it more.
 */
export function connectedView(nodes: ReadonlyMap<NodeId, TreeNode>): {
  client: TreeClient;
  sent: FromViewMessage[];
  receive: (message: ToViewMessage) => void;
} {
  const listeners: ((message: ToViewMessage) => void)[] = [];
  const sent: FromViewMessage[] = [];
  const port = {
    name: 'tree-view',
    postMessage: (message: FromViewMessage) => sent.push(message),
    onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
    onDisconnect: { addListener: () => undefined },
    disconnect: () => undefined,
  };
  vi.spyOn(browser.runtime, 'connect').mockReturnValue(port as unknown as Browser.runtime.Port);
  const client = new TreeClient();
  client.connect();
  const receive = (message: ToViewMessage) => {
    for (const listener of listeners) listener(message);
  };
  receive({ type: 'snapshot', nodes: [...nodes.values()] });
  sent.length = 0;
  return { client, sent, receive };
}
