/**
 * What the diagnostic log needs to know of the background (out of the tracker, so that it can
 * be tested): which values are ids of something private, and which browser window each window
 * node is linked to.
 */
import { privateIdTest, scrubPrivate } from '../diagnostics';
import type { Tree } from '../tree/tree';
import { neverStored } from '../tree/private-list';
import { ROOT_ID, type NodeId } from '../tree/types';

/** A window node and the browser window it is linked to, as the log names them. */
export interface WindowLink {
  node: NodeId;
  window: number;
}

/**
 * Which browser window each open window node is linked to, for the log; private ones left
 * out. Pairs, not a map from node to window: `scrubPrivate` looks at values under their
 * kind's name only, never at keys, and so still takes out what is private here.
 */
export function windowLinks(tree: Pick<Tree, 'childrenOf'>): WindowLink[] {
  return tree
    .childrenOf(ROOT_ID)
    .flatMap((n) =>
      n.type === 'window' && n.chromeWindowId !== null && !neverStored(n.listId)
        ? [{ node: n.id, window: n.chromeWindowId }]
        : [],
    );
}

/**
 * The diagnostic log as the background writes it: each entry with the ids of private things
 * taken out (`scrubPrivate`), asked of `parts` as they are when the entry is written.
 */
export function privateScrubbedLog<T extends Pick<Tree, 'get' | 'all'>>(
  parts: PrivateIdParts<T>,
  add: (kind: string, data: Record<string, unknown> | undefined) => void,
): (kind: string, data?: Record<string, unknown>) => void {
  const isPrivateId = privateIds(parts);
  return (kind, data) => add(kind, scrubPrivate(data, isPrivateId));
}

/** The parts the question needs, each of which may not be there yet. */
export interface PrivateIdParts<T extends Pick<Tree, 'get' | 'all'>> {
  /** The tree, once the start loaded it. */
  tree(): T | undefined;
  /** Whether a node of that tree is one that is never stored (see `PrivateFilter.isHeld`). */
  held(tree: T, id: NodeId): boolean;
  /** The private windows' part, once it exists. */
  privateWindows(): { isPrivate(windowId: number): boolean } | undefined;
}

/**
 * Whether a value in a log entry is the id of something private: a node of the private list
 * (or a never-stored one), or a browser window, tab or tab group of a private window. Asked before the
 * tree and the parts exist: nothing is private then.
 */
export function privateIds<T extends Pick<Tree, 'get' | 'all'>>(
  parts: PrivateIdParts<T>,
): (value: string | number) => boolean {
  return privateIdTest(
    () => parts.tree(),
    // Asked only with a tree there.
    (id) => parts.held(parts.tree()!, id),
    (windowId) => parts.privateWindows()?.isPrivate(windowId) ?? false,
  );
}
