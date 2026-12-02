/**
 * Firefox's containers (Work, Shopping, Banking, Multi-Account Containers): a tab lives in one,
 * which decides its logins and cookies. The browser names it by its cookie store
 * (`firefox-container-3`). That id belongs to this browser profile: the same number on
 * another device, or in another profile, may be another container, or none.
 *
 * Only real containers are kept. The default store (`firefox-default`) is none, and a tab of
 * a private window (`firefox-private`) never gives its store to the tree; Chrome has none.
 */
import type { TreeNode } from './types';

const CONTAINER = /^firefox-container-\d{1,10}$/;

/** Whether a value is the id of a container (for a tab's `container` field). */
export function isContainerId(value: unknown): value is string {
  return typeof value === 'string' && CONTAINER.test(value);
}

/** The container a browser tab's cookie store stands for; undefined for none. */
export function containerOf(cookieStoreId: unknown): string | undefined {
  return isContainerId(cookieStoreId) ? cookieStoreId : undefined;
}

/** Whether any tab of the tree is in a container (the private windows' tabs never are). */
export function hasContainerTabs(nodes: Iterable<TreeNode>): boolean {
  for (const node of nodes) if (node.type === 'tab' && isContainerId(node.container)) return true;
  return false;
}

/**
 * Whether a row shows the container mark: a tab in a container, in Firefox only. The mark is
 * neutral (no name, no color: those need `contextualIdentities`, see decision 0017) and does
 * not depend on whether saved tabs open in their container. A Chrome that took over a backup
 * from Firefox keeps the field but shows nothing, as it has no containers.
 */
export function showsContainerMark(node: TreeNode, firefox: boolean): boolean {
  return firefox && node.type === 'tab' && isContainerId(node.container);
}
