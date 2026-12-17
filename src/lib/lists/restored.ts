/**
 * A list restored or imported after it was deleted. Its deletion leaves its events in the
 * storage locations (a device that still uses it can keep it), so a device that reads them
 * anew would put the entries of before beside their restored copies, which have new ids.
 * Those entries go instead: what the user restored takes their place.
 */
import { materialize, type Clock, type RoomEvent, type RoomState } from '../shared/crdt';
import { ROOT_ID, type NodeId } from '../tree/types';

/** What a list was imported over: the time of its deletion, the ids of the file's entries. */
export interface Restored {
  before: number;
  ids: NodeId[];
}

/**
 * The deletions of the entries the import brought back as copies. In doubt an entry stays:
 * one on the top level goes only with all it holds, if everything in it came from the file
 * (`ids`: so not what a device added while it was away, which nobody here ever saw), was not
 * changed after `before` and is not here (`isHere`).
 */
export function goneWithList(
  state: RoomState,
  { before, ids }: Restored,
  isHere: (id: NodeId) => boolean,
  clock: Clock,
): RoomEvent[] {
  if (ids.length === 0) return [];
  const copied = new Set(ids);
  const shared = materialize(state);
  const goes = (id: NodeId) =>
    copied.has(id) && !isHere(id) && Number(state.get(id)?.changed?.split(':')[0]) <= before;
  return shared.get(ROOT_ID)!.children.flatMap((top) => {
    const inside = [top];
    // Grows while it is walked: any depth, without recursion.
    for (const id of inside) for (const child of shared.get(id)!.children) inside.push(child);
    if (!inside.every(goes)) return [];
    return inside.map((node): RoomEvent => ({ node, hlc: clock.tick(), deleted: true }));
  });
}
