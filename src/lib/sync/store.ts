/**
 * Where sync files go: a WebDAV server or a local folder that a sync program
 * (OneDrive, Dropbox, Nextcloud, Syncthing …) carries to the other computers. Both are
 * plain folders of files to the sync engine; paths are relative and use `/`.
 */
export interface StoreEntry {
  /** The last part of the path, without a slash. */
  name: string;
  folder: boolean;
  modified?: number;
  /** Changes whenever the file changes (WebDAV's ETag, or date and size). */
  etag?: string;
}

export interface SyncStore {
  /** The text of a file, or undefined if there is none. */
  get(path: string): Promise<string | undefined>;
  put(path: string, text: string): Promise<void>;
  /** Removes a file or a folder with everything in it; nothing happens if there is none. */
  delete(path: string): Promise<void>;
  /** Makes a folder and those above it, where missing. */
  makeFolders(path: string): Promise<void>;
  /** What is in a folder; empty if there is no such folder. */
  list(path: string): Promise<StoreEntry[]>;
  /** A file's date and tag, or undefined if there is none. */
  stat(path: string): Promise<StoreEntry | undefined>;
  /** Moves a folder (with everything in it) to a path that does not exist yet. */
  move(from: string, to: string): Promise<void>;
}

/**
 * The parts of a path. A part that would leave its folder (`.`, `..`) is refused, whatever
 * the caller was given: no path reaches outside the folder set up for the place.
 */
export function pathParts(path: string): string[] {
  const parts = path.split('/');
  if (parts.some((part) => part === '.' || part === '..')) throw new Error('not-a-path');
  return parts;
}

/** Copies a folder with everything in it, file by file (for stores without a move). */
export async function copyFolder(store: SyncStore, from: string, to: string): Promise<void> {
  await store.makeFolders(to);
  for (const entry of await store.list(from)) {
    if (entry.folder) {
      await copyFolder(store, `${from}/${entry.name}`, `${to}/${entry.name}`);
    } else {
      const text = await store.get(`${from}/${entry.name}`);
      if (text !== undefined) await store.put(`${to}/${entry.name}`, text);
    }
  }
}

/** A store seen from a folder inside it: paths are relative to that folder. */
export function within(store: SyncStore, folder: string): SyncStore {
  const base = folder.replace(/^\/+|\/+$/g, '');
  if (!base) return store;
  const at = (path: string) => (path ? `${base}/${path}` : base);
  return {
    get: (path) => store.get(at(path)),
    put: (path, text) => store.put(at(path), text),
    delete: (path) => store.delete(at(path)),
    makeFolders: (path) => store.makeFolders(at(path)),
    list: (path) => store.list(at(path)),
    stat: (path) => store.stat(at(path)),
    move: (from, to) => store.move(at(from), at(to)),
  };
}
