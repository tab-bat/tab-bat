/**
 * Who is in a room: each installation writes a small note of itself to the server,
 * encrypted with the room's key: its name, browser, when it was last there, and which
 * windows of the shared tree are open on it. From these notes come the list of members,
 * "open on …" at windows, and the hint that a window will be mirrored.
 *
 * Everything here is pure: no browser, no server.
 */
import type { DeviceId } from '../guards';
import { machineLabel } from '../sync/machine-label';
import { MAIN_LIST, type ListId, type NodeId, type TreeNode } from '../tree/types';
import { diffEvents, materialize, type Clock, type RoomEvent, type RoomState } from './crdt';

/** What a member writes of itself. */
export interface Presence {
  name: string;
  browser: string;
  /** The Tab-Bat version. */
  app: string;
  seenAt: number;
  /** Windows of the shared tree open on it. */
  open: NodeId[];
  /** The lists active on it. */
  lists?: ListId[];
  /**
   * The lists it reads (active or read only, with their key): only these write snapshots
   * there. Missing in notes of older versions.
   */
  reads?: ListId[];
  /**
   * The browser session it was written in (a random id), for the installation itself: told
   * apart from the note of another one with the same device id (`judgeOwnNotes`). Missing in
   * notes of older versions.
   */
  run?: string;
}

/** A note with this device's id from a session it does not know; `at`: when it was found. */
interface Stranger {
  run?: string;
  seenAt: number;
  at: number;
}

/** What an installation keeps of its own notes, to tell them from another's. */
export interface NoteWriters {
  /** The browser sessions it wrote notes in, the newest last. */
  runs: string[];
  /**
   * The last note with its id it did not know as its own: written by another installation, or
   * by itself right before a crash of the computer took the memory of that session along.
   */
  stranger?: Stranger;
}

/** A crash loses the newest sessions only: a few are enough to know one again. */
const RUNS_KEPT = 5;
/** A second strange note within this time is no second crash, but another installation. */
export const STRANGER_MS = 30 * 24 * 60 * 60 * 1000;

/** The sessions with this one as the newest; the same object when it is already. */
export function withRun(writers: NoteWriters, run: string): NoteWriters {
  if (writers.runs.at(-1) === run) return writers;
  return { ...writers, runs: [...writers.runs, run].slice(-RUNS_KEPT) };
}

/**
 * Whether another installation uses this device's id (a copied browser profile), from the
 * notes with that id in the places. `lastOwn`: when this one last wrote its note, as it
 * remembers. After a crash of the computer that memory may be older than the note, which had
 * arrived: a newer note alone proves nothing.
 *
 * - `own`: none is newer, or it is from a session of this installation.
 * - `stranger`: a newer one from a session it does not know. Noted once (`stranger`), as a
 *   crash right after the browser started looks the same.
 * - `shared`: another strange one after that. After a crash nothing more comes from the
 *   session that was lost, so somebody else writes.
 */
export function judgeOwnNotes(
  notes: readonly Presence[],
  lastOwn: number,
  run: string,
  writers: NoteWriters,
  now: number,
): { verdict: 'own' } | { verdict: 'shared' } | { verdict: 'stranger'; stranger: Stranger } {
  const known = writers.stranger;
  // Once this session wrote its note, the sessions before it are over: a newer note from one
  // of them comes from a copy made while that session ran.
  const ownRuns = writers.runs.at(-1) === run ? [run] : [run, ...writers.runs];
  const strange = notes
    .filter((note) => note.seenAt > lastOwn)
    .filter((note) => note.run === undefined || !ownRuns.includes(note.run))
    // The one noted already, still there (not written over yet, or in another place).
    .filter((note) => !known || note.run !== known.run || note.seenAt > known.seenAt)
    .sort((a, b) => b.seenAt - a.seenAt)[0];
  if (!strange) return { verdict: 'own' };
  if (known && now - known.at < STRANGER_MS) return { verdict: 'shared' };
  const { seenAt } = strange;
  return {
    verdict: 'stranger',
    stranger: { ...(strange.run ? { run: strange.run } : {}), seenAt, at: now },
  };
}

/**
 * The devices whose snapshots tidying up a list waits for: those that read it. A device that
 * does not read it (not loaded there, or without its key) never writes one, and waiting for
 * it would let the list's events grow for good; if it loads the list later, it fills the gap
 * from the snapshots of the others, which reach at least as far as what was tidied away. A
 * note that does not say what it reads (an older version) counts as reading everything;
 * this device always counts.
 */
export function readersOf(
  members: readonly RoomMember[],
  listId: ListId,
  self: DeviceId,
): DeviceId[] {
  return members
    .filter((m) => m.member === self || m.reads === undefined || m.reads.includes(listId))
    .map((m) => m.member);
}

export interface RoomMember extends Presence {
  member: DeviceId;
  /** This installation. */
  self: boolean;
  /** The places its note is in: which storages it uses. */
  places?: string[];
}

/**
 * The windows a device's note names as open: open windows on the top level of `nodes`
 * (the root's children, in order), except those of lists that are kept private (`keptPrivate`:
 * the private windows and private lists). The note is sealed with the storage key only, which
 * the devices without a private list's key have too, so its windows do not go out, not even as
 * an id.
 */
export function openForNote(
  topLevel: readonly (TreeNode | undefined)[],
  keptPrivate: (listId: ListId) => boolean,
): NodeId[] {
  return topLevel.flatMap((node) =>
    node?.type === 'window' &&
    node.chromeWindowId !== null &&
    !keptPrivate(node.listId ?? MAIN_LIST)
      ? [node.id]
      : [],
  );
}

/**
 * The devices a list is active on (for the settings, after 0.47.0): this one first, then
 * the one seen last first.
 */
export function devicesUsing(members: readonly RoomMember[], listId: ListId): RoomMember[] {
  return members
    .filter((member) => member.lists?.includes(listId))
    .sort((a, b) => Number(b.self) - Number(a.self) || b.seenAt - a.seenAt);
}

/** A member that wrote nothing for this long is taken as gone (its browser was closed). */
export const PRESENCE_FRESH_MS = 12 * 60_000;
/** Without changes, a member writes its note again this often, to say it is still there. */
export const PRESENCE_AGAIN_MS = 5 * 60_000;

/** The windows open on other members right now, with the names to show. */
export function openElsewhere(members: readonly RoomMember[], now: number): Map<NodeId, string[]> {
  const result = new Map<NodeId, string[]>();
  const labelled = members.map((m) => ({ ...m, id: m.member }));
  for (const member of labelled) {
    if (member.self || now - member.seenAt > PRESENCE_FRESH_MS) continue;
    const label = machineLabel(member, labelled);
    for (const id of member.open) result.set(id, [...(result.get(id) ?? []), label]);
  }
  return result;
}

/** What a note says that is written again as soon as it changes. */
interface NoteContent {
  open: readonly NodeId[];
  name: string;
  /** The lists active and read here; a list left must not stay in the note for minutes. */
  lists?: readonly string[];
  reads?: readonly string[];
}

const sameSet = (a: readonly string[] = [], b: readonly string[] = []) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Whether a member's note has to be written again. */
export function presenceDue(
  written: (NoteContent & { seenAt: number }) | undefined,
  now: NoteContent,
  time: number,
): boolean {
  if (!written || written.name !== now.name) return true;
  const same =
    sameSet(written.open, now.open) &&
    sameSet(written.lists, now.lists) &&
    sameSet(written.reads, now.reads);
  return !same || time - written.seenAt >= PRESENCE_AGAIN_MS;
}

/**
 * The whole shared tree as new events (a new key for the room). The room keeps its
 * history, but whoever has only the new key reads the tree from these.
 */
export function snapshotEvents(state: RoomState, clock: Clock): RoomEvent[] {
  const shared = materialize(state);
  return diffEvents(shared as unknown as Map<NodeId, TreeNode>, new Map(), clock);
}
