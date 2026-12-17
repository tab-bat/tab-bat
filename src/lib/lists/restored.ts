/**
 * A list restored or imported after it was deleted. Its deletion leaves its events in the
 * storage locations (a device that still uses it can keep it), so a device that reads them
 * anew would put every entry of before beside the ones restored. What the list held when it
 * was deleted goes instead: what the user restored takes its place.
 */
import { materialize, type Clock, type RoomEvent, type RoomState } from '../shared/crdt';
import { ROOT_ID, type NodeId } from '../tree/types';

/**
 * The deletions of what the list held when it was deleted at `deletedAt`. In doubt an entry
 * stays: one on the top level goes only with all it holds, if nothing of it was changed after
 * that (on a device that kept the list) and nothing of it is here (`isHere`).
 */
export function goneWithList(
  state: RoomState,
  deletedAt: number,
  isHere: (id: NodeId) => boolean,
  clock: Clock,
): RoomEvent[] {
  const shared = materialize(state);
  const stays = (id: NodeId) =>
    isHere(id) || Number(state.get(id)?.changed?.split(':')[0]) > deletedAt;
  return shared.get(ROOT_ID)!.children.flatMap((top) => {
    const ids = [top];
    // Grows while it is walked: any depth, without recursion.
    for (const id of ids) for (const child of shared.get(id)!.children) ids.push(child);
    if (ids.some(stays)) return [];
    return ids.map((node): RoomEvent => ({ node, hlc: clock.tick(), deleted: true }));
  });
}
