/**
 * Where the events of a list go: in a folder or on WebDAV as files, one folder per
 * device; on the Tab-Bat server through its events API (live). Packs are sealed by
 * the caller; here they are only text.
 *
 *     lists/<list>/events/<device>/<number>.json
 *     lists/<list>/snapshots/<device>.json        a device's whole state, now and then
 *     lists/<list>/snapshots/<device>/<sha>.part  its parts, when too large for the place
 */
import type { SyncStore } from '../sync/store';
import { isPartList, joinParts, putFitting } from '../sync/split';
import { isDeviceId, isPackNumber, isRecord, parseAs, type DeviceId } from '../guards';
import { MAX_PARTS, MAX_POST_CHARS, MAX_READ_CHARS, MAX_READ_PACKS } from '../limits';
import { isListId, type ListId } from '../tree/types';

/** How far a device read a list in one place: per device the last number (files), or the server's position. */
export interface LogCursor {
  [member: DeviceId]: number;
  '@pos'?: number;
  /**
   * Which database of the server the position counts in (a number made from its id): another
   * one (restored, replaced) is read from the start. Kept out of snapshots.
   */
  '@db'?: number;
}

export interface Pack {
  member: DeviceId;
  seq: number;
  data: string;
  /** Where it is in the place, if the place counts so (the server's `@pos`). */
  pos?: number;
}

export interface EventLog {
  /** Packs of a list written since the cursor, and the cursor after them. */
  read(listId: ListId, cursor: LogCursor): Promise<{ packs: Pack[]; cursor: LogCursor }>;
  /**
   * Writes packs of this device (numbered by it; writing one twice keeps one). A number there
   * with other content throws `PackTaken`; the packs before it may be written.
   */
  append(listId: ListId, member: DeviceId, packs: { seq: number; data: string }[]): Promise<void>;
  /** The highest number this device wrote, to go on from (after a reinstall). */
  lastSeq(listId: ListId, member: DeviceId): Promise<number>;
  /** Removes all events of a list, of every device: its key changed. */
  clear(listId: ListId): Promise<void>;
  /** A device's snapshot of a list, sealed by the caller. */
  writeSnapshot(listId: ListId, member: DeviceId, data: string): Promise<void>;
  /**
   * The devices' snapshots of a list. One that cannot be read is left out; with `all`, the
   * reading fails instead, for a caller that concludes something from there being none.
   */
  readSnapshots(listId: ListId, all?: boolean): Promise<{ member: DeviceId; data: string }[]>;
  /** Removes events up to a number per member, never a member's newest. */
  prune(listId: ListId, upTo: Record<DeviceId, number>): Promise<void>;
}

/**
 * A number of this device is already there with other content (a pack written before a stop
 * the record does not know of, or a copy of this device elsewhere): the pack is not written,
 * and the caller sends what it has again under new numbers (`push`). A pack there is never
 * written over; one with the same content is a pack sent again, and harmless.
 */
export class PackTaken extends Error {
  constructor(readonly seq: number) {
    super('pack-taken');
  }
}

/**
 * A list's folder in a place. Only for a list id, whatever a caller was given: nothing of
 * the private windows goes into a place, and no list's files land outside its folder.
 */
export function listFolder(listId: ListId): string {
  if (!isListId(listId)) throw new Error('not-a-list-id');
  return `lists/${listId}`;
}
const eventsFolder = (listId: ListId) => `${listFolder(listId)}/events`;
const snapshotsFolder = (listId: ListId) => `${listFolder(listId)}/snapshots`;

/**
 * A snapshot too large for a place, in parts: format 2 of a snapshot file, listing the parts
 * of its text (format 1) by their digests. Older versions read format 1 only, so none of
 * them takes a part, or this list, for a snapshot.
 */
interface SnapshotParts {
  v: 2;
  parts: string[];
}

/** Characters of a list of parts at most: digests of 64 characters, and a little around. */
const MAX_PARTS_HEAD = MAX_PARTS * 70 + 100;

const isSnapshotParts = (value: unknown): value is SnapshotParts =>
  isRecord(value) && value.v === 2 && isPartList(value.parts);

/** Where the parts of a device's snapshot lie. */
const partsFolder = (listId: ListId, member: DeviceId) => `${snapshotsFolder(listId)}/${member}`;
const partFile = (digest: string) => `${digest}.part`;

/** What snapshots as files need of a place. */
type SnapshotStore = Pick<SyncStore, 'list' | 'get' | 'put' | 'delete' | 'fileLimit'> & {
  makeFolders?(path: string): Promise<void>;
};

/** Snapshots as files, the same for every place; one in parts is read whole, or not at all. */
async function readSnapshotFiles(
  store: Pick<SyncStore, 'list' | 'get'>,
  listId: ListId,
  all = false,
): Promise<{ member: DeviceId; data: string }[]> {
  const found: { member: DeviceId; data: string }[] = [];
  /** Not read: passed on when all are asked for, else as if there were none. */
  const missing = (error: unknown): undefined => {
    if (all) throw error;
  };
  // Not read: no snapshot from here; callers then wait and tidy nothing away.
  for (const entry of (await store.list(snapshotsFolder(listId)).catch(missing)) ?? []) {
    // Only devices' snapshots: the name is a device's id, used as a key and in paths.
    const member = entry.name.slice(0, -'.json'.length);
    if (entry.folder || !isDeviceId(member)) continue;
    if (!entry.name.endsWith('.json')) continue;
    // Not read: as if there were none; callers then wait and tidy nothing away.
    const data = await store.get(`${snapshotsFolder(listId)}/${entry.name}`).catch(missing);
    if (data === undefined) {
      missing(new Error('snapshot-gone'));
      continue;
    }
    // A list of parts is short; a long text is not looked into twice.
    const parted = data.length <= MAX_PARTS_HEAD ? parseAs(data, isSnapshotParts) : undefined;
    if (!parted) {
      found.push({ member, data });
      continue;
    }
    const folder = partsFolder(listId, member);
    const read = (_index: number, digest: string) => store.get(`${folder}/${partFile(digest)}`);
    // A part not there (yet) or damaged: as for a snapshot that cannot be read.
    // No snapshot from here then, never a part of one; callers wait and tidy nothing.
    const whole = await joinParts(parted.parts, read).catch(missing);
    if (whole !== undefined) found.push({ member, data: whole });
    else missing(new Error('snapshot-part-missing'));
  }
  return found;
}

/**
 * Writes a device's snapshot: one file when the place takes it, else in parts (format 2).
 * The parts of an earlier one go only once the new one is complete; what cannot be removed
 * now goes with the next.
 */
async function writeSnapshotFile(
  store: SnapshotStore,
  listId: ListId,
  member: DeviceId,
  data: string,
): Promise<void> {
  const folder = partsFolder(listId, member);
  const digests = await putFitting(store, `${snapshotsFolder(listId)}/${member}.json`, data, {
    partPath: (_index, digest) => `${folder}/${partFile(digest)}`,
    head: (parts) => JSON.stringify({ v: 2, parts } satisfies SnapshotParts),
    prepare: async () => store.makeFolders?.(folder),
  });
  const keep = new Set((digests ?? []).map(partFile));
  try {
    for (const entry of await store.list(folder)) {
      if (!keep.has(entry.name)) await store.delete(`${folder}/${entry.name}`);
    }
  } catch {
    // ignore: an old part left over is never read (no snapshot names it); the next goes on.
  }
}
const fileOf = (seq: number) => `${String(seq).padStart(10, '0')}.json`;

/**
 * The number of a pack file (`0000000042.json`), or undefined for any other name. Only pack
 * numbers as they can be: a file `99999999999999999999.json` would set a device's count
 * to 1e20, where adding one changes nothing, and its packs would no longer be written.
 */
export function parsePackName(name: string): number | undefined {
  if (!/^\d{1,10}\.json$/.test(name)) return undefined;
  const seq = Number(name.slice(0, -'.json'.length));
  return isPackNumber(seq) ? seq : undefined;
}

/** The pack numbers among the names of a folder. */
const packNumbers = (entries: { name: string }[]) =>
  entries.flatMap((entry) => parsePackName(entry.name) ?? []);

/** The highest of some numbers, or 0: a loop, as `Math.max(...many)` overflows the stack. */
function highest(numbers: number[]): number {
  let max = 0;
  for (const number of numbers) if (number > max) max = number;
  return max;
}

/** How far a cursor reached for a device; only its own entries count. */
const reached = (cursor: LogCursor, member: DeviceId) =>
  Object.hasOwn(cursor, member) ? cursor[member]! : 0;

/** Events as files in a folder or on WebDAV. */
export class FileLog implements EventLog {
  constructor(private readonly store: SyncStore) {}

  async read(listId: ListId, cursor: LogCursor) {
    const next: LogCursor = { ...cursor };
    const packs: Pack[] = [];
    for (const device of await this.store.list(eventsFolder(listId))) {
      // A folder whose name is no device's id is none Tab-Bat wrote: passed over.
      if (!device.folder || !isDeviceId(device.name)) continue;
      const member = device.name;
      const after = reached(cursor, member);
      const numbers = packNumbers(await this.store.list(`${eventsFolder(listId)}/${member}`))
        .filter((seq) => seq > after)
        .sort((a, b) => a - b);
      for (const seq of numbers) {
        const data = await this.store.get(`${eventsFolder(listId)}/${member}/${fileOf(seq)}`);
        // A pack that is not there yet (being written): read again next time.
        if (data === undefined) break;
        packs.push({ member, seq, data });
        next[member] = seq;
      }
    }
    return { packs, cursor: next };
  }

  async append(listId: ListId, member: DeviceId, packs: { seq: number; data: string }[]) {
    if (packs.length === 0) return;
    await this.store.makeFolders(`${eventsFolder(listId)}/${member}`);
    for (const pack of packs) {
      const path = `${eventsFolder(listId)}/${member}/${fileOf(pack.seq)}`;
      // Written once: a pack already there is never written over. Not known whether it is
      // there (the location does not answer): the error goes up, and the push is tried again.
      // Only a file that is no pack at all (an upload cut off: not even JSON) is written
      // again: else every reader would wait at it until this device's next snapshot.
      if (await this.store.stat(path)) {
        const there = await this.found(path, pack.data);
        if (there === 'same') continue;
        if (there === 'other') throw new PackTaken(pack.seq);
      }
      await this.store.put(path, pack.data);
    }
  }

  /**
   * What a file there is, against the pack for its number: the same pack (sent before), a
   * file cut off (present, but not a whole text of JSON: every pack is one, sealed or not), or
   * another pack under this number. A file that cannot be read is not known: the error goes
   * up. One that is gone meanwhile counts as the same and is not written over either (it is
   * not known why).
   */
  private async found(path: string, data: string): Promise<'same' | 'cut-off' | 'other'> {
    const text = await this.store.get(path);
    if (text === undefined || text === data) return 'same';
    try {
      JSON.parse(text);
      return 'other';
    } catch {
      // ignore: not JSON: cut off, so the pack goes there again.
      return 'cut-off';
    }
  }

  async lastSeq(listId: ListId, member: DeviceId) {
    return highest(packNumbers(await this.store.list(`${eventsFolder(listId)}/${member}`)));
  }

  async clear(listId: ListId) {
    await this.store.delete(eventsFolder(listId));
    await this.store.delete(snapshotsFolder(listId));
  }

  async writeSnapshot(listId: ListId, member: DeviceId, data: string) {
    await this.store.makeFolders(snapshotsFolder(listId));
    await writeSnapshotFile(this.store, listId, member, data);
  }

  readSnapshots(listId: ListId, all = false) {
    return readSnapshotFiles(this.store, listId, all);
  }

  async prune(listId: ListId, upTo: Record<DeviceId, number>) {
    for (const [member, seq] of Object.entries(upTo)) {
      // Names become paths: only devices' ids.
      if (!isDeviceId(member)) continue;
      const numbers = packNumbers(
        // ignore: not read: nothing is pruned for this device now.
        await this.store.list(`${eventsFolder(listId)}/${member}`).catch(() => []),
      );
      const newest = highest(numbers);
      for (const number of numbers) {
        if (number > seq || number >= newest) continue;
        await this.store.delete(`${eventsFolder(listId)}/${member}/${fileOf(number)}`);
      }
    }
  }
}

/** What the Tab-Bat server offers for events (see `server-client.ts`). */
export interface ServerEvents {
  events(
    room: string,
    after: number,
  ): Promise<{
    events: { pos: number; member: DeviceId; seq: number; data: string }[];
    last: number;
    /** The id of the server's database (newer servers): another one counts anew. */
    db?: string;
  }>;
  postEvents(
    room: string,
    member: DeviceId,
    batch: { seq: number; data: string }[],
  ): Promise<number>;
  lastSeq(room: string, member: DeviceId): Promise<number>;
  deleteRoom(room: string): Promise<void>;
  /** Snapshots are files on the server; pruning removes events in its database. */
  get(path: string): Promise<string | undefined>;
  put(path: string, text: string): Promise<void>;
  delete(path: string): Promise<void>;
  list(path: string): Promise<{ name: string; folder: boolean }[]>;
  /** The largest file the server takes, in bytes (`TabBatServer.fileLimit`). */
  fileLimit?(): Promise<number | undefined>;
  pruneEvents(room: string, upTo: Record<DeviceId, number>): Promise<void>;
  /** How many characters one request may carry, if the server says (newer servers). */
  bodyLimit?(): Promise<number | undefined>;
}

/** A number for a database id, to keep in a cursor (FNV-1a, 32 bits). */
export function databaseMark(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

const POS = '@pos';
const DB = '@db';

/** Packs a server takes in one request at most. */
const POST_PACKS = 500;

/**
 * Packs in parts for the server, in order: at most `POST_PACKS` and `MAX_POST_CHARS` each; a
 * single larger pack is a part of its own.
 */
export function postParts<T extends { data: string }>(
  packs: readonly T[],
  maxChars = MAX_POST_CHARS,
): T[][] {
  const parts: T[][] = [];
  let part: T[] = [];
  let chars = 0;
  for (const pack of packs) {
    if (part.length > 0 && (part.length >= POST_PACKS || chars + pack.data.length > maxChars)) {
      parts.push(part);
      part = [];
      chars = 0;
    }
    part.push(pack);
    chars += pack.data.length;
  }
  if (part.length > 0) parts.push(part);
  return parts;
}

/** Whether a request was refused with an HTTP status (413: too large, 409: number taken). */
const refusedAs = (error: unknown, status: number): boolean =>
  isRecord(error) && (error as { status?: unknown }).status === status;

/** Events on the Tab-Bat server: one room per list. */
export class ServerLog implements EventLog {
  /**
   * `most`: where one read ends. The server hands a log out in pages; a list read for the
   * first time, or a server that keeps answering with positions that rise, would otherwise
   * be held in memory whole, or read without an end.
   */
  constructor(
    private readonly server: ServerEvents,
    private readonly most = { packs: MAX_READ_PACKS, chars: MAX_READ_CHARS },
  ) {}

  async read(listId: ListId, cursor: LogCursor) {
    let pos = cursor[POS] ?? 0;
    const packs: Pack[] = [];
    const seen = new Map<DeviceId, number>();
    let db = cursor[DB];
    let first = true;
    let chars = 0;
    for (;;) {
      let page = await this.server.events(listId, pos);
      const mark = page.db === undefined ? undefined : databaseMark(page.db);
      // The server counts from the start again (a new database, or one restored from a
      // backup, which says so by its id): read it all again.
      const another = first && mark !== undefined && db !== undefined && mark !== db;
      if (pos > 0 && (pos > page.last || another)) {
        pos = 0;
        page = await this.server.events(listId, pos);
      }
      first = false;
      if (page.db !== undefined) db = databaseMark(page.db);
      const start = pos;
      for (const event of page.events) {
        packs.push({ member: event.member, seq: event.seq, data: event.data, pos: event.pos });
        pos = event.pos;
        chars += event.data.length;
        // Also per member, for what a snapshot covers.
        seen.set(event.member, Math.max(seen.get(event.member) ?? 0, event.seq));
      }
      // A page that does not move on (a server that keeps answering the same) ends the read:
      // else the round would read for ever.
      if (page.events.length === 0 || pos >= page.last || pos <= start) break;
      // Enough for one read: the cursor says where the next round goes on, and claims only
      // what was handed on here.
      if (packs.length >= this.most.packs || chars >= this.most.chars) break;
    }
    const next: LogCursor = { ...cursor, [POS]: pos, ...(db !== undefined ? { [DB]: db } : {}) };
    for (const [member, seq] of seen) {
      next[member] = Math.max(reached(next, member), seq);
    }
    return { packs, cursor: next };
  }

  async append(listId: ListId, member: DeviceId, packs: { seq: number; data: string }[]) {
    // In parts, in order: a server takes a few thousand packs and some megabytes at once; a
    // device back after a long time may have more. A part refused as too large (413) goes
    // again in halves, down to single packs.
    // A server that says how much it takes: half of it (room for the request around them).
    const limit = await this.server.bodyLimit?.();
    const maxChars = limit ? Math.min(MAX_POST_CHARS, Math.floor(limit / 2)) : MAX_POST_CHARS;
    for (const part of postParts(packs, maxChars)) await this.post(listId, member, part);
  }

  private async post(listId: ListId, member: DeviceId, part: { seq: number; data: string }[]) {
    try {
      await this.server.postEvents(listId, member, part);
    } catch (error) {
      // A number of the part is there with other content; the server stored none of the part.
      // Its first number: the one taken is not below it.
      if (refusedAs(error, 409)) throw new PackTaken(part[0]!.seq);
      if (!refusedAs(error, 413) || part.length < 2) throw error;
      const half = Math.ceil(part.length / 2);
      await this.post(listId, member, part.slice(0, half));
      await this.post(listId, member, part.slice(half));
    }
  }

  lastSeq(listId: ListId, member: DeviceId) {
    return this.server.lastSeq(listId, member);
  }

  /** Events and snapshots, as `FileLog.clear` (the latter also for an older server). */
  async clear(listId: ListId) {
    await this.server.deleteRoom(listId);
    // ignore: left over (an older server): sealed with the old key, passed over by readers.
    await this.server.delete(snapshotsFolder(listId)).catch(() => undefined);
  }

  writeSnapshot(listId: ListId, member: DeviceId, data: string) {
    return writeSnapshotFile(this.server, listId, member, data);
  }

  readSnapshots(listId: ListId, all = false) {
    return readSnapshotFiles(this.server, listId, all);
  }

  prune(listId: ListId, upTo: Record<DeviceId, number>) {
    return this.server.pruneEvents(listId, upTo);
  }
}

/** A folder in memory, for tests and for nothing else. */
export class MemoryStore implements SyncStore {
  readonly files = new Map<string, string>();

  async get(path: string) {
    return this.files.get(path);
  }
  async put(path: string, text: string) {
    this.files.set(path, text);
  }
  async delete(path: string) {
    for (const key of [...this.files.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) this.files.delete(key);
    }
  }
  async makeFolders() {}
  async list(path: string) {
    const prefix = path ? `${path}/` : '';
    const entries = new Map<string, { name: string; folder: boolean }>();
    for (const key of this.files.keys()) {
      if (!key.startsWith(prefix)) continue;
      const [name, ...rest] = key.slice(prefix.length).split('/');
      entries.set(name!, { name: name!, folder: rest.length > 0 });
    }
    return [...entries.values()];
  }
  async stat(path: string) {
    const parts = path.split('/');
    const name = parts.pop()!;
    return (await this.list(parts.join('/'))).find((e) => e.name === name && !e.folder);
  }
  async move(from: string, to: string) {
    for (const [key, value] of [...this.files]) {
      if (key === from || key.startsWith(`${from}/`)) {
        this.files.delete(key);
        this.files.set(to + key.slice(from.length), value);
      }
    }
  }
}
