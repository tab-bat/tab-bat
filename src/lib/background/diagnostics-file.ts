/**
 * The diagnostic log as a file to save and pass on (out of the tracker, so that what goes
 * into it can be tested).
 */
import {
  DIAGNOSTICS_FORMAT,
  describeTree,
  type DiagnosticEntry,
  type DiagnosticsFile,
} from '../diagnostics';
import type { TreeNode } from '../tree/types';
import type { Commit } from './commit';

export function diagnosticsFile(
  entries: DiagnosticEntry[],
  tree: Iterable<TreeNode>,
  commit: Pick<Commit, 'storableNodes'>,
  about: {
    version: string;
    userAgent: string;
    now: number;
    /** Nodes to leave out besides private windows (those of private lists). */
    leftOut?: (node: TreeNode) => boolean;
  },
): DiagnosticsFile {
  return {
    format: DIAGNOSTICS_FORMAT,
    createdAt: about.now,
    version: about.version,
    userAgent: about.userAgent,
    entries,
    // Nothing of private windows, not even their shape; nothing of private lists either.
    tree: describeTree(commit.storableNodes(tree), about.leftOut ?? (() => false)),
  };
}
