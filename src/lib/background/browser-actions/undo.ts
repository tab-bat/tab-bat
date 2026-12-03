/** Undo and redo of a step, with the browser brought in line afterwards. */
import { PRIVATE_MARK } from '../../diagnostics';
import { t } from '../../i18n';
import { listOf } from '../../tree/lists';
import { neverStored } from '../../tree/private-list';
import { ROOT_ID, type ListId, type NodeId } from '../../tree/types';
import type { Undoable } from '../commit';
import type { Background } from '../context';
import type { ClosingActions } from './closing';
import type { GroupActions } from './groups';
import type { OpeningActions } from './opening';

export function createUndoActions(
  bg: Background,
  {
    saveAndClose,
    applyGroups,
    restore,
  }: Pick<ClosingActions, 'saveAndClose'> &
    Pick<GroupActions, 'applyGroups'> &
    Pick<OpeningActions, 'restore'>,
) {
  const { state, commit, log, notify, broadcast } = bg;

  /**
   * Takes back the latest step of a list: undo takes back a step, redo takes back an undo.
   * Tabs and windows the step closed come back in their old place and are opened again.
   * The result goes onto the other list, with what to reopen and close swapped. A step that
   * moved entries between private and normal windows (`moveAcross`) names what it reopened
   * to close (saved where it is first) and what was open before to open again: they go back
   * into their list and open in their old kind of window.
   */
  async function takeBack(
    kind: 'undo' | 'redo',
    { leave = [] }: { leave?: readonly ListId[] } = {},
  ): Promise<Undoable | void> {
    // Off the list only once taken back in the tree: a step that fails before stays.
    const step = commit.latest(kind);
    if (!step) return;
    // Out of a private list only with the user's yes, as any move (decision 0002), and only
    // out of the lists the question named. The view asked on what it was told last (another
    // step may be the latest by now, or a list private since): it is told again what the
    // step would leave now, and asks again.
    const leaves = commit.leavesOf(kind);
    if (leaves.some((listId) => !leave.includes(listId))) {
      broadcast(commit.undoState());
      return;
    }
    // Close what the step opened first; otherwise the tabs would be found again as new ones.
    for (const nodeId of step.close ?? []) await saveAndClose(nodeId);
    // Without the label, which names tabs and windows. The entries of private windows by the
    // list the step remembers: one deleted then is not in the tree to tell when logging.
    const shown = (id: NodeId) =>
      neverStored(step.lists.get(id) ?? listOf(state.sync.tree.map, id)) ? PRIVATE_MARK : id;
    log(kind, {
      nodes: [...step.previous.keys()].map(shown),
      reopen: (step.reopen ?? []).map(shown),
      close: (step.close ?? []).map(shown),
    });
    // A step that crossed between private and normal with leave may cross back, and one the
    // user agreed to take out of a private list (the question and this mark decided by
    // `leavesOf` alike); no other.
    if (step.crossing) commit.allowCrossing('undo-of-crossing');
    else if (leaves.length > 0) commit.allowCrossing('confirmed-undo');
    state.sync.undo(step.previous, step.lists, {
      lists: step.listsAfter,
      nodes: step.nodesAfter,
    });
    // Taken back in the tree: off the list now, also if the browser part fails below.
    commit.taken(kind, step);
    // Groups as they were: the browser follows the tree before the tree follows the browser.
    for (const node of state.sync.tree.childrenOf(ROOT_ID)) {
      if (node.type === 'window' && node.chromeWindowId !== null) await applyGroups(node.id);
    }
    // Bring order and links in line with the browser again after the restore.
    state.sync.reconcile(await bg.read.allWindows());
    for (const nodeId of step.reopen ?? []) await restore(nodeId);
    notify(kind === 'undo' ? t.background.undone(step.label) : t.background.redone(step.label), {
      transient: true,
    });
    return { label: step.label, reopen: step.close, close: step.reopen, kind };
  }

  return { takeBack };
}
