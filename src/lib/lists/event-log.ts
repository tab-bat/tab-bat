/**
 * Where the events of a list go: in a folder or on WebDAV as files, one folder per
 * device; on the Tab-Bat server through its events API (live). Packs are sealed by
 * the caller; here they are only text.
 *
 *     lists/<list>/events/<device>/<number>.json
 *     lists/<list>/snapshots/<device>.json        a device's whole state, now and then
 */
import type { SyncStore } from '../sync/store';
import { isListId, type ListId } from '../tree/types';

/** How far a device read a list in one place: per device the last number (files), or the server's position. */
export type LogCursor = Record<string, number>;

export interface Pack {
  member: string;
  seq: number;
  data: string;
  /** Where it is in the place, if the place counts so (the server's `@pos`). */
  pos?: number;
}

export interface EventLog {
  /** Packs of a list written since the cursor, and the cursor after them. */
  read(listId: ListId, cursor: LogCursor): Promise<{ packs: Pack[]; cursor: LogCursor }>;
  /** Writes packs of this device (numbered by it; writing one twice keeps one). */
  append(listId: ListId, member: string, packs: { seq: number; data: string }[]): Promise<void>;
  /** The highest number this device wrote, to go on from (after a reinstall). */
  lastSeq(listId: ListId, member: string): Promise<number>;
  /** Removes all events of a list, of every device: its key changed. */
  clear(listId: ListId): Promise<void>;
  /** A device's snapshot of a list, sealed by the caller. */
  writeSnapshot(listId: ListId, member: string, data: string): Promise<void>;
  readSnapshots(listId: ListId): Promise<{ member: string; data: string }[]>;
  /** Removes events up to a number per member, never a member's newest. */
  prune(listId: ListId, upTo: Record<string, number>): Promise<void>;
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

/** Snapshots as files, the same for every place. */
async function readSnapshotFiles(
  store: Pick<SyncStore, 'list' | 'get'>,
  listId: ListId,
): Promise<{ member: string; data: string }[]> {
  const found: { member: string; data: string }[] = [];
  // ignore: not read: no snapshot from here; callers then wait and tidy nothing away.
  for (const entry of await store.list(snapshotsFolder(listId)).catch(() => [])) {
    if (entry.folder || !entry.name.endsWith('.json')) continue;
    // ignore: not read: as if there were none; callers then wait and tidy nothing away.
    const data = await store.get(`${snapshotsFolder(listId)}/${entry.name}`).catch(() => undefined);
    if (data !== undefined) found.push({ member: entry.name.slice(0, -'.json'.length), data });
  }
  return found;
}
const fileOf = (seq: number) => `${String(seq).padStart(10, '0')}.json`;
const seqOf = (name: string) => (/^\d+\.json$/.test(name) ? Number(name.slice(0, -5)) : NaN);

/** Events as files in a folder or on WebDAV. */
export class FileLog implements EventLog {
  constructor(private readonly store: SyncStore) {}

  async read(listId: ListId, cursor: LogCursor) {
    const next: LogCursor = { ...cursor };
    const packs: Pack[] = [];
    for (const device of await this.store.list(eventsFolder(listId))) {
      if (!device.folder) continue;
      const member = device.name;
      const after = cursor[member] ?? 0;
      const numbers = (await this.store.list(`${eventsFolder(listId)}/${member}`))
        .map((entry) => seqOf(entry.name))
        .filter((seq) => Number.isFinite(seq) && seq > after)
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

  async append(listId: ListId, member: string, packs: { seq: number; data: string }[]) {
    if (packs.length === 0) return;
    await this.store.makeFolders(`${eventsFolder(listId)}/${member}`);
    for (const pack of packs) {
      const path = `${eventsFolder(listId)}/${member}/${fileOf(pack.seq)}`;
      // Written once: a pack already there is never written over. Not known whether it is
      // there (the location does not answer): the error goes up, and the push is tried again.
      if (await this.store.stat(path)) continue;
      await this.store.put(path, pack.data);
    }
  }

  async lastSeq(listId: ListId, member: string) {
    const numbers = (await this.store.list(`${eventsFolder(listId)}/${member}`))
      .map((entry) => seqOf(entry.name))
      .filter(Number.isFinite);
    return numbers.length > 0 ? Math.max(...numbers) : 0;
  }

  async clear(listId: ListId) {
    await this.store.delete(eventsFolder(listId));
    await this.store.delete(snapshotsFolder(listId));
  }

  async writeSnapshot(listId: ListId, member: string, data: string) {
    await this.store.makeFolders(snapshotsFolder(listId));
    await this.store.put(`${snapshotsFolder(listId)}/${member}.json`, data);
  }

  readSnapshots(listId: ListId) {
    return readSnapshotFiles(this.store, listId);
  }

  async prune(listId: ListId, upTo: Record<string, number>) {
    for (const [member, seq] of Object.entries(upTo)) {
      // ignore: not read: nothing is pruned for this device now.
      const numbers = (await this.store.list(`${eventsFolder(listId)}/${member}`).catch(() => []))
        .map((entry) => seqOf(entry.name))
        .filter(Number.isFinite);
      const newest = Math.max(0, ...numbers);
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
    events: { pos: number; member: string; seq: number; data: string }[];
    last: number;
  }>;
  postEvents(room: string, member: string, batch: { seq: number; data: string }[]): Promise<number>;
  lastSeq(room: string, member: string): Promise<number>;
  deleteRoom(room: string): Promise<void>;
  /** Snapshots are files on the server; pruning removes events in its database. */
  get(path: string): Promise<string | undefined>;
  put(path: string, text: string): Promise<void>;
  delete(path: string): Promise<void>;
  list(path: string): Promise<{ name: string; folder: boolean }[]>;
  pruneEvents(room: string, upTo: Record<string, number>): Promise<void>;
}

const POS = '@pos';

/** Events on the Tab-Bat server: one room per list. */
export class ServerLog implements EventLog {
  constructor(private readonly server: ServerEvents) {}

  async read(listId: ListId, cursor: LogCursor) {
    let pos = cursor[POS] ?? 0;
    const packs: Pack[] = [];
    const seen: LogCursor = {};
    for (;;) {
      let page = await this.server.events(listId, pos);
      // The server counts from the start again (a new database): read it all again.
      if (pos > page.last) {
        pos = 0;
        page = await this.server.events(listId, pos);
      }
      for (const event of page.events) {
        packs.push({ member: event.member, seq: event.seq, data: event.data, pos: event.pos });
        pos = event.pos;
        // Also per member, for what a snapshot covers.
        seen[event.member] = Math.max(seen[event.member] ?? 0, event.seq);
      }
      if (page.events.length === 0 || pos >= page.last) break;
    }
    const next: LogCursor = { ...cursor, [POS]: pos };
    for (const [member, seq] of Object.entries(seen)) {
      next[member] = Math.max(next[member] ?? 0, seq);
    }
    return { packs, cursor: next };
  }

  async append(listId: ListId, member: string, packs: { seq: number; data: string }[]) {
    // In parts: a server takes at most a few thousand at once; a device back after a
    // long time may have more.
    for (let i = 0; i < packs.length; i += 500) {
      await this.server.postEvents(listId, member, packs.slice(i, i + 500));
    }
  }

  lastSeq(listId: ListId, member: string) {
    return this.server.lastSeq(listId, member);
  }

  /** Events and snapshots, as `FileLog.clear` (the latter also for an older server). */
  async clear(listId: ListId) {
    await this.server.deleteRoom(listId);
    // ignore: left over (an older server): sealed with the old key, passed over by readers.
    await this.server.delete(snapshotsFolder(listId)).catch(() => undefined);
  }

  writeSnapshot(listId: ListId, member: string, data: string) {
    return this.server.put(`${snapshotsFolder(listId)}/${member}.json`, data);
  }

  readSnapshots(listId: ListId) {
    return readSnapshotFiles(this.server, listId);
  }

  prune(listId: ListId, upTo: Record<string, number>) {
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
