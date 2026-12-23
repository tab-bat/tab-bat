/**
 * A list restored or imported after it was deleted. Its deletion leaves its events in the
 * storage locations (a device that still uses it can keep it), so a device that reads them
 * anew would put the entries of before beside their restored copies, which have new ids.
 * Those entries go instead: what the user restored takes their place.
 */
import {
  isAlive,
  materialize,
  type Clock,
  type Hlc,
  type RoomEvent,
  type RoomState,
} from '../shared/crdt';
import { ROOT_ID, type NodeId } from '../tree/types';

/**
 * What a list was imported over: the time of its deletion (`before`, as the deleting device's
 * clock had it), the ids of the file's entries, and until when what arrives of them is looked
 * at (`RESTORED_FOR_MS`). `stamp`: the time its deletions carry, the deletion's time but never
 * later than this device's clock when it was noted: a deleting device's clock ahead must not
 * reach the list's entries (this device's clock would follow it).
 */
export interface Restored {
  before: number;
  stamp: number;
  ids: NodeId[];
  until: number;
  /**
   * Whether the tree held the copies at the last look (`Commit.holdCopies`). Not while the
   * restore is undone, or when it is not known: then nothing stands for the entries of before.
   */
  copiesHere?: boolean;
}

/**
 * How long the entries a restore brought back as copies are taken out again whenever more of
 * the list's state arrives: a storage location that could not be read at the restore, or was
 * away, brings them later. Away for longer, they come back beside the copies (nothing is lost).
 */
export const RESTORED_FOR_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The time the copies' entries of before are deleted with: right after the list's deletion,
 * not now. A change another device made to one of them after the deletion, arriving later,
 * is newer and brings it back beside the copies (nothing it did is lost).
 */
export function cleanupTime(stamp: number, member: string, turn = 0): Hlc {
  return `${wallOf(stamp)}:${String(turn).padStart(4, '0')}:${member}`;
}

const wallOf = (stamp: number) => String(stamp + 1).padStart(13, '0');

/**
 * How often this device's cleanup turned by `hlc`: 0 the first deletion, 1 brought back as the
 * restore was undone, 2 deleted again by its redo. Undefined: not a time of the cleanup.
 */
function turnOf(hlc: Hlc | undefined, stamp: number, member: string): number | undefined {
  const [wall, turn, ...rest] = hlc?.split(':') ?? [];
  return wall === wallOf(stamp) && rest.join(':') === member ? Number(turn) : undefined;
}

/**
 * What the copies a restore made stand for, brought in line with the state: the entries the
 * file brought back as copies go, and an entry of theirs that something arriving later
 * brought back gets back what holds it.
 *
 * - An entry on the top level goes only with all it holds, if everything in it came from the
 *   file (`ids`: so not what a device added while it was away, which nobody here ever saw),
 *   was not changed after `before` and is not here (`isHere`). In doubt it stays.
 * - Changed or added to on a device that was away, after the deletion, and arriving after
 *   that: newer than the deletion (`cleanupTime`), it is there again, and what held it and was
 *   deleted here for the restore comes back too, with its name and place.
 *
 * While the copies are not here (the restore undone, or never gone through), nothing goes, and
 * what went for them comes back: the entries a device still had must not be gone everywhere for
 * copies that are nowhere. Its times follow the cleanup's own (`turnOf`), so that a change or
 * deletion made elsewhere since still wins, and a redo takes the same entries out again.
 *
 * Gives the events (revivals first) and changes nothing: the caller applies them.
 */
export function goneWithList(
  state: RoomState,
  { before, stamp: at, ids, copiesHere = false }: Restored,
  isHere: (id: NodeId) => boolean,
  clock: Clock,
  member: string,
): RoomEvent[] {
  const turn = (hlc: Hlc | undefined) => turnOf(hlc, at, member);
  const next = (hlc: Hlc | undefined) => cleanupTime(at, member, (turn(hlc) ?? -1) + 1);
  if (!copiesHere) {
    return ids.flatMap((node) => {
      const deleted = state.get(node)?.deleted;
      if (turn(deleted) === undefined || isAlive(state, node)) return [];
      return [{ node, hlc: next(deleted) }];
    });
  }
  const events: RoomEvent[] = [];
  // Back: what holds an entry that is there again.
  const back = new Set<NodeId>();
  for (const [id] of state) {
    if (!isAlive(state, id)) continue;
    let parent = state.get(id)?.place?.value.parent;
    while (parent && parent !== ROOT_ID && !back.has(parent) && !isAlive(state, parent)) {
      if (turn(state.get(parent)?.deleted) === undefined) break;
      back.add(parent);
      parent = state.get(parent)?.place?.value.parent;
    }
  }
  for (const node of back) events.push({ node, hlc: clock.tick() });
  const copied = new Set(ids);
  const goes = (id: NodeId) => {
    const changed = state.get(id)?.changed;
    if (!copied.has(id) || back.has(id) || isHere(id)) return false;
    // Brought back by an undo and as it was since, or not changed since the deletion.
    return turn(changed) !== undefined || Number(changed?.split(':')[0]) <= before;
  };
  // Nothing left that could go (after the first cleanup): the tree is not built for it.
  if (!ids.some((id) => isAlive(state, id) && goes(id))) return events;
  const shared = materialize(state);
  for (const top of shared.get(ROOT_ID)!.children) {
    const inside = [top];
    // Grows while it is walked: any depth, without recursion.
    for (const id of inside) for (const child of shared.get(id)!.children) inside.push(child);
    if (!inside.every(goes)) continue;
    for (const node of inside) {
      events.push({ node, hlc: next(state.get(node)?.changed), deleted: true });
    }
  }
  return events;
}
