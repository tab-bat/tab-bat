/**
 * What a view that connects is told beside the tree (out of the tracker, so that it can be
 * tested): what goes on right now and reaches the views otherwise only when it changes; and,
 * without a tree, why there is none.
 */
import { t } from '../i18n';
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
  /** Titles being fetched: how many of how many. */
  titles?: { done: number; total: number };
}

/**
 * The messages that tell a view that connects what goes on now: the other trees, what is
 * open on other devices, and the windows that open again with their next tab (a view
 * opened during that wait shows it as the others do), titles being fetched. Nothing for what is not there.
 */
export function goingOnNow({
  remotes,
  openOnOthers,
  nextOpening,
  titles,
}: GoingOn): ToViewMessage[] {
  const messages: ToViewMessage[] = [];
  if (remotes.length > 0) messages.push({ type: 'remotes', remotes: [...remotes] });
  if (openOnOthers.size > 0) {
    messages.push({ type: 'presence', open: Object.fromEntries(openOnOthers) });
  }
  if (nextOpening.size > 0) {
    messages.push({ type: 'next-opening', windows: nextOpenings(nextOpening) });
  }
  if (titles) messages.push({ type: 'title-progress', ...titles });
  return messages;
}

/**
 * What a view is told when the start gave no tree: every text the start had, as one message,
 * the one that stopped it first (it is pushed last). Never nothing: without a text the view
 * would wait and then say the background does not answer, which it does.
 */
export function noTreeMessage(startNotices: readonly string[]): ToViewMessage {
  const last = startNotices.at(-1);
  const message =
    last === undefined ? t.background.noTree : [last, ...startNotices.slice(0, -1)].join(' ');
  return { type: 'no-tree', message };
}
