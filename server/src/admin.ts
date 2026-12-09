/**
 * Looking after a Tab-Bat server: an overview and cleaning up, for whoever runs it.
 * Everything in it is encrypted by the devices, so the overview shows ids and sizes only.
 * Pure on a `Store`; `cli.ts` is the command line around it.
 */
import type { Store } from './store.ts';

export interface ListStats {
  id: string;
  events: number;
  eventBytes: number;
  fileBytes: number;
  lastEvent?: number;
}

export interface Stats {
  lists: ListStats[];
  devices: { id: string; lastWrite: number }[];
  /** A device's backups: how many, in how many files (a large one lies in parts). */
  backups: { device: string; backups: number; files: number; bytes: number; last: number }[];
}

/**
 * A part of a device's backup too large for one file, beside the backup's own name:
 * `<time>.part1-0123456789ab.json`. It is a file, not a backup of its own.
 */
const BACKUP_PART = /\.part\d{1,3}-[0-9a-f]{12}\.json$/;

/** What lies on the server, by list, device and backup. */
export function stats(store: Store): Stats {
  const files = store.files();
  const listIds = new Set(
    files.flatMap(({ path }) => {
      const match = /^lists\/([^/]+)\//.exec(path);
      return match ? [match[1]!] : [];
    }),
  );
  const rooms = store.eventRooms();
  for (const room of rooms) listIds.add(room.room);
  const lists = [...listIds].sort().map((id) => {
    const events = rooms.find((room) => room.room === id);
    return {
      id,
      events: events?.count ?? 0,
      eventBytes: events?.size ?? 0,
      fileBytes: sum(files.filter((f) => f.path.startsWith(`lists/${id}/`)).map((f) => f.size)),
      ...(events ? { lastEvent: events.last } : {}),
    };
  });
  const devices = files.flatMap(({ path, modified }) => {
    const match = /^devices\/([^/]+)\.json$/.exec(path);
    return match ? [{ id: match[1]!, lastWrite: modified }] : [];
  });
  const backupsBy = new Map<
    string,
    { backups: number; files: number; bytes: number; last: number }
  >();
  for (const { path, size, modified } of files) {
    const match = /^backups\/([^/]+)\//.exec(path);
    if (!match) continue;
    const known = backupsBy.get(match[1]!) ?? { backups: 0, files: 0, bytes: 0, last: 0 };
    backupsBy.set(match[1]!, {
      backups: known.backups + (BACKUP_PART.test(path) ? 0 : 1),
      files: known.files + 1,
      bytes: known.bytes + size,
      last: Math.max(known.last, modified),
    });
  }
  return {
    lists,
    devices,
    backups: [...backupsBy].map(([device, b]) => ({ device, ...b })),
  };
}

/**
 * A list with everything of it: description, events, requests to join, and the files older
 * versions kept under `rooms/`, all at once. Devices that still have the list write it again
 * at their next sync; for good, delete it in Tab-Bat.
 */
export function deleteList(store: Store, id: string): { events: number } {
  return store.transaction(() => {
    const events = store.deleteEvents(id);
    store.delete(`lists/${id}`);
    store.delete(`rooms/${id}`);
    return { events };
  });
}

/** A device's note and its backups; its part of the lists stays (it is the lists' content). */
export function deleteDevice(store: Store, id: string): { backups: number } {
  return store.transaction(() => {
    const backups = store.files(`backups/${id}/`).length;
    store.delete(`devices/${id}.json`);
    store.delete(`backups/${id}`);
    return { backups };
  });
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
