/**
 * What a view that connects is told beside the tree (out of the tracker, so that it can be
 * tested): what goes on right now and reaches the views otherwise only when it changes.
 */
import type { ToViewMessage } from '../messages';
import { nextOpenings } from '../tree/next-tab';
import type { NodeId } from '../tree/types';
import type { RemoteTree } from './sync-engine';

export interface GoingOn {
  /** The trees shown read only (`allRemotes`). */
  remotes: readonly RemoteTree[];
  /** Entries open on other devices → the names of those devices. */
  openOnOthers: ReadonlyMap<NodeId, string[]>;
  /** Windows that open again with their next tab in a moment → that tab. */
  nextOpening: ReadonlyMap<NodeId, NodeId>;
}

/**
 * The messages that tell a view that connects what goes on now: the other trees, what is
 * open on other devices, and the windows that open again with their next tab (a view
 * opened during that wait shows it as the others do). Nothing for what is not there.
 */
export function goingOnNow({ remotes, openOnOthers, nextOpening }: GoingOn): ToViewMessage[] {
  const messages: ToViewMessage[] = [];
  if (remotes.length > 0) messages.push({ type: 'remotes', remotes: [...remotes] });
  if (openOnOthers.size > 0) {
    messages.push({ type: 'presence', open: Object.fromEntries(openOnOthers) });
  }
  if (nextOpening.size > 0) {
    messages.push({ type: 'next-opening', windows: nextOpenings(nextOpening) });
  }
  return messages;
}
